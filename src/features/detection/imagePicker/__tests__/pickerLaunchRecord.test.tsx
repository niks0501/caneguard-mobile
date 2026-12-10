import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { AppState } from 'react-native';

import { launchFollowupPicker } from '@/features/farmer-care/services/followupPickerRecovery';
import { pickScanImage } from '@/features/detection/imagePicker/pickScanImage';
import {
  launchPicker,
  PICKER_LAUNCH_KEY,
  claimPickerLaunch,
  readPickerLaunch,
} from '@/features/detection/imagePicker/pickerLaunchRecord';

jest.mock('expo-image-picker', () => ({
  CameraType: { back: 'back' },
  getPendingResultAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
}));

const photo = { canceled: false, assets: [{ uri: 'file:///picker/leaf.jpg', width: 640, height: 480 }] } as ImagePicker.ImagePickerResult;
const respond = { flow: 'respond', owner: 'farmer-a', inquiryId: 'inquiry-1', roundId: 'round-1' } as const;

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(photo);
});

// A record left by a process Android killed: no picker is open in this runtime.
const leftover = (launch: object) => AsyncStorage.setItem(PICKER_LAUNCH_KEY, JSON.stringify({ ...launch, token: 'dead-process' }));
const stored = async () => JSON.parse((await AsyncStorage.getItem(PICKER_LAUNCH_KEY)) as string) as Record<string, unknown> | null;
const scan = { flow: 'scan', sourceType: 'gallery', followUpOf: null } as const;
const refused = { canceled: true, assets: null } as ImagePicker.ImagePickerResult;
const cancelled = { canceled: true, assets: null } as ImagePicker.ImagePickerResult;

// A failed assertion must not leave a mocked picker open for the next case: every opened picker is settled here.
const opened_: { settle: () => void; run: Promise<unknown> }[] = [];
afterEach(async () => {
  jest.useRealTimers();
  for (const picker of opened_.splice(0)) { picker.settle(); await picker.run.catch(() => undefined); }
});

// Starts a launch whose native call stays open until `settle` is called; `started` resolves when the mocked picker is opened.
function openPicker(launch: Parameters<typeof launchPicker>[0], native = jest.fn()) {
  let settle: (value: ImagePicker.ImagePickerResult | Error) => void = () => undefined;
  let started: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => { started = resolve; });
  const run = launchPicker(launch, () => { native(); started(); return new Promise<ImagePicker.ImagePickerResult>((resolve, reject) => { settle = (value) => (value instanceof Error ? reject(value) : resolve(value)); }); });
  opened_.push({ settle: () => settle(cancelled), run });
  return { run, settle: (value: ImagePicker.ImagePickerResult | Error) => settle(value), started: () => opened, native };
}

// CAW-143 review: Android keeps one pending result, so one launch record names its owner.
it('lets Scan leave a Respond launch and its photo for Respond recovery', async () => {
  await leftover(respond);
  expect(await claimPickerLaunch('scan')).toEqual({ kind: 'other' });
  expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
  expect(await claimPickerLaunch('respond')).toMatchObject({ kind: 'mine', launch: respond, result: photo });
  expect(await readPickerLaunch()).toBeNull();
});

it('does not hand a Scan photo to Respond recovery', async () => {
  await leftover({ flow: 'scan', sourceType: 'camera', followUpOf: 'scan-9' });
  expect(await claimPickerLaunch('respond')).toEqual({ kind: 'other' });
  expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
  expect(await claimPickerLaunch('scan')).toMatchObject({ kind: 'mine', launch: { followUpOf: 'scan-9', sourceType: 'camera' } });
});

it('drops a Field Validation launch without giving its photo to Scan', async () => {
  await leftover({ flow: 'validation' });
  expect(await claimPickerLaunch('scan')).toEqual({ kind: 'other' });
  expect(await readPickerLaunch()).toBeNull();
});

it('hands an unmarked result back unverified instead of attaching it', async () => {
  expect(await claimPickerLaunch('scan')).toEqual({ kind: 'none', result: photo });
});

// CAW-143 review: Respond must not consume an unmarked result before Scan can warn about it.
it('leaves an unmarked result unread for Scan when Respond recovery runs first', async () => {
  expect(await claimPickerLaunch('respond')).toEqual({ kind: 'none', result: null });
  expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
  expect(await claimPickerLaunch('scan')).toEqual({ kind: 'none', result: photo });
});


