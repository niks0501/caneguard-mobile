export type MobileNotificationAdvisoryStatus = 'validated';

export interface MobileNotificationAdvisory {
  uuid: string;
  /** Absent from the farmer-safe payload, which only carries uuid, title and content. */
  code: string | null;
  title: string;
  content: string;
  /** Absent from the farmer-safe payload; an inspector payload always states `validated`. */
  status: MobileNotificationAdvisoryStatus | null;
  /** Absent from the farmer-safe payload. */
  selectedAt: string | null;
}

export type NotificationCategory = 'action_needed' | 'advisory' | 'update' | 'reminder';
export type NotificationPriority = 'urgent' | 'high' | 'normal' | 'low';

export const NOTIFICATION_ACTION_IDS = [
  'open_assignment',
  'answer_request',
  'review_case',
  'finish_review',
  'read_answer',
  'read_advisory',
  'view_result',
  'open_weekly_report',
  'open_inquiry',
] as const;
export type NotificationActionId = (typeof NOTIFICATION_ACTION_IDS)[number];
export type NotificationActionTargetType = 'assignment' | 'case' | 'report' | 'inquiry';

export interface NotificationAction {
  id: NotificationActionId;
  primary: boolean;
  target: { type: NotificationActionTargetType; uuid: string | null };
}

/** The optional Phase 2 fields; every one is null when the server did not send a valid value. */
export interface NotificationServerFields {
  category: NotificationCategory | null;
  priority: NotificationPriority | null;
  titleKey: string | null;
  params: Record<string, string> | null;
  actions: NotificationAction[] | null;
  groupKey: string | null;
  archivedAt: string | null;
  /** True when the server sent the `archived_at` key (even as null): it can archive and mark unread. */
  hasArchiveField: boolean;
}

/** Optional so a notification built before Phase 2 (older cache rows, fixtures) still type-checks; absent reads as null. */
export interface MobileNotification extends Partial<NotificationServerFields> {
  id: string;
  ownerIdentity: string;
  eventType: string;
  title: string;
  message: string;
  caseUuid: string | null;
  referenceCode: string | null;
  assignmentUuid: string | null;
  content: string | null;
  advisory: MobileNotificationAdvisory | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string | null;
  cachedAt: string;
}

export interface MobileNotificationUpdate extends Partial<NotificationServerFields> {
  id: string;
  eventType: string;
  title: string;
  message: string;
  caseUuid: string | null;
  referenceCode: string | null;
  assignmentUuid: string | null;
  content: string | null;
  advisory: MobileNotificationAdvisory | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string | null;
}
