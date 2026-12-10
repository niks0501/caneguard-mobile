import type { FarmerCopyBlock } from '@/constants/copy';

type WhyCopy = FarmerCopyBlock['officeUpdates']['why'];

/** Who is reading: a field reporter (inspector) or a farmer. */
export type NotificationAudience = 'farmer' | 'inspector';

/**
 * One plain line saying why this update reached the reader. It depends on the
 * event type, the case reference code and the reader's role. An event type the
 * app does not know gets a generic line, never an empty one.
 */
export function notificationReason(
  notification: { eventType: string; referenceCode: string | null },
  audience: NotificationAudience,
  copy: WhyCopy,
): string {
  if (notification.eventType === 'farmer_inquiry_followup') return copy.inquiryFollowup[audience];
  const entry = Object.hasOwn(copy.reasons, notification.eventType)
    ? copy.reasons[notification.eventType]
    : null;
  const template = entry?.[audience] ?? copy.fallback[audience];
  const reference = notification.referenceCode?.trim() || copy.thisCase;
  return template.replaceAll('{reference_code}', reference);
}
