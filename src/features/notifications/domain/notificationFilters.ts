import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { getNotificationPresentation } from '@/features/notifications/domain/notificationPresentation';

export type NotificationFilter = 'all' | 'todo' | 'advisories' | 'unread';

export const NOTIFICATION_FILTERS: readonly NotificationFilter[] = [
  'all',
  'todo',
  'advisories',
  'unread',
];

export function matchesNotificationFilter(
  notification: MobileNotification,
  filter: NotificationFilter,
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'unread':
      return !notification.isRead;
    case 'todo':
      return (
        !notification.isRead &&
        getNotificationPresentation(notification.eventType).category === 'action_needed'
      );
    case 'advisories':
      return getNotificationPresentation(notification.eventType).category === 'advisory';
  }
}

export function filterNotifications(
  notifications: MobileNotification[],
  filter: NotificationFilter,
): MobileNotification[] {
  return filter === 'all'
    ? notifications
    : notifications.filter((notification) => matchesNotificationFilter(notification, filter));
}

export function countNotificationsByFilter(
  notifications: MobileNotification[],
): Record<NotificationFilter, number> {
  const counts: Record<NotificationFilter, number> = { all: 0, todo: 0, advisories: 0, unread: 0 };
  for (const notification of notifications) {
    for (const filter of NOTIFICATION_FILTERS) {
      if (matchesNotificationFilter(notification, filter)) counts[filter] += 1;
    }
  }
  return counts;
}
