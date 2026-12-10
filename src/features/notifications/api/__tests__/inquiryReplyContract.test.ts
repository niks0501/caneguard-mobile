import { parseNotificationServerFields } from '@/features/notifications/api/parseNotificationServerFields';
import { toFarmerNotifications } from '@/features/notifications/domain/farmerNotifications';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

it('keeps the CAW-134 inquiry action in the farmer inbox', () => {
  const fields = parseNotificationServerFields({ actions: [{ id: 'open_inquiry', primary: true, target: { type: 'inquiry', uuid: '8400404f-cedd-4e16-9287-9c14c1602490' } }] });
  const item = { eventType: 'farmer_inquiry_reply', assignmentUuid: null, ...fields } as MobileNotification;
  expect(toFarmerNotifications([item])[0]?.actions).toEqual([{ id: 'open_inquiry', primary: true, target: { type: 'inquiry', uuid: '8400404f-cedd-4e16-9287-9c14c1602490' } }]);
});
