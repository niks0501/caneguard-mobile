import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';

import {
  PickerBusyError,
  beginPickerLaunch,
  PICKER_LAUNCH_KEY,
  claimPickerLaunch,
  endPickerLaunch,
  readPickerLaunch,
} from '@/features/detection/imagePicker/pickerLaunchRecord';

jest.mock('expo-image-picker', () => ({ getPendingResultAsync: jest.fn() }));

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

// CAW-143 review: the queue alone protected bookkeeping, not the native picker's lifetime.
it('refuses a second launch while a picker is open and leaves its record and result alone', async () => {
  const first = await begin(respond);
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  await expect(beginPickerLaunch({ flow: 'validation' })).rejects.toBeInstanceOf(PickerBusyError);
  expect(await claimPickerLaunch('respond')).toEqual({ kind: 'other' });
  expect(await claimPickerLaunch('scan')).toEqual({ kind: 'other' });
  expect(await readPickerLaunch()).toEqual(respond);
  await endPickerLaunch(first);
  open.pop();
  expect(await readPickerLaunch()).toBeNull();
  await begin({ flow: 'validation' });
});

// CAW-143 review: Android can recreate the activity without replacing the JavaScript runtime.
it('lets recovery and a new pick take over a launch whose activity was recreated', async () => {
  await begin(respond);
  expect(await claimPickerLaunch('scan')).toEqual({ kind: 'other' });
  expect(await claimPickerLaunch('respond')).toMatchObject({ kind: 'mine', launch: respond, result: photo });
  expect(await readPickerLaunch()).toBeNull();
  // A second launch whose predecessor left a pending result takes the lease over.
  await begin({ flow: 'validation' });
  const next = await begin({ flow: 'scan', sourceType: 'camera', followUpOf: null });
  expect(typeof next).toBe('string');
  expect(await readPickerLaunch()).toEqual({ flow: 'scan', sourceType: 'camera', followUpOf: null });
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

it('lets overlapping starts open exactly one picker', async () => {
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  const results = await Promise.allSettled([
    begin({ flow: 'scan', sourceType: 'camera', followUpOf: null }),
    begin(respond),
    begin({ flow: 'scan', sourceType: 'gallery', followUpOf: 'scan-2' }),
  ]);
  expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'rejected']);
  expect(await readPickerLaunch()).toEqual({ flow: 'scan', sourceType: 'camera', followUpOf: null });
});

// CAW-138 keeps Scan unchanged: an upgrade must still read the shipped marker.
it('reads the Scan marker written by the previous build', async () => {
  await AsyncStorage.setItem('@caneguard/model-v0/pending-picker-source', JSON.stringify({ followUpOf: 'scan-7', sourceType: 'camera' }));
  expect(await claimPickerLaunch('scan')).toMatchObject({ kind: 'mine', launch: { followUpOf: 'scan-7', sourceType: 'camera' }, result: photo });
  expect(await AsyncStorage.getItem('@caneguard/model-v0/pending-picker-source')).toBeNull();
  await AsyncStorage.setItem('@caneguard/model-v0/pending-picker-source', 'gallery');
  expect(await claimPickerLaunch('scan')).toMatchObject({ kind: 'mine', launch: { followUpOf: null, sourceType: 'gallery' } });
});