// CAW-184 design: the record is on disk before the native picker opens, and gone after it settles.
it('writes the launch record before the native picker opens and removes it once it settles', async () => {
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  let onDisk: Record<string, unknown> | null = null;
  const result = await launchPicker(respond, async () => { onDisk = await stored(); return cancelled; });
  expect(onDisk).toMatchObject(respond);
  expect(result).toBe(cancelled);
  expect(await stored()).toBeNull();
});

it('drops an older launch record and its pending photo before a new pick opens', async () => {
  await leftover(respond);
  let onDisk: Record<string, unknown> | null = null;
  await launchPicker(scan, async () => { onDisk = await stored(); return cancelled; });
  expect(ImagePicker.getPendingResultAsync).toHaveBeenCalledTimes(1);
  expect(onDisk).toMatchObject(scan);
});

it('opens nothing and keeps the old record when the old pending result cannot be read', async () => {
  await leftover(respond);
  jest.mocked(ImagePicker.getPendingResultAsync).mockRejectedValueOnce(new Error('native read failed'));
  const native = jest.fn();
  await expect(launchPicker({ flow: 'validation' }, async () => { native(); return cancelled; })).rejects.toThrow('native read failed');
  expect(native).not.toHaveBeenCalled();
  expect(await readPickerLaunch()).toEqual(respond);
  // The failed drain released the launch: the next pick opens.
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  await expect(launchPicker(scan, async () => cancelled)).resolves.toBe(cancelled);
});

it('opens the next pick after the earlier one was cancelled and after one that rejected', async () => {
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  await launchPicker(respond, async () => cancelled);
  const first = openPicker(respond);
  await first.started();
  first.settle(new Error('no activity'));
  await expect(first.run).rejects.toThrow('no activity');
  expect(await readPickerLaunch()).toBeNull();
  const next = openPicker(scan);
  await next.started();
  expect(next.native).toHaveBeenCalledTimes(1);
  next.settle(cancelled);
  await next.run;
});

it('opens one picker when a pick is tapped twice at once', async () => {
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  const native = jest.fn();
  const first = openPicker(respond, native);
  const second = launchPicker(respond, async () => { native(); return cancelled; });
  await expect(second).resolves.toEqual({ canceled: true, assets: null });
  await first.started();
  first.settle(cancelled);
  await first.run;
  expect(native).toHaveBeenCalledTimes(1);
});

// CAW-143 review: expo-image-picker 58 refuses a launch made while another is open by resolving
// { canceled: true, assets: null }. The refused launch must not touch the first picker's record.
const paths = {
  'Scan camera': () => pickScanImage('camera'),
  'Scan gallery': () => pickScanImage('gallery'),
  'Respond camera': () => launchFollowupPicker({ owner: 'farmer-b', inquiryId: 'i-2', roundId: 'r-2' }, () => ImagePicker.launchCameraAsync({})),
  'Respond gallery': () => launchFollowupPicker({ owner: 'farmer-b', inquiryId: 'i-2', roundId: 'r-2' }, () => ImagePicker.launchImageLibraryAsync({})),
  'Field Validation camera': () => launchPicker({ flow: 'validation' }, () => ImagePicker.launchCameraAsync({})),
  'Field Validation gallery': () => launchPicker({ flow: 'validation' }, () => ImagePicker.launchImageLibraryAsync({})),
} as const;

it.each(Object.keys(paths) as (keyof typeof paths)[])(
  'refuses %s while an earlier picker is open, so the first photo reaches its draft',
  async (name) => {
    jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
    jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({ granted: true, canAskAgain: true } as never);
    jest.mocked(ImagePicker.launchCameraAsync).mockResolvedValue(refused);
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue(refused);
    const first = openPicker(respond);
    await first.started();
    const before = await AsyncStorage.getItem(PICKER_LAUNCH_KEY);
    const setItem = jest.spyOn(AsyncStorage, 'setItem');
    setItem.mockClear();
    jest.mocked(ImagePicker.getPendingResultAsync).mockClear();

    await paths[name]();

    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(PICKER_LAUNCH_KEY)).toBe(before);
    expect(await claimPickerLaunch('scan')).toEqual({ kind: 'other' });
    expect(await claimPickerLaunch('respond')).toEqual({ kind: 'other' });
    expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
    first.settle(cancelled);
    await first.run;
  },
);

