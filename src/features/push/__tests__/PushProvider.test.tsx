import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { Platform, Text, Pressable } from 'react-native';

import { PushPrimerCard } from '@/features/push/components/PushPrimerCard';
import { PushProvider, usePush } from '@/features/push/providers/PushProvider';
import { routePushTap } from '@/features/push/services/pushTapRouter';
import { syncPushRegistration } from '@/features/push/services/pushRegistration';

const ID = '3f2b8c1e-7a4d-4c55-9a10-0b1e2d3c4f5a';
let mockAuth: { session: unknown; status: string; user: unknown };
let mockDatabase: object;
const mockRefresh = jest.fn(async () => true);
const mockSyncNow = jest.fn(async () => null);

jest.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => mockAuth }));
jest.mock('@/features/farmer-care/hooks/useFarmerCare', () => ({ useFarmerCare: () => ({ syncNow: mockSyncNow }) }));
jest.mock('@/database/DatabaseProvider', () => ({
  EMPTY_DATABASE: {},
  useCaneGuardDatabase: () => mockDatabase,
}));
jest.mock('@/features/notifications/providers/OfficeUpdatesProvider', () => ({
  useOfficeUpdatesInbox: () => ({ markRead: jest.fn(), refresh: mockRefresh }),
}));
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock('@/features/mobile-data/services/downloadCoordinator', () => ({ downloadVisitsOnce: jest.fn() }));
jest.mock('@/features/net/reconnectCoordinator', () => ({
  net: { subscribe: jest.fn(() => () => undefined) },
}));
jest.mock('@/features/notifications/data/notificationCacheRepository', () => ({
  listCachedMobileNotifications: jest.fn(async () => []),
}));
jest.mock('@/features/push/data/pushStorage', () => ({
  readPrimerSnoozedUntil: jest.fn(async () => null),
  writePrimerSnoozedUntil: jest.fn(async () => undefined),
}));
jest.mock('@/features/push/services/pushTapRouter', () => ({ routePushTap: jest.fn(async () => 'item') }));
jest.mock('@/features/push/services/pushRegistration', () => ({
  syncPushRegistration: jest.fn(async () => 'registered'),
}));
jest.mock('@/features/push/services/pushChannels', () => ({
  installForegroundHandler: jest.fn(),
  setupPushChannels: jest.fn(async () => undefined),
}));

const SESSION = { token: 't', user: { uuid: 'owner-1' } };
const AUTHED = { session: SESSION, status: 'authenticated', user: SESSION.user };
const SIGNED_OUT = { session: null, status: 'unauthenticated', user: null };

function response(identifier: string, data: unknown) {
  return { notification: { request: { content: { data }, identifier } } } as unknown as Notifications.NotificationResponse;
}

async function mount(ui = <Text>child</Text>) {
  const view = await render(<PushProvider>{ui}</PushProvider>);
  await act(async () => {});
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth = AUTHED;
  mockDatabase = {};
  (Notifications.getLastNotificationResponse as jest.Mock).mockReturnValue(null);
  (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ canAskAgain: true, granted: false, status: 'undetermined' });
});

