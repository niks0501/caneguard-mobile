import type { GpsCaptureUnavailableReason } from '@/features/reports/domain/fieldReportTypes';

export const PREFERRED_GPS_ACCURACY_METERS = 5;

/** Delay between successive readings inside one bounded capture. */
export const GPS_SAMPLE_INTERVAL_MS = 250;

/**
 * Bound for one foreground capture. A native promise that never settles must
 * not keep the report, the draft save, or the validation visit waiting.
 */
export const FOREGROUND_GPS_TIMEOUT_MS = 15_000;

/** A cached position older than this is no longer where the phone is. */
export const LAST_KNOWN_MAX_AGE_MS = 10 * 60_000;
/** A cached position looser than this says too little to centre a field map on. */
export const LAST_KNOWN_MAX_ACCURACY_METERS = 200;

/**
 * The cached position when it is recent and tight enough to warm the map centre. It is never a
 * captured reading: nothing here is recorded as a survey point or report location.
 */
export async function getBoundedLastKnownPosition(
  client: Pick<ForegroundLocationClient, 'getLastKnownPosition'>,
  nowMs: number = Date.now(),
): Promise<{ latitude: number; longitude: number } | null> {
  if (!client.getLastKnownPosition) return null;
  try {
    const position = await client.getLastKnownPosition();
    if (!position || !isLocated(position)) return null;
    if (position.accuracy === null || !Number.isFinite(position.accuracy) || position.accuracy < 0 || position.accuracy > LAST_KNOWN_MAX_ACCURACY_METERS) return null;
    const age = nowMs - position.timestamp;
    if (!Number.isFinite(age) || age < -60_000 || age > LAST_KNOWN_MAX_AGE_MS) return null;
    return { latitude: position.latitude, longitude: position.longitude };
  } catch {
    return null;
  }
}

export interface ForegroundPositionReading {
  accuracy: number | null;
  latitude: number;
  longitude: number;
  timestamp: number;
}

export interface ForegroundLocationClient {
  getCurrentPosition(): Promise<ForegroundPositionReading>;
  /**
   * Optional continuous stream. When present, captures keep it warm for the whole
   * window and take the best fix, so a cold start (null or an early error) is tolerated.
   */
  watchPosition?(
    onFix: (fix: ForegroundPositionReading) => void,
    onError: () => void,
  ): Promise<{ remove(): void }>;
  /** Optional cached position; only ever used to warm the map, never as a captured reading. */
  getLastKnownPosition?(): Promise<ForegroundPositionReading | null>;
  hasServicesEnabled(): Promise<boolean>;
  requestForegroundPermission(): Promise<ForegroundPermission>;
}

export interface ForegroundPermission {
  /** False once the OS will no longer show the prompt; only Settings can grant. */
  canAskAgain: boolean;
  status: 'denied' | 'granted';
}

export type GpsCaptureResult =
  | {
      accuracy: number;
      capturedAt: string;
      latitude: number;
      longitude: number;
      outcome: 'low_accuracy' | 'resolved';
    }
  | {
      capturedAt: string;
      outcome: 'error';
    }
  | {
      canAskAgain: boolean;
      capturedAt: string;
      outcome: 'permission_denied';
    }
  | {
      capturedAt: string;
      outcome: 'unavailable';
      reason: GpsCaptureUnavailableReason;
      /** The bounded foreground attempt ended before the native reading did. */
      timedOut?: boolean;
      /**
       * Valid coordinates that arrived without a reported accuracy. Never a
       * measured fix, so callers keep them only as a last resort.
       */
      fallback?: { capturedAt: string; latitude: number; longitude: number };
    };

export interface GpsCaptureOptions {
  timeoutMs?: number;
  acceptAccuracyMeters?: number;
}

export async function captureGpsLocation(
  client: ForegroundLocationClient,
  now: () => Date = () => new Date(),
  options: GpsCaptureOptions = {},
): Promise<GpsCaptureResult> {
  const attemptedAt = now().toISOString();
  const timeoutMs = options.timeoutMs ?? FOREGROUND_GPS_TIMEOUT_MS;
  const best: BestReading = { closed: false, fallback: null, position: null, stop: null, acceptAccuracyMeters: options.acceptAccuracyMeters ?? PREFERRED_GPS_ACCURACY_METERS };

  try {
    let position: UsablePosition | null;
    try {
      // The permission prompt waits on the user, so the bound starts after it.
      const permission = await client.requestForegroundPermission();
      if (permission.status !== 'granted') {
        throw new GpsPermissionDeniedError(permission.canAskAgain);
      }
      position = await withForegroundTimeout(
        client.watchPosition ? streamBestPosition(client, client.watchPosition.bind(client), best) : sampleBestPosition(client, best),
        timeoutMs,
      );
    } catch (error) {
      if (error instanceof GpsTimeoutError && best.position) {
        position = best.position;
      } else {
        throw error;
      }
    } finally {
      best.closed = true;
      best.stop?.();
      best.stop = null;
    }
    if (!position) {
      return unreadableCapture(attemptedAt, best);
    }

    return {
      accuracy: position.accuracy,
      capturedAt: captureTimestamp(position.timestamp, attemptedAt),
      latitude: position.latitude,
      longitude: position.longitude,
      outcome:
        position.accuracy <= PREFERRED_GPS_ACCURACY_METERS
          ? 'resolved'
          : 'low_accuracy',
    };
  } catch (error) {
    if (error instanceof GpsPermissionDeniedError) {
      return {
        canAskAgain: error.canAskAgain,
        capturedAt: attemptedAt,
        outcome: 'permission_denied',
      };
    }
    if (error instanceof GpsServicesDisabledError) {
      return {
        capturedAt: attemptedAt,
        outcome: 'unavailable',
        reason: 'location_services_disabled',
      };
    }
    if (error instanceof GpsTimeoutError) {
      // The late native result is abandoned, not persisted: callers treat a
      // timed-out attempt as stale evidence with an explicit reason.
      return { ...unreadableCapture(attemptedAt, best), timedOut: true };
    }
    return { capturedAt: attemptedAt, outcome: 'error' };
  }
}