// When Android kills the whole process, the launch record survives on disk and a fresh runtime
// claims it through the owner-scoped recovery of the flow that started it.
it('keeps a launch record across a process kill and hands a fresh runtime its own flow', async () => {
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  type Record_ = typeof import('@/features/detection/imagePicker/pickerLaunchRecord');
  const runtime = (): Record_ => {
    let loaded!: Record_;
    jest.isolateModules(() => {
      jest.doMock('@react-native-async-storage/async-storage', () => AsyncStorage);
      jest.doMock('expo-image-picker', () => ImagePicker);
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh module registry needs a synchronous require
      loaded = require('@/features/detection/imagePicker/pickerLaunchRecord');
    });
    return loaded;
  };
  // The first runtime's launch never settles: Android killed the process.
  const opened = new Promise<void>((resolve) => {
    void runtime().launchPicker(respond, () => { resolve(); return new Promise<ImagePicker.ImagePickerResult>(() => undefined); });
  });
  await opened;
  expect(await stored()).toMatchObject(respond);
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(photo);
  expect(await runtime().claimPickerLaunch('respond')).toMatchObject({ kind: 'mine', launch: respond, result: photo });
  jest.dontMock('@react-native-async-storage/async-storage');
  jest.dontMock('expo-image-picker');
});

