import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { parsePushPayload, updatesFilterForCategory } from '@/features/push/domain/pushPayload';
import { routePushTap, type PushTapDeps } from '@/features/push/services/pushTapRouter';

const ID = '3f2b8c1e-7a4d-4c55-9a10-0b1e2d3c4f5a';
const NOTIFICATION = {
  advisory: null,
  assignmentUuid: 'assignment-1',
  caseUuid: 'case-1',
  content: null,
  id: ID,
  isRead: false,
} as unknown as MobileNotification;

function makeDeps(overrides: Partial<PushTapDeps> = {}): PushTapDeps {
  return {
    findNotification: jest.fn(async () => NOTIFICATION),
    markRead: jest.fn(async () => undefined),
    navigate: jest.fn(),
    notifyNotOnPhone: jest.fn(),
    refresh: jest.fn(async () => true),
    refreshAdvisories: jest.fn(async () => undefined),
    resolveDestination: jest.fn(async () => ({ kind: 'assignment' as const, assignmentId: 'assignment-1' })),
    ...overrides,
  };
}

describe('parsePushPayload', () => {
  it('recognizes the CAW-126 farmer broadcast payload', () => {
    expect(parsePushPayload({ kind: 'single', type: 'farmer_broadcast', event_type: 'farmer_broadcast', notification_id: ID, category: 'advisory', broadcast_uuid: ID, action_id: 'read_advisory' })).toEqual({ kind: 'broadcast', notificationId: ID });
  });
  it('keeps only the notification id of a single push', () => {
    expect(
      parsePushPayload({ kind: 'single', notification_id: ID, case_uuid: 'x', category: 'advisory' }),
    ).toEqual({ kind: 'single', notificationId: ID });
  });
  it('reads a group and a summary with a known category only', () => {
    expect(parsePushPayload({ kind: 'group', count: 2, category: 'action_needed' })).toEqual({ category: 'action_needed', kind: 'group' });
    expect(parsePushPayload({ kind: 'summary', count: 3, category: 'bogus' })).toEqual({ category: null, kind: 'summary' });
  });
  it.each([null, 'x', [], {}, { kind: 'other' }, { kind: 'single' }, { kind: 'single', notification_id: '../etc' }])(
    'rejects %p',
    (data) => expect(parsePushPayload(data)).toBeNull(),
  );
  it('maps categories to Updates filters', () => {
    expect(updatesFilterForCategory('action_needed')).toBe('todo');
    expect(updatesFilterForCategory('advisory')).toBe('advisories');
    expect(updatesFilterForCategory('update')).toBe('all');
    expect(updatesFilterForCategory(null)).toBe('all');
  });
});

describe('routePushTap', () => {
  it('refreshes, marks read and opens the resolved destination for a single push', async () => {
    const deps = makeDeps();
    await expect(routePushTap({ kind: 'single', notificationId: ID }, deps)).resolves.toBe('item');
    expect(deps.refresh).toHaveBeenCalled();
    expect(deps.markRead).toHaveBeenCalledWith(ID);
    expect(deps.navigate).toHaveBeenCalledWith({
      params: { assignmentId: 'assignment-1' },
      pathname: '/field-validation',
    });
  });

  it('opens the detail screen for an item that carries its own content', async () => {
    const deps = makeDeps({
      findNotification: jest.fn(async () => ({ ...NOTIFICATION, content: 'Advice' }) as MobileNotification),
    });
    await routePushTap({ kind: 'single', notificationId: ID }, deps);
    expect(deps.navigate).toHaveBeenCalledWith({ params: { id: ID }, pathname: '/notification-details' });
    expect(deps.resolveDestination).not.toHaveBeenCalled();
  });

  it('opens Updates with the not-on-this-phone message when the item is unknown', async () => {
    const deps = makeDeps({ findNotification: jest.fn(async () => null) });
    await expect(routePushTap({ kind: 'single', notificationId: ID }, deps)).resolves.toBe('updates-not-on-phone');
    expect(deps.navigate).toHaveBeenCalledWith({ pathname: '/notifications' });
    expect(deps.notifyNotOnPhone).toHaveBeenCalled();
    expect(deps.markRead).not.toHaveBeenCalled();
  });

  it('opens Updates when the destination cannot be resolved', async () => {
    const deps = makeDeps({ resolveDestination: jest.fn(async () => ({ kind: 'unavailable' as const })) });
    await expect(routePushTap({ kind: 'single', notificationId: ID }, deps)).resolves.toBe('updates-not-on-phone');
    expect(deps.notifyNotOnPhone).toHaveBeenCalled();
  });

  it('still opens the item when the refresh fails (offline)', async () => {
    const deps = makeDeps({ refresh: jest.fn(async () => { throw new Error('offline'); }) });
    await expect(routePushTap({ kind: 'single', notificationId: ID }, deps)).resolves.toBe('item');
  });

  it('opens Updates filtered to the category for a group push', async () => {
    const deps = makeDeps();
    await routePushTap({ category: 'action_needed', kind: 'group' }, deps);
    expect(deps.navigate).toHaveBeenCalledWith({ params: { filter: 'todo' }, pathname: '/notifications' });
  });

  it('opens plain Updates for a summary without a filterable category', async () => {
    const deps = makeDeps();
    await routePushTap({ category: null, kind: 'summary' }, deps);
    expect(deps.navigate).toHaveBeenCalledWith({ pathname: '/notifications' });
  });
});

describe('routePushTap for a farmer', () => {
  it('refreshes advisories and opens Home for the broadcast even when offline', async () => {
    const deps = makeDeps({ audience: 'farmer', refreshAdvisories: jest.fn(async () => { throw new Error('offline'); }) });
    await routePushTap({ kind: 'broadcast', notificationId: ID }, deps);
    expect(deps.refreshAdvisories).toHaveBeenCalled();
    expect(deps.navigate).toHaveBeenCalledWith({ pathname: '/home' });
    expect(deps.findNotification).not.toHaveBeenCalled();
  });
  it('opens the advice page and never resolves an inspector destination', async () => {
    const deps = makeDeps({ audience: 'farmer' });
    await expect(routePushTap({ kind: 'single', notificationId: ID }, deps)).resolves.toBe('item');
    expect(deps.markRead).toHaveBeenCalledWith(ID);
    expect(deps.resolveDestination).not.toHaveBeenCalled();
    expect(deps.navigate).toHaveBeenCalledWith({ params: { id: ID }, pathname: '/farmer-advice' });
  });

  it('opens the advice page even when the item has advice text', async () => {
    const deps = makeDeps({
      audience: 'farmer',
      findNotification: jest.fn(async () => ({ ...NOTIFICATION, content: 'Advice text' }) as MobileNotification),
    });
    await routePushTap({ kind: 'single', notificationId: ID }, deps);
    expect(deps.navigate).toHaveBeenCalledWith({ params: { id: ID }, pathname: '/farmer-advice' });
  });

  it('falls back to the updates list with the not-on-phone message when the item is missing', async () => {
    const deps = makeDeps({ audience: 'farmer', findNotification: jest.fn(async () => null) });
    await expect(routePushTap({ kind: 'single', notificationId: ID }, deps)).resolves.toBe('updates-not-on-phone');
    expect(deps.navigate).toHaveBeenCalledWith({ pathname: '/notifications' });
    expect(deps.notifyNotOnPhone).toHaveBeenCalled();
  });
});
