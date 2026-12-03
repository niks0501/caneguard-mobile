import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';

import { EMPTY_DATABASE, useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { getStorageErrorMessage, toStorageError } from '@/database/errors';
import { canUseNotificationFeed } from '@/features/auth/capabilities';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { net } from '@/features/net/reconnectCoordinator';
import {
  markAllMobileNotificationsRead,
  markMobileNotificationRead,
  MobileNotificationsApiError,
  type MobileNotificationStateChange,
} from '@/features/notifications/api/mobileNotificationsApi';
import {
  listCachedMobileNotifications,
  markAllCachedMobileNotificationsRead,
  markCachedMobileNotificationRead,
  setCachedMobileNotificationState,
} from '@/features/notifications/data/notificationCacheRepository';
import { enqueueNotificationSeen } from '@/features/notifications/data/notificationSeenRepository';
import {
  enqueueNotificationStateChange,
  reconcileNotificationReadChanges,
} from '@/features/notifications/data/notificationStateOutboxRepository';
import {
  isOnOrBefore,
  isPhase2Server,
  isVisibleNotification,
} from '@/features/notifications/domain/notificationCapabilities';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { sendQueuedNotificationSeen } from '@/features/notifications/services/sendNotificationSeen';
import { drainNotificationStateChanges } from '@/features/notifications/services/sendNotificationStateChanges';
import { readSyncCheckpoint } from '@/features/sync/data/syncCheckpointRepository';
import {
  registerDownloadStep,
  requestDownloadRun,
} from '@/features/mobile-data/services/downloadCoordinator';
import { refreshMobileNotifications } from '@/features/notifications/services/refreshMobileNotifications';
import {
  beginOwnerCacheLoad,
  beginOwnerRefresh,
  getOwnerMobileDataStore,
  isFresh,
  setOwnerNotifications,
  subscribeOwnerMobileData,
} from '@/features/mobile-data/data/mobileDataStore';

interface MobileNotificationsState {
  capabilityUnavailable: boolean;
  errorMessage: string | null;
  lastSuccessfulAt: string | null;
  notifications: MobileNotification[];
  partial: boolean;
  readActionError: string | null;
  refreshing: boolean;
  sessionKey: string | null;
  /** The server checkpoint of the snapshot on screen; mark-all sends it as `before`. */
  syncBefore: string | null;
}

export function useMobileNotifications(enabledRequest = true, refreshOnFocus = true) {
  const database = useCaneGuardDatabase();
  const { markSessionExpired, session, status: authStatus } = useAuth();
  // A farmer without `farmer:notification` never asks the server for the feed.
  const enabled = enabledRequest && canUseNotificationFeed(session?.user);
  const [state, setState] = useState<MobileNotificationsState>({
    capabilityUnavailable: false,
    errorMessage: null,
    lastSuccessfulAt: null,
    notifications: [],
    partial: false,
    readActionError: null,
    refreshing: false,
    sessionKey: null,
    syncBefore: null,
  });
  const sessionRef = useRef(session);
  const mounted = useRef(true);
  const sessionKey = session ? `${session.user.uuid}:${session.token}` : null;
  const ownerStore =
    session && database !== EMPTY_DATABASE
      ? getOwnerMobileDataStore(database, session.user.uuid)
      : null;
  const [, setStoreRevision] = useState(0);

  useEffect(() => {
    if (!ownerStore) return;
    return subscribeOwnerMobileData(ownerStore, () => setStoreRevision((value) => value + 1));
  }, [ownerStore]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const isCurrentSession = useCallback(
    (requestedSession: typeof session) =>
      mounted.current &&
      requestedSession?.token === sessionRef.current?.token &&
      requestedSession?.user.uuid === sessionRef.current?.user.uuid,
    [],
  );

  const refresh = useCallback(async (options?: { force?: boolean }): Promise<boolean> => {
    const requestedSession = session;
    const force = options?.force !== false;
    if (
      !enabled ||
      authStatus !== 'authenticated' ||
      !requestedSession ||
      database === EMPTY_DATABASE ||
      !ownerStore
    ) {
      return false;
    }

    const store = ownerStore;
    const storeGeneration = store.generation;
    const isCurrentStore = () => store.generation === storeGeneration;
    const applyCached = (notifications: MobileNotification[]) => {
      if (isCurrentSession(requestedSession) && isCurrentStore()) {
        setState((current) => ({ ...current, notifications, sessionKey }));
      }
    };

    if (!force && isFresh(store.notifications)) {
      applyCached(store.notifications?.value ?? []);
      return true;
    }

    setState((current) => ({
      ...current,
      errorMessage: null,
      partial: false,
      refreshing: true,
      sessionKey,
    }));

    try {
      await beginOwnerCacheLoad(store, 'notifications', async () => {
        const cached = await listCachedMobileNotifications(
          database,
          requestedSession.user.uuid,
        );
        const fetchedAt = cached.reduce(
          (latest, notification) => Math.max(latest, Date.parse(notification.cachedAt)),
          0,
        );
        if (!isCurrentStore()) return;
        const visible = cached.filter(isVisibleNotification);
        setOwnerNotifications(store, visible, fetchedAt);
        applyCached(visible);
        try {
          const held = await readSyncCheckpoint(database, requestedSession.user.uuid, 'notifications');
          if (held?.syncBefore && isCurrentSession(requestedSession) && isCurrentStore()) {
            // The checkpoint also remembers when the last good sync finished, so the "Updated" line survives a restart.
            setState((current) => ({
              ...current,
              lastSuccessfulAt: current.lastSuccessfulAt ?? held.fetchedAt,
              syncBefore: current.syncBefore ?? held.syncBefore,
            }));
          }
        } catch {
          // Without a held checkpoint, mark-all simply waits for the first refresh to learn one.
        }
      });
      if (!isCurrentStore()) return false;
      if (!force && isFresh(store.notifications)) {
        applyCached(store.notifications?.value ?? []);
        setState((current) => ({ ...current, refreshing: false }));
        return true;
      }
    } catch {
      // A network refresh may still recover a cache read failure.
    }

    try {
      return await beginOwnerRefresh(
        store,
        'notifications',
        `${requestedSession.user.uuid}:${requestedSession.token}`,
        async () => {
          const result = await refreshMobileNotifications({
            database,
            ownerIdentity: requestedSession.user.uuid,
            token: requestedSession.token,
          });
          if (!isCurrentSession(requestedSession) || !isCurrentStore()) return false;
          setOwnerNotifications(store, result.notifications, result.fetchedAt);
          setState({
            capabilityUnavailable: false,
            errorMessage: null,
            lastSuccessfulAt: result.fetchedAt,
            notifications: result.notifications,
            partial: result.partial,
            readActionError: null,
            refreshing: false,
            sessionKey,
            syncBefore: result.syncBefore,
          });
          return true;
        },
      );
    } catch (error: unknown) {
      if (!isCurrentSession(requestedSession) || !isCurrentStore()) return false;
      if (
        error instanceof MobileNotificationsApiError &&
        error.code === 'AUTH_REQUIRED'
      ) {
        await markSessionExpired();
        return false;
      }
      const capabilityUnavailable =
        error instanceof MobileNotificationsApiError &&
        error.code === 'CAPABILITY_UNAVAILABLE';
      setState((current) => ({
        ...current,
        capabilityUnavailable,
        errorMessage: capabilityUnavailable
          ? 'Notifications are unavailable on this server. Showing saved attention items.'
          : (store.notifications?.value.length ?? current.notifications.length)
            ? "Couldn't refresh - showing saved attention items."
            : error instanceof Error && error.message.includes('cache')
              ? getStorageErrorMessage(
                  toStorageError(
                    error,
                    'QUERY_FAILED',
                    'Reading cached notifications failed.',
                  ),
                )
              : "Couldn't refresh notifications.",
        refreshing: false,
      }));
      return false;
    }
  }, [authStatus, database, enabled, isCurrentSession, markSessionExpired, ownerStore, session, sessionKey]);

  /**
   * Send the queued Seen receipts. Best effort: whatever cannot go stays queued
   * with its wait reason and is tried again on the next run.
   */
  const flushSeen = useCallback(async () => {
    const requestedSession = session;
    if (!enabled || authStatus !== 'authenticated' || !requestedSession || database === EMPTY_DATABASE) {
      return;
    }
    try {
      const result = await sendQueuedNotificationSeen({
        database,
        ownerIdentity: requestedSession.user.uuid,
        token: requestedSession.token,
        isCurrent: () => isCurrentSession(requestedSession),
      });
      if (result.authRequired && isCurrentSession(requestedSession)) await markSessionExpired();
    } catch {
      // The receipts are still queued; the next run tries again.
    }
  }, [authStatus, database, enabled, isCurrentSession, markSessionExpired, session]);

  /** Put the cache and the shared store back in step with the database after a local change. */
  const reloadFromCache = useCallback(
    async (requestedSession: NonNullable<typeof session>, generation: number | undefined) => {
      if (!ownerStore) return;
      const cached = (
        await listCachedMobileNotifications(database, requestedSession.user.uuid)
      ).filter(isVisibleNotification);
      if (!isCurrentSession(requestedSession) || ownerStore.generation !== generation) return;
      setOwnerNotifications(ownerStore, cached, ownerStore.notifications?.fetchedAt ?? Date.now());
      setState((current) => ({ ...current, notifications: cached }));
    },
    [database, isCurrentSession, ownerStore],
  );

  /**
   * Send the queued read/archive changes as PATCH. Best effort: whatever cannot
   * go stays queued with its wait reason; the server's answers are written
   * back so its view wins.
   */
  const flushStateChanges = useCallback(async () => {
    const requestedSession = session;
    if (!enabled || authStatus !== 'authenticated' || !requestedSession || database === EMPTY_DATABASE) {
      return;
    }
    const generation = ownerStore?.generation;
    try {
      const result = await drainNotificationStateChanges({
        database,
        ownerIdentity: requestedSession.user.uuid,
        token: requestedSession.token,
        isCurrent: () => isCurrentSession(requestedSession),
      });
      if (result.changedIds.length > 0) await reloadFromCache(requestedSession, generation);
      if (result.authRequired && isCurrentSession(requestedSession)) await markSessionExpired();
    } catch {
      // The changes are still queued; the next run tries again.
    }
  }, [authStatus, database, enabled, isCurrentSession, markSessionExpired, ownerStore, reloadFromCache, session]);

  useEffect(
    () =>
      registerDownloadStep('updates', async () => {
        // Receipts and queued changes go first so the refreshed feed already reflects them.
        await flushSeen();
        await flushStateChanges();
        return refresh({ force: false });
      }),
    [flushSeen, flushStateChanges, refresh],
  );

  useEffect(() => {
    if (ownerStore && ownerStore.generation > 0) {
      requestDownloadRun();
    }
  }, [ownerStore, ownerStore?.generation, refresh]);

  useFocusEffect(
    useCallback(() => {
      if (enabled && refreshOnFocus) requestDownloadRun();
    }, [enabled, refreshOnFocus]),
  );

  // Back online, the coordinator's Download step calls this feed's own refresh.
  useEffect(
    () => net.registerDownload(() => {
      void refresh({ force: false });
    }),
    [refresh],
  );

  useEffect(() => {
    mounted.current = true;
    let previousState: string | null = AppState.currentState ?? null;
    const subscription = AppState.addEventListener('change', (nextState) => {
      const becameActive = nextState === 'active' && previousState !== 'active';
      previousState = nextState;
      if (becameActive) requestDownloadRun();
    });
    return () => {
      mounted.current = false;
      subscription.remove();
    };
  }, []);

  /**
   * Opening advice is a Seen of its own. The receipt is saved on the phone
   * first, so it survives going offline; the update shows as read at once and
   * the receipt is sent now or when the phone is back online.
   */
  const recordSeen = useCallback(
    async (notificationIds: string[]) => {
      const requestedSession = session;
      const requestedStoreGeneration = ownerStore?.generation;
      if (!requestedSession || notificationIds.length === 0) return;
      const seenAt = new Date().toISOString();
      try {
        await enqueueNotificationSeen(
          database,
          requestedSession.user.uuid,
          notificationIds,
          seenAt,
        );
      } catch {
        if (!isCurrentSession(requestedSession)) return;
        setState((current) => ({
          ...current,
          readActionError: "Couldn't save that you saw this update. Open it again to retry.",
        }));
        return;
      }
      if (
        isCurrentSession(requestedSession) &&
        ownerStore?.generation === requestedStoreGeneration
      ) {
        const ids = new Set(notificationIds);
        try {
          for (const id of ids) {
            await markCachedMobileNotificationRead(
              database,
              requestedSession.user.uuid,
              id,
              seenAt,
            );
          }
        } catch {
          // The cache catches up with the next refresh; the receipt is already saved.
        }
        const notifications = (ownerStore?.notifications?.value ?? []).map((notification) =>
          ids.has(notification.id) && !notification.isRead
            ? { ...notification, isRead: true, readAt: seenAt }
            : notification,
        );
        if (ownerStore) {
          setOwnerNotifications(ownerStore, notifications, ownerStore.notifications?.fetchedAt ?? Date.now());
        }
        setState((current) => ({ ...current, readActionError: null, notifications }));
      }
      await flushSeen();
    },
    [database, flushSeen, isCurrentSession, ownerStore, session],
  );

  /**
   * Read, unread and archive changes on a Phase 2 server. The change shows at
   * once: it is written to the cache and queued as `PATCH { is_read, archived }`
   * in one go, then sent now or when the phone is back online. The server's
   * answer wins when it arrives.
   */
  const changeState = useCallback(
    async (notificationId: string, change: MobileNotificationStateChange) => {
      const requestedSession = session;
      if (!enabled || authStatus !== 'authenticated' || !requestedSession) return;
      const generation = ownerStore?.generation;
      const at = new Date().toISOString();
      try {
        // Queue first: if the phone cannot save the change, nothing looks changed.
        await enqueueNotificationStateChange(
          database,
          requestedSession.user.uuid,
          notificationId,
          change,
          at,
        );
        await setCachedMobileNotificationState(
          database,
          requestedSession.user.uuid,
          notificationId,
          change,
          at,
        );
        await reloadFromCache(requestedSession, generation);
      } catch {
        if (!isCurrentSession(requestedSession)) return;
        setState((current) => ({
          ...current,
          readActionError: "Couldn't save that change. The update is unchanged.",
        }));
        return;
      }
      if (isCurrentSession(requestedSession)) {
        setState((current) => ({ ...current, readActionError: null }));
      }
      await flushStateChanges();
    },
    [authStatus, database, enabled, flushStateChanges, isCurrentSession, ownerStore, reloadFromCache, session],
  );

  const setRead = useCallback(
    (notificationId: string, isRead: boolean) => changeState(notificationId, { isRead }),
    [changeState],
  );
  const archive = useCallback(
    (notificationId: string) => changeState(notificationId, { archived: true }),
    [changeState],
  );
  const unarchive = useCallback(
    (notificationId: string) => changeState(notificationId, { archived: false }),
    [changeState],
  );

  const markRead = useCallback(
    async (notificationId: string) => {
      const requestedSession = session;
      const requestedStoreGeneration = ownerStore?.generation;
      if (!enabled || authStatus !== 'authenticated' || !requestedSession) return;

      const opened = ownerStore?.notifications?.value.find(
        (notification) => notification.id === notificationId,
      );
      if (opened?.advisory) {
        await recordSeen([notificationId]);
        return;
      }
      if (opened && isPhase2Server([opened])) {
        // A Phase 2 server takes the change through the queue, so it also works offline.
        if (!opened.isRead) await changeState(notificationId, { isRead: true });
        return;
      }

      try {
        const result = await markMobileNotificationRead({
          id: notificationId,
          token: requestedSession.token,
        });
        if (
          !isCurrentSession(requestedSession) ||
          ownerStore?.generation !== requestedStoreGeneration
        ) return;
        const readAt = result.notification.readAt ?? new Date().toISOString();
        await markCachedMobileNotificationRead(
          database,
          requestedSession.user.uuid,
          notificationId,
          readAt,
        );
        const notifications = (ownerStore?.notifications?.value ?? []).map((notification) =>
          notification.id === notificationId
            ? { ...notification, isRead: true, readAt }
            : notification,
        );
        if (ownerStore) {
          setOwnerNotifications(ownerStore, notifications, ownerStore.notifications?.fetchedAt ?? Date.now());
        }
        setState((current) => ({ ...current, readActionError: null, notifications }));
      } catch (error: unknown) {
        if (!isCurrentSession(requestedSession)) return;
        if (
          error instanceof MobileNotificationsApiError &&
          error.code === 'AUTH_REQUIRED'
        ) {
          await markSessionExpired();
          return;
        }
        setState((current) => ({
          ...current,
          readActionError:
            "Couldn't mark this update as read. It is still unread.",
        }));
      }
    },
    [authStatus, changeState, database, enabled, isCurrentSession, markSessionExpired, ownerStore, recordSeen, session],
  );

  /**
   * `options.before` is the checkpoint of the snapshot the inspector saw when
   * they asked (the Undo window can be several seconds long). A Phase 2 server
   * is sent it, so an item that arrived meanwhile stays unread; an older server
   * gets today's request without it.
   */
  const markAllRead = useCallback(async (options?: { before?: string | null }) => {
    const requestedSession = session;
    const requestedStoreGeneration = ownerStore?.generation;
    if (!enabled || authStatus !== 'authenticated' || !requestedSession) return;

    const current = ownerStore?.notifications?.value ?? [];
    const capable = isPhase2Server(current);
    const before = capable ? (options?.before ?? state.syncBefore ?? null) : null;
    const inScope = (notification: MobileNotification) =>
      !before || isOnOrBefore(notification.createdAt, before);

    // Mark-all counts as Seen for every unread advice update.
    const unreadAdvice = current
      .filter((notification) => notification.advisory && !notification.isRead && inScope(notification))
      .map((notification) => notification.id);
    if (unreadAdvice.length > 0) {
      try {
        await enqueueNotificationSeen(
          database,
          requestedSession.user.uuid,
          unreadAdvice,
          new Date().toISOString(),
        );
      } catch {
        if (!isCurrentSession(requestedSession)) return;
        setState((current) => ({
          ...current,
          readActionError: "Couldn't mark every update as read. Unread items remain.",
        }));
        return;
      }
      await flushSeen();
    }

    try {
      await markAllMobileNotificationsRead({
        token: requestedSession.token,
        ...(before ? { before } : {}),
      });
      if (
        !isCurrentSession(requestedSession) ||
        ownerStore?.generation !== requestedStoreGeneration
      ) return;
      const readAt = new Date().toISOString();
      await markAllCachedMobileNotificationsRead(
        database,
        requestedSession.user.uuid,
        readAt,
        ...(before ? [before] : []),
      );
      // The server now holds everything in scope as read, so queued read/unread choices for those
      // items are stale: a queued "unread" sent later would silently undo this.
      await reconcileNotificationReadChanges(
        database,
        requestedSession.user.uuid,
        (ownerStore?.notifications?.value ?? []).filter(inScope).map((notification) => notification.id),
      ).catch(() => undefined);
      const notifications = (ownerStore?.notifications?.value ?? []).map((notification) =>
        notification.isRead || !inScope(notification)
          ? notification
          : { ...notification, isRead: true, readAt },
      );
      if (ownerStore) {
        setOwnerNotifications(ownerStore, notifications, ownerStore.notifications?.fetchedAt ?? Date.now());
      }
      setState((current) => ({ ...current, readActionError: null, notifications }));
    } catch (error: unknown) {
      if (!isCurrentSession(requestedSession)) return;
      if (
        error instanceof MobileNotificationsApiError &&
        error.code === 'AUTH_REQUIRED'
      ) {
        await markSessionExpired();
        return;
      }
      setState((current) => ({
        ...current,
        readActionError: "Couldn't mark every update as read. Unread items remain.",
      }));
    }
  }, [authStatus, database, enabled, flushSeen, isCurrentSession, markSessionExpired, ownerStore, session, state.syncBefore]);

  const visibleState = state.sessionKey === sessionKey
    ? {
        ...state,
        notifications: ownerStore?.notifications?.value ?? state.notifications,
      }
    : {
        capabilityUnavailable: false,
        errorMessage: null,
        lastSuccessfulAt: null,
        notifications: ownerStore?.notifications?.value ?? [],
        partial: false,
        readActionError: null,
        refreshing: false,
        sessionKey,
        syncBefore: null,
      };

  return {
    ...visibleState,
    archive,
    capable: isPhase2Server(visibleState.notifications),
    markAllRead,
    markRead,
    refresh,
    setRead,
    unarchive,
    unreadCount: visibleState.notifications.filter((notification) => !notification.isRead).length,
  };
}
