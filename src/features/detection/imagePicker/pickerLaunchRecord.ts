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

/** The native picker is open from begin until end; no second launch or recovery may touch its record meanwhile. */
let activeToken: string | null = null;
export class PickerBusyError extends Error {
  constructor() { super('A picker is already open.'); }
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
  if (activeToken) return;
  const stored = await readStored();
  if (!stored) return;
  // Read the old result first: if the native read fails the record stays for a later retry.
  await ImagePicker.getPendingResultAsync();
  await removeRecord();
}

/** Discards the previous launch and its pending result so the new launch owns the next one. */
export function settlePickerLaunch(): Promise<void> {
  return serialized(settle);
}

/** Settles any older launch, records the one about to start and returns its token. */
export function beginPickerLaunch(launch: PickerLaunch): Promise<string> {
  return serialized(async () => {
    if (activeToken) {
      // Android can recreate the activity without replacing this runtime, which kills the open
      // launch's promise. A pending result proves it is dead; otherwise the picker is still open.
      if (!(await ImagePicker.getPendingResultAsync())) throw new PickerBusyError();
      activeToken = null;
    }
    try { await settle(); } catch { await removeRecord(); }
    const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    await AsyncStorage.setItem(PICKER_LAUNCH_KEY, JSON.stringify({ ...launch, token }));
    activeToken = token;
    return token;
  });
}

/** Finishes a launch; a newer launch's record is left alone. */
export function endPickerLaunch(token: string): Promise<void> {
  return serialized(async () => {
    if (activeToken === token) activeToken = null;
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
    if (activeToken) {
      // The open picker's own result goes to its caller. Only a pending result for the same
      // flow shows its launch died with a recreated activity, and then recovery takes it.
      if (!stored || stored.token !== activeToken || stored.launch.flow !== flow) return { kind: 'other' };
      const result = (await ImagePicker.getPendingResultAsync()) as ImagePicker.ImagePickerResult | null;
      if (!result) return { kind: 'other' };
      activeToken = null;
      await removeIfCurrent(stored.token);
      return { kind: 'mine', launch: stored.launch as Extract<PickerLaunch, { flow: F }>, result };
    }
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
