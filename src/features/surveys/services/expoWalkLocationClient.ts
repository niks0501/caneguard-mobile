import * as Location from 'expo-location';

import { expoForegroundLocationClient } from '@/features/reports/services/expoForegroundLocationClient';
import type { WalkLocationClient } from '@/features/surveys/services/walkSurveyBoundary';

/**
 * Walk sampling fine enough for small plots: the OS reports after the phone has moved
 * a metre (or every second), so a stationary phone is still not polled needlessly.
 */
export const WALK_WATCH_DISTANCE_INTERVAL_METERS = 1;
export const WALK_WATCH_TIME_INTERVAL_MS = 1_000;

export const expoWalkLocationClient: WalkLocationClient = {
  hasServicesEnabled: () => expoForegroundLocationClient.hasServicesEnabled(),
  requestForegroundPermission: () => expoForegroundLocationClient.requestForegroundPermission(),
  async watchPosition(onFix, onError) {
    return Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.BestForNavigation,
        // Offline, the GMS settings dialog can never resolve; let the Android LocationManager fallback serve fixes.
        mayShowUserSettingsDialog: false,
        distanceInterval: WALK_WATCH_DISTANCE_INTERVAL_METERS,
        timeInterval: WALK_WATCH_TIME_INTERVAL_MS,
      },
      (position) => onFix({
        accuracy: position.coords.accuracy,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        timestamp: position.timestamp,
      }),
      onError,
    );
  },
};
