import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { AppState } from 'react-native';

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

type Flight = { launch: PickerLaunch; token: string | null; sawInactive: boolean; timer: ReturnType<typeof setTimeout> | null };

/** The launch accepted and not yet settled in this runtime. */
let flight: Flight | null = null;

/** The photo of a launch found dead, held for the flow that started it. */
let parked: { launch: PickerLaunch; result: ImagePicker.ImagePickerResult } | null = null;

/**
 * How long the app must be in front again, with the native call still unsettled, before the launch
 * is taken for dead. A live picker settles its call within moments of the app returning, and it
 * cannot be tapped over while the app is behind it.
 */
export const DEAD_LAUNCH_GRACE_MS = 3000;

let watching = false;
function watchApp(): void {
  if (watching) return;
  watching = true;
  AppState.addEventListener('change', (state) => {
    const current = flight;
    if (!current) return;
    if (state !== 'active') {
      current.sawInactive = true;
      if (current.timer) { clearTimeout(current.timer); current.timer = null; }
    } else if (current.sawInactive && !current.timer) {
      current.timer = setTimeout(() => { void releaseDead(current); }, DEAD_LAUNCH_GRACE_MS);
    }
  });
}

/**
 * Android recreated the activity in this runtime: the old native call will never settle, so it
 * cannot hold the guard for the rest of the runtime. Its photo, if the picker finished, sits in
 * the native pending slot; it is parked for the flow that started the launch before the next pick
 * could drain it.
 */
async function releaseDead(dead: Flight): Promise<void> {
  try {
    await serialized(async () => {
      if (flight !== dead) return;
      const pending = (await ImagePicker.getPendingResultAsync()) as ImagePicker.ImagePickerResult | null;
      if (pending && dead.launch.flow !== 'validation') parked = { launch: dead.launch, result: pending };
      if (dead.token !== null) await removeIfCurrent(dead.token);
    });
  } catch { /* The next launch overwrites the record. */ } finally {
    if (flight === dead) flight = null;
  }
}

/**
 * The one way to open a picker. expo-image-picker refuses a launch (resolving cancelled) only
 * while an earlier one is unsettled, and a pending native result never belongs to a launch that
 * is still unsettled in this runtime. So a launch made while another is in flight is refused here
 * first: nothing is written and nothing is opened, and the earlier record stays untouched.
 * Otherwise the old pending result is drained, the new record is written before the native call,
 * and the record is removed again once the call settles (if no later launch has replaced it).
 */
export async function launchPicker<T extends { canceled: boolean }>(launch: PickerLaunch, open: () => Promise<T>): Promise<T> {
  if (flight) return { canceled: true, assets: null } as unknown as T;
  watchApp();
  const mine: Flight = { launch, token: null, sawInactive: false, timer: null };
  flight = mine;
  try {
    mine.token = await serialized(async () => {
      await ImagePicker.getPendingResultAsync();
      await removeRecord();
      const created = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      await AsyncStorage.setItem(PICKER_LAUNCH_KEY, JSON.stringify({ ...launch, token: created }));
      return created;
    });
    return await open();
  } finally {
    if (mine.timer) clearTimeout(mine.timer);
    // A marker that cannot be removed must not replace the picker's own result or error: the next
    // launch overwrites it, and it holds no result of its own.
    try {
      if (mine.token !== null) {
        const token = mine.token;
        await serialized(() => removeIfCurrent(token));
      }
    } catch { /* Cleanup is best effort. */ } finally {
      if (flight === mine) flight = null;
    }
  }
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
    // A launch still unsettled in this runtime owns the next result: leave it unread.
    if (flight) return { kind: 'other' };
    if (parked) {
      if (parked.launch.flow !== flow) return { kind: 'other' };
      const mine = parked;
      parked = null;
      return { kind: 'mine', launch: mine.launch as Extract<PickerLaunch, { flow: F }>, result: mine.result };
    }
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
