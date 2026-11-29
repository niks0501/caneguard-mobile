import AsyncStorage from '@react-native-async-storage/async-storage';

import { PUSH_CATEGORY_IDS, type NotificationPreferences } from '@/features/push/api/mobilePushApi';
import type { StoredRegistration } from '@/features/push/domain/registrationPolicy';

/**
 * Small per-phone push bookkeeping. Nothing here is a secret: the push token
 * itself is never written, only a one-way fingerprint of it.
 */
const REGISTRATION_KEY = 'caneguard.push.registration.v1';
const PRIMER_SNOOZE_KEY = 'caneguard.push.primerSnoozedUntil.v1';
const PREFERENCES_KEY = 'caneguard.push.preferences.v1';

export async function readStoredRegistration(): Promise<StoredRegistration | null> {
  try {
    const raw = await AsyncStorage.getItem(REGISTRATION_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StoredRegistration> | null;
    if (
      value &&
      typeof value.fingerprint === 'string' &&
      typeof value.ownerUuid === 'string' &&
      typeof value.registeredAt === 'string' &&
      (value.appVersion === null || typeof value.appVersion === 'string')
    ) {
      return {
        appVersion: value.appVersion ?? null,
        fingerprint: value.fingerprint,
        ownerUuid: value.ownerUuid,
        registeredAt: value.registeredAt,
      };
    }
  } catch {
    // Unreadable storage means "not registered yet": the phone registers again.
  }
  return null;
}

export async function writeStoredRegistration(registration: StoredRegistration): Promise<void> {
  try {
    await AsyncStorage.setItem(REGISTRATION_KEY, JSON.stringify(registration));
  } catch {
    // Losing the record only costs one extra idempotent registration.
  }
}

export async function clearStoredRegistration(): Promise<void> {
  try {
    await AsyncStorage.removeItem(REGISTRATION_KEY);
  } catch {
    // Best effort.
  }
}

/** The primer card stays hidden until this instant (epoch ms); null when it was never snoozed. */
export async function readPrimerSnoozedUntil(): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(PRIMER_SNOOZE_KEY);
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

export async function writePrimerSnoozedUntil(until: number): Promise<void> {
  try {
    await AsyncStorage.setItem(PRIMER_SNOOZE_KEY, String(until));
  } catch {
    // The card may reappear sooner than a week; harmless.
  }
}

const preferencesKey = (owner: string) => `${PREFERENCES_KEY}.${owner}`;

/** The last preferences the server confirmed for this account, shown read-only when offline. */
export async function readCachedPreferences(ownerUuid: string): Promise<NotificationPreferences | null> {
  try {
    const raw = await AsyncStorage.getItem(preferencesKey(ownerUuid));
    if (!raw) return null;
    const value = JSON.parse(raw) as NotificationPreferences | null;
    if (!value || typeof value !== 'object' || !value.quietHours || !value.categories) return null;
    for (const id of PUSH_CATEGORY_IDS) {
      if (typeof value.categories[id]?.push !== 'boolean') return null;
    }
    return value;
  } catch {
    return null;
  }
}

export async function writeCachedPreferences(
  ownerUuid: string,
  preferences: NotificationPreferences,
): Promise<void> {
  try {
    await AsyncStorage.setItem(preferencesKey(ownerUuid), JSON.stringify(preferences));
  } catch {
    // The cache only serves offline reads.
  }
}
