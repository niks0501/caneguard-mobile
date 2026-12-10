import * as ImagePicker from 'expo-image-picker';

import { PickerBusyError, beginPickerLaunch, endPickerLaunch } from '@/features/detection/imagePicker/pickerLaunchRecord';
import {
  readPickerOutcome,
  type PickerOutcome,
} from '@/features/detection/imagePicker/readPickerOutcome';
import type { ScanSourceType } from '@/features/detection/types';

export const SCAN_IMAGE_PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'],
  allowsEditing: false,
  allowsMultipleSelection: false,
  selectionLimit: 1,
  base64: false,
  exif: false,
  quality: 1,
};

export type ScanPickOutcome =
  | PickerOutcome
  | { kind: 'permission-denied'; canAskAgain: boolean };

/**
 * Records the picker launch so an Android process kill can label the result and
 * keep its Check Again link. No image URI or note text is persisted here.
 */
export async function rememberPendingPickerSource(
  sourceType: ScanSourceType,
  followUpOf: string | null = null,
): Promise<string | null> {
  try {
    return await beginPickerLaunch({ flow: 'scan', followUpOf, sourceType });
  } catch (error) {
    // Another picker is open; opening a second would orphan its result.
    if (error instanceof PickerBusyError) throw error;
    // Pending-result recovery is best effort.
    return null;
  }
}

export async function clearPendingPickerSource(token: string | null) {
  if (token === null) return;
  try {
    await endPickerLaunch(token);
  } catch {
    // The marker contains no user image data and can be safely overwritten on
    // the next request.
  }
}

/**
 * Opens the camera or gallery and normalizes the result into a scan selection
 * outcome. A cancellation or permission denial never replaces the current
 * selection; callers only dispatch `SELECT_IMAGE` for a `selected` outcome.
 */
export async function pickScanImage(
  sourceType: ScanSourceType,
  options: { followUpOf?: string | null } = {},
): Promise<ScanPickOutcome> {
  if (sourceType === 'camera') {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        return {
          kind: 'permission-denied',
          canAskAgain: permission.canAskAgain,
        };
      }
    } catch {
      return {
        code: 'PICKER_FAILED',
        kind: 'error',
        message: 'The camera could not be opened. Please try again.',
        stage: 'image-acquisition',
      };
    }
  }

  let launchToken: string | null;
  try {
    launchToken = await rememberPendingPickerSource(sourceType, options.followUpOf ?? null);
  } catch {
    return { code: 'PICKER_FAILED', kind: 'error', message: 'A photo picker is already open. Finish or cancel it first.', stage: 'image-acquisition' };
  }
  try {
    const result =
      sourceType === 'camera'
        ? await ImagePicker.launchCameraAsync({
            ...SCAN_IMAGE_PICKER_OPTIONS,
            cameraType: ImagePicker.CameraType.back,
          })
        : await ImagePicker.launchImageLibraryAsync(SCAN_IMAGE_PICKER_OPTIONS);
    return readPickerOutcome(result, sourceType);
  } catch {
    return {
      code: 'PICKER_FAILED',
      kind: 'error',
      message:
        sourceType === 'camera'
          ? 'The camera could not be opened. Please try again.'
          : 'The gallery could not be opened. Please try again.',
      stage: 'image-acquisition',
    };
  } finally {
    await clearPendingPickerSource(launchToken);
  }
}

export function getPermissionDeniedMessage(canAskAgain: boolean): string {
  return canAskAgain
    ? 'Camera access is needed to take a sugarcane photo. You can try the camera again.'
    : 'Camera access is turned off. Open device settings to allow CaneGuard to use the camera.';
}
