import type { Feather } from '@expo/vector-icons';
import type { ComponentProps } from 'react';

import type {
  MobileNotification as MobileNotificationLike,
  NotificationCategory,
  NotificationPriority,
} from '@/features/notifications/domain/notificationTypes';

export type { NotificationCategory, NotificationPriority };
export type NotificationIconName = ComponentProps<typeof Feather>['name'];

export interface NotificationPresentation {
  category: NotificationCategory;
  priority: NotificationPriority;
  icon: NotificationIconName;
}

/** Server-sent values (Phase 2) that win over the client-derived ones. */
export interface NotificationPresentationOverrides {
  category?: NotificationCategory | null;
  priority?: NotificationPriority | null;
}

const BY_EVENT_TYPE: Record<string, NotificationPresentation> = {
  follow_up_due: { category: 'action_needed', priority: 'urgent', icon: 'clock' },
  follow_up_reminder: { category: 'reminder', priority: 'normal', icon: 'bell' },
  field_validation_assigned: { category: 'action_needed', priority: 'high', icon: 'map-pin' },
  details_requested: { category: 'action_needed', priority: 'high', icon: 'message-square' },
  new_case_submitted: { category: 'action_needed', priority: 'high', icon: 'inbox' },
  field_validation_completed: { category: 'action_needed', priority: 'high', icon: 'check-circle' },
  details_received: { category: 'action_needed', priority: 'normal', icon: 'message-circle' },
  advisory_available: { category: 'advisory', priority: 'normal', icon: 'feather' },
  office_review_completed: { category: 'update', priority: 'normal', icon: 'clipboard' },
  field_validation_assignment_changed: { category: 'update', priority: 'normal', icon: 'calendar' },
  field_validation_assignment_reassigned: { category: 'update', priority: 'low', icon: 'user-minus' },
  details_request_withdrawn: { category: 'update', priority: 'low', icon: 'rotate-ccw' },
  weekly_report_reminder: { category: 'reminder', priority: 'normal', icon: 'calendar' },
};

const FALLBACK: NotificationPresentation = { category: 'update', priority: 'normal', icon: 'bell' };

/**
 * Category, priority and icon for an event type. Unknown event types fall back
 * to a normal update with a bell. Optional overrides let the server's own
 * category and priority take precedence once the API sends them.
 */
export function getNotificationPresentation(
  eventType: string,
  overrides?: NotificationPresentationOverrides,
): NotificationPresentation {
  const derived = Object.hasOwn(BY_EVENT_TYPE, eventType) ? BY_EVENT_TYPE[eventType] : FALLBACK;
  return {
    category: overrides?.category ?? derived.category,
    priority: overrides?.priority ?? derived.priority,
    icon: derived.icon,
  };
}

/** Presentation for a notification, with the server's own category and priority winning when sent. */
export function presentationOf(
  notification: Pick<MobileNotificationLike, 'eventType' | 'category' | 'priority'>,
): NotificationPresentation {
  return getNotificationPresentation(notification.eventType, {
    category: notification.category,
    priority: notification.priority,
  });
}
