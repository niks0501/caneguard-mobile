import type {
  MobileNotification,
  NotificationAction,
} from '@/features/notifications/domain/notificationTypes';

/** The only event types the office sends to a farmer. */
export const FARMER_EVENT_TYPES = ['advisory_available', 'office_review_completed', 'farmer_inquiry_reply', 'farmer_inquiry_followup'] as const;

export type FarmerNotificationFilter = 'all' | 'advisories' | 'unread';
export const FARMER_NOTIFICATION_FILTERS: readonly FarmerNotificationFilter[] = [
  'all',
  'advisories',
  'unread',
];

function farmerActions(actions: NotificationAction[] | null | undefined): NotificationAction[] | null {
  if (!actions) return null;
  return actions.filter((action) => action.target.type !== 'assignment');
}

/**
 * What a farmer's inbox may show. The server already limits the feed; this is a
 * second guard so an unexpected event type or an assignment reference never
 * reaches a farmer screen. Order is kept.
 */
export function toFarmerNotifications(notifications: MobileNotification[]): MobileNotification[] {
  return notifications
    .filter((item) => (FARMER_EVENT_TYPES as readonly string[]).includes(item.eventType))
    .map((item) => ({
      ...item,
      assignmentUuid: null,
      actions: farmerActions(item.actions),
    }));
}
