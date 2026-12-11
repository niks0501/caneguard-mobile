import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import type { DatabaseSync } from 'node:sqlite';

import { launchPicker } from '@/features/detection/imagePicker/pickerLaunchRecord';
import FarmerRespondScreen from '@/app/farmer-respond';
import type { CaneGuardDatabase } from '@/database/database';
import { cacheFarmerFollowups, listFarmerFollowups, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { FarmerFollowupHistory } from '@/features/farmer-care/components/FarmerFollowupHistory';
import { FARMER_COPY } from '@/constants/copy';
import { deleteFarmerFollowupPhoto, saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { FARMER_A, openFarmerTestDatabase } from '../../../test/farmerCareTestDatabase';

let mockDatabase: CaneGuardDatabase;
let native: DatabaseSync;
let mockGrace = false;
// A launch record left by a process Android killed; no picker is open in this process.
const leftoverLaunch = (launch: { owner: string; inquiryId: string; roundId: string }) => AsyncStorage.setItem('@caneguard/pending-picker-launch', JSON.stringify({ flow: 'respond', ...launch, token: 'dead-process' }));
const inquiryId = '41576d8a-3d6a-49f5-8d04-0b2971757ea6';
const roundId = '01a25ba6-448b-70b0-8559-53882346aaa5';
jest.mock('expo-crypto', () => jest.requireActual('node:crypto'));
jest.mock('@/database/DatabaseProvider', () => ({ useCaneGuardDatabase: () => mockDatabase }));
jest.mock('@/providers/LanguagePreferenceProvider', () => ({ useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY.en }));
jest.mock('@/features/farmer-care/hooks/useFarmerCare', () => ({ useFarmerCare: () => ({ isFarmer: true, ownerIdentity: jest.requireActual('../../../test/farmerCareTestDatabase').FARMER_A, syncNow: jest.fn() }) }));
jest.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => ({ farmerOfflineGrace: mockGrace, session: { token: 'test-token' } }) }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///picker/leaf.jpg' }] })), launchCameraAsync: jest.fn(), getPendingResultAsync: jest.fn() }));
jest.mock('@/features/farmer-care/services/farmerFollowupPhoto', () => ({ saveFarmerFollowupPhoto: jest.fn(async () => 'file:///managed/leaf.jpg'), deleteFarmerFollowupPhoto: jest.fn(), farmerFollowupPhotoExists: jest.fn(() => true) }));

beforeEach(() => {
  mockGrace = false;
  jest.mocked(deleteFarmerFollowupPhoto).mockReset();
  jest.mocked(saveFarmerFollowupPhoto).mockReset().mockResolvedValue('file:///managed/leaf.jpg');
  ({ database: mockDatabase, native } = openFarmerTestDatabase());
  (useLocalSearchParams as jest.Mock).mockReturnValue({ inquiryId, roundId });
  cacheFarmerFollowups(mockDatabase, FARMER_A, inquiryId, [{ id: roundId, round: 1, requested: 'both', prompt: 'Show the underside of the leaf.', state: 'waiting', createdAt: null, answeredAt: null, withdrawnAt: null, answer: null, missingInformation: false, missingPhoto: false, hasPhoto: false }]);
});
afterEach(() => native.close());

// Offline grace permits reading and scanning, but not modifying a response.
it('does not offer response editing during offline grace', async () => {
  mockGrace = true;
  await render(<FarmerRespondScreen />);
  expect(screen.queryByLabelText('Your response')).toBeNull();
  expect(screen.queryByText('Send')).toBeNull();
});

// CAW-138: a failed cleanup cannot restore a removed photo to the saved draft.
it('keeps the committed removal when deleting the old photo fails', async () => {
  await render(<FarmerRespondScreen />);
  await fireEvent.press(screen.getByText('Choose photo'));
  await waitFor(() => expect(screen.getByText('Remove photo')).toBeOnTheScreen());
  jest.mocked(deleteFarmerFollowupPhoto).mockImplementation(() => { throw new Error('delete failed'); });
  await fireEvent.press(screen.getByText('Remove photo'));
  await fireEvent.changeText(screen.getByLabelText('Your response'), 'The leaf is dry');
  expect(listFarmerFollowups(mockDatabase, FARMER_A, inquiryId)[0]).toMatchObject({ body: 'The leaf is dry', photoUri: null });
  expect(screen.queryByText('Remove photo')).toBeNull();
});

it('keeps the committed replacement when deleting the old photo fails', async () => {
  jest.mocked(saveFarmerFollowupPhoto).mockResolvedValueOnce('file:///managed/leaf-one.jpg').mockResolvedValueOnce('file:///managed/leaf-two.jpg');
  await render(<FarmerRespondScreen />);
  await fireEvent.press(screen.getByText('Choose photo'));
  await waitFor(() => expect(screen.getByText('Remove photo')).toBeOnTheScreen());
  jest.mocked(deleteFarmerFollowupPhoto).mockImplementation((_owner, uri) => { if (uri === 'file:///managed/leaf-one.jpg') throw new Error('delete failed'); });
  await fireEvent.press(screen.getByText('Choose photo'));
  await fireEvent.changeText(screen.getByLabelText('Your response'), 'The leaf is dry');
  expect(listFarmerFollowups(mockDatabase, FARMER_A, inquiryId)[0]).toMatchObject({ body: 'The leaf is dry', photoUri: 'file:///managed/leaf-two.jpg' });
});

// CAW-143 review: a photo edit in the sheet invalidates a rescue still waiting for that draft before the draft is saved.
describe('a rescue still waiting for this draft', () => {
  const rescueKey = () => JSON.stringify([FARMER_A, inquiryId, roundId]);
  const other = JSON.stringify([FARMER_A, inquiryId, 'another-round']);
  const entry = (round: string) => ({ id: `r-${round}`, at: 1, launch: { flow: 'respond', owner: FARMER_A, inquiryId, roundId: round }, result: { canceled: false, assets: [] }, managedUri: 'file:///managed/rescued.jpg' });
  const remaining = async () => Object.keys(JSON.parse((await AsyncStorage.getItem('@caneguard/rescued-picker-photo')) ?? '{}'));
  beforeEach(async () => {
    await AsyncStorage.clear();
    await AsyncStorage.setItem('@caneguard/rescued-picker-photo', JSON.stringify({ [rescueKey()]: entry(roundId), [other]: entry('another-round') }));
  });

  it('is spent when the farmer picks a photo, and no other round is touched', async () => {
    await render(<FarmerRespondScreen />);
    await fireEvent.press(screen.getByText('Choose photo'));
    await waitFor(() => expect(screen.getByText('Remove photo')).toBeOnTheScreen());
    expect(await remaining()).toEqual([other]);
  });

  it('is spent when the farmer removes a photo the draft already had, without picking one first', async () => {
    saveFarmerFollowupDraft(mockDatabase, FARMER_A, inquiryId, roundId, { body: '', photoUri: 'file:///managed/seeded.jpg' });
    await render(<FarmerRespondScreen />);
    await fireEvent.press(screen.getByText('Remove photo'));
    await waitFor(() => expect(screen.queryByText('Remove photo')).toBeNull());
    expect(await remaining()).toEqual([other]);
    expect(listFarmerFollowups(mockDatabase, FARMER_A, inquiryId)[0].photoUri).toBeNull();
  });

  it('leaves the saved photo alone and shows the failure when the rescue cannot be invalidated, so no replay can contradict an edit', async () => {
    saveFarmerFollowupDraft(mockDatabase, FARMER_A, inquiryId, roundId, { body: '', photoUri: 'file:///managed/seeded.jpg' });
    await render(<FarmerRespondScreen />);
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('storage full'));
    await fireEvent.press(screen.getByText('Remove photo'));
    await waitFor(() => expect(screen.getByText(FARMER_COPY.en.care.followup.saveFailed)).toBeOnTheScreen());
    expect(listFarmerFollowups(mockDatabase, FARMER_A, inquiryId)[0].photoUri).toBe('file:///managed/seeded.jpg');
  });

  it('never sends the photo the farmer is removing: Send and the pickers wait until the removal commits', async () => {
    saveFarmerFollowupDraft(mockDatabase, FARMER_A, inquiryId, roundId, { body: 'The leaf has spots.', photoUri: 'file:///managed/seeded.jpg' });
    await render(<FarmerRespondScreen />);
    let finish: () => void = () => undefined;
    jest.mocked(AsyncStorage.setItem).mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    await fireEvent.press(screen.getByText('Remove photo'));
    // The delayed storage step is pending: Send does nothing, and a second pick does not start.
    await fireEvent.press(screen.getByText('Send'));
    await fireEvent.press(screen.getByText('Choose photo'));
    expect(listFarmerFollowups(mockDatabase, FARMER_A, inquiryId)[0].sendState).toBe('draft');
    expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
    await act(async () => { finish(); });
    await waitFor(() => expect(screen.queryByText('Remove photo')).toBeNull());
    expect(listFarmerFollowups(mockDatabase, FARMER_A, inquiryId)[0]).toMatchObject({ photoUri: null, sendState: 'draft' });
  });
});

