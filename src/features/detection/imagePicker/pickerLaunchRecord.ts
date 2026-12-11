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
  | { flow: 'scan'; sourceType: ScanSourceType; followUpOf: string | null; /** The signed-in user who launched it; null when none was known. */ owner?: string | null }
  | { flow: 'respond'; owner: string; inquiryId: string; roundId: string }
  | { flow: 'validation' };

export type PickerFlow = PickerLaunch['flow'];

type Stored = { launch: PickerLaunch; token: string | null; /** Written by an earlier build, which recorded no owner. */ legacy?: boolean };

function parseLaunch(parsed: Record<string, unknown> | null): PickerLaunch | null {
  if (!parsed || typeof parsed !== 'object') return null;
  if (parsed.flow === 'validation') return { flow: 'validation' };
  if (parsed.flow === 'scan' && (parsed.sourceType === 'camera' || parsed.sourceType === 'gallery')) {
    return {
      flow: 'scan',
      sourceType: parsed.sourceType,
      followUpOf: typeof parsed.followUpOf === 'string' && parsed.followUpOf.length > 0 ? parsed.followUpOf : null,
      owner: typeof parsed.owner === 'string' && parsed.owner.length > 0 ? parsed.owner : null,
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
  if (value === 'camera' || value === 'gallery') return { launch: { flow: 'scan', sourceType: value, followUpOf: null }, token: null, legacy: true };
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown> | null;
    const launch = parseLaunch(parsed ? { ...parsed, flow: 'scan' } : null);
    return launch ? { launch, token: null, legacy: true } : null;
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
  /** The signed-in farmer when the launch started, so only that session is told of a loss. */
  owner: string | null;
  /** Set when the record must outlive the abandoned call because the native pending read failed. */
  keepRecord?: boolean;
  /** Whether the native call has returned; an abandoned launch whose call never returns leaves expo's open flag set. */
  nativeState?: { settled: boolean };
};

/** The launch accepted and not yet settled in this runtime. */
let flight: Flight | null = null;

/**
 * An abandoned launch whose native call has not returned leaves expo-image-picker's own open flag set: its next
 * launch comes back cancelled without opening anything, after the permission step, so the app was paused by then
 * and cannot tell this refusal from a picker the farmer cancelled. The next launch absorbs that one refusal.
 */
let staleOpen: { settled: boolean } | null = null;

export type RootMountOutcome = 'none' | 'kept' | 'lost';
export type RootMountResult = { outcome: RootMountOutcome; owner: string | null };

/** The signed-in farmer's id, set by the app root so a launch remembers whose it was. */
let sessionOwner: string | null = null;
export function setPickerSessionOwner(owner: string | null): void { sessionOwner = owner; }

/**
 * Photos found for Respond launches when Android recreated the activity. They are kept apart from the
 * launch record, so no other launch can clear them, one entry per farmer, request and round, until
 * Respond recovery has committed the photo to its draft and calls completePickerRescue. When the
 * app root supplies a saver the photo is copied into managed storage at once (managedUri), because
 * the picker's cache file may be evicted before the farmer returns. Scan and Field Validation
 * photos are not retained here: Scan's own owner-checked claim still reads the native slot, and a
 * Field Validation photo is retaken.
 */
export const PICKER_RESCUE_KEY = '@caneguard/rescued-picker-photo';
type RespondLaunch = Extract<PickerLaunch, { flow: 'respond' }>;
export type Rescue = { id: string; launch: RespondLaunch; result: ImagePicker.ImagePickerResult; managedUri?: string; /** When the photo was read from the native slot; the newest choice for a draft wins. */ at: number };
type RescueMap = Record<string, Rescue>;

const rescueName = (launch: RespondLaunch) => JSON.stringify([launch.owner, launch.inquiryId, launch.roundId]);
let lastStamp = 0;
/** Strictly increasing, so two photos for one draft are always ordered. */
const stamp = () => (lastStamp = Math.max(lastStamp + 1, Date.now()));
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** Where the raw text of an index that could not be parsed is kept, never overwritten. */
export const PICKER_RESCUE_UNREADABLE_KEY = '@caneguard/rescued-picker-photo.unreadable';

/**
 * The stored rescues. An index that cannot be read at all (storage failure) throws, never reads as
 * empty. One whose text is malformed is set aside whole under PICKER_RESCUE_UNREADABLE_KEY and a fresh
 * index starts, so entries are never overwritten and one bad write cannot block pickers for good;
 * cleanup protects only the copies the set-aside text names for that farmer, and removing a farmer's local
 * data drops set-aside text that names only them.
 */
async function readRescues(): Promise<RescueMap> {
  const raw = await AsyncStorage.getItem(PICKER_RESCUE_KEY);
  const map: RescueMap = {};
  if (raw === null) return map;
  let parsed: Record<string, unknown> | null = null;
  try { parsed = JSON.parse(raw) as Record<string, unknown> | null; } catch { parsed = null; }
  if (!parsed || typeof parsed !== 'object') {
    // An archive that cannot be read throws here, before anything is written, so older set-aside text is never replaced.
    const kept = await readSetAside();
    await AsyncStorage.setItem(PICKER_RESCUE_UNREADABLE_KEY, JSON.stringify([...kept, raw]));
    await AsyncStorage.removeItem(PICKER_RESCUE_KEY);
    return map;
  }
  for (const [name, value] of Object.entries(parsed)) {
    const entry = value as { id?: unknown; at?: unknown; launch?: Record<string, unknown>; result?: unknown; managedUri?: unknown } | null;
    const launch = parseLaunch(entry?.launch ?? null);
    if (launch?.flow === 'respond' && entry?.result && typeof entry.result === 'object') {
      map[name] = {
        id: typeof entry.id === 'string' ? entry.id : name,
        at: typeof entry.at === 'number' ? entry.at : 0,
        launch,
        result: entry.result as ImagePicker.ImagePickerResult,
        ...(typeof entry.managedUri === 'string' ? { managedUri: entry.managedUri } : {}),
      };
    }
  }
  return map;
}

async function writeRescues(map: RescueMap): Promise<void> {
  if (Object.keys(map).length === 0) await AsyncStorage.removeItem(PICKER_RESCUE_KEY);
  else await AsyncStorage.setItem(PICKER_RESCUE_KEY, JSON.stringify(map));
}

/** Puts the entry in the map unless a newer photo for the same farmer, request and round is already there. */
function mergeNewest(map: RescueMap, entry: Rescue): boolean {
  const name = rescueName(entry.launch);
  if ((map[name]?.at ?? -1) > entry.at) return false;
  map[name] = entry;
  return true;
}

async function addRescue(entry: Rescue): Promise<void> {
  const map = await readRescues();
  // A newer photo for this draft is already stored: nothing to write.
  if (mergeNewest(map, entry)) await writeRescues(map);
}

/**
 * Results already read out of Android's native slot (which clears on read) but not yet stored in the
 * index, by launch id. Held in memory only until its write succeeds, which a failed write retries on the
 * next list; a competing launch that retires the marker writes the entry first, to the index (or a fresh
 * one when the old text was malformed). Only a failing storage layer leaves a photo in memory alone.
 */
const staged = new Map<string, Rescue>();

export type RescueSaver = (owner: string, sourceUri: string) => Promise<string>;
/** Copies a rescued photo's bytes into the farmer's managed storage; set by the Respond flow's owner. */
let rescueSaver: RescueSaver | null = null;
export function setPickerRescueSaver(saver: RescueSaver | null): void { rescueSaver = saver; }

/** The photo's bytes go to managed storage before anything retires the marker; a failed copy leaves the cache uri for recovery to copy. */
async function withManagedCopy(entry: Rescue, saveManaged?: RescueSaver): Promise<Rescue> {
  const save = saveManaged ?? rescueSaver;
  const asset = entry.result.canceled ? null : entry.result.assets?.[0];
  if (entry.managedUri || !save || !asset) return entry;
  try { return { ...entry, managedUri: await save(entry.launch.owner, asset.uri) }; } catch { return entry; }
}

/** Every rescued photo of this farmer, each its own launch: the stored index plus any held in memory. */
export function listPickerRescues(owner: string): Promise<Rescue[]> {
  return serialized(async () => {
    let indexed: Rescue[] = [];
    let failure: unknown = null;
    try {
      const map = await readRescues();
      for (const [id, entry] of staged) {
        if (entry.launch.owner !== owner) continue;
        try { if (mergeNewest(map, entry)) await writeRescues(map); staged.delete(id); } catch { /* Retried on the next pass. */ }
      }
      indexed = Object.values(map).filter((entry) => entry.launch.owner === owner);
    } catch (error) { failure = error; }
    if (failure) {
      const held = [...staged.values()].filter((entry) => entry.launch.owner === owner);
      if (held.length === 0) throw failure;
      return held;
    }
    return indexed;
  });
}

/** Called once the rescue is in its draft or definitively unusable; removes only that launch's entry. */
export function completePickerRescue(rescue: Pick<Rescue, 'launch' | 'id'>): Promise<void> {
  return serialized(async () => {
    if (staged.get(rescue.id)?.launch.owner === rescue.launch.owner) staged.delete(rescue.id);
    const map = await readRescues();
    const name = rescueName(rescue.launch);
    if (map[name]?.id !== rescue.id) return;
    delete map[name];
    await writeRescues(map);
  });
}

/** Records the managed copy of a rescued photo before anything else depends on it. */
export function recordRescueCopy(rescue: Pick<Rescue, 'launch' | 'id'>, managedUri: string): Promise<void> {
  return serialized(async () => {
    const held = staged.get(rescue.id);
    if (held) staged.set(rescue.id, { ...held, managedUri });
    const map = await readRescues();
    const name = rescueName(rescue.launch);
    if (map[name]?.id !== rescue.id) return;
    map[name] = { ...map[name], managedUri };
    await writeRescues(map);
  });
}

/**
 * Moves a stored Respond launch's native result into the rescue index, with its bytes in managed
 * storage, then returns it. Strict (recovery): the slot is only read once the index is known to be
 * readable. Tolerant (a competing launch): the slot is read regardless and the photo is held in
 * memory when the index cannot take it, so an unreadable index never blocks an unrelated picker.
 */
async function rescueStoredRespond(stored: Stored & { launch: RespondLaunch }, tolerant = false): Promise<ImagePicker.ImagePickerResult | null> {
  const id = stored.token ?? rescueName(stored.launch);
  const pending = staged.get(id);
  let result: ImagePicker.ImagePickerResult | null;
  if (pending) result = pending.result;
  else {
    if (!tolerant) await readRescues();
    result = (await ImagePicker.getPendingResultAsync()) as ImagePicker.ImagePickerResult | null;
  }
  if (result && !result.canceled) {
    const entry = await withManagedCopy(pending ?? { id, at: stamp(), launch: stored.launch, result });
    staged.set(id, entry);
    try { await addRescue(entry); staged.delete(id); } catch (error) { if (!tolerant) throw error; }
  }
  return result;
}

async function readSetAside(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(PICKER_RESCUE_UNREADABLE_KEY);
  if (raw === null) return [];
  // An archive that cannot be read says nothing about whose it is, so retention and removal both fail closed.
  let list: unknown;
  try { list = JSON.parse(raw); } catch { throw new Error('The set-aside picker index could not be read.'); }
  if (!Array.isArray(list)) throw new Error('The set-aside picker index could not be read.');
  if (!list.every((item) => typeof item === 'string')) throw new Error('The set-aside picker index could not be read.');
  return list as string[];
}

/** The farmers a set-aside text names, by owner field or managed photo path, found by pattern since it cannot be parsed. Retention and removal share this. */
const setAsideOwners = (raw: string): Set<string> => new Set([
  ...[...raw.matchAll(/"owner"\s*:\s*"([^"\\]*)"/g)].map((match) => match[1]),
  ...[...raw.matchAll(/\/followup-photos\/([^/"\\]+)\//g)].map((match) => match[1]),
]);

/** Managed copies of this farmer that set-aside index text still names; only those are protected, not other farmers' photos. */
async function setAsideCopies(owner: string): Promise<string[]> {
  const found: string[] = [];
  for (const raw of await readSetAside()) {
    for (const match of raw.matchAll(/"managedUri"\s*:\s*"([^"\\]+)"/g)) {
      if (match[1].includes(`/followup-photos/${owner}/`)) found.push(match[1]);
    }
  }
  return found;
}

/** Managed copies this farmer's rescued photos still need, so cleanup cannot delete them. Throws when the index cannot be read at all. */
export function listRescuedPhotoUris(owner: string): Promise<string[]> {
  return serialized(async () => {
    const held = [...staged.values()].filter((entry) => entry.launch.owner === owner && entry.managedUri).map((entry) => entry.managedUri as string);
    const indexed = await readRescues();
    return [...Object.values(indexed)
      .filter((entry) => entry.launch.owner === owner && entry.managedUri)
      .map((entry) => entry.managedUri as string), ...held, ...await setAsideCopies(owner)];
  });
}

/**
 * Drops everything one farmer has waiting - the index, photos held in memory and a pending Respond
 * launch marker - returning their managed copies for deletion, so removed data cannot come back.
 */
export function discardRescuedPhotos(owner: string): Promise<string[]> {
  return serialized(async () => {
    const uris: string[] = [];
    for (const [id, entry] of staged) {
      if (entry.launch.owner !== owner) continue;
      if (entry.managedUri) uris.push(entry.managedUri);
      staged.delete(id);
    }
    // Both steps run; any failure is thrown afterwards so removal is never reported complete.
    let failure: unknown = null;
    try {
      const stored = await readStored();
      if (stored?.launch.flow === 'respond' && stored.launch.owner === owner) await removeRecord();
    } catch (error) { failure = error; }
    try {
      const map = await readRescues();
      for (const [name, entry] of Object.entries(map)) {
        if (entry.launch.owner !== owner) continue;
        if (entry.managedUri) uris.push(entry.managedUri);
        delete map[name];
      }
      await writeRescues(map);
    } catch (error) { failure ??= error; }
    try {
      // Set-aside text that names only this farmer goes with their data; text naming anyone else stays for them.
      const all = await readSetAside();
      // Only text whose evidence names this farmer alone is theirs. Unknown ownership stays; mixed text cannot be split.
      const only = (raw: string) => { const names = setAsideOwners(raw); return names.size > 0 && [...names].every((name) => name === owner); };
      const remaining = all.filter((raw) => !only(raw));
      const shared = remaining.filter((raw) => setAsideOwners(raw).has(owner)).length;
      if (remaining.length !== all.length) {
        uris.push(...await setAsideCopies(owner));
        if (remaining.length === 0) await AsyncStorage.removeItem(PICKER_RESCUE_UNREADABLE_KEY);
        else await AsyncStorage.setItem(PICKER_RESCUE_UNREADABLE_KEY, JSON.stringify(remaining));
      }
      if (shared > 0) throw new Error('Set-aside picker text shared with another farmer could not be split.');
    } catch (error) { failure ??= error; }
    if (failure) throw failure;
    return uris;
  });
}

/**
 * Called once each time the app root mounts. A normal picker return never remounts the root, so a
 * launch still in flight when it mounts again means Android destroyed the activity while the
 * picker was open and recreated it in this same JavaScript runtime. Observed on an emulator with
 * Don't keep activities on: the original native call never settles and the photo was lost.
 * The waiting caller is settled as cancelled so its buttons work again. A Respond photo that the
 * pending slot does hold is kept for its draft ('kept', no message); a failed native read also
 * says nothing, since a photo may exist. Otherwise the record is removed and the launch is 'lost',
 * so the app can say once that the photo was not saved, to the farmer who started it.
 * 'none' means nothing was in flight: a fresh process, a foreground return or a rerender.
 */
export async function abandonLaunchOnRootMount(saveManaged?: RescueSaver): Promise<RootMountResult> {
  const dead = flight;
  if (!dead) return { outcome: 'none', owner: null };
  let outcome: RootMountOutcome = 'lost';
  await serialized(async () => {
    if (flight !== dead) { outcome = 'none'; return; }
    try {
      if (dead.launch.flow === 'scan') {
        // Scan's record and the native slot stay untouched: its own claim checks the signed-in
        // owner and keeps its Check Again, and a missing photo shows Scan's unverified warning.
        outcome = 'kept';
        dead.keepRecord = true;
      } else if (dead.launch.flow === 'respond') {
        const respond = dead.launch;
        // The native slot clears on read: leave it alone, and keep the record, while the index cannot be read.
        let indexReadable = true;
        try { await readRescues(); } catch { indexReadable = false; }
        if (!indexReadable) {
          outcome = 'kept';
          dead.keepRecord = true;
        } else {
          let readFailed = false;
          let found: ImagePicker.ImagePickerResult | null = null;
          try { found = (await ImagePicker.getPendingResultAsync()) as ImagePicker.ImagePickerResult | null; } catch { readFailed = true; }
          if (found && !found.canceled) {
            const entry = await withManagedCopy({ id: dead.token ?? rescueName(respond), at: stamp(), launch: respond, result: found }, saveManaged);
            staged.set(entry.id, entry);
            try { await addRescue(entry); staged.delete(entry.id); } catch { dead.keepRecord = true; }
            outcome = 'kept';
          } else if (readFailed) {
            outcome = 'kept';
            dead.keepRecord = true;
          }
        }
      }
      if (!dead.keepRecord && dead.token !== null) await removeIfCurrent(dead.token);
    } catch { /* The next launch overwrites the record. */ } finally {
      flight = null;
      // Native's own open flag is stale after any abandoned launch, whatever happened to the photo.
      staleOpen = dead.nativeState ?? null;
      dead.abandon();
    }
  });
  return { outcome, owner: dead.owner };
}

/** Opens the picker; the first launch after an abandoned one retries once, because native refused it. */
async function openOnce<T extends { canceled: boolean }>(open: () => Promise<T>, mine: Flight): Promise<T> {
  const stale = staleOpen;
  staleOpen = null;
  if (!stale || stale.settled) return open();
  let first: T;
  try {
    first = await open();
  } catch (error) {
    // Native rejected before it reached its open flag (permission refused, no camera app), so the old call still
    // holds the flag and the refusal is still owed to the next launch.
    if (!stale.settled && !staleOpen) staleOpen = stale;
    throw error;
  }
  // An abandoned call that settles late must not open a picker over a newer launch.
  return first.canceled && flight === mine ? await open() : first;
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
  let abandon: () => void = () => undefined;
  const abandoned = new Promise<T>((resolve) => { abandon = () => resolve({ canceled: true, assets: null } as unknown as T); });
  const mine: Flight = { launch, token: null, owner: sessionOwner, abandon };
  flight = mine;
  try {
    mine.token = await serialized(async () => {
      // An outstanding Respond photo is stored for its own farmer before anything drains the slot.
      const outstanding = await readStored();
      if (outstanding?.launch.flow === 'respond') await rescueStoredRespond(outstanding as Stored & { launch: RespondLaunch }, true);
      else await ImagePicker.getPendingResultAsync();
      await removeRecord();
      const created = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      await AsyncStorage.setItem(PICKER_LAUNCH_KEY, JSON.stringify({ ...launch, token: created }));
      return created;
    });
    const native = openOnce(open, mine);
    mine.nativeState = { settled: false };
    const state = mine.nativeState;
    native.then(() => { state.settled = true; }, () => { state.settled = true; });
    return await Promise.race([native, abandoned]);
  } finally {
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
 * that flow and, when the record names an owner, that owner: a different farmer's launch is left
 * unread and untouched. A validation launch has no recovery and is settled. The record is removed
 * only after the native read succeeds, so a failed read can be retried. A Respond photo is moved
 * into the rescue index before the record goes, so a stop right after still leaves a reusable photo.
 */
export function claimPickerLaunch<F extends PickerFlow>(flow: F, owner?: string | null): Promise<PickerClaim<F>> {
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
    const launchOwner = stored.launch.owner ?? null;
    if (owner !== undefined && launchOwner !== null && launchOwner !== owner) return { kind: 'other' };
    // A current Scan marker that names no owner cannot be verified, so its photo is only reported, never attached.
    if (stored.launch.flow === 'scan' && launchOwner === null && !stored.legacy) {
      const unverified = (await ImagePicker.getPendingResultAsync()) as ImagePicker.ImagePickerResult | null;
      await removeIfCurrent(stored.token);
      return { kind: 'none', result: unverified };
    }
    const result = stored.launch.flow === 'respond'
      ? await rescueStoredRespond(stored as Stored & { launch: RespondLaunch })
      : ((await ImagePicker.getPendingResultAsync()) as ImagePicker.ImagePickerResult | null);
    await removeIfCurrent(stored.token);
    return { kind: 'mine', launch: stored.launch as Extract<PickerLaunch, { flow: F }>, result };
  });
}
