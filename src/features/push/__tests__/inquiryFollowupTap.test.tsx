import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { routePushTap, type PushTapDeps } from '@/features/push/services/pushTapRouter';

// CAW-138: a follow-up alert opens the existing owner-scoped request.
it('opens the inquiry identified by the resolved follow-up alert', async () => {
  const uuid = '41576d8a-3d6a-49f5-8d04-0b2971757ea6';
  const notification = { id: 'notice', eventType: 'farmer_inquiry_followup', actions: [{ id: 'open_inquiry', primary: true, target: { type: 'inquiry', uuid } }] } as MobileNotification;
  const deps: PushTapDeps = {
    audience: 'farmer', findNotification: jest.fn(async () => notification), markRead: jest.fn(async () => {}),
    navigate: jest.fn(), notifyNotOnPhone: jest.fn(), refresh: jest.fn(async () => {}),
    refreshAdvisories: jest.fn(async () => {}), resolveDestination: jest.fn(async () => ({ kind: 'unavailable' as const })),
  };
  await routePushTap({ kind: 'single', notificationId: 'notice' }, deps);
  expect(deps.navigate).toHaveBeenCalledWith({ pathname: '/farmer-requests', params: { id: uuid } });
});
