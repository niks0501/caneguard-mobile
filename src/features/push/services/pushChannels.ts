import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { PUSH_COPY, type PushCategoryId } from '@/constants/copy';
import type { FarmerLanguage } from '@/providers/LanguagePreferenceProvider';

/** Importance per Android channel; the channel ids match the server's `channelId`. */
export const PUSH_CHANNEL_IMPORTANCE: Record<PushCategoryId, AndroidImportance> = {
  action_needed: AndroidImportance.HIGH,
  advisory: AndroidImportance.DEFAULT,
  update: AndroidImportance.LOW,
  reminder: AndroidImportance.DEFAULT,
};

/** Creates (or renames) the four Android channels. A no-op on iOS. */
export async function setupPushChannels(language: FarmerLanguage): Promise<void> {
  if (Platform.OS !== 'android') return;
  const copy = PUSH_COPY[language].channels;
  await Promise.all(
    (Object.keys(PUSH_CHANNEL_IMPORTANCE) as PushCategoryId[]).map((id) =>
      Notifications.setNotificationChannelAsync(id, {
        description: copy[id].description,
        importance: PUSH_CHANNEL_IMPORTANCE[id],
        name: copy[id].name,
      }),
    ),
  );
}

/**
 * While the app is open a push still shows its banner. The caller refreshes
 * the inbox from the received listener; the push itself is only a nudge.
 */
export function installForegroundHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}
