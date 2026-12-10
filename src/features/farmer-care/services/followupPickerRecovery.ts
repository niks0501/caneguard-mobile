import type { CaneGuardDatabase } from '@/database/database';
import { claimPickerLaunch, completePickerRescue, launchPicker, readPickerLaunch } from '@/features/detection/imagePicker/pickerLaunchRecord';
import { isFarmerFollowupInquiryClosed, listFarmerFollowups, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { deleteFarmerFollowupPhoto, isFarmerFollowupPhotoUri, saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { holdLiveScanImage, releaseLiveScanImage } from '@/features/records/services/liveScanImages';

type Launch = { owner: string; inquiryId: string; roundId: string };

export function launchFollowupPicker<T extends { canceled: boolean }>(launch: Launch, open: () => Promise<T>): Promise<T> {
  return launchPicker({ flow: 'respond', ...launch }, open);
}
export async function hasFollowupPicker(): Promise<boolean> {
  return (await readPickerLaunch())?.flow === 'respond';
}

let recovery: Promise<void> | null = null;
export function recoverFollowupPicker(database: CaneGuardDatabase, owner: string, isCurrent: () => boolean): Promise<void> {
  if (recovery) return recovery;
  recovery = (async () => {
    const claim = await claimPickerLaunch('respond', owner);
    if (claim.kind !== 'mine') return;
    const { launch, result } = claim;
    const rescued = Boolean(claim.rescued);
    // A rescued photo stays stored until its draft holds it; only a definitive discard releases it,
    // and then its managed copy goes too. A thrown error or a lost session keeps it for a retry.
    const discard = async () => {
      if (!rescued) return;
      if (claim.managedUri) { try { deleteFarmerFollowupPhoto(owner, claim.managedUri); } catch { /* Orphan cleanup retries later. */ } releaseLiveScanImage(claim.managedUri); }
      await completePickerRescue(launch);
    };
    if (!result || !('canceled' in result) || result.canceled || !result.assets[0]) { await discard(); return; }
    if (launch.owner !== owner || !isCurrent()) return;
    const row = listFarmerFollowups(database, owner, launch.inquiryId).find((item) => item.roundId === launch.roundId);
    if (!row || row.sendState !== 'draft' || isFarmerFollowupInquiryClosed(database, owner, launch.inquiryId)) { await discard(); return; }
    let waiting = false;
    try { waiting = JSON.parse(row.roundJson).state === 'waiting'; } catch { await discard(); return; }
    if (!waiting) { await discard(); return; }
    const uri = claim.managedUri && isFarmerFollowupPhotoUri(owner, claim.managedUri) ? claim.managedUri : await saveFarmerFollowupPhoto(owner, result.assets[0].uri);
    if (claim.managedUri === uri) holdLiveScanImage(uri);
    let committed = false;
    let keepCopy = false;
    try {
      const current = listFarmerFollowups(database, owner, launch.inquiryId).find((item) => item.roundId === launch.roundId);
      let currentWaiting = false;
      try { currentWaiting = Boolean(current && JSON.parse(current.roundJson).state === 'waiting'); } catch { /* Invalid cached round cannot receive a photo. */ }
      if (!isCurrent()) { keepCopy = rescued; if (!rescued) deleteFarmerFollowupPhoto(owner, uri); return; }
      if (!current || !currentWaiting || current.sendState !== 'draft' || isFarmerFollowupInquiryClosed(database, owner, launch.inquiryId)) {
        deleteFarmerFollowupPhoto(owner, uri);
        await completePickerRescue(launch).catch(() => undefined);
        return;
      }
      if (!saveFarmerFollowupDraft(database, owner, launch.inquiryId, launch.roundId, { body: current.body, photoUri: uri })) {
        keepCopy = rescued;
        if (!rescued) deleteFarmerFollowupPhoto(owner, uri);
        return;
      }
      committed = true;
      await completePickerRescue(launch);
      if (current.photoUri && current.photoUri !== uri) {
        try { deleteFarmerFollowupPhoto(owner, current.photoUri); } catch { /* Orphan cleanup retries later. */ }
      }
    } catch (error) {
      if (!committed && !rescued) {
        try { deleteFarmerFollowupPhoto(owner, uri); } catch { /* Orphan cleanup retries later. */ }
      }
      if (!committed) keepCopy = rescued;
      throw error;
    } finally { if (!keepCopy) releaseLiveScanImage(uri); }
  })().finally(() => { recovery = null; });
  return recovery;
}
