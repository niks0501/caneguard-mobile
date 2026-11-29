import { and, asc, eq, inArray } from 'drizzle-orm';

import type { CaneGuardDatabase } from '@/database/database';
import { StorageError, toStorageError } from '@/database/errors';
import { mobileNotifications } from '@/database/schema';
import {
  NOTIFICATION_ACTION_IDS,
  type MobileNotification,
  type MobileNotificationAdvisory,
  type MobileNotificationUpdate,
  type NotificationAction,
  type NotificationCategory,
  type NotificationPriority,
} from '@/features/notifications/domain/notificationTypes';
import {
  writeSyncCheckpoint,
  type SyncCheckpoint,
} from '@/features/sync/data/syncCheckpointRepository';

type ConfirmedReadMap = Map<string, Map<string, string>>;
const confirmedReads = new WeakMap<CaneGuardDatabase, ConfirmedReadMap>();

export async function listCachedMobileNotifications(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<MobileNotification[]> {
  const owner = requireOwner(ownerIdentity);
  try {
    const rows = await database
      .select()
      .from(mobileNotifications)
      .where(eq(mobileNotifications.ownerIdentity, owner))
      .orderBy(asc(mobileNotifications.createdAt), asc(mobileNotifications.id));
    return rows.map(toNotification);
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'QUERY_FAILED',
      'Reading cached notifications failed.',
    );
  }
}

/**
 * Replace one owner's complete server snapshot only after every feed page has
 * validated. A failed refresh therefore leaves the last known state intact.
 */
export async function replaceCachedMobileNotifications(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  updates: MobileNotificationUpdate[],
  cachedAt: string,
  isCurrent?: () => boolean,
  checkpoint?: SyncCheckpoint,
): Promise<void> {
  const owner = requireOwner(ownerIdentity);
  if (!cachedAt || Number.isNaN(Date.parse(cachedAt))) {
    throw new StorageError('UPDATE_FAILED', 'The notification cache timestamp is invalid.');
  }

  try {
    const current = await listCachedMobileNotifications(database, owner);
    if (isCurrent && !isCurrent()) {
      throw new StorageError(
        'UPDATE_FAILED',
        'The notification refresh was superseded before its cache could be updated.',
      );
    }
    const incoming = new Map(
      updates.map((update) => [
        update.id,
        applyConfirmedRead(database, owner, update),
      ]),
    );
    const currentById = new Map(current.map((notification) => [notification.id, notification]));
    const removed = current.some((notification) => !incoming.has(notification.id));
    const changed = updates.some((update) => {
      const previous = currentById.get(update.id);
      if (!previous) return true;
      const { ownerIdentity: _owner, cachedAt: _cachedAt, ...previousData } = previous;
      return stableFingerprint(previousData) !== stableFingerprint(incoming.get(update.id));
    });

    if (!removed && !changed) {
      database.transaction((transaction) => {
        transaction
          .update(mobileNotifications)
          .set({ cachedAt })
          .where(eq(mobileNotifications.ownerIdentity, owner))
          .run();
        if (checkpoint) writeSyncCheckpoint(transaction, owner, checkpoint);
      });
      return;
    }

    database.transaction((transaction) => {
      if (checkpoint) writeSyncCheckpoint(transaction, owner, checkpoint);
      for (const notification of current) {
        if (!incoming.has(notification.id)) {
          transaction
            .delete(mobileNotifications)
            .where(
              and(
                eq(mobileNotifications.ownerIdentity, owner),
                eq(mobileNotifications.id, notification.id),
              ),
            )
            .run();
        }
      }

      transaction
        .update(mobileNotifications)
        .set({ cachedAt })
        .where(eq(mobileNotifications.ownerIdentity, owner))
        .run();

      for (const update of updates) {
        const previous = currentById.get(update.id);
        const { ownerIdentity: _owner, cachedAt: _cachedAt, ...previousData } = previous ?? {};
        const next = incoming.get(update.id) ?? update;
        if (!previous || stableFingerprint(previousData) !== stableFingerprint(next)) {
          if (previous) {
            transaction
              .delete(mobileNotifications)
              .where(
                and(
                  eq(mobileNotifications.ownerIdentity, owner),
                  eq(mobileNotifications.id, update.id),
                ),
              )
              .run();
          }
          transaction
            .insert(mobileNotifications)
            .values(toRow(next, owner, cachedAt))
            .run();
        }
      }
    });
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'UPDATE_FAILED',
      'Updating cached notifications failed.',
    );
  }
}

