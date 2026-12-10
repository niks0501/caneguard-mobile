import type { CaneGuardDatabase } from '@/database/database';
import {
  confirmCachedMobileNotifications,
  listCachedMobileNotifications,
  replaceCachedMobileNotifications,
} from '@/features/notifications/data/notificationCacheRepository';
import {
  applyPendingStateChanges,
  listNotificationStateChanges,
} from '@/features/notifications/data/notificationStateOutboxRepository';
import { isVisibleNotification } from '@/features/notifications/domain/notificationCapabilities';
import { farmerInquiryRoute, isFarmerInquiryEvent } from '@/features/notifications/domain/farmerInquiryRoute';
import type {
  MobileNotification,
  MobileNotificationUpdate,
} from '@/features/notifications/domain/notificationTypes';
import {
  readSyncCheckpoint,
  type SyncCheckpoint,
} from '@/features/sync/data/syncCheckpointRepository';
import { fetchAllMobileNotifications } from '@/features/notifications/api/mobileNotificationsApi';

export interface MobileNotificationsRefreshResult {
  notifications: MobileNotification[];
  fetchedAt: string;
  syncBefore: string;
  partial: boolean;
}

interface ActiveRefresh {
  promise: Promise<MobileNotificationsRefreshResult>;
  token: string;
}

const activeRefreshes = new WeakMap<CaneGuardDatabase, Map<string, ActiveRefresh>>();
const refreshGenerations = new WeakMap<CaneGuardDatabase, Map<string, number>>();

export function invalidateMobileNotificationsRefresh(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): void {
  const owner = ownerIdentity.trim();
  let databaseGenerations = refreshGenerations.get(database);
  if (!databaseGenerations) {
    databaseGenerations = new Map();
    refreshGenerations.set(database, databaseGenerations);
  }
  databaseGenerations.set(owner, (databaseGenerations.get(owner) ?? 0) + 1);
  activeRefreshes.get(database)?.delete(owner);
}

export function refreshMobileNotifications(options: {
  database: CaneGuardDatabase;
  ownerIdentity: string;
  token: string;
}): Promise<MobileNotificationsRefreshResult> {
  const owner = options.ownerIdentity.trim();
  let databaseRefreshes = activeRefreshes.get(options.database);
  if (!databaseRefreshes) {
    databaseRefreshes = new Map();
    activeRefreshes.set(options.database, databaseRefreshes);
  }

  const active = databaseRefreshes.get(owner);
  if (active?.token === options.token) return active.promise;

  let databaseGenerations = refreshGenerations.get(options.database);
  if (!databaseGenerations) {
    databaseGenerations = new Map();
    refreshGenerations.set(options.database, databaseGenerations);
  }
  const generation = (databaseGenerations.get(owner) ?? 0) + 1;
  databaseGenerations.set(owner, generation);

  const operation = executeRefresh({
    ...options,
    ownerIdentity: owner,
    isCurrent: () => databaseGenerations?.get(owner) === generation,
  });
  const promise = operation.finally(() => {
    if (databaseRefreshes?.get(owner)?.promise === promise) {
      databaseRefreshes.delete(owner);
    }
  });
  databaseRefreshes.set(owner, { promise, token: options.token });
  return promise;
}

async function executeRefresh(options: {
  database: CaneGuardDatabase;
  ownerIdentity: string;
  token: string;
  isCurrent: () => boolean;
}): Promise<MobileNotificationsRefreshResult> {
  const held = await readSyncCheckpoint(
    options.database,
    options.ownerIdentity,
    'notifications',
  );
  // A checkpoint can hide actions discarded by an older client. Without one, the
  // next read is already full, so there is no need to inspect the cache first.
  const cached = held ? await listCachedMobileNotifications(options.database, options.ownerIdentity) : [];
  const needsInquiryActions = cached.some((item) =>
    isFarmerInquiryEvent(item.eventType) && !farmerInquiryRoute(item),
  );
  const since = needsInquiryActions ? null : held?.version ?? null;
  const response = await fetchAllMobileNotifications({
    token: options.token,
    since,
  });
  if (!options.isCurrent()) throw new Error('The notification refresh was superseded.');

  const fetchedAt = new Date().toISOString();
  const checkpoint: SyncCheckpoint = {
    feed: 'notifications',
    version: response.sync.version,
    total: response.sync.unchanged && held ? held.total : response.sync.total,
    truncated: response.sync.unchanged && held ? held.truncated : response.sync.truncated,
    // An unchanged answer fetched no rows; the held download still describes the cache.
    pageCount: response.sync.unchanged && held ? held.pageCount : response.pageCount,
    syncBefore: response.syncBefore,
    fetchedAt,
  };
  if (response.sync.unchanged) {
    await confirmCachedMobileNotifications(
      options.database,
      options.ownerIdentity,
      fetchedAt,
      checkpoint,
      options.isCurrent,
    );
  } else {
    // A version-scoped answer, or one with skipped records, is a delta: keep what the phone holds.
    // A Phase 2 server drops archived items from the feed and changes the
    // version when it does, so a complete answer from it is the whole truth and
    // replaces the cache; merging would keep an item archived elsewhere forever.
    // `sync.mode: full_snapshot` says so outright, rows or not; an older server is inferred
    // from the archive field on a row.
    const serverIsAuthoritative =
      response.authoritative ||
      (!response.partial && response.notifications.some((item) => item.hasArchiveField));
    const fetchedWithPending = applyPendingStateChanges(
      response.notifications,
      await listNotificationStateChanges(options.database, options.ownerIdentity),
    );
    const notificationsToCache =
      (since || response.partial) && !serverIsAuthoritative
        ? mergeNotificationUpdates(
            await listCachedMobileNotifications(
              options.database,
              options.ownerIdentity,
            ),
            fetchedWithPending,
          )
        : fetchedWithPending;
    await replaceCachedMobileNotifications(
      options.database,
      options.ownerIdentity,
      notificationsToCache,
      fetchedAt,
      options.isCurrent,
      checkpoint,
    );
  }
  const notifications = (
    await listCachedMobileNotifications(options.database, options.ownerIdentity)
  ).filter(isVisibleNotification);
  return {
    notifications,
    fetchedAt,
    syncBefore: response.syncBefore,
    partial: response.partial,
  };
}

function mergeNotificationUpdates(
  cached: MobileNotification[],
  fetched: MobileNotificationUpdate[],
): MobileNotificationUpdate[] {
  const merged = new Map<string, MobileNotificationUpdate>(
    cached.map(({ ownerIdentity: _ownerIdentity, cachedAt: _cachedAt, ...notification }) => [
      notification.id,
      notification,
    ]),
  );
  for (const notification of fetched) {
    merged.set(notification.id, notification);
  }
  return [...merged.values()];
}
