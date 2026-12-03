import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

import type { CaneGuardDatabase } from '@/database/database';
import { toStorageError } from '@/database/errors';
import {
  notificationStateOutbox,
  type NotificationSeenWaitReason,
  type NotificationStateOutboxRow,
} from '@/database/schema';
import type { MobileNotificationStateChange } from '@/features/notifications/api/mobileNotificationsApi';

/**
 * Queue a read or archive change. One row per notification: a later change to
 * the same field replaces the earlier one (the last choice wins), a change to
 * the other field is kept beside it, so the PATCH always carries the latest
 * `{ is_read, archived }` the inspector wants.
 */
export async function enqueueNotificationStateChange(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notificationId: string,
  change: MobileNotificationStateChange,
  queuedAt: string,
): Promise<void> {
  if (change.isRead === undefined && change.archived === undefined) return;
  try {
    // `queuedAt` is the row's revision: the sender deletes only the revision it sent. Two
    // taps in the same millisecond must not share one, so a revision always moves forward.
    const [held] = await database
      .select({ queuedAt: notificationStateOutbox.queuedAt })
      .from(notificationStateOutbox)
      .where(
        and(
          eq(notificationStateOutbox.ownerIdentity, ownerIdentity),
          eq(notificationStateOutbox.notificationId, notificationId),
        ),
      );
    const heldMs = held ? Date.parse(held.queuedAt) : Number.NaN;
    if (!Number.isNaN(heldMs) && Date.parse(queuedAt) <= heldMs) {
      queuedAt = new Date(heldMs + 1).toISOString();
    }
    await database
      .insert(notificationStateOutbox)
      .values({
        ownerIdentity,
        notificationId,
        isRead: change.isRead ?? null,
        archived: change.archived ?? null,
        queuedAt,
      })
      .onConflictDoUpdate({
        target: [notificationStateOutbox.ownerIdentity, notificationStateOutbox.notificationId],
        set: {
          isRead: sql`coalesce(excluded.is_read, ${notificationStateOutbox.isRead})`,
          archived: sql`coalesce(excluded.archived, ${notificationStateOutbox.archived})`,
          queuedAt,
          waitReason: null,
        },
      });
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Saving the notification change failed.');
  }
}

export async function listNotificationStateChanges(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<NotificationStateOutboxRow[]> {
  try {
    return await database
      .select()
      .from(notificationStateOutbox)
      .where(eq(notificationStateOutbox.ownerIdentity, ownerIdentity))
      .orderBy(asc(notificationStateOutbox.queuedAt), asc(notificationStateOutbox.notificationId));
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Reading the notification changes failed.');
  }
}

/** The server has the change (or the item is gone); only now may the row go. */
export async function deleteNotificationStateChange(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notificationId: string,
  /** Only delete the row if it still holds the change that was sent. */
  sent?: Pick<NotificationStateOutboxRow, 'queuedAt'>,
): Promise<void> {
  try {
    await database
      .delete(notificationStateOutbox)
      .where(
        and(
          eq(notificationStateOutbox.ownerIdentity, ownerIdentity),
          eq(notificationStateOutbox.notificationId, notificationId),
          ...(sent ? [eq(notificationStateOutbox.queuedAt, sent.queuedAt)] : []),
        ),
      );
  } catch (error: unknown) {
    throw toStorageError(error, 'DELETE_FAILED', 'Clearing the notification change failed.');
  }
}

/**
 * A mark-all-read the server accepted supersedes any queued read/unread choice for those
 * notifications: a queued "unread" sent later would undo it, and a queued "read" is redundant.
 * A queued archive choice is unrelated and stays.
 */
export async function reconcileNotificationReadChanges(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notificationIds: readonly string[],
): Promise<void> {
  if (notificationIds.length === 0) return;
  try {
    const owned = and(
      eq(notificationStateOutbox.ownerIdentity, ownerIdentity),
      inArray(notificationStateOutbox.notificationId, [...notificationIds]),
    );
    await database
      .delete(notificationStateOutbox)
      .where(and(owned, isNull(notificationStateOutbox.archived)));
    await database
      .update(notificationStateOutbox)
      .set({ isRead: null })
      .where(owned);
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Reconciling the notification changes failed.');
  }
}

/** Keep the change and name why it is still waiting. */
export async function recordNotificationStateWait(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notificationId: string,
  reason: NotificationSeenWaitReason,
  attemptedAt: string,
): Promise<void> {
  try {
    await database
      .update(notificationStateOutbox)
      .set({
        waitReason: reason,
        attemptCount: sql`${notificationStateOutbox.attemptCount} + 1`,
        lastAttemptAt: attemptedAt,
      })
      .where(
        and(
          eq(notificationStateOutbox.ownerIdentity, ownerIdentity),
          eq(notificationStateOutbox.notificationId, notificationId),
        ),
      );
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Updating the notification change failed.');
  }
}

/**
 * Lay the queued choices over a downloaded feed so a refresh that runs before
 * the queue is delivered does not undo what the inspector just did.
 */
export function applyPendingStateChanges<
  T extends { id: string; isRead: boolean; readAt: string | null; archivedAt?: string | null },
>(updates: T[], pending: Pick<NotificationStateOutboxRow, 'notificationId' | 'isRead' | 'archived' | 'queuedAt'>[]): T[] {
  if (pending.length === 0) return updates;
  const byId = new Map(pending.map((row) => [row.notificationId, row]));
  return updates.map((update) => {
    const change = byId.get(update.id);
    if (!change) return update;
    let next = update;
    if (change.isRead === true) next = { ...next, isRead: true, readAt: next.readAt ?? change.queuedAt };
    else if (change.isRead === false) next = { ...next, isRead: false, readAt: null };
    if (change.archived === true) next = { ...next, archivedAt: next.archivedAt ?? change.queuedAt };
    else if (change.archived === false) next = { ...next, archivedAt: null };
    return next;
  });
}
