import type { CaneGuardDatabase } from '@/database/database';
import type { NotificationSeenWaitReason } from '@/database/schema';
import {
  MobileNotificationsApiError,
  patchMobileNotification,
} from '@/features/notifications/api/mobileNotificationsApi';
import {
  applyServerNotificationState,
  deleteCachedMobileNotification,
} from '@/features/notifications/data/notificationCacheRepository';
import {
  deleteNotificationStateChange,
  listNotificationStateChanges,
  recordNotificationStateWait,
} from '@/features/notifications/data/notificationStateOutboxRepository';

export interface SendNotificationStateChangesResult {
  sent: number;
  /** Notification ids whose cached row changed (the server's answer or a removal). */
  changedIds: string[];
  waiting: { notificationId: string; reason: NotificationSeenWaitReason }[];
  authRequired: boolean;
}

function waitReasonFor(error: unknown): NotificationSeenWaitReason {
  if (error instanceof MobileNotificationsApiError) {
    if (error.code === 'AUTH_REQUIRED') return 'sign_in_needed';
    if (error.code === 'NETWORK' || error.code === 'TIMEOUT') return 'no_connection';
  }
  return 'office_not_ready';
}

/**
 * Send every queued read/archive change for one owner, oldest first, as
 * `PATCH { is_read, archived }`. A change leaves the queue only when the server
 * has answered: its returned resource is written over the cached row (the
 * server wins), and an item the server no longer has (404) is dropped from
 * both the queue and the cache. A lost connection or an expired sign-in stops
 * the run, since the rest would fail the same way.
 */
export async function sendQueuedNotificationStateChanges(options: {
  database: CaneGuardDatabase;
  ownerIdentity: string;
  token: string;
  isCurrent?: () => boolean;
}): Promise<SendNotificationStateChangesResult> {
  const { database, ownerIdentity, token } = options;
  const result: SendNotificationStateChangesResult = {
    sent: 0,
    changedIds: [],
    waiting: [],
    authRequired: false,
  };
  const rows = await listNotificationStateChanges(database, ownerIdentity);

  for (const [index, row] of rows.entries()) {
    if (options.isCurrent && !options.isCurrent()) break;
    try {
      const update = await patchMobileNotification({
        id: row.notificationId,
        token,
        change: {
          ...(row.isRead !== null ? { isRead: row.isRead } : {}),
          ...(row.archived !== null ? { archived: row.archived } : {}),
        },
      });
      // A change queued while this one was in flight is a newer choice: keep it.
      await deleteNotificationStateChange(database, ownerIdentity, row.notificationId, row);
      const stillQueued = (await listNotificationStateChanges(database, ownerIdentity)).some(
        (queued) => queued.notificationId === row.notificationId,
      );
      if (!stillQueued) {
        await applyServerNotificationState(database, ownerIdentity, update);
        result.changedIds.push(row.notificationId);
      }
      result.sent += 1;
    } catch (error: unknown) {
      if (error instanceof MobileNotificationsApiError && error.code === 'CAPABILITY_UNAVAILABLE') {
        // The item is gone on the server; there is nothing left to change.
        await deleteNotificationStateChange(database, ownerIdentity, row.notificationId, row);
        await deleteCachedMobileNotification(database, ownerIdentity, row.notificationId);
        result.changedIds.push(row.notificationId);
        continue;
      }
      const reason = waitReasonFor(error);
      const attemptedAt = new Date().toISOString();
      await recordNotificationStateWait(database, ownerIdentity, row.notificationId, reason, attemptedAt);
      result.waiting.push({ notificationId: row.notificationId, reason });
      if (reason === 'sign_in_needed') {
        result.authRequired = true;
        break;
      }
      if (reason === 'no_connection') {
        for (const rest of rows.slice(index + 1)) {
          await recordNotificationStateWait(database, ownerIdentity, rest.notificationId, reason, attemptedAt);
          result.waiting.push({ notificationId: rest.notificationId, reason });
        }
        break;
      }
    }
  }
  return result;
}
