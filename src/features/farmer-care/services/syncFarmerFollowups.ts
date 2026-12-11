import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';

import type { CaneGuardDatabase } from '@/database/database';
import { fetchFarmerInquiry, submitFarmerFollowupAnswer } from '@/features/farmer-care/api/farmerCareApi';
import { cacheRemoteFarmerInquiry } from '@/features/farmer-care/data/farmerCareRepository';
import { claimFarmerFollowupResponses, recoverFarmerFollowupClaims, settleFarmerFollowupResponse } from '@/features/farmer-care/data/farmerFollowupRepository';
import { ApiHttpError } from '@/features/shared/api/apiClient';
import { deleteFarmerFollowupPhoto, isFarmerFollowupPhotoUri } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { inquiryReadIsCurrent } from '@/features/farmer-care/services/inquiryReadGeneration';
import { farmerInquiryIsHeld, holdFarmerInquiryUntil, inquiryHoldsUntilMs } from '@/features/farmer-care/services/inquirySyncHold';

// One worker per database and owner: on process restart there is no live owner of a stored claim.
const active = new WeakMap<CaneGuardDatabase, Set<string>>();
const wakeAfterActive = new WeakMap<CaneGuardDatabase, Map<string, () => void>>();

/** Each claimed payload and UUID stay immutable until the server acknowledges or refuses it. */
export async function syncFarmerFollowups(
  database: CaneGuardDatabase, owner: string, token: string, nowMs: number,
  imageExists: (uri: string) => boolean = (uri) => isFarmerFollowupPhotoUri(owner, uri) && new File(uri).exists,
  sessionIsCurrent: () => boolean = () => true,
  onHold?: (deadline: number) => void,
  refreshed?: ReadonlySet<string>,
): Promise<void> {
  let owners = active.get(database);
  if (!owners) { owners = new Set(); active.set(database, owners); }
  if (!sessionIsCurrent()) return;
  if (owners.has(owner)) {
    if (onHold) {
      let waiting = wakeAfterActive.get(database);
      if (!waiting) { waiting = new Map(); wakeAfterActive.set(database, waiting); }
      waiting.set(owner, () => { if (sessionIsCurrent()) onHold(Date.now()); });
    }
    return;
  }
  if (farmerInquiryIsHeld(owner, nowMs)) { onHold?.(inquiryHoldsUntilMs.get(owner)!); return; }
  owners.add(owner);
  const isReadCurrent = inquiryReadIsCurrent(database, owner);
  const isCurrent = () => sessionIsCurrent() && isReadCurrent();
  const startedAt = Date.now();
  try {
    if (!isCurrent()) return;
    recoverFarmerFollowupClaims(database, owner);
    while (isCurrent()) {
      const attempt = `${new Date(nowMs).toISOString()}|${randomUUID()}`;
      const [row] = claimFarmerFollowupResponses(database, owner, attempt, '', refreshed);
      if (!row) return;
      if (row.photoUri) {
        let exists = false;
        try { exists = imageExists(row.photoUri); } catch { /* Unreadable files are missing. */ }
        if (!exists) {
          settleFarmerFollowupResponse(database, owner, row, attempt, 'draft', 'IMAGE_MISSING');
          continue;
        }
      }
      try {
        if (!isCurrent()) return;
        const remote = await submitFarmerFollowupAnswer(row.inquiryId, row.roundId, {
          clientUuid: row.clientUuid, body: row.body, imageUri: row.photoUri,
        }, token);
        if (!isCurrent()) return;
        const round = remote.followups?.find((item) => item.id === row.roundId);
        if (!round || round.state !== 'answered') throw new Error('Answer acknowledgement is incomplete.');
        cacheRemoteFarmerInquiry(database, owner, remote, new Date().toISOString());
        if (settleFarmerFollowupResponse(database, owner, row, attempt, 'sent', null)) {
          try { deleteFarmerFollowupPhoto(owner, row.photoUri); } catch { /* The acknowledged state remains authoritative. */ }
        }
      } catch (error: unknown) {
        if (!isCurrent()) return;
        const status = error instanceof ApiHttpError ? error.status : 0;
        if (status === 409) {
          try {
            const remote = await fetchFarmerInquiry(row.inquiryId, token);
            if (!isCurrent()) return;
            cacheRemoteFarmerInquiry(database, owner, remote, new Date().toISOString());
          } catch { /* A conflict remains terminal even when reconciliation is unavailable. */ }
        }
        if (status === 422) {
          settleFarmerFollowupResponse(database, owner, row, attempt, 'draft', '422');
          continue;
        }
        const permanent = status === 403 || status === 404 || status === 409;
        settleFarmerFollowupResponse(database, owner, row, attempt, permanent ? 'failed' : 'pending', permanent ? String(status) : null);
        if (!permanent) {
          if (error instanceof ApiHttpError && error.retryAfterMs) {
            holdFarmerInquiryUntil(owner, nowMs + Math.max(0, Date.now() - startedAt) + error.retryAfterMs);
            onHold?.(inquiryHoldsUntilMs.get(owner)!);
          }
          return;
        }
      }
    }
  } finally {
    owners.delete(owner);
    const waiting = wakeAfterActive.get(database);
    const wake = waiting?.get(owner);
    waiting?.delete(owner);
    wake?.();
  }
}
