import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';

import type { ScanSourceType } from '@/features/detection/types';

/**
 * Android hands back at most one pending picker result after the activity is
 * destroyed. This single record names the one launch that result belongs to, so
 * Scan, Respond and Field Validation can never claim each other's photo.
 */
export const PICKER_LAUNCH_KEY = '@caneguard/pending-picker-launch';

/** Markers written by earlier builds; an interrupted capture from one still carries its Check Again. */
const LEGACY_SCAN_KEY = '@caneguard/model-v0/pending-picker-source';

export type PickerLaunch =
  | { flow: 'scan'; sourceType: ScanSourceType; followUpOf: string | null }
  | { flow: 'respond'; owner: string; inquiryId: string; roundId: string }
  | { flow: 'validation' };

export type PickerFlow = PickerLaunch['flow'];

type Stored = { launch: PickerLaunch; token: string | null };

function parseLaunch(parsed: Record<string, unknown> | null): PickerLaunch | null {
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
  return null;
}

function parse(value: string | null): Stored | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown> | null;
    const launch = parseLaunch(parsed);
    return launch ? { launch, token: typeof parsed?.token === 'string' ? parsed.token : null } : null;
  } catch { return null; }
}

/** The shipped Scan marker was a bare source string or a JSON object without a flow. */
function parseLegacyScan(value: string | null): Stored | null {
  if (value === 'camera' || value === 'gallery') return { launch: { flow: 'scan', sourceType: value, followUpOf: null }, token: null };
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown> | null;
    const launch = parseLaunch(parsed ? { ...parsed, flow: 'scan' } : null);
    return launch ? { launch, token: null } : null;
  } catch { return null; }
}

// One queue for every read and write, so overlapping flows cannot interleave on the one record.
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
}

async function readStored(): Promise<Stored | null> {
  const current = await AsyncStorage.getItem(PICKER_LAUNCH_KEY);
  if (current !== null) return parse(current);
  return parseLegacyScan(await AsyncStorage.getItem(LEGACY_SCAN_KEY));
}

async function removeRecord(): Promise<void> {
  await AsyncStorage.removeItem(PICKER_LAUNCH_KEY);
  await AsyncStorage.removeItem(LEGACY_SCAN_KEY);
}

/** Removes the record only while it is still the launch that token names. */
async function removeIfCurrent(token: string | null): Promise<void> {
  const stored = await readStored();
  if (!stored || stored.token === token) await removeRecord();
}

export function readPickerLaunch(): Promise<PickerLaunch | null> {
  return serialized(async () => (await readStored())?.launch ?? null);
}

async function settle(): Promise<void> {
  const stored = await readStored();
  if (!stored) return;
  // Read the old result first: if the native read fails the record stays for a later retry.
  await ImagePicker.getPendingResultAsync();
  await removeRecord();
}

/**
 * Starts a launch. Whatever native result is still pending belongs to an earlier launch, so it
 * is read and dropped first; if that read fails no launch starts, and a stale result can never
 * be taken for the new one. An earlier launch whose picker is still open has no pending result,
 * so nothing of its is lost, and its late finish cannot clear this record (it names another token).
 */
export function beginPickerLaunch(launch: PickerLaunch): Promise<string> {
  return serialized(async () => {
    await ImagePicker.getPendingResultAsync();
    const previous = await AsyncStorage.getItem(PICKER_LAUNCH_KEY);
    await removeRecord();
    const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    previousRecords.set(token, previous);
    await AsyncStorage.setItem(PICKER_LAUNCH_KEY, JSON.stringify({ ...launch, token }));
    return token;
  });
}

const previousRecords = new Map<string, string | null>();

/**
 * Gives a launch back when the native picker refused or failed to open it: the record it replaced,
 * if its picker is still open, is restored so that picker's result keeps its owner.
 */
export function abandonPickerLaunch(token: string): Promise<void> {
  return serialized(async () => {
    const previous = previousRecords.get(token) ?? null;
    previousRecords.delete(token);
    const stored = await readStored();
    if (stored && stored.token !== token) return;
    await removeRecord();
    if (previous !== null) await AsyncStorage.setItem(PICKER_LAUNCH_KEY, previous);
  });
}

/**
 * Runs the native launch for a begun launch. A rejection, and a cancelled result, hand the record
 * it replaced back: expo-image-picker resolves `{ canceled: true }` without opening when another
 * picker is already open, and a real cancel also leaves nothing to claim. The restored record
 * therefore only ever matters to a picker that is still open.
 */
export async function runPickerLaunch<T extends { canceled: boolean }>(token: string, launch: () => Promise<T>): Promise<T> {
  let result: T;
  try {
    result = await launch();
  } catch (error) {
    await abandonPickerLaunch(token).catch(() => undefined);
    throw error;
  }
  if (result.canceled) await abandonPickerLaunch(token).catch(() => undefined);
  return result;
}

/** Finishes a launch; a newer launch's record is left alone. */
export function endPickerLaunch(token: string): Promise<void> {
  return serialized(async () => {
    previousRecords.delete(token);
    await removeIfCurrent(token);
  });
}

export type PickerClaim<F extends PickerFlow> =
  | { kind: 'none'; result: ImagePicker.ImagePickerResult | null }
  | { kind: 'other' }
  | { kind: 'mine'; launch: Extract<PickerLaunch, { flow: F }>; result: ImagePicker.ImagePickerResult | null };

/**
 * The one consumer of Android's pending result. A flow only takes it when the record names
 * that flow; a validation launch has no recovery and is settled. The record is removed only
 * after the native read succeeds, so a failed read can be retried.
 */
export function claimPickerLaunch<F extends PickerFlow>(flow: F): Promise<PickerClaim<F>> {
  return serialized(async () => {
    const stored = await readStored();
    if (!stored) {
      // An unmarked result cannot be verified. Only Scan reports it; any other flow leaves it
      // unread so Scan can still warn.
      return { kind: 'none', result: flow === 'scan' ? ((await ImagePicker.getPendingResultAsync()) as ImagePicker.ImagePickerResult | null) : null };
    }
    if (stored.launch.flow === 'validation') {
      await settle();
      return { kind: 'other' };
    }
    if (stored.launch.flow !== flow) return { kind: 'other' };
    const result = (await ImagePicker.getPendingResultAsync()) as ImagePicker.ImagePickerResult | null;
    await removeIfCurrent(stored.token);
    return { kind: 'mine', launch: stored.launch as Extract<PickerLaunch, { flow: F }>, result };
  });
}
