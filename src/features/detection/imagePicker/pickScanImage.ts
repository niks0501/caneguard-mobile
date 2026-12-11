import * as ImagePicker from 'expo-image-picker';

import { ensureCameraPermission } from '@/features/detection/imagePicker/ensureCameraPermission';
import { launchPicker } from '@/features/detection/imagePicker/pickerLaunchRecord';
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
 * Opens the camera or gallery and normalizes the result into a scan selection
 * outcome. A cancellation or permission denial never replaces the current
 * selection; callers only dispatch `SELECT_IMAGE` for a `selected` outcome.
 */
export async function pickScanImage(
  sourceType: ScanSourceType,
  options: { followUpOf?: string | null; owner?: string | null } = {},
): Promise<ScanPickOutcome> {
  if (sourceType === 'camera') {
    try {
      const permission = await ensureCameraPermission();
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

  try {
    const result = await launchPicker({ flow: 'scan', followUpOf: options.followUpOf ?? null, sourceType, owner: options.owner ?? null }, () =>
      sourceType === 'camera'
        ? ImagePicker.launchCameraAsync({ ...SCAN_IMAGE_PICKER_OPTIONS, cameraType: ImagePicker.CameraType.back })
        : ImagePicker.launchImageLibraryAsync(SCAN_IMAGE_PICKER_OPTIONS));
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
  }
}

export function getPermissionDeniedMessage(canAskAgain: boolean): string {
  return canAskAgain
    ? 'Camera access is needed to take a sugarcane photo. You can try the camera again.'
    : 'Camera access is turned off. Open device settings to allow CaneGuard to use the camera.';
}
