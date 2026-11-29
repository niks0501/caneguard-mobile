import type {
  MobileNotification,
  NotificationAction,
} from '@/features/notifications/domain/notificationTypes';

/**
 * The one action a row offers inline: the server's primary action. Only ids
 * this build knows survive parsing, so anything else never reaches here and the
 * row simply keeps its tap.
 */
export function primaryNotificationAction(
  notification: Pick<MobileNotification, 'actions'>,
): NotificationAction | null {
  return notification.actions?.find((action) => action.primary) ?? null;
}
