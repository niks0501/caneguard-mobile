import type { CaneGuardDatabase } from '@/database/database';
import { claimPickerLaunch, completePickerRescue, launchPicker, readPickerLaunch } from '@/features/detection/imagePicker/pickerLaunchRecord';
import { isFarmerFollowupInquiryClosed, listFarmerFollowups, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { deleteFarmerFollowupPhoto, saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { releaseLiveScanImage } from '@/features/records/services/liveScanImages';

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
    const claim = await claimPickerLaunch('respond');
    if (claim.kind !== 'mine') return;
    const { launch, result } = claim;
    // A photo rescued after Android recreated the activity stays stored until its copy is saved.
    const finish = () => (claim.rescued ? completePickerRescue() : Promise.resolve());
    if (!result || !('canceled' in result) || result.canceled || !result.assets[0]) { await finish(); return; }
    if (launch.owner !== owner || !isCurrent()) return;
    const row = listFarmerFollowups(database, owner, launch.inquiryId).find((item) => item.roundId === launch.roundId);
    if (!row || row.sendState !== 'draft' || isFarmerFollowupInquiryClosed(database, owner, launch.inquiryId)) { await finish(); return; }
    let waiting = false;
    try { waiting = JSON.parse(row.roundJson).state === 'waiting'; } catch { await finish(); return; }
    if (!waiting) { await finish(); return; }
    const uri = await saveFarmerFollowupPhoto(owner, result.assets[0].uri);
    let committed = false;
    try {
      const current = listFarmerFollowups(database, owner, launch.inquiryId).find((item) => item.roundId === launch.roundId);
      let currentWaiting = false;
      try { currentWaiting = Boolean(current && JSON.parse(current.roundJson).state === 'waiting'); } catch { /* Invalid cached round cannot receive a photo. */ }
      if (!isCurrent() || !current || !currentWaiting || current.sendState !== 'draft' || isFarmerFollowupInquiryClosed(database, owner, launch.inquiryId) || !saveFarmerFollowupDraft(database, owner, launch.inquiryId, launch.roundId, { body: current.body, photoUri: uri })) {
        deleteFarmerFollowupPhoto(owner, uri);
        return;
      }
      committed = true;
      await finish();
      if (current.photoUri && current.photoUri !== uri) {
        try { deleteFarmerFollowupPhoto(owner, current.photoUri); } catch { /* Orphan cleanup retries later. */ }
      }
    } catch (error) {
      if (!committed) {
        try { deleteFarmerFollowupPhoto(owner, uri); } catch { /* Orphan cleanup retries later. */ }
      }
      throw error;
    } finally { releaseLiveScanImage(uri); }
  })().finally(() => { recovery = null; });
  return recovery;
}
