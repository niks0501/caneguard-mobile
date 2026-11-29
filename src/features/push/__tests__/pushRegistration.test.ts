import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';

import { ApiHttpError, apiRequest } from '@/features/shared/api/apiClient';
import { REGISTRATION_REFRESH_MS, shouldRegister, registrationRetryDelayMs } from '@/features/push/domain/registrationPolicy';
import {
  resetPushRegistrationMemory,
  syncPushRegistration,
  unregisterPushForLogout,
} from '@/features/push/services/pushRegistration';
import { readStoredRegistration } from '@/features/push/data/pushStorage';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
    removeItem: jest.fn(async (key: string) => void mockStore.delete(key)),
    setItem: jest.fn(async (key: string, value: string) => void mockStore.set(key, value)),
  },
}));
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { eas: { projectId: 'project-1' } }, version: '2.5.0' } },
}));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: jest.fn(async (_algorithm: string, value: string) => `sha:${value.length}:${value.charCodeAt(value.length - 2)}`),
}));
jest.mock('@/features/auth/services/deviceIdentity', () => ({
  getOrCreateMobileDeviceId: jest.fn(async () => 'a1b2c3d4-0000-4000-8000-000000000001'),
}));
jest.mock('@/features/shared/api/apiClient', () => ({
  ...jest.requireActual('@/features/shared/api/apiClient'),
  apiRequest: jest.fn(),
}));

const mockApi = apiRequest as jest.Mock;
const mockPermissions = Notifications.getPermissionsAsync as jest.Mock;
const mockToken = Notifications.getExpoPushTokenAsync as jest.Mock;
const SESSION = { ownerUuid: 'owner-1', token: 'bearer-secret' };
const PUSH_TOKEN = 'ExponentPushToken[test-token]';

beforeEach(() => {
  mockStore.clear();
  resetPushRegistrationMemory();
  mockApi.mockReset().mockResolvedValue({ data: {} });
  mockPermissions.mockResolvedValue({ canAskAgain: true, granted: true, status: 'granted' });
  mockToken.mockResolvedValue({ data: PUSH_TOKEN, type: 'expo' });
  (Device as { isDevice: boolean }).isDevice = true;
});

describe('registration policy', () => {
  const stored = { appVersion: '2.5.0', fingerprint: 'f', ownerUuid: 'o', registeredAt: new Date(0).toISOString() };
  const base = { appVersion: '2.5.0', fingerprint: 'f', now: 1000, ownerUuid: 'o', stored };

  it('registers when nothing is stored', () => {
    expect(shouldRegister({ ...base, stored: null })).toBe(true);
  });
  it('skips a current registration', () => {
    expect(shouldRegister(base)).toBe(false);
  });
  it.each([
    ['token changed', { fingerprint: 'g' }],
    ['version changed', { appVersion: '2.6.0' }],
    ['another account', { ownerUuid: 'p' }],
    ['older than a week', { now: REGISTRATION_REFRESH_MS + 1 }],
  ])('registers when the %s', (_name, change) => {
    expect(shouldRegister({ ...base, ...change })).toBe(true);
  });
  it('backs off from 30 seconds up to 10 minutes', () => {
    expect(registrationRetryDelayMs(0)).toBe(30_000);
    expect(registrationRetryDelayMs(1)).toBe(60_000);
    expect(registrationRetryDelayMs(20)).toBe(600_000);
  });
});