// CAW-138: a farmer can save a draft with text and one photo, then explicitly queue both.
it('saves the response and selected photo in the same queued round', async () => {
  await render(<><FarmerFollowupHistory owner={FARMER_A} inquiryId={inquiryId} /><FarmerRespondScreen /></>);
  expect(screen.getByText('Show the underside of the leaf.')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Your response'), 'The spots appeared last week.');
  await fireEvent.press(screen.getByText('Choose photo'));
  await waitFor(() => expect(screen.getByText('Remove photo')).toBeOnTheScreen());
  await fireEvent.press(screen.getByText('Send'));
  expect(listFarmerFollowups(mockDatabase, FARMER_A, inquiryId)[0]).toMatchObject({
    body: 'The spots appeared last week.', photoUri: 'file:///managed/leaf.jpg', sendState: 'pending',
  });
  expect(screen.getByText(FARMER_COPY.en.care.followup.queued, { includeHiddenElements: true })).toBeTruthy();
  expect(screen.queryByRole('button', { name: FARMER_COPY.en.care.followup.respond, includeHiddenElements: true })).toBeNull();
});

// CAW-143 review: a photo committed by startup recovery must reach the sheet before edits or Send.
it('waits for a recovered camera photo before allowing edits, then keeps it with the typed text', async () => {
  await AsyncStorage.clear();
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  try {
    await leftoverLaunch({ owner: FARMER_A, inquiryId, roundId });
    let release: (value: ImagePicker.ImagePickerResult) => void = () => undefined;
    jest.mocked(ImagePicker.getPendingResultAsync).mockReturnValue(new Promise((resolve) => { release = resolve as typeof release; }));
    await render(<FarmerRespondScreen />);
    expect(screen.getByLabelText('Your response').props.editable).toBe(false);
    release({ canceled: false, assets: [{ uri: 'file:///picker/leaf.jpg', width: 640, height: 480 }] } as ImagePicker.ImagePickerResult);
    await waitFor(() => expect(screen.getByText('Remove photo')).toBeOnTheScreen());
    await fireEvent.changeText(screen.getByLabelText('Your response'), 'It started last week.');
    expect(listFarmerFollowups(mockDatabase, FARMER_A, inquiryId)[0]).toMatchObject({ body: 'It started last week.', photoUri: 'file:///managed/leaf.jpg' });
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: original });
  }
});

// CAW-143 review: a pick made while another picker is open must leave the first picker's record alone.
it.each([['gallery', 'Choose photo'], ['camera', 'Take photo']])('opens nothing and keeps the first picker record when %s is pressed during another launch', async (_name, label) => {
  await AsyncStorage.clear();
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue(null);
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockClear();
  jest.mocked(ImagePicker.launchCameraAsync).mockClear();
  let settle: () => void = () => undefined;
  let opened: () => void = () => undefined;
  const isOpen = new Promise<void>((resolve) => { opened = resolve; });
  const firstRun = launchPicker({ flow: 'scan', sourceType: 'camera', followUpOf: 'scan-9' }, () => { opened(); return new Promise<{ canceled: boolean }>((resolve) => { settle = () => resolve({ canceled: true }); }); });
  await isOpen;
  try {
    await render(<FarmerRespondScreen />);
    await fireEvent.press(screen.getByText(label));
    expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    expect(JSON.parse((await AsyncStorage.getItem('@caneguard/pending-picker-launch')) as string)).toMatchObject({ flow: 'scan', followUpOf: 'scan-9' });
    expect(screen.queryByText('Remove photo')).toBeNull();
  } finally {
    settle();
    await firstRun;
  }
});
