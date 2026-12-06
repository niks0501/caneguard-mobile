import { AppState } from 'react-native';

import { warmLocation, warmForegroundLocationClient } from '@/features/reports/services/warmLocation';
import { expoForegroundLocationClient } from '@/features/reports/services/expoForegroundLocationClient';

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

describe('approved location-screen shared GPS session', () => {
  it('shares a watch, rejects a stale reading, and stops when the final screen leaves', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-10T01:00:10Z'));
    let publish!: Parameters<NonNullable<typeof expoForegroundLocationClient.watchPosition>>[0];
    const remove = jest.fn();
    jest.mocked(expoForegroundLocationClient.watchPosition!).mockImplementation(async (callback) => {
      publish = callback;
      return { remove };
    });
    const first = warmLocation.acquire();
    const second = warmLocation.acquire();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(expoForegroundLocationClient.watchPosition).toHaveBeenCalledTimes(1);
    publish({ latitude: 14.0667, longitude: 120.6319, accuracy: 8, timestamp: Date.now() - 6_000 });
    expect(warmLocation.getFresh()).toBeNull();
    publish({ latitude: 14.0667, longitude: 120.6319, accuracy: 8, timestamp: Date.now() });
    const fixes: number[] = [];
    const subscription = await warmForegroundLocationClient.watchPosition!((reading) => fixes.push(reading.accuracy!), () => undefined);
    expect(fixes).toEqual([8]);
    subscription.remove();
    const onAppState = jest.mocked(AppState.addEventListener).mock.calls[0][1];
    onAppState('background');
    expect(remove).toHaveBeenCalledTimes(1);
    expect(warmLocation.getFresh()).toBeNull();
    onAppState('active');
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(expoForegroundLocationClient.watchPosition).toHaveBeenCalledTimes(2);
    first();
    expect(remove).toHaveBeenCalledTimes(1);
    second();
    expect(remove).toHaveBeenCalledTimes(2);
    jest.restoreAllMocks();
    jest.useRealTimers();
  });
});
