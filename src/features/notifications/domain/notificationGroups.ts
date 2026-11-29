import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

export interface NotificationGroup {
  key: string;
  /** The newest item: the one the collapsed row shows. */
  newest: MobileNotification;
  /** The rest of the group, newest first. */
  others: MobileNotification[];
  /** Unread is the OR of the group: one unread item makes the whole row unread. */
  unread: boolean;
  unreadCount: number;
}

function time(notification: MobileNotification): number {
  return Date.parse(notification.createdAt ?? '') || 0;
}

/**
 * The key items are grouped by: the server's `group_key`, else the case uuid.
 * An item with neither stands alone.
 */
export function notificationGroupKey(notification: MobileNotification): string {
  if (notification.groupKey) return notification.groupKey;
  if (notification.caseUuid) return `case:${notification.caseUuid}`;
  return `item:${notification.id}`;
}

/**
 * Collapse items into groups. Input is newest first; groups come out ordered by
 * their newest item, and each group keeps its items newest first.
 */
export function groupNotifications(sortedNewestFirst: MobileNotification[]): NotificationGroup[] {
  const groups = new Map<string, MobileNotification[]>();
  for (const notification of sortedNewestFirst) {
    const key = notificationGroupKey(notification);
    const members = groups.get(key);
    if (members) members.push(notification);
    else groups.set(key, [notification]);
  }
  return [...groups.entries()]
    .map(([key, members]) => {
      const ordered = [...members].sort((first, second) => time(second) - time(first));
      const unreadCount = ordered.filter((item) => !item.isRead).length;
      return {
        key,
        newest: ordered[0],
        others: ordered.slice(1),
        unread: unreadCount > 0,
        unreadCount,
      };
    })
    .sort((first, second) => time(second.newest) - time(first.newest));
}
