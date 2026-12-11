import { router, useRootNavigationState } from 'expo-router';
import * as Notifications from 'expo-notifications';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState, Platform } from 'react-native';

import { useToast } from '@/components/ui/Toast';
import { PUSH_COPY } from '@/constants/copy';
import { EMPTY_DATABASE, useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useFarmerCare } from '@/features/farmer-care/hooks/useFarmerCare';
import { downloadVisitsOnce } from '@/features/mobile-data/services/downloadCoordinator';
import { net } from '@/features/net/reconnectCoordinator';
import { listCachedMobileNotifications } from '@/features/notifications/data/notificationCacheRepository';
import { useOfficeUpdatesInbox } from '@/features/notifications/providers/OfficeUpdatesProvider';
import { resolveNotificationDestination } from '@/features/notifications/services/resolveNotificationDestination';
import { readPrimerSnoozedUntil, writePrimerSnoozedUntil } from '@/features/push/data/pushStorage';
import { parsePushPayload, type PushPayload } from '@/features/push/domain/pushPayload';
import { registrationRetryDelayMs } from '@/features/push/domain/registrationPolicy';
import { installForegroundHandler, setupPushChannels } from '@/features/push/services/pushChannels';
import {
  permissionAllowsPush,
  readPushPermission,
  requestPushPermission,
  type PermissionReading,
} from '@/features/push/services/pushPermission';
import { syncPushRegistration } from '@/features/push/services/pushRegistration';
import { routePushTap } from '@/features/push/services/pushTapRouter';
import { useOptionalLanguage } from '@/providers/LanguagePreferenceProvider';

/** Primer "Not now" hides the card for a week. */
export const PRIMER_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
/** A tap that waited longer than this for sign-in is stale and is dropped. */
const PENDING_TAP_MAX_AGE_MS = 15 * 60 * 1000;

export interface PushContextValue {
  /** What the OS currently allows; null until it has been read once. */
  permission: PermissionReading | null;
  /** True when the primer card should be on screen right now. */
  primerVisible: boolean;
  /** Re-reads the OS permission, for example after the person returns from system settings. */
  refreshPermission: () => Promise<PermissionReading>;
  /** Asks the OS. Only the primer's "Turn on" calls this. */
  requestPermission: () => Promise<PermissionReading>;
  snoozePrimer: () => Promise<void>;
}

const noop = async () => ({ canAskAgain: false, status: 'denied' as const });

const PushContext = createContext<PushContextValue>({
  permission: null,
  primerVisible: false,
  refreshPermission: noop,
  requestPermission: noop,
  snoozePrimer: async () => undefined,
});

export function usePush(): PushContextValue {
  return useContext(PushContext);
}

/**
 * Owns everything push on the phone: the Android channels, the foreground
 * banner, registering the Expo token with the office, the primer card's state
 * and tap routing. It never asks the OS for permission by itself.
 */
