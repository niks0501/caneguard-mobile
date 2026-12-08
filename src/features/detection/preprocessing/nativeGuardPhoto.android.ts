import { toByteArray } from 'base64-js';
import { requireOptionalNativeModule } from 'expo';

import type { NativeGuardPhotoResult } from './nativeGuardPhoto';

type NativeResult = { status: string; rgb?: string; message?: string };

export async function prepareNativeGuardPhoto(uri: string): Promise<NativeGuardPhotoResult> {
  const module = requireOptionalNativeModule<{ prepareImage(uri: string): Promise<NativeResult> }>('GuardPhoto');
  if (!module) return { status: 'unsupported' };
  try {
    const result = await module.prepareImage(uri);
    if (result.status === 'unsupported' || result.status === 'too-large') return { status: result.status };
    if (result.status === 'ok' && result.rgb) return { status: 'ok', rgb: toByteArray(result.rgb) };
    return { status: 'invalid', message: result.message };
  } catch (error) {
    return { status: 'invalid', message: error instanceof Error ? error.message : String(error) };
  }
}
