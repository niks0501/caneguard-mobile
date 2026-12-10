import { File } from 'expo-file-system';

import type { CaneGuardDatabase } from '@/database/database';
import { submitFarmerFollowupAnswer } from '@/features/farmer-care/api/farmerCareApi';
import { cacheRemoteFarmerInquiry } from '@/features/farmer-care/data/farmerCareRepository';
import { claimFarmerFollowupResponses, settleFarmerFollowupResponse } from '@/features/farmer-care/data/farmerFollowupRepository';
import { ApiHttpError } from '@/features/shared/api/apiClient';
import { deleteFarmerFollowupPhoto, isFarmerFollowupPhotoUri } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { inquiryReadIsCurrent } from '@/features/farmer-care/services/inquiryReadGeneration';

/** Each claimed payload and UUID are immutable until the server acknowledges or refuses it. */
export async function syncFarmerFollowups(
  database: CaneGuardDatabase, owner: string, token: string, nowMs: number,
  imageExists: (uri: string) => boolean = (uri) => isFarmerFollowupPhotoUri(owner, uri) && new File(uri).exists,
): Promise<void> {
  const isCurrent = inquiryReadIsCurrent(database, owner);
  const at = new Date(nowMs).toISOString();
  const stale = new Date(nowMs - 5 * 60_000).toISOString();
  const rows = claimFarmerFollowupResponses(database, owner, at, stale);
  let offline = false;
  for (const row of rows) {
    if (!isCurrent()) return;
    if (offline) {
      settleFarmerFollowupResponse(database, owner, row, at, 'pending', null);
      continue;
    }
    if (row.photoUri) {
      let exists = false;
      try { exists = imageExists(row.photoUri); } catch { /* Treat unreadable files as missing. */ }
      if (!exists) {
        settleFarmerFollowupResponse(database, owner, row, at, 'failed', 'IMAGE_MISSING');
        continue;
      }
    }
    try {
      const remote = await submitFarmerFollowupAnswer(row.inquiryId, row.roundId, {
        clientUuid: row.clientUuid, body: row.body, imageUri: row.photoUri,
      }, token);
      if (!isCurrent()) return;
      const round = remote.followups?.find((item) => item.id === row.roundId);
      if (!round || round.state !== 'answered') throw new Error('Answer acknowledgement is incomplete.');
      cacheRemoteFarmerInquiry(database, owner, remote, new Date().toISOString());
      settleFarmerFollowupResponse(database, owner, row, at, 'sent', null);
      try { deleteFarmerFollowupPhoto(owner, row.photoUri); } catch { /* Keep the acknowledged state even if local cleanup fails. */ }
    } catch (error: unknown) {
      if (!isCurrent()) return;
      const status = error instanceof ApiHttpError ? error.status : 0;
      const permanent = status === 403 || status === 404 || status === 409 || status === 422;
      settleFarmerFollowupResponse(database, owner, row, at, permanent ? 'failed' : 'pending', permanent ? String(status) : null);
      if (!permanent) offline = true;
    }
  }
}
