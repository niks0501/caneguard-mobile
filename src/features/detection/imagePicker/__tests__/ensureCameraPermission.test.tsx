import * as ImagePicker from 'expo-image-picker';

import { ensureCameraPermission } from '@/features/detection/imagePicker/ensureCameraPermission';
import { pickScanImage } from '@/features/detection/imagePicker/pickScanImage';

jest.mock('expo-image-picker', () => ({
  CameraType: { back: 'back' },
  getCameraPermissionsAsync: jest.fn(),
  getPendingResultAsync: jest.fn(async () => null),
  launchCameraAsync: jest.fn(async () => ({ canceled: true, assets: null })),
  requestCameraPermissionsAsync: jest.fn(),
}));

// Intent: CAW-143 camera recreation proof, the first press after an Android
// activity recreation hung at requestCameraPermissionsAsync although the
// permission was already granted.
const granted = { granted: true, canAskAgain: true } as ImagePicker.PermissionResponse;
const notGranted = { granted: false, canAskAgain: true } as ImagePicker.PermissionResponse;

beforeEach(() => jest.clearAllMocks());

it('never calls the permission prompt when the camera is already granted', async () => {
  jest.mocked(ImagePicker.getCameraPermissionsAsync).mockResolvedValue(granted);
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockReturnValue(new Promise(() => {}));

  await expect(ensureCameraPermission()).resolves.toBe(granted);
  expect(ImagePicker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
});

it('asks once and returns the answer when the camera is not granted', async () => {
  jest.mocked(ImagePicker.getCameraPermissionsAsync).mockResolvedValue(notGranted);
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue(granted);

  await expect(ensureCameraPermission()).resolves.toBe(granted);
  expect(ImagePicker.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1);
});

it('opens the camera on the first press with a granted permission even when the prompt call never settles', async () => {
  jest.mocked(ImagePicker.getCameraPermissionsAsync).mockResolvedValue(granted);
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockReturnValue(new Promise(() => {}));

  await pickScanImage('camera', { owner: 'farmer-a' });
  expect(ImagePicker.launchCameraAsync).toHaveBeenCalledTimes(1);
});