/**
 * The server confirmed the cached snapshot is still current: keep every row,
 * refresh when it was last confirmed, and move the checkpoint forward.
 */
export async function confirmCachedMobileNotifications(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  cachedAt: string,
  checkpoint: SyncCheckpoint,
  isCurrent?: () => boolean,
): Promise<void> {
  const owner = requireOwner(ownerIdentity);
  if (!cachedAt || Number.isNaN(Date.parse(cachedAt))) {
    throw new StorageError('UPDATE_FAILED', 'The notification cache timestamp is invalid.');
  }

  try {
    if (isCurrent && !isCurrent()) {
      throw new StorageError(
        'UPDATE_FAILED',
        'The notification refresh was superseded before its cache could be updated.',
      );
    }
    database.transaction((transaction) => {
      transaction
        .update(mobileNotifications)
        .set({ cachedAt })
        .where(eq(mobileNotifications.ownerIdentity, owner))
        .run();
      writeSyncCheckpoint(transaction, owner, checkpoint);
    });
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'UPDATE_FAILED',
      'Updating cached notifications failed.',
    );
  }
}

/**
 * Apply a confirmed server acknowledgment to one owner-scoped cached row.
 * Returns true only when the row belonged to this owner and was updated.
 */
export async function markCachedMobileNotificationRead(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notificationId: string,
  readAt: string,
): Promise<boolean> {
  const owner = requireOwner(ownerIdentity);
  if (!readAt || Number.isNaN(Date.parse(readAt))) {
    throw new StorageError('UPDATE_FAILED', 'The notification read timestamp is invalid.');
  }

  // The API mutation is confirmed before this helper runs. Record the
  // tombstone before yielding to SQLite so an older in-flight feed GET cannot
  // restore this notification as unread.
  rememberConfirmedRead(database, owner, notificationId, readAt);

  try {
    const result = await database
      .update(mobileNotifications)
      .set({ isRead: true, readAt })
      .where(
        and(
          eq(mobileNotifications.ownerIdentity, owner),
          eq(mobileNotifications.id, notificationId),
        ),
      );
    return result.changes > 0;
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'UPDATE_FAILED',
      'Updating the cached notification failed.',
    );
  }
}

/** Mark every unread cached row for one owner as read; returns rows changed. */
export async function markAllCachedMobileNotificationsRead(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  readAt: string,
  /** When given, only rows created at or before it (or with no date) are marked. */
  before?: string | null,
): Promise<number> {
  const owner = requireOwner(ownerIdentity);
  if (!readAt || Number.isNaN(Date.parse(readAt))) {
    throw new StorageError('UPDATE_FAILED', 'The notification read timestamp is invalid.');
  }

  const cutoff = before ? Date.parse(before) : null;
  if (before && Number.isNaN(cutoff)) {
    throw new StorageError('UPDATE_FAILED', 'The notification read cutoff is invalid.');
  }

  try {
    const unreadRows = await database
      .select({ id: mobileNotifications.id, createdAt: mobileNotifications.createdAt })
      .from(mobileNotifications)
      .where(
        and(
          eq(mobileNotifications.ownerIdentity, owner),
          eq(mobileNotifications.isRead, false),
        ),
      );
    // Dates are compared as instants: the feed's timestamp spelling is not a sortable string.
    const ids = unreadRows
      .filter((row) => {
        if (cutoff === null) return true;
        const created = Date.parse(row.createdAt ?? '');
        return Number.isNaN(created) || created <= cutoff;
      })
      .map((row) => row.id);
    if (ids.length === 0) return 0;
    for (const id of ids) rememberConfirmedRead(database, owner, id, readAt);

    const result = await database
      .update(mobileNotifications)
      .set({ isRead: true, readAt })
      .where(
        and(
          eq(mobileNotifications.ownerIdentity, owner),
          eq(mobileNotifications.isRead, false),
          inArray(mobileNotifications.id, ids),
        ),
      );
    return result.changes;
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'UPDATE_FAILED',
      'Updating cached notifications failed.',
    );
  }
}

