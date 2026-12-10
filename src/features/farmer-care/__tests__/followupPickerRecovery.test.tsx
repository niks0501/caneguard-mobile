import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import type { DatabaseSync } from 'node:sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import { cacheFarmerFollowups, listFarmerFollowups, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { deleteFarmerFollowupPhoto, saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { hasFollowupPicker, recoverFollowupPicker, spendFollowupRescues } from '@/features/farmer-care/services/followupPickerRecovery';
import { FARMER_A, openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';

jest.mock('expo-crypto', () => jest.requireActual('node:crypto'));
jest.mock('expo-image-picker', () => ({ getPendingResultAsync: jest.fn() }));
jest.mock('@/features/farmer-care/services/farmerFollowupPhoto', () => ({ saveFarmerFollowupPhoto: jest.fn(async () => 'file:///managed/leaf.jpg'), deleteFarmerFollowupPhoto: jest.fn(), farmerFollowupPhotoExists: jest.fn((_owner: string, uri: string) => !uri.includes('gone')) }));

// A launch record left by a process Android killed; no picker is open in this process.
const leftoverLaunch = (launch: { owner: string; inquiryId: string; roundId: string }) => AsyncStorage.setItem('@caneguard/pending-picker-launch', JSON.stringify({ flow: 'respond', ...launch, token: 'dead-process' }));
const inquiryId = '41576d8a-3d6a-49f5-8d04-0b2971757ea6';
const roundId = '01a25ba6-448b-70b0-8559-53882346aaa5';
let database: CaneGuardDatabase;
let native: DatabaseSync;
beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  jest.mocked(saveFarmerFollowupPhoto).mockReset().mockResolvedValue('file:///managed/leaf.jpg');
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

// CAW-138: session changes while copying cannot attach a private photo; the rescue stays for the next start.
it('keeps the photo stored, unattached, if the session changes before the draft write', async () => {
  await AsyncStorage.setItem('@caneguard/rescued-picker-photo', JSON.stringify({ [JSON.stringify([FARMER_A, inquiryId, roundId])]: { id: 'r1', launch: { flow: 'respond', owner: FARMER_A, inquiryId, roundId }, result: { canceled: false, assets: [{ uri: 'file:///picker/leaf.jpg', width: 640, height: 480 }] } } }));
  let current = true;
  jest.mocked(saveFarmerFollowupPhoto).mockImplementationOnce(async () => { current = false; return 'file:///managed/leaf.jpg'; });
  await recoverFollowupPicker(database, FARMER_A, () => current);
  expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBeNull();
  expect(deleteFarmerFollowupPhoto).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem('@caneguard/rescued-picker-photo')).toContain('file:///managed/leaf.jpg');
});

