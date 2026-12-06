import * as Location from 'expo-location';
import { Platform } from 'react-native';

import type { ForegroundLocationClient } from '@/features/reports/services/captureGpsLocation';

function toReading(position: Location.LocationObject) {
  return {
    accuracy: position.coords.accuracy,
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    timestamp: position.timestamp,
  };
}

function permissionResult(permission: Location.LocationPermissionResponse) {
  return {
    canAskAgain: permission.canAskAgain,
    status: permission.status === Location.PermissionStatus.GRANTED ? 'granted' as const : 'denied' as const,
  };
}

export async function getForegroundPermission() {
  return permissionResult(await Location.getForegroundPermissionsAsync());
}

export async function getLocationServicesEnabled() {
  return Location.hasServicesEnabledAsync();
}

let permissionRequest: ReturnType<ForegroundLocationClient['requestForegroundPermission']> | null = null;

export const expoForegroundLocationClient: ForegroundLocationClient = {
  requestForegroundPermission() {
    if (!permissionRequest) {
      permissionRequest = Location.requestForegroundPermissionsAsync()
        .then(permissionResult)
        .finally(() => { permissionRequest = null; });
    }
    return permissionRequest;
  },

  async hasServicesEnabled() {
    if (await Location.hasServicesEnabledAsync()) {
      return true;
    }
    // Granting the app permission does not switch the phone's Location on.
    // Android can ask the user to turn it on right here; iOS offers no such
    // prompt, so it stays reported as disabled.
    if (Platform.OS !== 'android') {
      return false;
    }
    try {
      await Location.enableNetworkProviderAsync();
    } catch {
      // The user declined the system dialog.
      return false;
    }
    return Location.hasServicesEnabledAsync();
  },

  async getCurrentPosition() {
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Highest,
      // Offline the GMS settings dialog cannot resolve and would block the read; skip it so the
      // Android LocationManager fallback can serve the fix.
      mayShowUserSettingsDialog: false,
    });
    return toReading(position);
  },

  async watchPosition(onFix, onError) {
    return Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.Highest,
        distanceInterval: 0,
        mayShowUserSettingsDialog: false,
        timeInterval: 1_000,
      },
      (position) => onFix(toReading(position)),
      onError,
    );
  },

  async getLastKnownPosition() {
    const position = await Location.getLastKnownPositionAsync();
    return position ? toReading(position) : null;
  },
};
