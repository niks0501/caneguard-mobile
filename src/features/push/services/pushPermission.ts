import * as Notifications from 'expo-notifications';
import { IosAuthorizationStatus } from 'expo-notifications';

/**
 * What the phone allows, in the app's own words:
 * - `granted`: full permission (push works).
 * - `provisional`: iOS delivers quietly to the Notification Center. Push works,
 *   so the app does not prompt again; the person can promote it in iOS settings.
 * - `denied`: the person said no (or turned it off in the OS settings).
 * - `undetermined`: the OS has not been asked yet.
 */
export type PushPermission = 'granted' | 'provisional' | 'denied' | 'undetermined';

export interface PermissionReading {
  /** False once the OS will not show the prompt again; only the OS settings can change it. */
  canAskAgain: boolean;
  status: PushPermission;
}

function toReading(response: Notifications.NotificationPermissionsStatus): PermissionReading {
  const iosStatus = response.ios?.status;
  if (iosStatus === IosAuthorizationStatus.PROVISIONAL) {
    return { canAskAgain: response.canAskAgain, status: 'provisional' };
  }
  if (response.granted) return { canAskAgain: response.canAskAgain, status: 'granted' };
  if (response.status === 'undetermined') return { canAskAgain: true, status: 'undetermined' };
  return { canAskAgain: response.canAskAgain, status: 'denied' };
}

export async function readPushPermission(): Promise<PermissionReading> {
  try {
    return toReading(await Notifications.getPermissionsAsync());
  } catch {
    return { canAskAgain: false, status: 'denied' };
  }
}

/** Asks the OS. Call this only from a tap on the primer's "Turn on". */
export async function requestPushPermission(): Promise<PermissionReading> {
  try {
    return toReading(await Notifications.requestPermissionsAsync());
  } catch {
    return { canAskAgain: false, status: 'denied' };
  }
}

export function permissionAllowsPush(status: PushPermission): boolean {
  return status === 'granted' || status === 'provisional';
}
