import * as ImagePicker from 'expo-image-picker';

/**
 * Reads the camera permission first and asks only when it is not granted, so
 * a granted camera skips the redundant JavaScript permission request. The
 * native launch still checks the permission itself.
 */
export async function ensureCameraPermission(): Promise<ImagePicker.PermissionResponse> {
  const current = await ImagePicker.getCameraPermissionsAsync();
  return current.granted ? current : ImagePicker.requestCameraPermissionsAsync();
}
