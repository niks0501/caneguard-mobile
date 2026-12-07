export type NativeGuardPhotoResult =
  | { status: 'unsupported' }
  | { status: 'too-large' }
  | { status: 'invalid'; message?: string }
  | { status: 'ok'; rgb: Uint8Array };

export async function prepareNativeGuardPhoto(_uri: string): Promise<NativeGuardPhotoResult> {
  return { status: 'unsupported' };
}
