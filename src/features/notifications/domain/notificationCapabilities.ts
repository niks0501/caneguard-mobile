import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

/**
 * Whether the server behind these notifications can archive, mark unread and
 * mark read up to a point in time. The signal is explicit: Phase 2 servers put
 * the `archived_at` key on every item (null when not archived), older servers
 * never send it. One such item is proof for the whole feed; an empty feed has
 * nothing to act on, so it needs no answer.
 */
export function isPhase2Server(
  notifications: readonly Partial<Pick<MobileNotification, 'hasArchiveField'>>[],
): boolean {
  return notifications.some((notification) => notification.hasArchiveField === true);
}

/** Archived items leave the list and every count at once. */
export function isVisibleNotification(
  notification: Pick<MobileNotification, 'archivedAt'>,
): boolean {
  return !notification.archivedAt;
}

/**
 * Whether an item belongs to the snapshot taken at `before`: created at or
 * before it. An item with no usable date cannot be proven newer, so it counts.
 */
export function isOnOrBefore(createdAt: string | null, before: string | null): boolean {
  if (!before) return true;
  const created = Date.parse(createdAt ?? '');
  const cutoff = Date.parse(before);
  if (Number.isNaN(created) || Number.isNaN(cutoff)) return true;
  return created <= cutoff;
}
