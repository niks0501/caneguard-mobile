import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import NotificationSettingsScreen from '@/app/notification-settings';
import {
  fetchNotificationPreferences,
  patchNotificationPreferences,
  PushApiError,
  serializePatch,
  type NotificationPreferences,
} from '@/features/push/api/mobilePushApi';
import { shiftQuietTime } from '@/features/push/domain/quietTime';

const mockShowToast = jest.fn();
let mockPermission: { canAskAgain: boolean; status: string } | null;
let mockOnline: boolean | null;

let mockUserRole: string | undefined;
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: () => ({
    session: { token: 't', user: { uuid: 'owner-1' } },
    user: mockUserRole ? { role: mockUserRole } : undefined,
  }),
}));
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: mockShowToast }) }));
jest.mock('@/features/net/reconnectCoordinator', () => ({
  net: { get isOnline() { return mockOnline; } },
}));
jest.mock('@/features/push/providers/PushProvider', () => ({
  usePush: () => ({ permission: mockPermission, refreshPermission: jest.fn(async () => mockPermission) }),
}));
jest.mock('@/features/push/api/mobilePushApi', () => ({
  ...jest.requireActual('@/features/push/api/mobilePushApi'),
  fetchNotificationPreferences: jest.fn(),
  patchNotificationPreferences: jest.fn(),
}));
const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
    removeItem: jest.fn(async (key: string) => void mockStore.delete(key)),
    setItem: jest.fn(async (key: string, value: string) => void mockStore.set(key, value)),
  },
}));

const mockFetch = fetchNotificationPreferences as jest.Mock;
const mockPatch = patchNotificationPreferences as jest.Mock;

const PREFS: NotificationPreferences = {
  categories: {
    action_needed: { inApp: true, push: true },
    advisory: { inApp: true, push: true },
    reminder: { inApp: true, push: false },
    update: { inApp: true, push: false },
  },
  quietHours: { enabled: true, end: '06:00', start: '21:00', timezone: 'Asia/Manila' },
};

async function open() {
  await render(<NotificationSettingsScreen />);
  await act(async () => {});
}

const pushSwitch = (id: string) => screen.getByTestId(`notification-settings.push.${id}`);

beforeEach(() => {
  mockUserRole = undefined;
  mockStore.clear();
  mockPermission = { canAskAgain: true, status: 'granted' };
  mockOnline = true;
  mockFetch.mockReset().mockResolvedValue(PREFS);
  mockPatch.mockReset();
});

