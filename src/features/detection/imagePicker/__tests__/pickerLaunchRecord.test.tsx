import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';

import { pickScanImage } from '@/features/detection/imagePicker/pickScanImage';
import {
  beginPickerLaunch,
  PICKER_LAUNCH_KEY,
  runPickerLaunch,
  claimPickerLaunch,
  endPickerLaunch,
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

// A record left by a process Android killed: no picker is open in this process.
const leftover = (launch: object) => AsyncStorage.setItem(PICKER_LAUNCH_KEY, JSON.stringify({ ...launch, token: 'dead-process' }));
const open: string[] = [];
const begin = async (launch: Parameters<typeof beginPickerLaunch>[0]) => { const token = await beginPickerLaunch(launch); open.push(token); return token; };
afterEach(async () => { while (open.length) await endPickerLaunch(open.pop() as string); });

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

it('settles an older launch and drops its pending photo before a new pick starts', async () => {
  await leftover(respond);
  await begin({ flow: 'scan', sourceType: 'gallery', followUpOf: null });
  expect(ImagePicker.getPendingResultAsync).toHaveBeenCalledTimes(1);
  expect(await readPickerLaunch()).toEqual({ flow: 'scan', sourceType: 'gallery', followUpOf: null });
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

// CAW-143 review: a result still pending at begin belongs to an earlier launch, never the new one.
it('drops an old pending result instead of attributing it to a newly marked launch', async () => {
  await leftover(respond);
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValueOnce(photo).mockResolvedValue(null);
  await begin({ flow: 'scan', sourceType: 'camera', followUpOf: null });
  expect(await claimPickerLaunch('scan')).toMatchObject({ kind: 'mine', result: null });
});

it('starts no launch when the old pending result cannot be read', async () => {
  await leftover(respond);
  jest.mocked(ImagePicker.getPendingResultAsync).mockRejectedValueOnce(new Error('native read failed'));
  await expect(beginPickerLaunch({ flow: 'validation' })).rejects.toThrow('native read failed');
  expect(await readPickerLaunch()).toEqual(respond);
});

// A cancelled or abandoned picker needs no lease release: finishing or the next launch supersedes it.
it('lets a new pick start after a cancelled one and after one whose activity was recreated', async () => {
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  const cancelled = await begin(respond);
  await endPickerLaunch(cancelled);
  open.pop();
  expect(await readPickerLaunch()).toBeNull();
  await begin(respond);
  // The activity is recreated in the same runtime: the first launch's promise never settles.
  expect(await claimPickerLaunch('respond')).toMatchObject({ kind: 'mine', launch: respond, result: null });
  await begin({ flow: 'scan', sourceType: 'gallery', followUpOf: null });
  expect(await readPickerLaunch()).toEqual({ flow: 'scan', sourceType: 'gallery', followUpOf: null });
});

it('keeps the record of an open picker when another flow only checks for recovery', async () => {
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  await begin(respond);
  expect(await claimPickerLaunch('scan')).toEqual({ kind: 'other' });
  expect(await readPickerLaunch()).toEqual(respond);
});

it('keeps a newer launch when an older flow finishes late', async () => {
  await endPickerLaunch('some-older-token');
  const current = await begin(respond);
  await endPickerLaunch('some-older-token');
  expect(await readPickerLaunch()).toEqual(respond);
  await endPickerLaunch(current);
  open.pop();
  expect(await readPickerLaunch()).toBeNull();
});

it('keeps the record when the native read fails so recovery can retry', async () => {
  await leftover(respond);
  jest.mocked(ImagePicker.getPendingResultAsync).mockRejectedValueOnce(new Error('native read failed'));
  await expect(claimPickerLaunch('respond')).rejects.toThrow('native read failed');
  expect(await readPickerLaunch()).toEqual(respond);
  expect(await claimPickerLaunch('respond')).toMatchObject({ kind: 'mine', result: photo });
});

// CAW-143 review: expo-image-picker 58 resolves { canceled: true, assets: null } instead of rejecting
// when a picker is already open. That refused launch must not take the first photo from its draft.
const refused = { canceled: true, assets: null } as ImagePicker.ImagePickerResult;
const nativeLaunches = {
  'Scan camera': () => pickScanImage('camera'),
  'Scan gallery': () => pickScanImage('gallery'),
  'Respond gallery': async () => {
    const token = await begin({ flow: 'respond', owner: 'farmer-b', inquiryId: 'i-2', roundId: 'r-2' });
    return runPickerLaunch(token, () => ImagePicker.launchImageLibraryAsync({}));
  },
  'Field Validation camera': async () => {
    const token = await begin({ flow: 'validation' });
    return runPickerLaunch(token, () => ImagePicker.launchCameraAsync({}));
  },
  'Field Validation gallery': async () => {
    const token = await begin({ flow: 'validation' });
    return runPickerLaunch(token, () => ImagePicker.launchImageLibraryAsync({}));
  },
} as const;

it.each(Object.keys(nativeLaunches) as (keyof typeof nativeLaunches)[])(
  'restores the first launch when %s is refused as cancelled, so the first photo reaches its draft',
  async (name) => {
    jest.mocked(ImagePicker.launchCameraAsync).mockClear();
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockClear();
    jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
    jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({ granted: true, canAskAgain: true } as never);
    jest.mocked(ImagePicker.launchCameraAsync).mockResolvedValue(refused);
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue(refused);
    const first = await begin(respond);
    const outcome = await nativeLaunches[name]();
    const native = name.includes('camera') ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
    expect(native).toHaveBeenCalledTimes(1);
    expect(outcome).not.toMatchObject({ kind: 'error' });
    open.length = 0;
    expect(await readPickerLaunch()).toEqual(respond);
    // The first picker's activity is later recreated: its photo is claimed by its own draft.
    jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(photo);
    expect(await claimPickerLaunch('scan')).toEqual({ kind: 'other' });
    expect(await claimPickerLaunch('respond')).toMatchObject({ kind: 'mine', launch: respond, result: photo });
    await endPickerLaunch(first);
  },
);

it('restores the earlier record when the native launch rejects', async () => {
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockRejectedValue(new Error('no activity'));
  await begin(respond);
  const token = await begin({ flow: 'validation' });
  await expect(runPickerLaunch(token, () => ImagePicker.launchImageLibraryAsync({}))).rejects.toThrow('no activity');
  open.pop();
  expect(await readPickerLaunch()).toEqual(respond);
});

it('removes a cancelled launch when it replaced nothing', async () => {
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue(refused);
  const only = await begin(respond);
  await runPickerLaunch(only, () => ImagePicker.launchImageLibraryAsync({}));
  open.pop();
  expect(await readPickerLaunch()).toBeNull();
});

// CAW-138 keeps Scan unchanged: an upgrade must still read the shipped marker.
it('reads the Scan marker written by the previous build', async () => {
  await AsyncStorage.setItem('@caneguard/model-v0/pending-picker-source', JSON.stringify({ followUpOf: 'scan-7', sourceType: 'camera' }));
  expect(await claimPickerLaunch('scan')).toMatchObject({ kind: 'mine', launch: { followUpOf: 'scan-7', sourceType: 'camera' }, result: photo });
  expect(await AsyncStorage.getItem('@caneguard/model-v0/pending-picker-source')).toBeNull();
  await AsyncStorage.setItem('@caneguard/model-v0/pending-picker-source', 'gallery');
  expect(await claimPickerLaunch('scan')).toMatchObject({ kind: 'mine', launch: { followUpOf: null, sourceType: 'gallery' } });
});