describe('PushProvider taps', () => {
  it('does not read or subscribe to notification taps on signed-out web login', async () => {
    mockAuth = SIGNED_OUT;
    const originalOS = Platform.OS;
    try {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
      await mount();
      expect(screen.getByText('child')).toBeTruthy();
      expect(Notifications.getLastNotificationResponse).not.toHaveBeenCalled();
      expect(Notifications.addNotificationResponseReceivedListener).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
    }
  });

  it('routes the tap that launched the app once auth and the database are ready', async () => {
    (Notifications.getLastNotificationResponse as jest.Mock).mockReturnValue(
      response('n1', { kind: 'single', notification_id: ID }),
    );
    await mount();
    expect(routePushTap).toHaveBeenCalledWith({ kind: 'single', notificationId: ID }, expect.anything());
    expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
  });

  it('queues a tap that arrives before sign-in and runs it after', async () => {
    mockAuth = SIGNED_OUT;
    const view = await mount();
    const listener = (Notifications.addNotificationResponseReceivedListener as jest.Mock).mock.calls[0][0];
    await act(async () => listener(response('n2', { kind: 'group', category: 'advisory' })));
    expect(routePushTap).not.toHaveBeenCalled();

    mockAuth = AUTHED;
    await view.rerender(<PushProvider><Text>child</Text></PushProvider>);
    await act(async () => {});
    expect(routePushTap).toHaveBeenCalledWith({ category: 'advisory', kind: 'group' }, expect.anything());
  });

  it('waits for the database before routing', async () => {
    mockDatabase = jest.requireMock('@/database/DatabaseProvider').EMPTY_DATABASE;
    const view = await mount();
    const listener = (Notifications.addNotificationResponseReceivedListener as jest.Mock).mock.calls[0][0];
    await act(async () => listener(response('n3', { kind: 'summary', category: 'update' })));
    expect(routePushTap).not.toHaveBeenCalled();
    mockDatabase = {};
    await view.rerender(<PushProvider><Text>child</Text></PushProvider>);
    await act(async () => {});
    expect(routePushTap).toHaveBeenCalledTimes(1);
  });

  it('handles a tap once and ignores unrecognised data', async () => {
    await mount();
    const listener = (Notifications.addNotificationResponseReceivedListener as jest.Mock).mock.calls[0][0];
    await act(async () => listener(response('n4', { kind: 'bogus' })));
    await act(async () => listener(response('n5', { kind: 'summary', category: 'update' })));
    await act(async () => listener(response('n5', { kind: 'summary', category: 'update' })));
    expect(routePushTap).toHaveBeenCalledTimes(1);
  });

  it('routes a received CAW-126 broadcast and provides advisory refresh', async () => {
    mockAuth = { ...AUTHED, user: { ...SESSION.user, role: 'farmer' } };
    await mount();
    const listener = (Notifications.addNotificationReceivedListener as jest.Mock).mock.calls[0][0];
    await act(async () => listener(response('broadcast', { kind: 'single', type: 'farmer_broadcast', notification_id: ID }).notification));
    expect(routePushTap).toHaveBeenCalledWith({ kind: 'broadcast', notificationId: ID }, expect.anything());
    const deps = (routePushTap as jest.Mock).mock.calls[0][1];
    await deps.refreshAdvisories();
    expect(mockSyncNow).toHaveBeenCalledWith({ refreshAdvisories: true, forceAdvisories: true });
  });

  it('refreshes the inbox when a push arrives in the foreground', async () => {
    await mount();
    const listener = (Notifications.addNotificationReceivedListener as jest.Mock).mock.calls[0][0];
    await act(async () => listener({}));
    expect(mockRefresh).toHaveBeenCalled();
  });
});

describe('PushProvider registration and primer', () => {
  it('registers after sign-in, forced', async () => {
    await mount();
    expect(syncPushRegistration).toHaveBeenCalledWith({
      force: true,
      session: { ownerUuid: 'owner-1', token: 't' },
    });
  });

  it('does not register while signed out', async () => {
    mockAuth = SIGNED_OUT;
    await mount();
    expect(syncPushRegistration).not.toHaveBeenCalled();
  });

  it('never prompts on cold start; the primer asks first, then the OS on "Turn on"', async () => {
    await mount(<PushPrimerCard />);
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(screen.getByText('Get new field visits and overdue follow-ups even when the app is closed.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('push.primer.turn-on'));
    await act(async () => {});
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('push.primer')).toBeNull();
    expect(syncPushRegistration).toHaveBeenCalledWith(expect.objectContaining({ force: true }));
  });

  it('asks a farmer about advice and replies, never about field visits', async () => {
    mockAuth = { ...AUTHED, user: { ...SESSION.user, role: 'farmer' } };
    await mount(<PushPrimerCard />);
    expect(screen.getByText('Get advice from the office')).toBeTruthy();
    expect(
      screen.getByText("Get the office's advice and replies to your requests, even when the app is closed."),
    ).toBeTruthy();
    expect(screen.queryByText(/field visit|follow-up/i)).toBeNull();
  });

  it('"Not now" hides the card and snoozes it for 7 days without asking the OS', async () => {
    const { writePrimerSnoozedUntil } = jest.requireMock('@/features/push/data/pushStorage');
    await mount(<PushPrimerCard />);
    const before = Date.now();
    await fireEvent.press(screen.getByTestId('push.primer.not-now'));
    await act(async () => {});
    expect(screen.queryByTestId('push.primer')).toBeNull();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    const until = writePrimerSnoozedUntil.mock.calls[0][0] as number;
    expect(until - before).toBeGreaterThanOrEqual(7 * 24 * 60 * 60 * 1000);
  });

  it.each([
    ['granted', { canAskAgain: true, granted: true, status: 'granted' }],
    ['denied', { canAskAgain: false, granted: false, status: 'denied' }],
    ['provisional', { canAskAgain: true, granted: true, status: 'granted', ios: { status: 3 } }],
  ])('hides the primer when permission is %s', async (_name, permission) => {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue(permission);
    await mount(<PushPrimerCard />);
    expect(screen.queryByTestId('push.primer')).toBeNull();
  });

  it('hides the primer while signed out and exposes permission to consumers', async () => {
    mockAuth = SIGNED_OUT;
    function Probe() {
      const { permission, primerVisible } = usePush();
      return (
        <Pressable>
          <Text testID="probe">{`${permission?.status}:${primerVisible}`}</Text>
        </Pressable>
      );
    }
    await mount(<Probe />);
    expect(screen.getByTestId('probe').props.children).toBe('undetermined:false');
  });
});
