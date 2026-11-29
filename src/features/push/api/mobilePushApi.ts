import type { PushCategoryId } from '@/constants/copy';
import { ApiHttpError, apiRequest } from '@/features/shared/api/apiClient';

const DEVICES_PATH = '/api/v1/mobile/devices';
const PREFERENCES_PATH = '/api/v1/mobile/me/notification-preferences';

export const PUSH_CATEGORY_IDS: readonly PushCategoryId[] = [
  'action_needed',
  'advisory',
  'update',
  'reminder',
];

export type PushApiErrorCode =
  /** 403: this account has no phone push; stay quiet and do not retry. */
  | 'UNAVAILABLE'
  | 'AUTH_REQUIRED'
  /** 422 with a server code (UNKNOWN_CATEGORY, IN_APP_ALWAYS_ON, INVALID_TIME, VALIDATION_ERROR). */
  | 'REJECTED'
  | 'MALFORMED_RESPONSE'
  /** Offline, timeout, 429 or 5xx: worth trying again later. */
  | 'TRANSIENT';

export class PushApiError extends Error {
  readonly code: PushApiErrorCode;
  readonly serverCode: string | null;
  readonly status: number | null;

  constructor(code: PushApiErrorCode, message: string, status: number | null = null, serverCode: string | null = null) {
    super(message);
    this.name = 'PushApiError';
    this.code = code;
    this.serverCode = serverCode;
    this.status = status;
  }
}

export interface NotificationPreferences {
  categories: Record<PushCategoryId, { inApp: true; push: boolean }>;
  quietHours: { enabled: boolean; start: string; end: string; timezone: string };
}

export interface NotificationPreferencesPatch {
  categories?: Partial<Record<PushCategoryId, { push: boolean }>>;
  quietHours?: Partial<{ enabled: boolean; start: string; end: string }>;
}

export async function registerPushDevice(options: {
  appVersion: string | null;
  expoPushToken: string;
  installationId: string;
  platform: 'ios' | 'android';
  token: string;
}): Promise<void> {
  const body: Record<string, string> = {
    expo_push_token: options.expoPushToken,
    platform: options.platform,
  };
  if (options.appVersion) body.app_version = options.appVersion.slice(0, 32);
  // The installation id is the only identifier in the URL; the push token travels in the body.
  await send(`${DEVICES_PATH}/${encodeURIComponent(options.installationId)}`, options.token, {
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
    method: 'PUT',
  });
}

export async function unregisterPushDevice(options: {
  installationId: string;
  timeoutMs?: number;
  token: string;
}): Promise<void> {
  await send(`${DEVICES_PATH}/${encodeURIComponent(options.installationId)}`, options.token, {
    method: 'DELETE',
    timeoutMs: options.timeoutMs,
  });
}

export async function fetchNotificationPreferences(token: string): Promise<NotificationPreferences> {
  return parsePreferences(await send(PREFERENCES_PATH, token, { method: 'GET' }));
}

export async function patchNotificationPreferences(
  token: string,
  patch: NotificationPreferencesPatch,
): Promise<NotificationPreferences> {
  return parsePreferences(
    await send(PREFERENCES_PATH, token, {
      body: JSON.stringify(serializePatch(patch)),
      headers: { 'Content-Type': 'application/json' },
      method: 'PATCH',
    }),
  );
}

async function send(
  path: string,
  token: string,
  init: RequestInit & { timeoutMs?: number },
): Promise<unknown> {
  try {
    return await apiRequest<unknown>(path, { ...init, timeoutMs: init.timeoutMs ?? 15_000, token });
  } catch (error: unknown) {
    throw mapError(error);
  }
}

function mapError(error: unknown): PushApiError {
  if (error instanceof PushApiError) return error;
  if (error instanceof ApiHttpError) {
    if (error.status === 401) return new PushApiError('AUTH_REQUIRED', 'The session expired.', 401);
    if (error.status === 403) return new PushApiError('UNAVAILABLE', 'Push is unavailable for this account.', 403);
    if (error.status === 422) {
      const body = error.body as { code?: unknown } | null;
      const serverCode = body && typeof body.code === 'string' ? body.code : 'VALIDATION_ERROR';
      return new PushApiError('REJECTED', 'The server did not accept the change.', 422, serverCode);
    }
    return new PushApiError('TRANSIENT', `The server answered HTTP ${error.status}.`, error.status);
  }
  return new PushApiError('TRANSIENT', 'The server could not be reached.');
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function parsePreferences(body: unknown): NotificationPreferences {
  const data = isRecord(body) && isRecord(body.data) ? body.data : null;
  const categories = data && isRecord(data.categories) ? data.categories : null;
  const quiet = data && isRecord(data.quiet_hours) ? data.quiet_hours : null;
  if (!categories || !quiet) throw malformed();

  const parsed = {} as NotificationPreferences['categories'];
  for (const id of PUSH_CATEGORY_IDS) {
    const entry = categories[id];
    if (!isRecord(entry) || typeof entry.push !== 'boolean') throw malformed();
    parsed[id] = { inApp: true, push: entry.push };
  }
  if (
    typeof quiet.enabled !== 'boolean' ||
    typeof quiet.start !== 'string' ||
    !TIME_PATTERN.test(quiet.start) ||
    typeof quiet.end !== 'string' ||
    !TIME_PATTERN.test(quiet.end) ||
    typeof quiet.timezone !== 'string'
  ) {
    throw malformed();
  }
  return {
    categories: parsed,
    quietHours: { enabled: quiet.enabled, end: quiet.end, start: quiet.start, timezone: quiet.timezone },
  };
}

/** The wire shape of a patch: snake_case keys, never `in_app`. */
export function serializePatch(patch: NotificationPreferencesPatch): Record<string, unknown> {
  const wire: Record<string, unknown> = {};
  if (patch.categories) wire.categories = patch.categories;
  if (patch.quietHours) wire.quiet_hours = patch.quietHours;
  return wire;
}

function malformed(): PushApiError {
  return new PushApiError('MALFORMED_RESPONSE', 'The preferences answer was not understood.');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
