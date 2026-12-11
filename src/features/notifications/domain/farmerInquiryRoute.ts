import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

export function isFarmerInquiryEvent(eventType: string | undefined): eventType is 'farmer_inquiry_reply' | 'farmer_inquiry_followup' {
  return eventType === 'farmer_inquiry_reply' || eventType === 'farmer_inquiry_followup';
}

/** Only the owner-scoped inbox item, never untrusted push data, chooses the request. */
export function farmerInquiryRoute(notification: Pick<MobileNotification, 'eventType' | 'actions'>) {
  if (!isFarmerInquiryEvent(notification.eventType)) return null;
  const action = notification.actions?.find((item) => item.primary && item.id === 'open_inquiry' && item.target.type === 'inquiry');
  return action?.target.uuid ? { pathname: '/farmer-requests' as const, params: { id: action.target.uuid } } : null;
}
