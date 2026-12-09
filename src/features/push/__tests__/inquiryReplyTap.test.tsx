import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { routePushTap, type PushTapDeps } from '@/features/push/services/pushTapRouter';

it('opens the inquiry named by the resolved CAW-134 alert, not the push payload', async () => {
  const id = '8400404f-cedd-4e16-9287-9c14c1602490';
  const notification = { id: 'notice', eventType: 'farmer_inquiry_reply', actions: [{ id: 'open_inquiry', primary: true, target: { type: 'inquiry', uuid: id } }] } as MobileNotification;
  const deps: PushTapDeps = {
    audience: 'farmer', findNotification: jest.fn(async () => notification), markRead: jest.fn(async () => {}),
    navigate: jest.fn(), notifyNotOnPhone: jest.fn(), refresh: jest.fn(async () => {}),
    refreshAdvisories: jest.fn(async () => {}), resolveDestination: jest.fn(async () => ({ kind: 'unavailable' as const })),
  };
  await routePushTap({ kind: 'single', notificationId: 'notice' }, deps);
  expect(deps.navigate).toHaveBeenCalledWith({ pathname: '/farmer-requests', params: { id } });
});