function unreadableCapture(
  attemptedAt: string,
  best: BestReading,
): Extract<GpsCaptureResult, { outcome: 'unavailable' }> {
  return {
    capturedAt: attemptedAt,
    outcome: 'unavailable',
    reason: 'reading_unavailable',
    ...(best.fallback
      ? {
          fallback: {
            capturedAt: captureTimestamp(best.fallback.timestamp, attemptedAt),
            latitude: best.fallback.latitude,
            longitude: best.fallback.longitude,
          },
        }
      : {}),
  };
}

type ForegroundPosition = Awaited<ReturnType<ForegroundLocationClient['getCurrentPosition']>>;
type UsablePosition = ForegroundPosition & { accuracy: number };

interface BestReading {
  acceptAccuracyMeters: number;
  /** Set once the bounded capture ended so abandoned sampling stops. */
  closed: boolean;
  /** Coordinates seen without a reported accuracy; kept only as a last resort. */
  fallback: ForegroundPosition | null;
  position: UsablePosition | null;
  /** Removes the live stream when the capture ends. */
  stop: (() => void) | null;
}

function keepReading(best: BestReading, position: ForegroundPosition): boolean {
  if (isUsableReading(position)) {
    if (!best.position || position.accuracy < best.position.accuracy) best.position = position;
    return position.accuracy <= best.acceptAccuracyMeters;
  }
  if (position.accuracy === null && isLocated(position)) best.fallback = position;
  return false;
}

/**
 * Warm stream: readings arrive as the receiver locks, so a null or errored cold start is simply waited
 * out. Resolves early at the selected accuracy; otherwise the caller's window decides and the best
 * reading kept so far is returned. If the stream cannot even start, falls back to one-shot sampling.
 */
async function streamBestPosition(
  client: ForegroundLocationClient,
  watch: NonNullable<ForegroundLocationClient['watchPosition']>,
  best: BestReading,
): Promise<UsablePosition | null> {
  if (!(await client.hasServicesEnabled())) {
    throw new GpsServicesDisabledError();
  }
  return new Promise<UsablePosition | null>((resolve, reject) => {
    watch(
      (fix) => {
        if (best.closed) return;
        if (keepReading(best, fix)) resolve(best.position);
      },
      // Cold-start and transient provider errors are tolerated; the window ends the wait.
      () => undefined,
    ).then(
      (subscription) => {
        if (best.closed) subscription.remove();
        else best.stop = () => subscription.remove();
      },
      () => {
        // The stream could not start: one-shot sampling still can.
        sampleBestPosition(client, best).then(resolve, reject);
      },
    );
  });
}

/**
 * Best-of sampling: keep the most accurate reading and stop early once one
 * reaches the selected target. If the bound elapses first, the caller's
 * timeout returns whatever best reading was kept.
 */
async function sampleBestPosition(
  client: ForegroundLocationClient,
  best: BestReading,
): Promise<UsablePosition | null> {
  if (!(await client.hasServicesEnabled())) {
    throw new GpsServicesDisabledError();
  }
  while (!best.closed) {
    let position: ForegroundPosition;
    try {
      position = await client.getCurrentPosition();
    } catch (error) {
      if (best.position || best.fallback) {
        break;
      }
      throw error;
    }
    if (keepReading(best, position)) {
      break;
    }
    await new Promise<void>((resolve) =>
      setTimeout(resolve, GPS_SAMPLE_INTERVAL_MS),
    );
  }
  return best.position;
}

function isUsableReading(position: ForegroundPosition): position is UsablePosition {
  return (
    isLocated(position) &&
    position.accuracy !== null &&
    Number.isFinite(position.accuracy) &&
    position.accuracy >= 0
  );
}

function isLocated(position: ForegroundPosition): boolean {
  return (
    isCoordinate(position.latitude, -90, 90) &&
    isCoordinate(position.longitude, -180, 180)
  );
}

function captureTimestamp(timestamp: number, attemptedAt: string): string {
  const recorded = new Date(timestamp);
  return Number.isNaN(recorded.getTime())
    ? attemptedAt
    : recorded.toISOString();
}

class GpsTimeoutError extends Error {}
class GpsPermissionDeniedError extends Error {
  constructor(readonly canAskAgain: boolean) {
    super('Foreground location permission was not granted');
  }
}
class GpsServicesDisabledError extends Error {}

async function withForegroundTimeout<T>(
  work: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new GpsTimeoutError()), timeoutMs);
  });
  return Promise.race([work, timeout]).finally(() => {
    if (timer !== null) {
      clearTimeout(timer);
    }
  });
}

function isCoordinate(value: number, minimum: number, maximum: number): boolean {
  return Number.isFinite(value) && value >= minimum && value <= maximum;
}
