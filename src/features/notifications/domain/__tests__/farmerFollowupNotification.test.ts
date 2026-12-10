import { FARMER_COPY } from '@/constants/copy';
import { farmerInquiryRoute } from '@/features/notifications/domain/farmerInquiryRoute';
import { notificationReason } from '@/features/notifications/domain/notificationReason';
import { toFarmerNotifications } from '@/features/notifications/domain/farmerNotifications';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

// CAW-138: an owner-scoped follow-up alert opens the existing request, not a new one.
it('keeps a follow-up in Office Updates and opens only its validated inquiry action', () => {
  const notice = {
    eventType: 'farmer_inquiry_followup', assignmentUuid: null,
    actions: [{ id: 'open_inquiry', primary: true, target: { type: 'inquiry', uuid: '41576d8a-3d6a-49f5-8d04-0b2971757ea6' } }],
  } as MobileNotification;
  expect(toFarmerNotifications([notice])).toHaveLength(1);
  expect(farmerInquiryRoute(notice)).toEqual({ pathname: '/farmer-requests', params: { id: '41576d8a-3d6a-49f5-8d04-0b2971757ea6' } });
  expect(farmerInquiryRoute({ ...notice, actions: [] })).toBeNull();
  expect(notificationReason({ eventType: notice.eventType, referenceCode: null }, 'farmer', FARMER_COPY.en.officeUpdates.why))
    .toBe('The office asked for more information about your request.');
});
