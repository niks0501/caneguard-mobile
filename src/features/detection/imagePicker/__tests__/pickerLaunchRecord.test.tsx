import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';

import {
  beginPickerLaunch,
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

// CAW-143 review: Android keeps one pending result, so one launch record names its owner.
it('lets Scan leave a Respond launch and its photo for Respond recovery', async () => {
  await beginPickerLaunch(respond);
  expect(await claimPickerLaunch('scan')).toEqual({ kind: 'other' });
  expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
  expect(await claimPickerLaunch('respond')).toEqual({ kind: 'mine', launch: respond, result: photo });
  expect(await readPickerLaunch()).toBeNull();
});

it('does not hand a Scan photo to Respond recovery', async () => {
  await beginPickerLaunch({ flow: 'scan', sourceType: 'camera', followUpOf: 'scan-9' });
  expect(await claimPickerLaunch('respond')).toEqual({ kind: 'other' });
  expect(ImagePicker.getPendingResultAsync).not.toHaveBeenCalled();
  const claim = await claimPickerLaunch('scan');
  expect(claim).toMatchObject({ kind: 'mine', launch: { followUpOf: 'scan-9', sourceType: 'camera' } });
});

it('settles an older launch and drops its pending photo before a new pick starts', async () => {
  await beginPickerLaunch(respond);
  await beginPickerLaunch({ flow: 'scan', sourceType: 'gallery', followUpOf: null });
  expect(ImagePicker.getPendingResultAsync).toHaveBeenCalledTimes(1);
  expect(await readPickerLaunch()).toEqual({ flow: 'scan', sourceType: 'gallery', followUpOf: null });
});

it('drops a Field Validation launch without giving its photo to Scan', async () => {
  await beginPickerLaunch({ flow: 'validation' });
  expect(await claimPickerLaunch('scan')).toEqual({ kind: 'other' });
  expect(await readPickerLaunch()).toBeNull();
});

it('reports no launch when nothing was recorded', async () => {
  await endPickerLaunch();
  expect(await claimPickerLaunch('scan')).toEqual({ kind: 'none' });
});
