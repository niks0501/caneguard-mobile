/** A registration older than this is renewed so the server's `last_registered_at` stays fresh. */
export const REGISTRATION_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

export interface StoredRegistration {
  appVersion: string | null;
  /** One-way fingerprint of the push token; the token itself is never stored. */
  fingerprint: string;
  ownerUuid: string;
  registeredAt: string;
}

/** Register only when the phone's registration would otherwise be stale or different. */
export function shouldRegister(options: {
  appVersion: string | null;
  fingerprint: string;
  now: number;
  ownerUuid: string;
  stored: StoredRegistration | null;
}): boolean {
  const { stored } = options;
  if (!stored) return true;
  if (stored.ownerUuid !== options.ownerUuid) return true;
  if (stored.fingerprint !== options.fingerprint) return true;
  if (stored.appVersion !== options.appVersion) return true;
  const registeredAt = Date.parse(stored.registeredAt);
  if (!Number.isFinite(registeredAt)) return true;
  const age = options.now - registeredAt;
  return age < 0 || age >= REGISTRATION_REFRESH_MS;
}

/** Backoff between registration retries: 30s doubling to a 10 minute ceiling. */
export function registrationRetryDelayMs(attempt: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempt), 10 * 60_000);
}
