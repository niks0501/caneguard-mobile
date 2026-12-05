import {
  captureGpsLocation,
  getBoundedLastKnownPosition,
  FOREGROUND_GPS_TIMEOUT_MS,
  GPS_SAMPLE_INTERVAL_MS,
  type ForegroundLocationClient,
} from '@/features/reports/services/captureGpsLocation';

const NOW = new Date('2026-08-10T01:00:00.000Z');

function client(
  overrides: Partial<ForegroundLocationClient> = {},
): ForegroundLocationClient {
  return {
    requestForegroundPermission: jest.fn(async () => ({ canAskAgain: true, status: 'granted' as const })),
    hasServicesEnabled: jest.fn(async () => true),
    getCurrentPosition: jest.fn(async () => ({
      accuracy: 4.4,
      latitude: 14.0667,
      longitude: 120.6319,
      timestamp: Date.parse('2026-08-10T01:00:01.000Z'),
    })),
    ...overrides,
  };
}

describe('captureGpsLocation', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('resolves a one-shot reading at the preferred quality target', async () => {
    const locationClient = client();

    await expect(captureGpsLocation(locationClient, () => NOW)).resolves.toEqual({
      accuracy: 4.4,
      capturedAt: '2026-08-10T01:00:01.000Z',
      latitude: 14.0667,
      longitude: 120.6319,
      outcome: 'resolved',
    });
    expect(locationClient.getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it('returns a poor reading as attempt evidence instead of resolved GPS', async () => {
    jest.useFakeTimers();
    const getCurrentPosition = jest.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return {
        accuracy: 42,
        latitude: 14.0667,
        longitude: 120.6319,
        timestamp: NOW.getTime(),
      };
    });

    const pending = captureGpsLocation(client({ getCurrentPosition }), () => NOW, {
      timeoutMs: 1_000,
    });
    await jest.advanceTimersByTimeAsync(1_000);

    await expect(pending).resolves.toMatchObject({
      accuracy: 42,
      outcome: 'low_accuracy',
    });
  });

  it('keeps the best of several readings and stops early at the preferred accuracy', async () => {
    const accuracies = [20, 9, 4.5, 1];
    const getCurrentPosition = jest.fn(async () => ({
      accuracy: accuracies.shift() as number,
      latitude: 14.0667,
      longitude: 120.6319,
      timestamp: NOW.getTime(),
    }));

    jest.useFakeTimers();
    const pending = captureGpsLocation(client({ getCurrentPosition }), () => NOW);
    // Two paced samples (20 m, 9 m) precede the 4.5 m reading that ends the capture.
    await jest.advanceTimersByTimeAsync(2 * GPS_SAMPLE_INTERVAL_MS);

    await expect(pending).resolves.toMatchObject({ accuracy: 4.5, outcome: 'resolved' });
    expect(getCurrentPosition).toHaveBeenCalledTimes(3);
  });

  it('keeps sampling past five readings to reach the preferred accuracy within the bound', async () => {
    const accuracies = [30, 30, 30, 30, 30, 4];
    const getCurrentPosition = jest.fn(async () => ({
      accuracy: accuracies.shift() as number,
      latitude: 14.0667,
      longitude: 120.6319,
      timestamp: NOW.getTime(),
    }));

    jest.useFakeTimers();
    const pending = captureGpsLocation(client({ getCurrentPosition }), () => NOW);
    // Five paced 30 m samples precede the 4 m reading that ends the capture.
    await jest.advanceTimersByTimeAsync(5 * GPS_SAMPLE_INTERVAL_MS);

    await expect(pending).resolves.toMatchObject({ accuracy: 4, outcome: 'resolved' });
    expect(getCurrentPosition).toHaveBeenCalledTimes(6);
  });

  it('returns the best reading kept when the 15 second bound elapses', async () => {
    jest.useFakeTimers();
    const getCurrentPosition = jest
      .fn()
      .mockResolvedValueOnce({
        accuracy: 14,
        latitude: 14.0667,
        longitude: 120.6319,
        timestamp: NOW.getTime(),
      })
      .mockImplementation(() => new Promise<never>(() => undefined));

    const pending = captureGpsLocation(client({ getCurrentPosition }), () => NOW);
    await jest.advanceTimersByTimeAsync(FOREGROUND_GPS_TIMEOUT_MS);

    await expect(pending).resolves.toMatchObject({ accuracy: 14, outcome: 'low_accuracy' });
  });

  it('stops before accessing location when foreground permission is denied', async () => {
    const locationClient = client({
      requestForegroundPermission: jest.fn(async () => ({
        canAskAgain: false,
        status: 'denied' as const,
      })),
    });

    await expect(captureGpsLocation(locationClient, () => NOW)).resolves.toEqual({
      canAskAgain: false,
      capturedAt: NOW.toISOString(),
      outcome: 'permission_denied',
    });
    expect(locationClient.hasServicesEnabled).not.toHaveBeenCalled();
    expect(locationClient.getCurrentPosition).not.toHaveBeenCalled();
  });

  it('does not count time spent on the permission prompt against the capture bound', async () => {
    jest.useFakeTimers();
    const requestForegroundPermission = jest.fn(
      () =>
        new Promise<{ canAskAgain: boolean; status: 'granted' }>((resolve) =>
          setTimeout(
            () => resolve({ canAskAgain: true, status: 'granted' }),
            FOREGROUND_GPS_TIMEOUT_MS + 5_000,
          ),
        ),
    );

    const pending = captureGpsLocation(client({ requestForegroundPermission }), () => NOW);
    await jest.advanceTimersByTimeAsync(FOREGROUND_GPS_TIMEOUT_MS + 5_000);

    await expect(pending).resolves.toMatchObject({ outcome: 'resolved' });
  });

  it('reports disabled location services as unavailable without starting a reading', async () => {
    const locationClient = client({
      hasServicesEnabled: jest.fn(async () => false),
    });

    await expect(captureGpsLocation(locationClient, () => NOW)).resolves.toEqual({
      capturedAt: NOW.toISOString(),
      outcome: 'unavailable',
      reason: 'location_services_disabled',
    });
    expect(locationClient.getCurrentPosition).not.toHaveBeenCalled();
  });

  it('distinguishes an unreadable position as unavailable without blaming services', async () => {
    jest.useFakeTimers();
    const locationClient = client({
      getCurrentPosition: jest.fn(async () => ({
        accuracy: null,
        latitude: 14.0667,
        longitude: 120.6319,
        timestamp: NOW.getTime(),
      })),
    });

    const pending = captureGpsLocation(locationClient, () => NOW);
    await jest.advanceTimersByTimeAsync(FOREGROUND_GPS_TIMEOUT_MS);

    await expect(pending).resolves.toMatchObject({
      capturedAt: NOW.toISOString(),
      outcome: 'unavailable',
      reason: 'reading_unavailable',
      timedOut: true,
    });
    expect(locationClient.hasServicesEnabled).toHaveBeenCalledTimes(1);
  });

  it('paces repeated readings instead of rereading immediately', async () => {
    jest.useFakeTimers();
    const minimumPacingMs = 100;
    const getCurrentPosition = jest.fn(async () => ({
      accuracy: null as number | null,
      latitude: 14.0667,
      longitude: 120.6319,
      timestamp: NOW.getTime(),
    }));

    const pending = captureGpsLocation(client({ getCurrentPosition }), () => NOW);
    await jest.advanceTimersByTimeAsync(minimumPacingMs);
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(FOREGROUND_GPS_TIMEOUT_MS);
    expect(getCurrentPosition.mock.calls.length).toBeGreaterThan(1);

    await expect(pending).resolves.toMatchObject({ outcome: 'unavailable' });
  });

  it('keeps sampling after an unreadable position to find a usable reading', async () => {
    jest.useFakeTimers();
    const readings: {
      accuracy: number | null;
      latitude: number;
      longitude: number;
      timestamp: number;
    }[] = [
      {
        accuracy: null,
        latitude: 14.0667,
        longitude: 120.6319,
        timestamp: NOW.getTime(),
      },
      {
        accuracy: 4,
        latitude: 14.0667,
        longitude: 120.6319,
        timestamp: NOW.getTime(),
      },
    ];
    const getCurrentPosition = jest.fn(
      async () => readings.shift() as (typeof readings)[number],
    );

    const pending = captureGpsLocation(client({ getCurrentPosition }), () => NOW);
    await jest.advanceTimersByTimeAsync(GPS_SAMPLE_INTERVAL_MS);

    await expect(pending).resolves.toMatchObject({
      accuracy: 4,
      outcome: 'resolved',
    });
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  });

  it('maps a native capture failure to a retryable error', async () => {
    const locationClient = client({
      getCurrentPosition: jest.fn(async () => {
        throw new Error('native failure');
      }),
    });

    await expect(captureGpsLocation(locationClient, () => NOW)).resolves.toEqual({
      capturedAt: NOW.toISOString(),
      outcome: 'error',
    });
  });

  describe('bounded foreground attempts', () => {
    it('exits Adding location when the native reading never settles', async () => {
      jest.useFakeTimers();
      const locationClient = client({
        getCurrentPosition: jest.fn(
          () => new Promise<never>(() => undefined),
        ),
      });

      const pending = captureGpsLocation(locationClient, () => NOW);
      await jest.advanceTimersByTimeAsync(FOREGROUND_GPS_TIMEOUT_MS);

      await expect(pending).resolves.toEqual({
        capturedAt: NOW.toISOString(),
        outcome: 'unavailable',
        reason: 'reading_unavailable',
        timedOut: true,
      });
      expect(FOREGROUND_GPS_TIMEOUT_MS).toBe(15_000);
    });

    it('treats a reading that arrives after the timeout as stale, not applied', async () => {
      jest.useFakeTimers();
      let resolveReading!: (value: {
        accuracy: number;
        latitude: number;
        longitude: number;
        timestamp: number;
      }) => void;
      const lateReading = new Promise<{
        accuracy: number;
        latitude: number;
        longitude: number;
        timestamp: number;
      }>((resolve) => {
        resolveReading = resolve;
      });
      const locationClient = client({
        getCurrentPosition: jest.fn(() => lateReading),
      });

      const pending = captureGpsLocation(locationClient, () => NOW);
      await jest.advanceTimersByTimeAsync(FOREGROUND_GPS_TIMEOUT_MS);
      const result = await pending;

      resolveReading({
        accuracy: 4,
        latitude: 14.1,
        longitude: 120.7,
        timestamp: NOW.getTime(),
      });
      await Promise.resolve();

      expect(result).toMatchObject({
        outcome: 'unavailable',
        reason: 'reading_unavailable',
        timedOut: true,
      });
    });

    it('honours a caller-supplied bound', async () => {
      jest.useFakeTimers();
      const locationClient = client({
        getCurrentPosition: jest.fn(
          () => new Promise<never>(() => undefined),
        ),
      });

      const pending = captureGpsLocation(locationClient, () => NOW, {
        timeoutMs: 2_000,
      });
      await jest.advanceTimersByTimeAsync(1_999);
      let settled = false;
      void pending.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      await jest.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toMatchObject({
        outcome: 'unavailable',
        timedOut: true,
      });
    });
  });

  describe('warm stream (watchPosition)', () => {
    const reading = (accuracy: number | null, ms = 1_000) => ({
      accuracy,
      latitude: 14.0667,
      longitude: 120.6319,
      timestamp: NOW.getTime() + ms,
    });

    function streamClient() {
      const ref: { emit: (r: ReturnType<typeof reading>) => void; fail: () => void; remove: jest.Mock } = {
        emit: () => undefined,
        fail: () => undefined,
        remove: jest.fn(),
      };
      const watchPosition = jest.fn(async (onFix, onError) => {
        ref.emit = onFix;
        ref.fail = onError;
        return { remove: ref.remove };
      });
      const getCurrentPosition = jest.fn(async () => { throw new Error('should not poll'); });
      return { ref, watchPosition, locationClient: client({ watchPosition, getCurrentPosition }) };
    }

    it('survives a cold-start error and a null first fix, then resolves on a good fix', async () => {
      jest.useFakeTimers();
      const { ref, locationClient } = streamClient();
      const pending = captureGpsLocation(locationClient, () => NOW, { timeoutMs: 20_000 });
      await jest.advanceTimersByTimeAsync(0);
      ref.fail();
      ref.emit(reading(null, 500));
      await jest.advanceTimersByTimeAsync(2_000);
      ref.emit(reading(3.2, 3_000));

      await expect(pending).resolves.toMatchObject({ accuracy: 3.2, outcome: 'resolved' });
      expect(ref.remove).toHaveBeenCalledTimes(1);
      expect(locationClient.getCurrentPosition).not.toHaveBeenCalled();
    });

    it('returns the best fix kept inside the window when none reaches the preferred accuracy', async () => {
      jest.useFakeTimers();
      const { ref, locationClient } = streamClient();
      const pending = captureGpsLocation(locationClient, () => NOW, { timeoutMs: 20_000 });
      await jest.advanceTimersByTimeAsync(0);
      ref.emit(reading(30, 1_000));
      ref.emit(reading(8, 2_000));
      ref.emit(reading(12, 3_000));
      await jest.advanceTimersByTimeAsync(20_000);

      await expect(pending).resolves.toMatchObject({ accuracy: 8, outcome: 'low_accuracy' });
      expect(ref.remove).toHaveBeenCalledTimes(1);
    });

    it('reports unreadable (timed out) when the stream never produces a fix', async () => {
      jest.useFakeTimers();
      const { locationClient } = streamClient();
      const pending = captureGpsLocation(locationClient, () => NOW, { timeoutMs: 20_000 });
      await jest.advanceTimersByTimeAsync(20_000);
      await expect(pending).resolves.toMatchObject({ outcome: 'unavailable', reason: 'reading_unavailable', timedOut: true });
    });

    it('falls back to one-shot sampling when the stream cannot start', async () => {
      const locationClient = client({ watchPosition: jest.fn(async () => { throw new Error('no stream'); }) });
      await expect(captureGpsLocation(locationClient, () => NOW)).resolves.toMatchObject({ accuracy: 4.4, outcome: 'resolved' });
    });
  });

  describe('getBoundedLastKnownPosition', () => {
    const fresh = { accuracy: 30, latitude: 14.07, longitude: 120.63, timestamp: NOW.getTime() - 60_000 };
    const withLast = (position: unknown) => ({ getLastKnownPosition: jest.fn(async () => position as never) });

    it('returns a recent, reasonably accurate position as a map centre only', async () => {
      await expect(getBoundedLastKnownPosition(withLast(fresh), NOW.getTime())).resolves.toEqual({ latitude: 14.07, longitude: 120.63 });
    });

    it('refuses stale, loose, accuracy-less, failing or unsupported sources', async () => {
      await expect(getBoundedLastKnownPosition(withLast({ ...fresh, timestamp: NOW.getTime() - 11 * 60_000 }), NOW.getTime())).resolves.toBeNull();
      await expect(getBoundedLastKnownPosition(withLast({ ...fresh, accuracy: 500 }), NOW.getTime())).resolves.toBeNull();
      await expect(getBoundedLastKnownPosition(withLast({ ...fresh, accuracy: null }), NOW.getTime())).resolves.toBeNull();
      await expect(getBoundedLastKnownPosition(withLast(null), NOW.getTime())).resolves.toBeNull();
      await expect(getBoundedLastKnownPosition({ getLastKnownPosition: jest.fn(async () => { throw new Error('x'); }) }, NOW.getTime())).resolves.toBeNull();
      await expect(getBoundedLastKnownPosition({}, NOW.getTime())).resolves.toBeNull();
    });
  });
});