/** A local read or archive choice waiting for the server (or the server's own answer). */
export interface CachedNotificationStateChange {
  isRead?: boolean;
  /** True archives the row (it leaves the visible list); false brings it back. */
  archived?: boolean;
}

/**
 * Apply a read or archive choice to one owner-scoped cached row. Archived rows
 * stay in the cache, stamped with `archivedAt`, so Undo can bring them back;
 * the visible list hides them. Marking unread forgets the read tombstone so an
 * older in-flight feed cannot flip it back and the next refresh cannot lose it.
 */
export async function setCachedMobileNotificationState(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notificationId: string,
  change: CachedNotificationStateChange,
  at: string,
): Promise<boolean> {
  const owner = requireOwner(ownerIdentity);
  if (!at || Number.isNaN(Date.parse(at))) {
    throw new StorageError('UPDATE_FAILED', 'The notification change timestamp is invalid.');
  }
  const values: Partial<typeof mobileNotifications.$inferInsert> = {};
  if (change.isRead === true) {
    rememberConfirmedRead(database, owner, notificationId, at);
    values.isRead = true;
    values.readAt = at;
  } else if (change.isRead === false) {
    forgetConfirmedRead(database, owner, notificationId);
    values.isRead = false;
    values.readAt = null;
  }
  if (change.archived !== undefined) values.archivedAt = change.archived ? at : null;
  if (Object.keys(values).length === 0) return false;

  try {
    const result = await database
      .update(mobileNotifications)
      .set(values)
      .where(
        and(
          eq(mobileNotifications.ownerIdentity, owner),
          eq(mobileNotifications.id, notificationId),
        ),
      );
    return result.changes > 0;
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Updating the cached notification failed.');
  }
}

/**
 * Write the server's answer for one notification over its cached row. The
 * server wins: whatever it says about read and archived state replaces the
 * phone's guess.
 */
export async function applyServerNotificationState(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  update: Pick<MobileNotificationUpdate, 'id' | 'isRead' | 'readAt' | 'archivedAt'>,
): Promise<void> {
  const owner = requireOwner(ownerIdentity);
  if (update.isRead) {
    rememberConfirmedRead(database, owner, update.id, update.readAt ?? new Date().toISOString());
  } else {
    forgetConfirmedRead(database, owner, update.id);
  }
  try {
    await database
      .update(mobileNotifications)
      .set({ isRead: update.isRead, readAt: update.readAt, archivedAt: update.archivedAt })
      .where(
        and(
          eq(mobileNotifications.ownerIdentity, owner),
          eq(mobileNotifications.id, update.id),
        ),
      );
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Updating the cached notification failed.');
  }
}

/** Remove a row the server no longer has (a change answered 404). */
export async function deleteCachedMobileNotification(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notificationId: string,
): Promise<void> {
  const owner = requireOwner(ownerIdentity);
  try {
    await database
      .delete(mobileNotifications)
      .where(
        and(
          eq(mobileNotifications.ownerIdentity, owner),
          eq(mobileNotifications.id, notificationId),
        ),
      );
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Updating the cached notification failed.');
  }
}

function forgetConfirmedRead(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notificationId: string,
): void {
  confirmedReads.get(database)?.get(ownerIdentity)?.delete(notificationId);
}

function applyConfirmedRead(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  update: MobileNotificationUpdate,
): MobileNotificationUpdate {
  const readAt = confirmedReads.get(database)?.get(ownerIdentity)?.get(update.id);
  const complete = withServerDefaults(update);
  return readAt ? { ...complete, isRead: true, readAt } : complete;
}

