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

type Stored = { launch: PickerLaunch; token: string | null; result?: ImagePicker.ImagePickerResult };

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
    if (!launch) return null;
    const result = parsed?.result && typeof parsed.result === 'object' ? (parsed.result as unknown as ImagePicker.ImagePickerResult) : undefined;
    return { launch, token: typeof parsed?.token === 'string' ? parsed.token : null, ...(result ? { result } : {}) };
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

type Flight = {
  launch: PickerLaunch;
  token: string | null;
  /** Settles the waiting caller as cancelled once the launch is confirmed lost. */
  abandon: () => void;
  /** Set when the record must outlive the abandoned call so recovery can claim the photo. */
  keepRecord?: boolean;
  /** Removes the retry listener when the flight ends or is abandoned. */
  release?: () => void;
};

/** The launch accepted and not yet settled in this runtime. */
let flight: Flight | null = null;

/**
 * After an abandoned launch, expo-image-picker's own open flag may still be set once: its next launch
 * comes back cancelled without opening anything. The next launch absorbs that one refusal.
 */
let staleRefusal = false;

export type RootMountOutcome = 'none' | 'kept' | 'lost';

/**
 * Called once each time the app root mounts. A normal picker return never remounts the root, so a
 * launch still in flight when it mounts again means Android destroyed the activity while the
 * picker was open and recreated it in this same JavaScript runtime. Observed on an emulator with
 * Don't keep activities on: the original native call never settles and the photo was lost.
 * The waiting caller is settled as cancelled so its buttons work again. If the pending slot does
 * hold this launch's photo it is kept for the flow's recovery ('kept', no message); otherwise the
 * record is removed and the launch is 'lost', so the app can say once that the photo was not saved.
 * 'none' means nothing was in flight: a fresh process, a foreground return or a rerender.
 */
export async function abandonLaunchOnRootMount(): Promise<RootMountOutcome> {
  const dead = flight;
  if (!dead) return 'none';
  let outcome: RootMountOutcome = 'lost';
  try {
    await serialized(async () => {
      if (flight !== dead) { outcome = 'none'; return; }
      // A validation launch has no recovery, so a photo found for one is not attributable to a draft.
      const result = dead.launch.flow === 'validation' ? null : ((await ImagePicker.getPendingResultAsync()) as ImagePicker.ImagePickerResult | null);
      if (result && !result.canceled && dead.token !== null) {
        // The photo is written with its launch record: it survives a later launch and a process kill
        // until its own flow claims it.
        try {
          await AsyncStorage.setItem(PICKER_LAUNCH_KEY, JSON.stringify({ ...dead.launch, token: dead.token, result }));
          outcome = 'kept';
          return;
        } catch { /* Not stored, so it is lost: fall through to confirm the loss. */ }
      }
      if (dead.token !== null) await removeIfCurrent(dead.token);
    });
  } catch {
    // The native read failed, so a photo may exist: keep the record for recovery and say nothing.
    outcome = 'kept';
  } finally {
    if (flight === dead) {
      flight = null;
      // Native's own open flag is stale after any abandoned launch, whatever happened to the photo.
      staleRefusal = true;
      if (outcome !== 'lost') dead.keepRecord = true;
      dead.abandon();
    }
  }
  return outcome;
}

/** Opens the picker; the first launch after an abandoned one retries once if native refused it without leaving the app. */
async function openOnce<T extends { canceled: boolean }>(open: () => Promise<T>, mine: Flight): Promise<T> {
  if (!staleRefusal) return open();
  staleRefusal = false;
  let left = false;
  const subscription = AppState.addEventListener('change', (state) => { if (state !== 'active') left = true; });
  mine.release = () => { mine.release = undefined; subscription.remove(); };
  try {
    const first = await open();
    // A picker that really opened takes the app out of the foreground; a refusal returns without that.
    return first.canceled && !left ? await open() : first;
  } finally {
    mine.release?.();
  }
}

/**
 * The one way to open a picker. expo-image-picker refuses a launch (resolving cancelled) only
 * while an earlier one is unsettled, and a pending native result never belongs to a launch that
 * is still unsettled in this runtime. So a launch made while another is in flight is refused here
 * first: nothing is written and nothing is opened, and the earlier record stays untouched.
 * A photo kept for its own flow after a recreation (stored with its record) also refuses the launch until that flow claims it. Otherwise the old pending result is drained, the new record is written before the native call,
 * and the record is removed again once the call settles (if no later launch has replaced it).
 */
export async function launchPicker<T extends { canceled: boolean }>(launch: PickerLaunch, open: () => Promise<T>): Promise<T> {
  if (flight) return { canceled: true, assets: null } as unknown as T;
  let abandon: () => void = () => undefined;
  const abandoned = new Promise<T>((resolve) => { abandon = () => resolve({ canceled: true, assets: null } as unknown as T); });
  const mine: Flight = { launch, token: null, abandon };
  flight = mine;
  try {
    mine.token = await serialized(async () => {
      // A photo kept for its own flow outlives every other launch until that flow claims it.
      if ((await readStored())?.result) return null;
      await ImagePicker.getPendingResultAsync();
      await removeRecord();
      const created = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      await AsyncStorage.setItem(PICKER_LAUNCH_KEY, JSON.stringify({ ...launch, token: created }));
      return created;
    });
    if (mine.token === null) return { canceled: true, assets: null } as unknown as T;
    const native = openOnce(open, mine);
    native.catch(() => undefined);
    return await Promise.race([native, abandoned]);
  } finally {
    mine.release?.();
    // A marker that cannot be removed must not replace the picker's own result or error: the next
    // launch overwrites it, and it holds no result of its own.
    try {
      if (mine.token !== null && !mine.keepRecord) {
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
    const result = stored.result ?? ((await ImagePicker.getPendingResultAsync()) as ImagePicker.ImagePickerResult | null);
    await removeIfCurrent(stored.token);
    return { kind: 'mine', launch: stored.launch as Extract<PickerLaunch, { flow: F }>, result };
  });
}