export function PushProvider({ children }: PropsWithChildren) {
  const language = useOptionalLanguage();
  const { session, status, user } = useAuth();
  const database = useCaneGuardDatabase();
  const inbox = useOfficeUpdatesInbox();
  const { syncNow } = useFarmerCare();
  const { showToast } = useToast();
  const navigatorReady = Boolean(useRootNavigationState()?.key);

  const ownerUuid = user?.uuid ?? null;
  const isFarmer = user?.role === 'farmer';
  const sessionRef = useRef(session);
  const inboxRef = useRef(inbox);
  useEffect(() => {
    sessionRef.current = session;
    inboxRef.current = inbox;
  }, [inbox, session]);

  const [permission, setPermission] = useState<PermissionReading | null>(null);
  const [snoozedUntil, setSnoozedUntil] = useState<number | null | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());

  // Channels and the foreground banner exist from the first frame, signed in or not.
  useEffect(() => {
    installForegroundHandler();
  }, []);
  useEffect(() => {
    void setupPushChannels(language).catch(() => undefined);
  }, [language]);

  const refreshPermission = useCallback(async () => {
    const reading = await readPushPermission();
    setPermission(reading);
    return reading;
  }, []);

  useEffect(() => {
    let active = true;
    void readPushPermission().then((reading) => {
      if (active) setPermission(reading);
    });
    void readPrimerSnoozedUntil().then((value) => {
      if (active) setSnoozedUntil(value);
    });
    return () => {
      active = false;
    };
  }, []);

  // ---- registration ---------------------------------------------------
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attempts = useRef(0);
  const forceNext = useRef(true);
  const registerRef = useRef<(force?: boolean) => void>(() => undefined);

  const clearRetry = useCallback(() => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
  }, []);

  const register = useCallback((force = false) => {
    const current = sessionRef.current;
    if (!current) return;
    clearRetry();
    const shouldForce = force || forceNext.current;
    void syncPushRegistration({
      force: shouldForce,
      session: { ownerUuid: current.user.uuid, token: current.token },
    })
      .then((outcome) => {
        if (outcome === 'registered' || outcome === 'current') {
          forceNext.current = false;
          attempts.current = 0;
          return;
        }
        if (outcome === 'retry') {
          // Offline or throttled: back off, and also retry on reconnect or foreground.
          const delay = registrationRetryDelayMs(attempts.current);
          attempts.current += 1;
          retryTimer.current = setTimeout(() => registerRef.current(), delay);
        }
      })
      .catch(() => undefined);
  }, [clearRetry]);
  useEffect(() => {
    registerRef.current = register;
  }, [register]);

  useEffect(() => {
    if (status === 'unauthenticated') {
      // The next sign-in always registers, whatever the stored record says.
      forceNext.current = true;
      attempts.current = 0;
      clearRetry();
      return;
    }
    if (status !== 'authenticated' || !ownerUuid) return;
    registerRef.current();
    return clearRetry;
  }, [clearRetry, ownerUuid, status]);

  useEffect(() => {
    if (status !== 'authenticated') return;
    const appStateSubscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      setNow(Date.now());
      void refreshPermission().then(() => registerRef.current());
    });
    const unsubscribeNet = net.subscribe((snapshot) => {
      if (snapshot.online === true) registerRef.current();
    });
    const tokenSubscription = Notifications.addPushTokenListener(() => registerRef.current());
    return () => {
      appStateSubscription.remove();
      unsubscribeNet();
      tokenSubscription.remove();
    };
  }, [refreshPermission, status]);

  // ---- taps and foreground broadcasts ------------------------------------
  const pending = useRef<{ at: number; payload: PushPayload }[]>([]);
  const handled = useRef(new Set<string>());
  const [pendingVersion, setPendingVersion] = useState(0);

  const enqueue = useCallback((response: Notifications.NotificationResponse | null) => {
    if (!response) return;
    const identifier = response.notification.request.identifier;
    if (handled.current.has(identifier)) return;
    handled.current.add(identifier);
    const payload = parsePushPayload(response.notification.request.content.data);
    if (!payload) return;
    pending.current.push({ at: Date.now(), payload });
    setPendingVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener((notification) => {
      void inboxRef.current.refresh().catch(() => undefined);
      const payload = parsePushPayload(notification.request?.content?.data);
      if (payload?.kind !== 'broadcast') return;
      pending.current.push({ at: Date.now(), payload });
      setPendingVersion((version) => version + 1);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    // Cold start: the tap that launched the app is waiting in the OS.
    void Promise.resolve().then(() => enqueue(Notifications.getLastNotificationResponse()));
    const subscription = Notifications.addNotificationResponseReceivedListener(enqueue);
    return () => subscription.remove();
  }, [enqueue]);

  const ready =
    status === 'authenticated' && Boolean(ownerUuid) && database !== EMPTY_DATABASE && navigatorReady;
  const notOnPhone = PUSH_COPY[language].tap.notOnPhone;

  useEffect(() => {
    if (!ready || !ownerUuid || pending.current.length === 0) return;
    const taps = pending.current.splice(0);
    for (const tap of taps) {
      if (Date.now() - tap.at > PENDING_TAP_MAX_AGE_MS) continue;
      void routePushTap(tap.payload, {
        audience: isFarmer ? 'farmer' : 'inspector',
        findNotification: async (id) =>
          (await listCachedMobileNotifications(database, ownerUuid)).find((item) => item.id === id) ?? null,
        markRead: (id) => inboxRef.current.markRead(id),
        navigate: (href) => router.push(href as never),
        notifyNotOnPhone: () => showToast(notOnPhone, 'info'),
        refresh: () => inboxRef.current.refresh(),
        refreshAdvisories: () => syncNow({ refreshAdvisories: true, forceAdvisories: true }),
        resolveDestination: (notification) =>
          resolveNotificationDestination(database, ownerUuid, notification, {
            fetchVisitsOnMiss: downloadVisitsOnce,
          }),
      }).catch(() => undefined);
    }
    Notifications.clearLastNotificationResponse();
  }, [database, isFarmer, notOnPhone, ownerUuid, pendingVersion, ready, showToast, syncNow]);

  // ---- primer -----------------------------------------------------------
  const snoozePrimer = useCallback(async () => {
    const until = Date.now() + PRIMER_SNOOZE_MS;
    setSnoozedUntil(until);
    await writePrimerSnoozedUntil(until);
  }, []);

  const requestPermission = useCallback(async () => {
    const reading = await requestPushPermission();
    setPermission(reading);
    if (permissionAllowsPush(reading.status)) registerRef.current(true);
    return reading;
  }, []);

  const primerVisible =
    status === 'authenticated' &&
    permission?.status === 'undetermined' &&
    snoozedUntil !== undefined &&
    (snoozedUntil === null || snoozedUntil <= now);

  const value = useMemo<PushContextValue>(
    () => ({ permission, primerVisible, refreshPermission, requestPermission, snoozePrimer }),
    [permission, primerVisible, refreshPermission, requestPermission, snoozePrimer],
  );

  return <PushContext.Provider value={value}>{children}</PushContext.Provider>;
}
