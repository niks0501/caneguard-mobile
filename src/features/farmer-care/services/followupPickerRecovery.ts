import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';

import type { CaneGuardDatabase } from '@/database/database';
import { isFarmerFollowupInquiryClosed, listFarmerFollowups, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { deleteFarmerFollowupPhoto, saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { releaseLiveScanImage } from '@/features/records/services/liveScanImages';

const KEY = 'farmer-followup-picker-v1';
type Launch = { owner: string; inquiryId: string; roundId: string };

export async function markFollowupPicker(launch: Launch): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(launch));
}
export async function clearFollowupPicker(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}
export async function hasFollowupPicker(): Promise<boolean> {
  return typeof (await AsyncStorage.getItem(KEY)) === 'string';
}

let recovery: Promise<void> | null = null;
export function recoverFollowupPicker(database: CaneGuardDatabase, owner: string, isCurrent: () => boolean): Promise<void> {
  if (recovery) return recovery;
  recovery = (async () => {
    const stored = await AsyncStorage.getItem(KEY);
    if (!stored) return;
    let launch: Launch;
    try { launch = JSON.parse(stored) as Launch; } catch { await clearFollowupPicker(); return; }
    if (!launch || typeof launch.owner !== 'string' || typeof launch.inquiryId !== 'string' || typeof launch.roundId !== 'string') {
      await clearFollowupPicker();
      return;
    }
    const result = await ImagePicker.getPendingResultAsync();
    await clearFollowupPicker();
    if (!result || !('canceled' in result) || result.canceled || !result.assets[0] || launch.owner !== owner || !isCurrent()) return;
    const row = listFarmerFollowups(database, owner, launch.inquiryId).find((item) => item.roundId === launch.roundId);
    if (!row || row.sendState !== 'draft' || isFarmerFollowupInquiryClosed(database, owner, launch.inquiryId)) return;
    let waiting = false;
    try { waiting = JSON.parse(row.roundJson).state === 'waiting'; } catch { return; }
    if (!waiting) return;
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