describe('syncPushRegistration', () => {
  it('skips quietly on a simulator', async () => {
    (Device as { isDevice: boolean }).isDevice = false;
    await expect(syncPushRegistration({ session: SESSION })).resolves.toBe('unsupported');
    expect(mockApi).not.toHaveBeenCalled();
  });

  it('never prompts and never registers without permission', async () => {
    mockPermissions.mockResolvedValue({ canAskAgain: true, granted: false, status: 'undetermined' });
    await expect(syncPushRegistration({ session: SESSION })).resolves.toBe('no-permission');
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mockApi).not.toHaveBeenCalled();
  });

  it('PUTs the token in the body and only the installation id in the URL', async () => {
    await expect(syncPushRegistration({ session: SESSION })).resolves.toBe('registered');
    expect(mockToken).toHaveBeenCalledWith({ projectId: 'project-1' });
    const [path, options] = mockApi.mock.calls[0];
    expect(path).toBe('/api/v1/mobile/devices/a1b2c3d4-0000-4000-8000-000000000001');
    expect(path).not.toContain('ExponentPushToken');
    expect(path).not.toContain(PUSH_TOKEN);
    expect(options.method).toBe('PUT');
    expect(options.token).toBe('bearer-secret');
    expect(JSON.parse(options.body)).toEqual({
      app_version: '2.5.0',
      expo_push_token: PUSH_TOKEN,
      platform: 'ios',
    });
  });

  it('stores a fingerprint, never the push token', async () => {
    await syncPushRegistration({ session: SESSION });
    const raw = JSON.stringify([...mockStore.values()]);
    expect(raw).not.toContain(PUSH_TOKEN);
    expect(await readStoredRegistration()).toMatchObject({ ownerUuid: 'owner-1', fingerprint: expect.stringMatching(/^sha:/) });
  });

  it('skips a current registration but registers when forced, changed or stale', async () => {
    const now = Date.now();
    await syncPushRegistration({ now, session: SESSION });
    mockApi.mockClear();

    await expect(syncPushRegistration({ now: now + 1000, session: SESSION })).resolves.toBe('current');
    expect(mockApi).not.toHaveBeenCalled();

    await expect(syncPushRegistration({ force: true, now: now + 1000, session: SESSION })).resolves.toBe('registered');
    mockToken.mockResolvedValueOnce({ data: 'ExponentPushToken[new]', type: 'expo' });
    await expect(syncPushRegistration({ now: now + 2000, session: SESSION })).resolves.toBe('registered');
    await expect(
      syncPushRegistration({ now: now + 2000 + REGISTRATION_REFRESH_MS, session: SESSION }),
    ).resolves.toBe('registered');
    expect(mockApi).toHaveBeenCalledTimes(3);
  });

  it('treats 403 as unavailable: quiet, and no retry on the next call', async () => {
    mockApi.mockRejectedValueOnce(new ApiHttpError(403, 'Forbidden'));
    await expect(syncPushRegistration({ session: SESSION })).resolves.toBe('unavailable');
    mockApi.mockClear();
    await expect(syncPushRegistration({ force: true, session: SESSION })).resolves.toBe('unavailable');
    expect(mockApi).not.toHaveBeenCalled();
  });

  it('asks for a retry when offline or throttled, and leaves 401 to the auth layer', async () => {
    mockApi.mockRejectedValueOnce(new Error('Network request failed'));
    await expect(syncPushRegistration({ session: SESSION })).resolves.toBe('retry');
    mockApi.mockRejectedValueOnce(new ApiHttpError(429, 'Too many'));
    await expect(syncPushRegistration({ session: SESSION })).resolves.toBe('retry');
    mockApi.mockRejectedValueOnce(new ApiHttpError(401, 'No'));
    await expect(syncPushRegistration({ session: SESSION })).resolves.toBe('auth');
    expect(await readStoredRegistration()).toBeNull();
  });

  it('retries later when Expo cannot hand out a token', async () => {
    mockToken.mockRejectedValueOnce(new Error('offline'));
    await expect(syncPushRegistration({ session: SESSION })).resolves.toBe('retry');
  });
});

describe('unregisterPushForLogout', () => {
  it('DELETEs the installation with the still-valid token and forgets the registration', async () => {
    await syncPushRegistration({ session: SESSION });
    mockApi.mockClear();
    await unregisterPushForLogout('bearer-secret');
    const [path, options] = mockApi.mock.calls[0];
    expect(path).toBe('/api/v1/mobile/devices/a1b2c3d4-0000-4000-8000-000000000001');
    expect(options).toMatchObject({ method: 'DELETE', token: 'bearer-secret' });
    expect(options.body).toBeUndefined();
    expect(await readStoredRegistration()).toBeNull();
  });

  it('never throws or blocks logout when the request fails', async () => {
    mockApi.mockRejectedValueOnce(new Error('offline'));
    await expect(unregisterPushForLogout('bearer-secret')).resolves.toBeUndefined();
  });
});