/** Fill the Phase 2 fields an older caller left out, so a compare with a cached row sees equal shapes. */
function withServerDefaults(update: MobileNotificationUpdate): MobileNotificationUpdate {
  return {
    ...update,
    category: update.category ?? null,
    priority: update.priority ?? null,
    titleKey: update.titleKey ?? null,
    params: update.params ?? null,
    actions: update.actions ?? null,
    groupKey: update.groupKey ?? null,
    archivedAt: update.archivedAt ?? null,
    hasArchiveField: update.hasArchiveField ?? false,
  };
}

function rememberConfirmedRead(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notificationId: string,
  readAt: string,
): void {
  let owners = confirmedReads.get(database);
  if (!owners) {
    owners = new Map();
    confirmedReads.set(database, owners);
  }
  let notifications = owners.get(ownerIdentity);
  if (!notifications) {
    notifications = new Map();
    owners.set(ownerIdentity, notifications);
  }
  notifications.set(notificationId, readAt);
}

function toRow(
  update: MobileNotificationUpdate,
  ownerIdentity: string,
  cachedAt: string,
): typeof mobileNotifications.$inferInsert {
  return {
    id: update.id,
    ownerIdentity,
    eventType: update.eventType,
    title: update.title,
    message: update.message,
    content: update.content,
    advisoryJson: update.advisory ? JSON.stringify(update.advisory) : null,
    caseUuid: update.caseUuid,
    referenceCode: update.referenceCode,
    assignmentUuid: update.assignmentUuid,
    isRead: update.isRead,
    readAt: update.readAt,
    createdAt: update.createdAt,
    cachedAt,
    category: update.category ?? null,
    priority: update.priority ?? null,
    titleKey: update.titleKey ?? null,
    paramsJson: update.params ? JSON.stringify(update.params) : null,
    actionsJson: update.actions ? JSON.stringify(update.actions) : null,
    groupKey: update.groupKey ?? null,
    archivedAt: update.archivedAt ?? null,
    hasArchiveField: update.hasArchiveField ? 1 : null,
  };
}

function toNotification(
  row: typeof mobileNotifications.$inferSelect,
): MobileNotification {
  return {
    id: row.id,
    ownerIdentity: row.ownerIdentity,
    eventType: row.eventType,
    title: row.title,
    message: row.message,
    caseUuid: row.caseUuid,
    content: row.content,
    advisory: parseAdvisory(row.advisoryJson),
    referenceCode: row.referenceCode,
    assignmentUuid: row.assignmentUuid,
    isRead: row.isRead,
    readAt: row.readAt,
    createdAt: row.createdAt,
    cachedAt: row.cachedAt,
    category: oneOf<NotificationCategory>(row.category, ['action_needed', 'advisory', 'update', 'reminder']),
    priority: oneOf<NotificationPriority>(row.priority, ['urgent', 'high', 'normal', 'low']),
    titleKey: row.titleKey,
    params: parseParams(row.paramsJson),
    actions: parseActions(row.actionsJson),
    groupKey: row.groupKey,
    archivedAt: row.archivedAt,
    hasArchiveField: row.hasArchiveField === 1,
  };
}

function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

function parseJson(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function parseParams(value: string | null): Record<string, string> | null {
  const parsed = parseJson(value);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed as Record<string, string>;
}

function parseActions(value: string | null): NotificationAction[] | null {
  const parsed = parseJson(value);
  if (!Array.isArray(parsed)) return null;
  const known: readonly string[] = NOTIFICATION_ACTION_IDS;
  const actions = (parsed as NotificationAction[]).filter(
    (action) => action && known.includes(action.id) && action.target,
  );
  return actions.length > 0 ? actions : null;
}

function parseAdvisory(value: string | null): MobileNotificationAdvisory | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as MobileNotificationAdvisory;
  } catch {
    return null;
  }
}

function stableFingerprint(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableFingerprint).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableFingerprint(entry)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function requireOwner(value: string): string {
  const owner = value.trim();
  if (!owner) {
    throw new StorageError('UPDATE_FAILED', 'The notification cache owner is invalid.');
  }
  return owner;
}
