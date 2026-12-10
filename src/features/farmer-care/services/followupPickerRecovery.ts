import type { CaneGuardDatabase } from '@/database/database';
import { claimPickerLaunch, completePickerRescue, launchPicker, listPickerRescues, readPickerLaunch, recordRescueCopy, setPickerRescueSaver, type Rescue } from '@/features/detection/imagePicker/pickerLaunchRecord';
import { isFarmerFollowupInquiryClosed, listFarmerFollowups, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { deleteFarmerFollowupPhoto, farmerFollowupPhotoExists, saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { holdLiveScanImage, releaseLiveScanImage } from '@/features/records/services/liveScanImages';

// Every picker launch can rescue a Respond photo, so its bytes always go to managed storage first.
setPickerRescueSaver(saveFarmerFollowupPhoto);

type Launch = { owner: string; inquiryId: string; roundId: string };

export function launchFollowupPicker<T extends { canceled: boolean }>(launch: Launch, open: () => Promise<T>): Promise<T> {
  return launchPicker({ flow: 'respond', ...launch }, open);
}
export async function hasFollowupPicker(): Promise<boolean> {
  return (await readPickerLaunch())?.flow === 'respond';
}

// One pass per farmer: a farmer who signs in while another's pass is pending gets their own.
const recoveries = new Map<string, Promise<void>>();
/**
 * Brings every photo this farmer has waiting - from a launch Android interrupted, or rescued after the
 * activity was recreated - onto its own draft, each by its own launch. A photo stays stored until its
 * draft or queued answer holds it, so every step can be replayed: a stop or a refused write leaves the
 * photo to be retried, and a photo the draft already holds is only completed, never restored or deleted.
 */
export function recoverFollowupPicker(database: CaneGuardDatabase, owner: string, isCurrent: () => boolean): Promise<void> {
  const running = recoveries.get(owner);
  if (running) return running;
  const recovery = (async () => {
    // A fresh process: move the pending native result into the rescue index before the marker goes.
    await claimPickerLaunch('respond', owner);
    let failure: unknown = null;
    for (const rescue of await listPickerRescues(owner)) {
      try { await recoverRescue(database, owner, isCurrent, rescue); } catch (error) { failure ??= error; }
    }
    if (failure) throw failure;
  })().finally(() => { recoveries.delete(owner); });
  recoveries.set(owner, recovery);
  return recovery;
}

async function recoverRescue(database: CaneGuardDatabase, owner: string, isCurrent: () => boolean, rescue: Rescue): Promise<void> {
  const { launch, result, managedUri } = rescue;
  const rounds = () => listFarmerFollowups(database, owner, launch.inquiryId);
  // A draft or a queued answer that names the file owns it; only an unowned copy may be deleted.
  const owned = (uri: string) => rounds().some((item) => item.photoUri === uri);
  const discard = async () => {
    if (managedUri) {
      if (!owned(managedUri)) { try { deleteFarmerFollowupPhoto(owner, managedUri); } catch { /* Orphan cleanup retries later. */ } }
      releaseLiveScanImage(managedUri);
    }
    await completePickerRescue(rescue);
  };
  const asset = result && 'canceled' in result && !result.canceled ? result.assets?.[0] : null;
  if (!asset) { await discard(); return; }
  if (!isCurrent()) return;
  const row = rounds().find((item) => item.roundId === launch.roundId);
  // Replay after the draft write: the draft holds this copy already, so only the entry remains.
  if (managedUri && row?.photoUri === managedUri) { releaseLiveScanImage(managedUri); await completePickerRescue(rescue); return; }
  if (!row || row.sendState !== 'draft' || isFarmerFollowupInquiryClosed(database, owner, launch.inquiryId)) { await discard(); return; }
  let waiting = false;
  try { waiting = JSON.parse(row.roundJson).state === 'waiting'; } catch { await discard(); return; }
  if (!waiting) { await discard(); return; }
  let uri: string;
  if (managedUri) {
    // A recorded copy that is gone was attached and later replaced or removed by the farmer.
    if (!farmerFollowupPhotoExists(owner, managedUri)) { await completePickerRescue(rescue); return; }
    uri = managedUri;
    holdLiveScanImage(uri);
  } else {
    uri = await saveFarmerFollowupPhoto(owner, asset.uri);
    try { await recordRescueCopy(rescue, uri); } catch (error) {
      try { deleteFarmerFollowupPhoto(owner, uri); } catch { /* Orphan cleanup retries later. */ }
      releaseLiveScanImage(uri);
      throw error;
    }
  }
  try {
    const current = rounds().find((item) => item.roundId === launch.roundId);
    let currentWaiting = false;
    try { currentWaiting = Boolean(current && JSON.parse(current.roundJson).state === 'waiting'); } catch { /* Invalid cached round cannot receive a photo. */ }
    // A lost session keeps the stored photo for the next start.
    if (!isCurrent()) return;
    if (!current || !currentWaiting || current.sendState !== 'draft' || isFarmerFollowupInquiryClosed(database, owner, launch.inquiryId)) {
      await discard();
      return;
    }
    if (!saveFarmerFollowupDraft(database, owner, launch.inquiryId, launch.roundId, { body: current.body, photoUri: uri })) return;
    await completePickerRescue(rescue);
    if (current.photoUri && current.photoUri !== uri) {
      try { deleteFarmerFollowupPhoto(owner, current.photoUri); } catch { /* Orphan cleanup retries later. */ }
    }
  } finally { releaseLiveScanImage(uri); }
}

/**
 * The farmer chose a different photo, or none, for this draft: whatever rescue is still waiting for it
 * is spent, so a replay can never put an older photo back over their choice. Its unowned copy goes too.
 */
export async function spendFollowupRescues(database: CaneGuardDatabase, owner: string, inquiryId: string, roundId: string): Promise<void> {
  for (const rescue of await listPickerRescues(owner)) {
    if (rescue.launch.inquiryId !== inquiryId || rescue.launch.roundId !== roundId) continue;
    const owned = rescue.managedUri ? listFarmerFollowups(database, owner, inquiryId).some((item) => item.photoUri === rescue.managedUri) : true;
    if (rescue.managedUri && !owned) { try { deleteFarmerFollowupPhoto(owner, rescue.managedUri); } catch { /* Orphan cleanup retries later. */ } }
    await completePickerRescue(rescue);
  }
}
