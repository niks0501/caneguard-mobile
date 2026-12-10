import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import type { DatabaseSync } from 'node:sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import { cacheFarmerFollowups, listFarmerFollowups, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { deleteFarmerFollowupPhoto, saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { hasFollowupPicker, recoverFollowupPicker } from '@/features/farmer-care/services/followupPickerRecovery';
import { FARMER_A, openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';

jest.mock('expo-crypto', () => jest.requireActual('node:crypto'));
jest.mock('expo-image-picker', () => ({ getPendingResultAsync: jest.fn() }));
jest.mock('@/features/farmer-care/services/farmerFollowupPhoto', () => ({ saveFarmerFollowupPhoto: jest.fn(async () => 'file:///managed/leaf.jpg'), deleteFarmerFollowupPhoto: jest.fn(), isFarmerFollowupPhotoUri: jest.fn((_owner: string, uri: string) => uri.startsWith('file:///managed/')) }));

// A launch record left by a process Android killed; no picker is open in this process.
const leftoverLaunch = (launch: { owner: string; inquiryId: string; roundId: string }) => AsyncStorage.setItem('@caneguard/pending-picker-launch', JSON.stringify({ flow: 'respond', ...launch, token: 'dead-process' }));
const inquiryId = '41576d8a-3d6a-49f5-8d04-0b2971757ea6';
const roundId = '01a25ba6-448b-70b0-8559-53882346aaa5';
let database: CaneGuardDatabase;
let native: DatabaseSync;
beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  ({ database, native } = openFarmerTestDatabase());
  cacheFarmerFollowups(database, FARMER_A, inquiryId, [{ id: roundId, round: 1, requested: 'both', prompt: 'Show the underside of the leaf.', state: 'waiting', createdAt: null, answeredAt: null, withdrawnAt: null, answer: null, missingInformation: false, missingPhoto: false, hasPhoto: false }]);
  saveFarmerFollowupDraft(database, FARMER_A, inquiryId, roundId, { body: 'The leaf has spots.', photoUri: null });
});
afterEach(() => native.close());

// CAW-143: recover a camera result after Android destroys the activity, on the original draft.
it('recovers the pending photo into the same owner, inquiry and round without losing text', async () => {
  await leftoverLaunch({ owner: FARMER_A, inquiryId, roundId });
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///picker/leaf.jpg', width: 640, height: 480 }] });
  await recoverFollowupPicker(database, FARMER_A, () => true);
  expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0]).toMatchObject({ body: 'The leaf has spots.', photoUri: 'file:///managed/leaf.jpg', sendState: 'draft' });
  expect(await hasFollowupPicker()).toBe(false);
});

// CAW-138: a private attachment must never cross an account boundary.
it('does not attach an interrupted photo to a different account', async () => {
  await leftoverLaunch({ owner: 'another-owner', inquiryId, roundId });
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///picker/leaf.jpg', width: 640, height: 480 }] });
  await recoverFollowupPicker(database, FARMER_A, () => true);
  expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBeNull();
  expect(saveFarmerFollowupPhoto).not.toHaveBeenCalled();
});

// CAW-138: session changes while copying cannot attach a private photo.
it('removes the copied photo if the session changes before the draft write', async () => {
  await leftoverLaunch({ owner: FARMER_A, inquiryId, roundId });
  jest.mocked(ImagePicker.getPendingResultAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///picker/leaf.jpg', width: 640, height: 480 }] });
  let current = true;
  jest.mocked(saveFarmerFollowupPhoto).mockImplementationOnce(async () => { current = false; return 'file:///managed/leaf.jpg'; });
  await recoverFollowupPicker(database, FARMER_A, () => current);
  expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBeNull();
  expect(deleteFarmerFollowupPhoto).toHaveBeenCalledWith(FARMER_A, 'file:///managed/leaf.jpg');
});

// CAW-143 review: a photo rescued after Android recreated the activity stays stored until its managed copy is saved.
describe('a photo rescued when Android recreated the activity', () => {
  const photo = { canceled: false, assets: [{ uri: 'file:///picker/leaf.jpg', width: 640, height: 480 }] };
  const rescue = (owner: string, managedUri?: string, round = roundId) => AsyncStorage.setItem('@caneguard/rescued-picker-photo', JSON.stringify({ [JSON.stringify([owner, inquiryId, round])]: { launch: { flow: 'respond', owner, inquiryId, roundId: round }, result: photo, ...(managedUri ? { managedUri } : {}) } }));
  const rescued = () => AsyncStorage.getItem('@caneguard/rescued-picker-photo');

  it('is removed once the managed copy is on the draft', async () => {
    await rescue(FARMER_A);
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0]).toMatchObject({ body: 'The leaf has spots.', photoUri: 'file:///managed/leaf.jpg' });
    expect(await rescued()).toBeNull();
  });

  it('is kept when copying the photo fails, so recovery can retry', async () => {
    await rescue(FARMER_A);
    jest.mocked(saveFarmerFollowupPhoto).mockRejectedValueOnce(new Error('cache file evicted'));
    await expect(recoverFollowupPicker(database, FARMER_A, () => true)).rejects.toThrow('cache file evicted');
    expect(await rescued()).not.toBeNull();
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBe('file:///managed/leaf.jpg');
    expect(await rescued()).toBeNull();
  });

  it('is kept for its own farmer when another account signs in first', async () => {
    await rescue('another-owner');
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBeNull();
    expect(await rescued()).not.toBeNull();
  });

  // CAW-143 review: the picker's cache file may be evicted, so the copy made at rescue time is what survives.
  it('uses the managed copy made at rescue time without reading the evicted cache file', async () => {
    await rescue(FARMER_A, 'file:///managed/rescued.jpg');
    jest.mocked(saveFarmerFollowupPhoto).mockRejectedValue(new Error('cache file evicted'));
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0]).toMatchObject({ body: 'The leaf has spots.', photoUri: 'file:///managed/rescued.jpg' });
    expect(saveFarmerFollowupPhoto).not.toHaveBeenCalled();
    expect(await rescued()).toBeNull();
  });

  it('keeps the rescue and its managed copy when the draft write is refused, then completes on retry', async () => {
    await rescue(FARMER_A, 'file:///managed/rescued.jpg');
    const draft = jest.spyOn(require('@/features/farmer-care/data/farmerFollowupRepository'), 'saveFarmerFollowupDraft').mockReturnValueOnce(false);
    await recoverFollowupPicker(database, FARMER_A, () => true);
    draft.mockRestore();
    expect(deleteFarmerFollowupPhoto).not.toHaveBeenCalled();
    expect(await rescued()).not.toBeNull();
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBe('file:///managed/rescued.jpg');
    expect(await rescued()).toBeNull();
  });

  it('never hands one farmer another farmer\'s rescued photo, even when signed in first', async () => {
    await rescue('another-owner', 'file:///managed/theirs.jpg');
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBeNull();
    expect(await rescued()).toContain('another-owner');
  });

  it('deletes the managed copy when the round was answered elsewhere, a definitive discard', async () => {
    await rescue(FARMER_A, 'file:///managed/rescued.jpg', 'a-round-that-is-gone');
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(deleteFarmerFollowupPhoto).toHaveBeenCalledWith(FARMER_A, 'file:///managed/rescued.jpg');
    expect(await rescued()).toBeNull();
  });
});
