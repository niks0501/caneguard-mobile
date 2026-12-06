import { captureGpsLocation, type ForegroundLocationClient } from '@/features/reports/services/captureGpsLocation';

it('accepts the approved 10 m report rule immediately while preserving low-accuracy provenance', async () => {
  const remove = jest.fn();
  const client: ForegroundLocationClient = {
    requestForegroundPermission: async () => ({ status: 'granted', canAskAgain: true }),
    hasServicesEnabled: async () => true,
    getCurrentPosition: jest.fn(),
    watchPosition: async (onFix) => {
      onFix({ latitude: 14.0667, longitude: 120.6319, accuracy: 8, timestamp: Date.parse('2026-08-10T01:00:00Z') });
      return { remove };
    },
  };
  const result = await captureGpsLocation(client, () => new Date('2026-08-10T01:00:00Z'), { acceptAccuracyMeters: 10 });
  expect(result).toEqual({ latitude: 14.0667, longitude: 120.6319, accuracy: 8, capturedAt: '2026-08-10T01:00:00.000Z', outcome: 'low_accuracy' });
  expect(remove).toHaveBeenCalledTimes(1);
});
