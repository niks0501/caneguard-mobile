import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';

import type { ScanSourceType } from '@/features/detection/types';

/**
 * Android hands back at most one pending picker result after the activity is
 * destroyed. This single record names the one launch that result belongs to, so
 * Scan, Respond and Field Validation can never claim each other's photo.
 */
export const PICKER_LAUNCH_KEY = '@caneguard/pending-picker-launch';

export type PickerLaunch =
  | { flow: 'scan'; sourceType: ScanSourceType; followUpOf: string | null }
  | { flow: 'respond'; owner: string; inquiryId: string; roundId: string }
  | { flow: 'validation' };

export type PickerFlow = PickerLaunch['flow'];

function parse(value: string | null): PickerLaunch | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.flow === 'validation') return { flow: 'validation' };
    if (parsed.flow === 'scan' && (parsed.sourceType === 'camera' || parsed.sourceType === 'gallery')) {
      return {
        flow: 'scan',
        sourceType: parsed.sourceType,
        followUpOf: typeof parsed.followUpOf === 'string' && parsed.followUpOf.length > 0 ? parsed.followUpOf : null,
      };
    }
    if (parsed.flow === 'respond' && typeof parsed.owner === 'string' && typeof parsed.inquiryId === 'string' && typeof parsed.roundId === 'string') {
      return { flow: 'respond', owner: parsed.owner, inquiryId: parsed.inquiryId, roundId: parsed.roundId };
    }
  } catch { /* A corrupt record names no launch. */ }
  return null;
}

export async function readPickerLaunch(): Promise<PickerLaunch | null> {
  return parse(await AsyncStorage.getItem(PICKER_LAUNCH_KEY));
}

/** Discards the previous launch and its pending result so the new launch owns the next one. */
export async function settlePickerLaunch(): Promise<void> {
  const raw = await AsyncStorage.getItem(PICKER_LAUNCH_KEY);
  if (raw === null) return;
  await AsyncStorage.removeItem(PICKER_LAUNCH_KEY);
  try { await ImagePicker.getPendingResultAsync(); } catch { /* A result nobody can claim is dropped. */ }
}

/** Settles any older launch, then records the one about to start. */
export async function beginPickerLaunch(launch: PickerLaunch): Promise<void> {
  await settlePickerLaunch();
  await AsyncStorage.setItem(PICKER_LAUNCH_KEY, JSON.stringify(launch));
}

export async function endPickerLaunch(): Promise<void> {
  await AsyncStorage.removeItem(PICKER_LAUNCH_KEY);
}

export type PickerClaim<F extends PickerFlow> =
  | { kind: 'none' }
  | { kind: 'other' }
  | { kind: 'mine'; launch: Extract<PickerLaunch, { flow: F }>; result: ImagePicker.ImagePickerResult | null };

/**
 * The one consumer of Android's pending result. A flow only takes it when the
 * record names that flow; a validation launch has no recovery and is settled.
 */
export async function claimPickerLaunch<F extends PickerFlow>(flow: F): Promise<PickerClaim<F>> {
  const launch = await readPickerLaunch();
  if (!launch) {
    // An unreadable record names no flow; drop it so it cannot linger.
    await endPickerLaunch();
    return { kind: 'none' };
  }
  if (launch.flow === 'validation') {
    await settlePickerLaunch();
    return { kind: 'other' };
  }
  if (launch.flow !== flow) return { kind: 'other' };
  await endPickerLaunch();
  const result = (await ImagePicker.getPendingResultAsync()) as ImagePicker.ImagePickerResult | null;
  return { kind: 'mine', launch: launch as Extract<PickerLaunch, { flow: F }>, result };
}
