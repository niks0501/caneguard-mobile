import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { installForegroundHandler, setupPushChannels } from '@/features/push/services/pushChannels';

const mockChannel = Notifications.setNotificationChannelAsync as jest.Mock;

describe('push channels', () => {
  const original = Platform.OS;
  afterEach(() => {
    Platform.OS = original;
    mockChannel.mockClear();
  });

  it('creates the four Android channels with localized names and importances', async () => {
    Platform.OS = 'android';
    await setupPushChannels('tl');
    const byId = Object.fromEntries(mockChannel.mock.calls.map(([id, config]) => [id, config]));
    expect(Object.keys(byId).sort()).toEqual(['action_needed', 'advisory', 'reminder', 'update']);
    expect(byId.action_needed).toMatchObject({ importance: AndroidImportance.HIGH, name: 'Kailangan ng aksyon' });
    expect(byId.advisory.importance).toBe(AndroidImportance.DEFAULT);
    expect(byId.update.importance).toBe(AndroidImportance.LOW);
    expect(byId.reminder.importance).toBe(AndroidImportance.DEFAULT);
  });

  it('does nothing on iOS', async () => {
    Platform.OS = 'ios';
    await setupPushChannels('en');
    expect(mockChannel).not.toHaveBeenCalled();
  });

  it('shows the banner while the app is open', async () => {
    installForegroundHandler();
    const handler = (Notifications.setNotificationHandler as jest.Mock).mock.calls.at(-1)[0];
    await expect(handler.handleNotification()).resolves.toMatchObject({ shouldShowBanner: true, shouldShowList: true });
  });
});
