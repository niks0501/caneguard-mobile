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
  getCameraPermissionsAsync: jest.fn(),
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
  await leftover({ flow: 'scan', sourceType: 'camera', followUpOf: 'scan-9', owner: 'farmer-a' });
  expect(await claimPickerLaunch('respond')).toEqual({ kind: 'other' });
  expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
  expect(await claimPickerLaunch('scan', 'farmer-a')).toMatchObject({ kind: 'mine', launch: { followUpOf: 'scan-9', sourceType: 'camera' } });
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
    jest.mocked(ImagePicker.getCameraPermissionsAsync).mockResolvedValue({ granted: true, canAskAgain: true } as never);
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
    const [rescue] = await runtime.listPickerRescues(respond.owner);
    expect(rescue).toMatchObject({ launch: respond, result: photo });
    expect(ImagePicker.getPendingResultAsync).toHaveBeenCalledTimes(1);
    expect(await stored()).toBeNull();
    // The photo stays until Respond has put it on its draft and completes that launch's entry.
    expect(await runtime.listPickerRescues(respond.owner)).toHaveLength(1);
    await runtime.completePickerRescue(rescue);
    expect(await runtime.listPickerRescues(respond.owner)).toEqual([]);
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

  // CAW-143 camera proof: native checks the camera permission before it refuses, so the permission screen has
  // always paused the app by the time the refusal returns; the pause cannot tell a refusal from a real picker.
  it('retries the refused first launch even though a permission screen took the app out of the foreground', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    await runtime.abandonLaunchOnRootMount();
    let handler: (state: string) => void = () => undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_event: string, listener: (state: string) => void) => { handler = listener; return { remove: jest.fn() }; }) as never);
    const native = jest.fn()
      .mockImplementationOnce(async () => { handler('background'); handler('active'); return cancelled; })
      .mockResolvedValueOnce(photo);
    await expect(runtime.launchPicker(respond, native)).resolves.toEqual(photo);
    expect(native).toHaveBeenCalledTimes(2);
    jest.restoreAllMocks();
  });

  // CAW-143 review: a first launch that native rejects (camera permission refused) never reached expo's open flag.
  it('still absorbs the refusal on the next launch when the first launch after a loss was rejected', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    await runtime.abandonLaunchOnRootMount();
    await expect(runtime.launchPicker(respond, jest.fn().mockRejectedValue(new Error('camera permission refused')))).rejects.toThrow('camera permission refused');
    const native = jest.fn().mockResolvedValueOnce(cancelled).mockResolvedValueOnce(photo);
    await expect(runtime.launchPicker(respond, native)).resolves.toEqual(photo);
    expect(native).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a cancel when the lost launch had already returned from native, so native refused nothing', async () => {
    const runtime = freshRuntime();
    const lost = openLaunch(runtime, respond);
    await lost.opened;
    await runtime.abandonLaunchOnRootMount();
    lost.settle(cancelled);
    await lost.outcome;
    const native = jest.fn(async () => cancelled);
    await expect(runtime.launchPicker(respond, native)).resolves.toEqual(cancelled);
    expect(native).toHaveBeenCalledTimes(1);
    // Only the first launch can be a refusal: later cancels are never repeated.
    const later = jest.fn(async () => cancelled);
    await runtime.launchPicker(respond, later);
    expect(later).toHaveBeenCalledTimes(1);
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
    expect(await next.listPickerRescues(respond.owner)).toMatchObject([{ launch: respond, result: photo }]);
    expect(await next.listPickerRescues(respond.owner)).toHaveLength(1);
  });

  it('leaves a Scan launch and its native result for Scan\'s own claim after the activity is recreated', async () => {
    const runtime = freshRuntime();
    const lost = openLaunch(runtime, { ...scan, followUpOf: 'record-9', owner: 'farmer-a' });
    await lost.opened;
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(photo);
    await expect(runtime.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'kept' });
    await lost.outcome;
    // Nothing was read or removed: Scan claims its own Check Again and photo; no other flow can.
    expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(runtime.PICKER_RESCUE_KEY)).toBeNull();
    expect(await runtime.claimPickerLaunch('respond', 'farmer-a')).toEqual({ kind: 'other' });
    expect(await runtime.claimPickerLaunch('scan', 'farmer-a')).toMatchObject({ kind: 'mine', launch: { followUpOf: 'record-9' }, result: photo });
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
    expect(await runtime.listPickerRescues('farmer-a')).toMatchObject([{ managedUri: 'file:///managed/rescued.jpg' }]);
    expect(await runtime.listRescuedPhotoUris('farmer-a')).toEqual(['file:///managed/rescued.jpg']);
    expect(await runtime.listRescuedPhotoUris('farmer-b')).toEqual([]);
  });

  it('still keeps the photo when the managed copy fails, for recovery to copy later', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    await expect(runtime.abandonLaunchOnRootMount(async () => { throw new Error('disk full'); })).resolves.toMatchObject({ outcome: 'kept' });
    const [rescue] = await runtime.listPickerRescues('farmer-a');
    expect(rescue).toMatchObject({ result: photo });
    expect(rescue).not.toHaveProperty('managedUri');
  });

  it('scopes a rescued photo to its farmer and launch, so neither overwrites nor leaks', async () => {
    const runtime = freshRuntime();
    const other = { ...respond, owner: 'farmer-b', roundId: 'round-7' } as const;
    const second = { ...respond, roundId: 'round-2' } as const;
    for (const launch of [respond, other, second]) {
      await openLaunch(runtime, launch).opened;
      jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
      await runtime.abandonLaunchOnRootMount();
    }
    expect(await runtime.listPickerRescues('farmer-c')).toEqual([]);
    const [theirs] = await runtime.listPickerRescues('farmer-b');
    expect(theirs).toMatchObject({ launch: other });
    expect((await runtime.listPickerRescues('farmer-a')).map((entry) => entry.launch.roundId).sort()).toEqual(['round-1', 'round-2']);
    await runtime.completePickerRescue(theirs);
    expect(await runtime.listPickerRescues('farmer-b')).toEqual([]);
    // Completing with a stale id, or another farmer's entry, never removes farmer A's rescue.
    await runtime.completePickerRescue({ launch: respond, id: 'not-its-id' });
    expect(await runtime.listPickerRescues('farmer-a')).toHaveLength(2);
    const [first] = await runtime.listPickerRescues('farmer-a');
    await runtime.completePickerRescue(first);
    expect(await runtime.listPickerRescues('farmer-a')).toHaveLength(1);
    expect(await runtime.discardRescuedPhotos('farmer-a')).toEqual([]);
    expect(await runtime.listPickerRescues('farmer-a')).toEqual([]);
  });

  it('moves a fresh-process Respond photo into the rescue index before the launch marker is removed', async () => {
    const runtime = freshRuntime();
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'dead-process' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(photo);
    // The process stops while the marker is being removed: the photo is already in the index.
    jest.mocked(AsyncStorage.removeItem).mockRejectedValueOnce(new Error('process stopped'));
    await expect(runtime.claimPickerLaunch('respond', 'farmer-a')).rejects.toThrow('process stopped');
    expect(await runtime.listPickerRescues('farmer-a')).toMatchObject([{ id: 'dead-process', launch: respond, result: photo }]);
  });

  it('keeps the launch marker when the rescue index cannot take the photo, so recovery can retry', async () => {
    const runtime = freshRuntime();
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'dead-process' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(photo);
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('storage full'));
    await expect(runtime.claimPickerLaunch('respond', 'farmer-a')).rejects.toThrow('storage full');
    expect(await stored()).toMatchObject(respond);
  });

  it('leaves another farmer\'s Respond launch and its native result unread', async () => {
    const runtime = freshRuntime();
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'dead-process' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(photo);
    expect(await runtime.claimPickerLaunch('respond', 'farmer-b')).toEqual({ kind: 'other' });
    expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
    expect(await stored()).toMatchObject(respond);
  });

  it('binds a Scan launch to the owner that started it and leaves it for that owner only', async () => {
    const runtime = freshRuntime();
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...scan, followUpOf: 'record-9', owner: 'farmer-a', token: 'dead-process' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(photo);
    expect(await runtime.claimPickerLaunch('scan', 'farmer-b')).toEqual({ kind: 'other' });
    expect(await runtime.claimPickerLaunch('scan', null)).toEqual({ kind: 'other' });
    expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
    expect(await runtime.claimPickerLaunch('scan', 'farmer-a')).toMatchObject({ kind: 'mine', launch: { followUpOf: 'record-9', owner: 'farmer-a' }, result: photo });
  });

  it('writes the initiating owner into a Scan marker, not whoever the root later reports', async () => {
    const runtime = freshRuntime();
    runtime.setPickerSessionOwner('someone-else');
    let marker: string | null = null;
    await runtime.launchPicker({ ...scan, owner: 'farmer-a' }, async () => { marker = await AsyncStorage.getItem(runtime.PICKER_LAUNCH_KEY); return cancelled; });
    expect(JSON.parse(marker ?? 'null')).toMatchObject({ flow: 'scan', owner: 'farmer-a' });
  });

  it('reports a current Scan marker with no owner as unverified and removes it, but trusts a shipped legacy marker', async () => {
    const runtime = freshRuntime();
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...scan, token: 'dead-process' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(photo);
    expect(await runtime.claimPickerLaunch('scan', 'farmer-a')).toEqual({ kind: 'none', result: photo });
    expect(await stored()).toBeNull();
    await AsyncStorage.setItem('@caneguard/model-v0/pending-picker-source', 'camera');
    expect(await runtime.claimPickerLaunch('scan', 'farmer-a')).toMatchObject({ kind: 'mine', launch: { sourceType: 'camera' } });
  });

  // Reads of the rescue index fail while `down` is true, as a failing storage layer would.
  async function withIndexReadsFailing<T>(runtime: { PICKER_RESCUE_KEY: string }, run: () => Promise<T>): Promise<T> {
    const original = jest.mocked(AsyncStorage.getItem).getMockImplementation();
    jest.mocked(AsyncStorage.getItem).mockImplementation(async (key: string) => { if (key === runtime.PICKER_RESCUE_KEY) throw new Error('storage unavailable'); return original ? original(key) : null; });
    try { return await run(); } finally { jest.mocked(AsyncStorage.getItem).mockImplementation(original as never); }
  }

  it('does not read the native slot while the rescue index cannot be read, in either path', async () => {
    const runtime = freshRuntime();
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'dead-process' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValue(photo);
    await withIndexReadsFailing(runtime, async () => {
      await expect(runtime.claimPickerLaunch('respond', 'farmer-a')).rejects.toThrow('storage unavailable');
    });
    expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
    expect(await stored()).toMatchObject(respond);
    // The same-runtime path: the record stays and the slot is left alone.
    const fresh = freshRuntime();
    await AsyncStorage.removeItem(fresh.PICKER_LAUNCH_KEY);
    await openLaunch(fresh, respond).opened;
    jest.mocked(ImagePicker.getPendingResultAsync).mockClear();
    await withIndexReadsFailing(fresh, async () => {
      await expect(fresh.abandonLaunchOnRootMount()).resolves.toMatchObject({ outcome: 'kept' });
    });
    expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
    expect(await stored()).toMatchObject(respond);
  });

  it('keeps a result read from the native slot when the index write fails, and stores it on the next claim', async () => {
    const runtime = freshRuntime();
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'dead-process' }));
    // Android clears its slot once read: the second read finds nothing.
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('storage full'));
    await expect(runtime.claimPickerLaunch('respond', 'farmer-a')).rejects.toThrow('storage full');
    expect(await runtime.claimPickerLaunch('respond', 'farmer-a')).toMatchObject({ kind: 'mine', result: photo });
    expect(await runtime.listPickerRescues('farmer-a')).toMatchObject([{ id: 'dead-process', result: photo }]);
  });

  it('stores an outstanding Respond photo for its farmer before a new launch drains the slot', async () => {
    const runtime = freshRuntime();
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'dead-process' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    await runtime.launchPicker({ flow: 'validation' }, async () => cancelled);
    expect(await runtime.listPickerRescues('farmer-a')).toMatchObject([{ id: 'dead-process', launch: respond, result: photo }]);
  });

  it('copies the bytes of a fresh-process photo into managed storage before the marker goes, and when a competing picker drains it', async () => {
    const saver = jest.fn(async (_owner: string, uri: string) => `file:///managed/${uri.split('/').pop()}`);
    const claimer = freshRuntime();
    claimer.setPickerRescueSaver(saver);
    await AsyncStorage.setItem(claimer.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'dead-process' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    await claimer.claimPickerLaunch('respond', 'farmer-a');
    expect(await claimer.listPickerRescues('farmer-a')).toMatchObject([{ managedUri: 'file:///managed/leaf.jpg' }]);
    await AsyncStorage.clear();
    const competitor = freshRuntime();
    competitor.setPickerRescueSaver(saver);
    await AsyncStorage.setItem(competitor.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'dead-process-2' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    await competitor.launchPicker({ flow: 'validation' }, async () => cancelled);
    expect(await competitor.listPickerRescues('farmer-a')).toMatchObject([{ id: 'dead-process-2', managedUri: 'file:///managed/leaf.jpg' }]);
  });

  it('keeps Scan and Field Validation working over a malformed index, and persists the Respond link at once', async () => {
    const runtime = freshRuntime();
    await AsyncStorage.setItem(runtime.PICKER_RESCUE_KEY, '{not json');
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'dead-process' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    runtime.setPickerRescueSaver(async () => 'file:///managed/kept.jpg');
    const opened = jest.fn();
    await runtime.launchPicker(scan, async () => { opened(); return cancelled; });
    await runtime.launchPicker({ flow: 'validation' }, async () => { opened(); return cancelled; });
    expect(opened).toHaveBeenCalledTimes(2);
    // The malformed text is kept whole, and the farmer's photo is already in the stored index, so a restart keeps it.
    expect(JSON.parse((await AsyncStorage.getItem(runtime.PICKER_RESCUE_UNREADABLE_KEY)) ?? '[]')).toEqual(['{not json']);
    const restarted = freshRuntime();
    expect(await restarted.listPickerRescues('farmer-a')).toMatchObject([{ id: 'dead-process', managedUri: 'file:///managed/kept.jpg' }]);
  });

  it('protects only the copies set-aside text names for that farmer, and drops text that names only a removed farmer', async () => {
    const runtime = freshRuntime();
    const named = (owner: string, file: string) => `file:///documents/caneguard/followup-photos/${owner}/${file}.jpg`;
    const solo = `{"x":{"id":"1","launch":{"owner":"farmer-a"},"managedUri":"${named('farmer-a', 'aaaa')}"`;
    const mixed = `{"x":{"launch":{"owner":"farmer-a"},"managedUri":"${named('farmer-a', 'bbbb')}"},"y":{"launch":{"owner":"farmer-b"},"managedUri":"${named('farmer-b', 'cccc')}"`;
    await AsyncStorage.setItem(runtime.PICKER_RESCUE_UNREADABLE_KEY, JSON.stringify([solo, mixed]));
    expect(await runtime.listRescuedPhotoUris('farmer-a')).toEqual([named('farmer-a', 'aaaa'), named('farmer-a', 'bbbb')]);
    expect(await runtime.listRescuedPhotoUris('farmer-b')).toEqual([named('farmer-b', 'cccc')]);
    expect(await runtime.listRescuedPhotoUris('farmer-c')).toEqual([]);
    // Removing farmer A drops the text naming only them, leaves farmer B's recoverable photo and
    // reports that the text shared with B could not be split.
    await expect(runtime.discardRescuedPhotos('farmer-a')).rejects.toThrow('shared with another farmer');
    expect(JSON.parse((await AsyncStorage.getItem(runtime.PICKER_RESCUE_UNREADABLE_KEY)) as string)).toEqual([mixed]);
    expect(await runtime.listRescuedPhotoUris('farmer-b')).toEqual([named('farmer-b', 'cccc')]);
  });

  it('treats set-aside text with no owner field by its managed path, and an unreadable archive as unknown', async () => {
    const runtime = freshRuntime();
    const photoB = 'file:///documents/caneguard/followup-photos/farmer-b/dddd.jpg';
    const pathOnly = `{"x":{"managedUri":"${photoB}"`;
    await AsyncStorage.setItem(runtime.PICKER_RESCUE_UNREADABLE_KEY, JSON.stringify([pathOnly]));
    // Farmer A's removal must not drop text that only farmer B's path identifies.
    expect(await runtime.discardRescuedPhotos('farmer-a')).toEqual([]);
    expect(JSON.parse((await AsyncStorage.getItem(runtime.PICKER_RESCUE_UNREADABLE_KEY)) as string)).toEqual([pathOnly]);
    expect(await runtime.listRescuedPhotoUris('farmer-b')).toEqual([photoB]);
    // Farmer B's own removal drops it and returns the photo for deletion.
    expect(await runtime.discardRescuedPhotos('farmer-b')).toEqual([photoB]);
    expect(await AsyncStorage.getItem(runtime.PICKER_RESCUE_UNREADABLE_KEY)).toBeNull();
    // An archive that cannot be read fails closed for retention and removal and is left as it was.
    await AsyncStorage.setItem(runtime.PICKER_RESCUE_UNREADABLE_KEY, 'not a list');
    await expect(runtime.listRescuedPhotoUris('farmer-b')).rejects.toThrow();
    await expect(runtime.discardRescuedPhotos('farmer-a')).rejects.toThrow();
    expect(await AsyncStorage.getItem(runtime.PICKER_RESCUE_UNREADABLE_KEY)).toBe('not a list');
  });

  it('never replaces an unreadable set-aside archive when another malformed index arrives', async () => {
    const runtime = freshRuntime();
    for (const archive of ['not a list', JSON.stringify(['{old', 7])]) {
      await AsyncStorage.setItem(runtime.PICKER_RESCUE_UNREADABLE_KEY, archive);
      await AsyncStorage.setItem(runtime.PICKER_RESCUE_KEY, '{new malformed');
      await expect(runtime.listPickerRescues('farmer-a')).rejects.toThrow();
      // Both keys stay as they were, so no older text is lost and nothing is guessed.
      expect(await AsyncStorage.getItem(runtime.PICKER_RESCUE_UNREADABLE_KEY)).toBe(archive);
      expect(await AsyncStorage.getItem(runtime.PICKER_RESCUE_KEY)).toBe('{new malformed');
    }
  });

  it('retires a staged photo that a newer stored one supersedes without writing the index', async () => {
    const runtime = freshRuntime();
    const older = { canceled: false, assets: [{ ...photo.assets![0], uri: 'file:///cache/older.jpg' }] } as ImagePicker.ImagePickerResult;
    const newer = { canceled: false, assets: [{ ...photo.assets![0], uri: 'file:///cache/newer.jpg' }] } as ImagePicker.ImagePickerResult;
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'pick-a' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(older).mockResolvedValue(null);
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('storage full'));
    await runtime.launchPicker({ flow: 'validation' }, async () => cancelled);
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'pick-b' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(newer).mockResolvedValue(null);
    await runtime.launchPicker({ flow: 'validation' }, async () => cancelled);
    // The list pass must not rewrite the index for the superseded stage.
    jest.mocked(AsyncStorage.setItem).mockClear();
    const [entry] = await runtime.listPickerRescues('farmer-a');
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(entry).toMatchObject({ id: 'pick-b', result: newer });
    // Once B is done, the retired stage cannot come back.
    await runtime.completePickerRescue(entry);
    expect(await runtime.listPickerRescues('farmer-a')).toEqual([]);
  });

  it('keeps a failed managed copy retryable: the entry holds the cache uri and no managed one', async () => {
    const runtime = freshRuntime();
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'dead-process' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    runtime.setPickerRescueSaver(async () => { throw new Error('disk full'); });
    await runtime.launchPicker({ flow: 'validation' }, async () => cancelled);
    const [entry] = await freshRuntime().listPickerRescues('farmer-a');
    expect(entry).toMatchObject({ result: photo });
    expect(entry).not.toHaveProperty('managedUri');
  });

  it('keeps the newest photo for a draft when an older staged one is flushed later', async () => {
    const runtime = freshRuntime();
    const older = { canceled: false, assets: [{ ...photo.assets![0], uri: 'file:///cache/older.jpg' }] } as ImagePicker.ImagePickerResult;
    const newer = { canceled: false, assets: [{ ...photo.assets![0], uri: 'file:///cache/newer.jpg' }] } as ImagePicker.ImagePickerResult;
    // Photo A cannot be written (the index write fails), so it is staged; photo B for the same draft then succeeds.
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'pick-a' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(older).mockResolvedValue(null);
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('storage full'));
    await runtime.launchPicker({ flow: 'validation' }, async () => cancelled);
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'pick-b' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(newer).mockResolvedValue(null);
    await runtime.launchPicker({ flow: 'validation' }, async () => cancelled);
    const entries = await runtime.listPickerRescues('farmer-a');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: 'pick-b', result: newer });
    // And a later flush never brings A back.
    expect(await freshRuntime().listPickerRescues('farmer-a')).toMatchObject([{ id: 'pick-b' }]);
  });

  it('removes a farmer\'s staged photos and pending Respond marker with their local data, and reports a failed removal', async () => {
    const runtime = freshRuntime();
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'dead-process' }));
    jest.mocked(ImagePicker.getPendingResultAsync).mockReset().mockResolvedValueOnce(photo).mockResolvedValue(null);
    runtime.setPickerRescueSaver(async () => 'file:///managed/staged.jpg');
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('storage full'));
    await runtime.launchPicker({ flow: 'validation' }, async () => cancelled);
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'later-marker' }));
    // A marker that cannot be removed is an incomplete removal, not a success.
    jest.mocked(AsyncStorage.removeItem).mockRejectedValueOnce(new Error('storage busy'));
    await expect(runtime.discardRescuedPhotos('farmer-a')).rejects.toThrow('storage busy');
    await AsyncStorage.setItem(runtime.PICKER_LAUNCH_KEY, JSON.stringify({ ...respond, token: 'later-marker' }));
    expect(await runtime.discardRescuedPhotos('farmer-a')).toEqual([]);
    expect(await stored()).toBeNull();
    expect(await runtime.listPickerRescues('farmer-a')).toEqual([]);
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

  it('settles the caller as cancelled when a second recreation abandons the retry', async () => {
    const runtime = freshRuntime();
    await openLaunch(runtime, respond).opened;
    await runtime.abandonLaunchOnRootMount();
    const retry = runtime.launchPicker(respond, () => new Promise<ImagePicker.ImagePickerResult>(() => undefined));
    await jest.advanceTimersByTimeAsync(10);
    await runtime.abandonLaunchOnRootMount();
    await expect(retry).resolves.toEqual({ canceled: true, assets: null });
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
