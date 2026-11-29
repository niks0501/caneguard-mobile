import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { getOrCreateMobileDeviceId } from '@/features/auth/services/deviceIdentity';
import {
  PushApiError,
  registerPushDevice,
  unregisterPushDevice,
} from '@/features/push/api/mobilePushApi';
import {
  clearStoredRegistration,
  readStoredRegistration,
  writeStoredRegistration,
} from '@/features/push/data/pushStorage';
import { shouldRegister } from '@/features/push/domain/registrationPolicy';
import { permissionAllowsPush, readPushPermission } from '@/features/push/services/pushPermission';

export type PushRegistrationOutcome =
  /** The server now holds this phone's token. */
  | 'registered'
  /** Nothing to do: the stored registration is current. */
  | 'current'
  /** A simulator, an unsupported platform or a build without an EAS project id. */
  | 'unsupported'
  /** The OS has not allowed notifications; registration never prompts. */
  | 'no-permission'
  /** The server refused push for this account (403) or the token (422). Do not retry. */
  | 'unavailable'
  /** The session is not valid right now (401); the auth layer owns recovery. */
  | 'auth'
  /** Offline, throttled or a server hiccup; try again later with backoff. */
  | 'retry';

export interface RegistrationSession {
  ownerUuid: string;
  token: string;
}

const LOGOUT_UNREGISTER_TIMEOUT_MS = 3_000;

/** Accounts the server refused push for, kept for this app run so there is no retry loop. */
const unavailableOwners = new Set<string>();
let inFlight: Promise<PushRegistrationOutcome> | null = null;

export function resetPushRegistrationMemory(): void {
  unavailableOwners.clear();
  inFlight = null;
}

function readProjectId(): string | null {
  const fromConfig = Constants.expoConfig?.extra?.eas?.projectId;
  const fromEas = (Constants as { easConfig?: { projectId?: string } }).easConfig?.projectId;
  const value = fromConfig ?? fromEas;
  return typeof value === 'string' && value ? value : null;
}

function currentPlatform(): 'ios' | 'android' | null {
  return Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : null;
}

/** A SHA-256 of the token: enough to notice a change, useless as a credential. */
async function fingerprintOf(token: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, token);
}

/**
 * Registers this phone's Expo push token with the office when that is needed.
 *
 * It runs on sign-in (`force`), on app start and foreground, and when the OS
 * hands out a new token. Without `force` it skips the request unless the token
 * or app version changed, another account signed in, or the stored registration
 * is about a week old. It never prompts for permission, never logs the token
 * and sends it only in the request body.
 */
export function syncPushRegistration(options: {
  force?: boolean;
  now?: number;
  session: RegistrationSession;
}): Promise<PushRegistrationOutcome> {
  if (inFlight) return inFlight;
  const run = performRegistration(options).finally(() => {
    if (inFlight === run) inFlight = null;
  });
  inFlight = run;
  return run;
}

async function performRegistration(options: {
  force?: boolean;
  now?: number;
  session: RegistrationSession;
}): Promise<PushRegistrationOutcome> {
  const { session } = options;
  const platform = currentPlatform();
  if (!Device.isDevice || !platform) return 'unsupported';
  if (unavailableOwners.has(session.ownerUuid)) return 'unavailable';

  const permission = await readPushPermission();
  if (!permissionAllowsPush(permission.status)) return 'no-permission';

  const projectId = readProjectId();
  if (!projectId) return 'unsupported';

  let expoPushToken: string;
  try {
    expoPushToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch {
    // No network to Expo, or the OS has no token yet.
    return 'retry';
  }
  if (!expoPushToken) return 'retry';

  const appVersion = Constants.expoConfig?.version ?? null;
  const fingerprint = await fingerprintOf(expoPushToken);
  const now = options.now ?? Date.now();
  const stored = await readStoredRegistration();
  if (
    !options.force &&
    !shouldRegister({ appVersion, fingerprint, now, ownerUuid: session.ownerUuid, stored })
  ) {
    return 'current';
  }

  try {
    const installationId = await getOrCreateMobileDeviceId();
    await registerPushDevice({
      appVersion,
      expoPushToken,
      installationId,
      platform,
      token: session.token,
    });
  } catch (error: unknown) {
    if (error instanceof PushApiError) {
      if (error.code === 'UNAVAILABLE') {
        unavailableOwners.add(session.ownerUuid);
        return 'unavailable';
      }
      if (error.code === 'AUTH_REQUIRED') return 'auth';
      if (error.code === 'REJECTED') return 'unavailable';
    }
    return 'retry';
  }

  await writeStoredRegistration({
    appVersion,
    fingerprint,
    ownerUuid: session.ownerUuid,
    registeredAt: new Date(now).toISOString(),
  });
  return 'registered';
}

/**
 * Best-effort removal of this phone's registration. Logout calls it before the
 * bearer token is discarded and never waits on it for long or fails because of
 * it: the server also drops a phone when its session is signed out.
 */
export async function unregisterPushForLogout(token: string): Promise<void> {
  try {
    const installationId = await getOrCreateMobileDeviceId();
    await unregisterPushDevice({
      installationId,
      timeoutMs: LOGOUT_UNREGISTER_TIMEOUT_MS,
      token,
    });
  } catch {
    // Signing out never depends on this.
  } finally {
    await clearStoredRegistration();
    resetPushRegistrationMemory();
  }
}