// CAW-143 review: a photo rescued after Android recreated the activity stays stored until its managed copy is saved.
describe('a photo rescued when Android recreated the activity', () => {
  const photo = { canceled: false, assets: [{ uri: 'file:///picker/leaf.jpg', width: 640, height: 480 }] };
  const rescue = (owner: string, managedUri?: string, round = roundId) => AsyncStorage.setItem('@caneguard/rescued-picker-photo', JSON.stringify({ [JSON.stringify([owner, inquiryId, round])]: { id: `rescue-${round}`, launch: { flow: 'respond', owner, inquiryId, roundId: round }, result: photo, ...(managedUri ? { managedUri } : {}) } }));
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

  // CAW-143 review: a fresh-process photo is indexed before the marker goes, and a first copy is recorded.
  it('records the managed copy in the rescue before writing the draft, so a stop leaves a reusable photo', async () => {
    await rescue(FARMER_A);
    const draft = jest.spyOn(require('@/features/farmer-care/data/farmerFollowupRepository'), 'saveFarmerFollowupDraft').mockImplementationOnce(() => { throw new Error('process stopped'); });
    await expect(recoverFollowupPicker(database, FARMER_A, () => true)).rejects.toThrow('process stopped');
    draft.mockRestore();
    expect(await rescued()).toContain('file:///managed/leaf.jpg');
    jest.mocked(saveFarmerFollowupPhoto).mockRejectedValue(new Error('cache file evicted'));
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBe('file:///managed/leaf.jpg');
  });

  it('only completes a replayed entry whose copy the draft already holds, and deletes nothing', async () => {
    await rescue(FARMER_A, 'file:///managed/rescued.jpg');
    saveFarmerFollowupDraft(database, FARMER_A, inquiryId, roundId, { body: 'The leaf has spots.', photoUri: 'file:///managed/rescued.jpg' });
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(deleteFarmerFollowupPhoto).not.toHaveBeenCalled();
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBe('file:///managed/rescued.jpg');
    expect(await rescued()).toBeNull();
  });

  it('does not restore a photo the farmer replaced after the draft took it', async () => {
    await rescue(FARMER_A, 'file:///managed/gone.jpg');
    saveFarmerFollowupDraft(database, FARMER_A, inquiryId, roundId, { body: 'The leaf has spots.', photoUri: 'file:///managed/newer.jpg' });
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBe('file:///managed/newer.jpg');
    expect(deleteFarmerFollowupPhoto).not.toHaveBeenCalledWith(FARMER_A, 'file:///managed/newer.jpg');
    expect(await rescued()).toBeNull();
  });

  it('never deletes the photo a pending answer still holds when the rescue is discarded', async () => {
    await rescue(FARMER_A, 'file:///managed/rescued.jpg');
    saveFarmerFollowupDraft(database, FARMER_A, inquiryId, roundId, { body: 'The leaf has spots.', photoUri: 'file:///managed/rescued.jpg' });
    native.exec(`UPDATE farmer_followup_responses SET send_state = 'pending' WHERE round_id = '${roundId}'`);
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(deleteFarmerFollowupPhoto).not.toHaveBeenCalled();
    expect(await rescued()).toBeNull();
  });

  it('recovers every waiting rescue of the farmer, each on its own draft, even when one older rescue stays', async () => {
    const other = '01a25ba6-448b-70b0-8559-53882346bbbb';
    cacheFarmerFollowups(database, FARMER_A, inquiryId, [
      { id: other, round: 1, requested: 'both', prompt: 'Older.', state: 'answered', createdAt: null, answeredAt: null, withdrawnAt: null, answer: null, missingInformation: false, missingPhoto: false, hasPhoto: false },
      { id: roundId, round: 2, requested: 'both', prompt: 'Show the underside of the leaf.', state: 'waiting', createdAt: null, answeredAt: null, withdrawnAt: null, answer: null, missingInformation: false, missingPhoto: false, hasPhoto: false },
    ]);
    const map = { [JSON.stringify([FARMER_A, inquiryId, other])]: { id: 'old', launch: { flow: 'respond', owner: FARMER_A, inquiryId, roundId: other }, result: photo, managedUri: 'file:///managed/old.jpg' },
      [JSON.stringify([FARMER_A, inquiryId, roundId])]: { id: 'new', launch: { flow: 'respond', owner: FARMER_A, inquiryId, roundId }, result: photo, managedUri: 'file:///managed/new.jpg' } };
    await AsyncStorage.setItem('@caneguard/rescued-picker-photo', JSON.stringify(map));
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId).find((item) => item.roundId === roundId)?.photoUri).toBe('file:///managed/new.jpg');
    expect(await rescued()).toBeNull();
  });

  // CAW-143 review: a replay must respect a photo edit, but a sync refresh or text edit is not one.
  it('keeps and attaches a rescue after a cached-round refresh bumps the draft, since the photo was not edited', async () => {
    await rescue(FARMER_A, 'file:///managed/rescued.jpg');
    cacheFarmerFollowups(database, FARMER_A, inquiryId, [{ id: roundId, round: 1, requested: 'both', prompt: 'Show the underside of the leaf.', state: 'waiting', createdAt: null, answeredAt: null, withdrawnAt: null, answer: null, missingInformation: false, missingPhoto: false, hasPhoto: false }]);
    saveFarmerFollowupDraft(database, FARMER_A, inquiryId, roundId, { body: 'Edited text.', photoUri: null });
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0]).toMatchObject({ body: 'Edited text.', photoUri: 'file:///managed/rescued.jpg' });
  });

  it('spends a waiting rescue when the farmer picks or removes a photo, so a replay cannot restore it', async () => {
    await rescue(FARMER_A, 'file:///managed/rescued.jpg');
    saveFarmerFollowupDraft(database, FARMER_A, inquiryId, roundId, { body: 'The leaf has spots.', photoUri: 'file:///managed/newer.jpg' });
    await spendFollowupRescues(database, FARMER_A, inquiryId, roundId);
    expect(await rescued()).toBeNull();
    expect(deleteFarmerFollowupPhoto).toHaveBeenCalledWith(FARMER_A, 'file:///managed/rescued.jpg');
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBe('file:///managed/newer.jpg');
  });

  it('does not delete the rescued file when the draft already holds it', async () => {
    await rescue(FARMER_A, 'file:///managed/rescued.jpg');
    saveFarmerFollowupDraft(database, FARMER_A, inquiryId, roundId, { body: 'The leaf has spots.', photoUri: 'file:///managed/rescued.jpg' });
    await spendFollowupRescues(database, FARMER_A, inquiryId, roundId);
    expect(deleteFarmerFollowupPhoto).not.toHaveBeenCalled();
  });

  it('rechecks the session after its last wait, so a farmer who signed out gets no photo and keeps the rescue', async () => {
    await rescue(FARMER_A);
    let current = true;
    jest.mocked(saveFarmerFollowupPhoto).mockImplementationOnce(async () => { current = false; return 'file:///managed/leaf.jpg'; });
    await recoverFollowupPicker(database, FARMER_A, () => current);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBeNull();
    expect(await rescued()).toContain('file:///managed/leaf.jpg');
  });

  it('gives a farmer who signs in while another farmer\'s pass is pending a pass of their own', async () => {
    const OTHER = 'another-owner';
    await AsyncStorage.setItem('@caneguard/rescued-picker-photo', JSON.stringify({ [JSON.stringify([OTHER, inquiryId, roundId])]: { id: 'o', launch: { flow: 'respond', owner: OTHER, inquiryId, roundId }, result: photo } }));
    let release: () => void = () => undefined;
    jest.mocked(saveFarmerFollowupPhoto).mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve('file:///managed/other.jpg'); }));
    const first = recoverFollowupPicker(database, OTHER, () => true);
    await rescue(FARMER_A, 'file:///managed/rescued.jpg');
    await recoverFollowupPicker(database, FARMER_A, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].photoUri).toBe('file:///managed/rescued.jpg');
    release();
    await first;
  });
});
