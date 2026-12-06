import { AppState } from 'react-native';
import { expoForegroundLocationClient, getForegroundPermission, getLocationServicesEnabled } from '@/features/reports/services/expoForegroundLocationClient';
import { warmForegroundLocationClient, warmLocation } from '@/features/reports/services/warmLocation';

jest.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: jest.fn(() => ({ remove: jest.fn() })) },
}));
jest.mock('@/features/reports/services/expoForegroundLocationClient', () => ({
  expoForegroundLocationClient: {
    requestForegroundPermission: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
    hasServicesEnabled: jest.fn(async () => true),
    getCurrentPosition: jest.fn(),
    watchPosition: jest.fn(),
  },
  getForegroundPermission: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
  getLocationServicesEnabled: jest.fn(async () => true),
}));

afterEach(() => { jest.clearAllMocks(); });

it('does not reopen permission or services dialogs on resume and falls back after a watch fails', async () => {
  const watch = jest.mocked(expoForegroundLocationClient.watchPosition!);
  const remove = jest.fn();
  watch.mockRejectedValueOnce(new Error('provider unavailable')).mockResolvedValue({ remove });
  const release = warmLocation.acquire();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  const stop = await warmForegroundLocationClient.watchPosition!(jest.fn(), jest.fn());
  expect(watch).toHaveBeenCalledTimes(2);
  const onState = jest.mocked(AppState.addEventListener).mock.calls[0][1];
  onState('background');
  expect(remove).toHaveBeenCalledTimes(1);
  stop.remove();
  expect(remove).toHaveBeenCalledTimes(1);
  onState('active');
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  expect(expoForegroundLocationClient.requestForegroundPermission).toHaveBeenCalledTimes(1);
  expect(expoForegroundLocationClient.hasServicesEnabled).toHaveBeenCalledTimes(1);
  release();
});

it('does not ask again after permission is denied or device location is disabled', async () => {
  jest.mocked(expoForegroundLocationClient.requestForegroundPermission).mockResolvedValueOnce({ status: 'denied', canAskAgain: true });
  jest.mocked(getForegroundPermission).mockResolvedValueOnce({ status: 'denied', canAskAgain: true });
  const releaseDenied = warmLocation.acquire();
  await expect(warmForegroundLocationClient.requestForegroundPermission()).resolves.toMatchObject({ status: 'denied' });
  expect(expoForegroundLocationClient.requestForegroundPermission).toHaveBeenCalledTimes(1);
  releaseDenied();
  jest.mocked(expoForegroundLocationClient.hasServicesEnabled).mockResolvedValueOnce(false);
  jest.mocked(getLocationServicesEnabled).mockResolvedValueOnce(false);
  const releaseDisabled = warmLocation.acquire();
  await warmForegroundLocationClient.requestForegroundPermission();
  await expect(warmForegroundLocationClient.hasServicesEnabled()).resolves.toBe(false);
  expect(expoForegroundLocationClient.hasServicesEnabled).toHaveBeenCalledTimes(1);
  releaseDisabled();
});