// CAW-182 lifecycle finding, observed on an Android 15 emulator with Don't keep activities on: the activity is
// destroyed and recreated in the same JavaScript runtime, the app root mounts again, the original native call never
// settles, the pending slot is empty and the photo is lost. A normal return never remounts the root.
describe('after Android recreates the activity in the same runtime', () => {
  type Record_ = typeof import('@/features/detection/imagePicker/pickerLaunchRecord');
  function freshRuntime() {
    let loaded!: Record_;
    jest.isolateModules(() => {
      jest.doMock('@react-native-async-storage/async-storage', () => AsyncStorage);
      jest.doMock('expo-image-picker', () => ImagePicker);
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh module registry needs a synchronous require
      loaded = require('@/features/detection/imagePicker/pickerLaunchRecord');
    });
    return loaded;
  }
  // The first launch stays open until `settle`. `opened` resolves once the mocked picker is open; `outcome` is what its caller receives.
  function openLaunch(runtime: Record_, launch: Parameters<typeof launchPicker>[0]) {
    let settle: (value: ImagePicker.ImagePickerResult) => void = () => undefined;
    let opened!: Promise<void>;
    let outcome!: Promise<ImagePicker.ImagePickerResult>;
    opened = new Promise<void>((resolve) => {
      outcome = runtime.launchPicker(launch, () => { resolve(); return new Promise<ImagePicker.ImagePickerResult>((done) => { settle = done; }); });
    });
    return { opened, outcome, settle: (value: ImagePicker.ImagePickerResult) => settle(value) };
  }
  beforeEach(() => { jest.useFakeTimers(); jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null); });
  afterEach(() => {
    jest.dontMock('@react-native-async-storage/async-storage');
    jest.dontMock('expo-image-picker');
  });

  it('never abandons a normal return, however slowly the picker comes back', async () => {
    const runtime = freshRuntime();
    const launch = openLaunch(runtime, respond);
    await launch.opened;
    // The emulator's camera returned about 7 s after the app was in front again.
    await jest.advanceTimersByTimeAsync(60_000);
    const refusedCall = jest.fn();
    await runtime.launchPicker(scan, async () => { refusedCall(); return cancelled; });
    expect(refusedCall).not.toHaveBeenCalled();
    expect(await stored()).toMatchObject(respond);
    launch.settle(photo);
    await expect(launch.outcome).resolves.toEqual(photo);
    expect(await stored()).toBeNull();
    // The root mounting later, with nothing in flight, is not a loss.
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'none' });
  });

  it('settles the waiting caller as cancelled and frees later picks, Scan included, when the root mounts again', async () => {
    const runtime = freshRuntime();
    const lost = openLaunch(runtime, respond);
    await lost.opened;
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'lost' });
    await expect(lost.outcome).resolves.toEqual({ canceled: true, assets: null });
    expect(await stored()).toBeNull();
    const next = jest.fn();
    await runtime.launchPicker(scan, async () => { next(); return cancelled; });
    // The first launch after a loss absorbs native's one stale refusal, so it opens twice.
    expect(next).toHaveBeenCalledTimes(2);
    // The loss is reported once: the guard is free, so a second mount reports nothing.
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'none' });
  });

  it('gives no photo to any draft: a pending result left behind is unverified, never attached', async () => {
    const runtime = freshRuntime();
    const lost = openLaunch(runtime, respond);
    await lost.opened;
    // The slot is empty when the loss is confirmed, so the record is removed.
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'lost' });
    await lost.outcome;
    // A result that turns up in the slot afterwards carries no launch marker.
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(photo);
    // Respond cannot attach it and leaves it unread; Scan can only report it as unverified.
    expect(await runtime.claimPickerLaunch('respond')).toEqual({ kind: 'none', result: null });
    expect(await runtime.claimPickerLaunch('scan')).toEqual({ kind: 'none', result: photo });
  });

  it('frees the guard for a launch with nothing to recover', async () => {
    const runtime = freshRuntime();
    const lost = openLaunch(runtime, { flow: 'validation' });
    await lost.opened;
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'lost' });
    await expect(lost.outcome).resolves.toEqual({ canceled: true, assets: null });
    expect(await stored()).toBeNull();
  });

  it('keeps a photo found when the activity was recreated for its own draft and reports no loss', async () => {
    const runtime = freshRuntime();
    const launch = openLaunch(runtime, respond);
    await launch.opened;
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'kept' });
    await expect(launch.outcome).resolves.toEqual({ canceled: true, assets: null });
    // Recovery, not the abandoned caller, receives the photo; the native slot is read once and the launch record is gone.
    expect(await runtime.claimPickerLaunch('respond', respond.owner)).toMatchObject({ kind: 'mine', launch: respond, result: photo, rescued: true });
    expect(ImagePicker.getPendingResultAsync).toHaveBeenCalledTimes(1);
    expect(await stored()).toBeNull();
    // The photo stays until Respond has saved its managed copy and completes it.
    expect(await runtime.claimPickerLaunch('respond', respond.owner)).toMatchObject({ kind: 'mine', result: photo, rescued: true });
    await runtime.completePickerRescue(respond);
    expect(await runtime.claimPickerLaunch('respond', respond.owner)).toMatchObject({ kind: 'none' });
  });

  it('keeps the record and reports no loss when the pending slot cannot be read', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockRejectedValue(new Error('native read failed'));
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'kept' });
    expect(await stored()).toMatchObject(respond);
  });

  it('opens the first retry after a lost launch although native refuses it once without leaving the app', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    await runtime.abandonLaunchOnRootMount();
    const native = jest.fn().mockResolvedValueOnce({ canceled: true, assets: null }).mockResolvedValueOnce(photo);
    await expect(runtime.launchPicker(respond, native)).resolves.toEqual(photo);
    expect(native).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a cancel the farmer made inside a picker that opened', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    await runtime.abandonLaunchOnRootMount();
    let handler: (state: string) => void = () => undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_event: string, listener: (state: string) => void) => { handler = listener; return { remove: jest.fn() }; }) as never);
    const native = jest.fn(async () => { handler('background'); handler('active'); return cancelled; });
    await expect(runtime.launchPicker(respond, native)).resolves.toEqual(cancelled);
    expect(native).toHaveBeenCalledTimes(1);
    // Only the first retry is absorbed: later cancels are never repeated.
    const later = jest.fn(async () => cancelled);
    await runtime.launchPicker(respond, later);
    expect(later).toHaveBeenCalledTimes(1);
    jest.restoreAllMocks();
  });

  it('opens a launch once when nothing was lost', async () => {
    const runtime = freshRuntime();
    const native = jest.fn(async () => cancelled);
    await runtime.launchPicker(respond, native);
    expect(native).toHaveBeenCalledTimes(1);
  });

  it('does not treat a foreground return as a new root', async () => {
    const runtime = freshRuntime();
    let handler: (state: string) => void = () => undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_event: string, listener: (state: string) => void) => { handler = listener; return { remove: jest.fn() }; }) as never);
    const launch = openLaunch(runtime, respond);
    await launch.opened;
    handler('background');
    handler('active');
    await jest.advanceTimersByTimeAsync(30_000);
    const refusedCall = jest.fn();
    await runtime.launchPicker(scan, async () => { refusedCall(); return cancelled; });
    expect(refusedCall).not.toHaveBeenCalled();
    launch.settle(photo);
    await expect(launch.outcome).resolves.toEqual(photo);
    jest.restoreAllMocks();
  });

  it('does not treat a fresh process as a lost launch: a record left by a killed process is untouched', async () => {
    await leftover(respond);
    const runtime = freshRuntime();
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'none' });
    expect(await stored()).toMatchObject(respond);
    expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
    expect(await runtime.claimPickerLaunch('respond')).toMatchObject({ kind: 'mine', launch: respond });
  });

  it('keeps the rescued photo against other pickers and a process kill without blocking them', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'kept' });
    // Scan and Field Validation can pick at once, and the rescued photo is untouched.
    const competing = jest.fn();
    await runtime.launchPicker(scan, async () => { competing(); return cancelled; });
    await runtime.launchPicker({ flow: 'validation' }, async () => { competing(); return cancelled; });
    expect(competing).toHaveBeenCalledTimes(3);
    // The process dies before recovery claims it: a fresh runtime hands it to Respond only, and only until completed.
    const next = freshRuntime();
    expect(await next.claimPickerLaunch('scan')).not.toMatchObject({ kind: 'mine' });
    expect(await next.claimPickerLaunch('respond', respond.owner)).toMatchObject({ kind: 'mine', launch: respond, result: photo, rescued: true });
    expect(await next.claimPickerLaunch('respond', respond.owner)).toMatchObject({ kind: 'mine', result: photo });
  });

  it('leaves a Scan launch and its native result for Scan\'s own claim after the activity is recreated', async () => {
    const runtime = freshRuntime();
    const lost = openLaunch(runtime, { ...scan, followUpOf: 'record-9' });
    await lost.opened;
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(photo);
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'kept' });
    await lost.outcome;
    // Nothing was read or removed: Scan claims its own Check Again and photo; no other flow can.
    expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(runtime.PICKER_RESCUE_KEY)).toBeNull();
    expect(await runtime.claimPickerLaunch('respond', 'farmer-a')).toEqual({ kind: 'other' });
    expect(await runtime.claimPickerLaunch('scan')).toMatchObject({ kind: 'mine', launch: { followUpOf: 'record-9' }, result: photo });
  });

  it('reports a Field Validation photo as lost and keeps nothing', async () => {
    const runtime = freshRuntime();
    const lost = openLaunch(runtime, { flow: 'validation' });
    await lost.opened;
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(photo);
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'lost' });
    await lost.outcome;
    expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(runtime.PICKER_RESCUE_KEY)).toBeNull();
  });

  it('copies a rescued photo into managed storage when a saver is given and stores that copy', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    const saver = jest.fn(async () => 'file:///managed/rescued.jpg');
    await runtime.abandonLaunchOnRootMount(saver);
    expect(saver).toHaveBeenCalledWith('farmer-a', photo.assets?.[0].uri);
    expect(await runtime.claimPickerLaunch('respond', 'farmer-a')).toMatchObject({ rescued: true, managedUri: 'file:///managed/rescued.jpg' });
    expect(await runtime.listRescuedPhotoUris('farmer-a')).toEqual(['file:///managed/rescued.jpg']);
    expect(await runtime.listRescuedPhotoUris('farmer-b')).toEqual([]);
  });

  it('still keeps the photo when the managed copy fails, for recovery to copy later', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    await expect(runtime.abandonLaunchOnRootMount(async () => { throw new Error('disk full'); })).resolves.toMatchObject({ outcome: 'kept' });
    const claim = await runtime.claimPickerLaunch('respond', 'farmer-a');
    expect(claim).toMatchObject({ rescued: true, result: photo });
    expect(claim).not.toHaveProperty('managedUri', expect.anything());
  });

  it('scopes a rescued photo to its farmer and round, so neither overwrites nor leaks', async () => {
    const runtime = freshRuntime();
    const other = { ...respond, owner: 'farmer-b', roundId: 'round-7' } as const;
    for (const launch of [respond, other, { ...respond, roundId: 'round-2' } as const]) {
      await openLaunch(runtime, launch).opened;
      jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
      await runtime.abandonLaunchOnRootMount();
    }
    expect(await runtime.claimPickerLaunch('respond', 'farmer-c')).not.toMatchObject({ kind: 'mine' });
    expect(await runtime.claimPickerLaunch('respond', 'farmer-b')).toMatchObject({ kind: 'mine', launch: other });
    await runtime.completePickerRescue(other);
    expect(await runtime.claimPickerLaunch('respond', 'farmer-b')).not.toMatchObject({ kind: 'mine' });
    // Farmer A's two rounds survived the other farmer's completion.
    await runtime.completePickerRescue(respond);
    expect(await runtime.claimPickerLaunch('respond', 'farmer-a')).toMatchObject({ kind: 'mine', launch: { roundId: 'round-2' } });
    expect(await runtime.discardRescuedPhotos('farmer-a')).toEqual([]);
    expect(await runtime.claimPickerLaunch('respond', 'farmer-a')).not.toMatchObject({ kind: 'mine' });
  });

  it('names the farmer whose launch was lost, not whoever is signed in later', async () => {
    const runtime = freshRuntime();
    runtime.setPickerSessionOwner('farmer-a');
    await openLaunch(runtime, { flow: 'validation' }).opened;
    runtime.setPickerSessionOwner('farmer-b');
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toEqual({ outcome: 'lost', owner: 'farmer-a' });
  });

  it('does not reopen a picker when the abandoned first attempt settles late over a newer launch', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    await runtime.abandonLaunchOnRootMount();
    let lateSettle: (value: ImagePicker.ImagePickerResult) => void = () => undefined;
    const first = jest.fn(() => new Promise<ImagePicker.ImagePickerResult>((resolve) => { lateSettle = resolve; }));
    const retry = runtime.launchPicker(respond, first);
    await jest.advanceTimersByTimeAsync(10);
    // A second recreation abandons it; a newer launch takes ownership; then the stale first call returns cancelled.
    await runtime.abandonLaunchOnRootMount();
    const newer = openLaunch(runtime, scan);
    await newer.opened;
    lateSettle(cancelled);
    await retry;
    await jest.advanceTimersByTimeAsync(10);
    expect(first).toHaveBeenCalledTimes(1);
    newer.settle(cancelled);
  });

  it.each([
    ['a kept photo', async () => { jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null); }, 'kept'],
    ['a failed pending read', async () => { jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockRejectedValue(new Error('native read failed')); }, 'kept'],
  ] as const)('opens the first retry after %s although native refuses it once', async (_name, arrange, expected) => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    await arrange();
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: expected });
    // Recovery claims the photo; a pending read that fails is retried by it and succeeds here.
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(null);
    const native = jest.fn().mockResolvedValueOnce({ canceled: true, assets: null }).mockResolvedValueOnce(photo);
    await expect(runtime.launchPicker(respond, native)).resolves.toEqual(photo);
    expect(native).toHaveBeenCalledTimes(2);
  });

  it('removes the retry listener when a second recreation abandons the retry', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    await runtime.abandonLaunchOnRootMount();
    const remove = jest.fn();
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((() => ({ remove })) as never);
    const retry = runtime.launchPicker(respond, () => new Promise<ImagePicker.ImagePickerResult>(() => undefined));
    await jest.advanceTimersByTimeAsync(10);
    await runtime.abandonLaunchOnRootMount();
    await expect(retry).resolves.toEqual({ canceled: true, assets: null });
    expect(remove).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

it('keeps the record when the native read fails so recovery can retry', async () => {
  await leftover(respond);
  jest.mocked(ImagePicker.getPendingResultAsync).mockRejectedValueOnce(new Error('native read failed'));
  await expect(claimPickerLaunch('respond')).rejects.toThrow('native read failed');
  expect(await readPickerLaunch()).toEqual(respond);
  expect(await claimPickerLaunch('respond')).toMatchObject({ kind: 'mine', result: photo });
});

// A marker that cannot be removed must not turn a picked photo into a picker error.
it('returns the picked photo when removing the launch record fails', async () => {
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  const result = launchPicker(respond, async () => { jest.spyOn(AsyncStorage, 'removeItem').mockRejectedValueOnce(new Error('storage failed')); return photo; });
  await expect(result).resolves.toBe(photo);
  // The failed cleanup released the guard: the next pick opens.
  await AsyncStorage.clear();
  await expect(launchPicker(scan, async () => cancelled)).resolves.toBe(cancelled);
});

// CAW-138 keeps Scan unchanged: an upgrade must still read the shipped marker.
it('reads the Scan marker written by the previous build', async () => {
  await AsyncStorage.setItem('@caneguard/model-v0/pending-picker-source', JSON.stringify({ followUpOf: 'scan-7', sourceType: 'camera' }));
  expect(await claimPickerLaunch('scan')).toMatchObject({ kind: 'mine', launch: { followUpOf: 'scan-7', sourceType: 'camera' }, result: photo });
  expect(await AsyncStorage.getItem('@caneguard/model-v0/pending-picker-source')).toBeNull();
  await AsyncStorage.setItem('@caneguard/model-v0/pending-picker-source', 'gallery');
  expect(await claimPickerLaunch('scan')).toMatchObject({ kind: 'mine', launch: { followUpOf: null, sourceType: 'gallery' } });
});