describe('notification settings screen', () => {
  it('shows in-app always on and push switches from the server', async () => {
    await open();
    expect(pushSwitch('update').props.value).toBe(false);
    expect(pushSwitch('action_needed').props.value).toBe(true);
    const inApp = screen.getByLabelText('Action needed in the app: always on');
    expect(inApp.props.accessibilityState).toMatchObject({ checked: true, disabled: true });
    expect(pushSwitch('update').props.accessibilityRole).toBe('switch');
  });

  it('shows a farmer only advice and replies, in farmer words, with no field-visit wording', async () => {
    mockUserRole = 'farmer';
    await open();
    expect(screen.getByTestId('notification-settings.category.advisory')).toBeTruthy();
    expect(screen.getByTestId('notification-settings.category.update')).toBeTruthy();
    expect(screen.queryByTestId('notification-settings.category.action_needed')).toBeNull();
    expect(screen.queryByTestId('notification-settings.category.reminder')).toBeNull();
    expect(screen.getByText('Advice')).toBeTruthy();
    expect(screen.getByText("The office's replies and changes to your requests")).toBeTruthy();
    expect(screen.queryByText(/field visit|follow-up|assignment/i)).toBeNull();
    // Hidden categories are not touched; the visible switch still saves.
    mockPatch.mockResolvedValue(PREFS);
    await fireEvent(pushSwitch('update'), 'valueChange', true);
    expect(mockPatch).toHaveBeenCalledWith('t', { categories: { update: { push: true } } });
  });

  it('keeps all four categories for an inspector', async () => {
    mockUserRole = 'inspector';
    await open();
    for (const id of ['action_needed', 'advisory', 'update', 'reminder']) {
      expect(screen.getByTestId(`notification-settings.category.${id}`)).toBeTruthy();
    }
  });

  it('applies a change optimistically and keeps the server answer', async () => {
    let resolve!: (value: NotificationPreferences) => void;
    mockPatch.mockReturnValue(new Promise((r) => { resolve = r; }));
    await open();
    await fireEvent(pushSwitch('update'), 'valueChange', true);
    expect(pushSwitch('update').props.value).toBe(true);
    expect(mockPatch).toHaveBeenCalledWith('t', { categories: { update: { push: true } } });
    await act(async () => resolve({ ...PREFS, categories: { ...PREFS.categories, update: { inApp: true, push: true } } }));
    expect(pushSwitch('update').props.value).toBe(true);
  });

  it('rolls back and shows the toast when the save fails', async () => {
    mockPatch.mockRejectedValue(new PushApiError('TRANSIENT', 'down'));
    await open();
    await fireEvent(pushSwitch('update'), 'valueChange', true);
    await act(async () => {});
    expect(pushSwitch('update').props.value).toBe(false);
    expect(mockShowToast).toHaveBeenCalledWith('Could not save that change. It was undone.', 'error');
  });

  it('rolls back with the "not accepted" toast on a 422', async () => {
    mockPatch.mockRejectedValue(new PushApiError('REJECTED', 'bad', 422, 'INVALID_TIME'));
    await open();
    await fireEvent(screen.getByTestId('notification-settings.quiet-start.later'), 'press');
    await act(async () => {});
    expect(mockPatch).toHaveBeenCalledWith('t', { quietHours: { start: '21:30' } });
    expect(mockShowToast).toHaveBeenCalledWith('That choice was not accepted. It was undone.', 'error');
    expect(screen.getByLabelText('Starts: 9:00 PM')).toBeTruthy();
  });

  it('shows the last saved choices read-only with a note when offline', async () => {
    await open(); // fills the cache
    mockFetch.mockRejectedValue(new PushApiError('TRANSIENT', 'offline'));
    mockOnline = false;
    await screen.unmount();
    await open();
    expect(screen.getByTestId('notification-settings.offline')).toBeTruthy();
    expect(pushSwitch('action_needed').props.value).toBe(true);
    expect(pushSwitch('action_needed').props.accessibilityState.disabled).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('says so quietly when the account has no push (403)', async () => {
    mockFetch.mockRejectedValue(new PushApiError('UNAVAILABLE', 'no', 403));
    await open();
    expect(screen.getByTestId('notification-settings.unavailable')).toBeTruthy();
    expect(screen.queryByTestId('notification-settings.push.update')).toBeNull();
  });

  it('disables push switches and offers Open settings when the OS has notifications off', async () => {
    mockPermission = { canAskAgain: false, status: 'denied' };
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await open();
    expect(pushSwitch('action_needed').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('notification-settings.open-settings'));
    expect(openSettings).toHaveBeenCalled();
  });

  it('does not show the OS row when permission is granted', async () => {
    await open();
    expect(screen.queryByTestId('notification-settings.os-off')).toBeNull();
  });
});

describe('preferences helpers', () => {
  it('serializes a partial patch with snake_case keys and no in_app', () => {
    expect(serializePatch({ categories: { update: { push: true } }, quietHours: { enabled: false } })).toEqual({
      categories: { update: { push: true } },
      quiet_hours: { enabled: false },
    });
  });
  it('steps quiet hours by 30 minutes around midnight', () => {
    expect(shiftQuietTime('23:30', 1)).toBe('00:00');
    expect(shiftQuietTime('00:00', -1)).toBe('23:30');
  });
});
