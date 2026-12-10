import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import type { CaneGuardDatabase } from '@/database/database';
import { requireOwnerIdentity } from '@/database/ownerIdentity';
import { farmerFollowupResponses, farmerInquiries } from '@/database/schema';
import type { FarmerInquiryFollowup } from '@/features/farmer-care/domain/farmerCareTypes';
import { emitSyncRecordsChanged } from '@/features/sync/services/syncEvents';

type ResponseRow = typeof farmerFollowupResponses.$inferSelect;

/** Keep a separate row for each account, request and office round. */
export function cacheFarmerFollowups(
  database: CaneGuardDatabase, ownerIdentity: string, inquiryId: string, rounds: FarmerInquiryFollowup[],
): void {
  const owner = requireOwnerIdentity(ownerIdentity);
  const now = new Date().toISOString();
  database.transaction((tx) => {
    for (const round of rounds) {
      const existing = tx.select().from(farmerFollowupResponses).where(and(
        eq(farmerFollowupResponses.ownerIdentity, owner), eq(farmerFollowupResponses.inquiryId, inquiryId),
        eq(farmerFollowupResponses.roundId, round.id),
      )).get();
      if (existing && round.state === 'waiting') {
        try {
          const previous = JSON.parse(existing.roundJson) as FarmerInquiryFollowup;
          if (previous.state !== 'waiting') continue;
        } catch { /* Replace a corrupt cached round with the server reading. */ }
      }
      tx.insert(farmerFollowupResponses).values({
        ownerIdentity: owner, inquiryId, roundId: round.id, roundJson: JSON.stringify(round),
        clientUuid: randomUUID(), updatedAt: now,
      }).onConflictDoUpdate({
        target: [farmerFollowupResponses.ownerIdentity, farmerFollowupResponses.inquiryId, farmerFollowupResponses.roundId],
        set: { roundJson: JSON.stringify(round), updatedAt: now },
      }).run();
    }
  });
  emitSyncRecordsChanged();
}

export function listFarmerFollowups(database: CaneGuardDatabase, ownerIdentity: string, inquiryId: string): ResponseRow[] {
  const rows = database.select().from(farmerFollowupResponses).where(and(
    eq(farmerFollowupResponses.ownerIdentity, requireOwnerIdentity(ownerIdentity)),
    eq(farmerFollowupResponses.inquiryId, inquiryId),
  )).all();
  const number = (row: ResponseRow): number => {
    try { return (JSON.parse(row.roundJson) as FarmerInquiryFollowup).round; } catch { return Number.MAX_SAFE_INTEGER; }
  };
  return rows.sort((a, b) => number(a) - number(b));
}

/** A cached final reply closes the inquiry even when its list omits round details. */
export function isFarmerFollowupInquiryClosed(database: Pick<CaneGuardDatabase, 'select'>, ownerIdentity: string, inquiryId: string): boolean {
  return database.select({ status: farmerInquiries.remoteStatus }).from(farmerInquiries).where(and(
    eq(farmerInquiries.ownerIdentity, requireOwnerIdentity(ownerIdentity)), eq(farmerInquiries.remoteId, inquiryId),
    eq(farmerInquiries.remoteStatus, 'replied'),
  )).all().length > 0;
}

/** Draft edits cannot change a payload once Send has committed it to the outbox. */
export function saveFarmerFollowupDraft(
  database: CaneGuardDatabase, ownerIdentity: string, inquiryId: string, roundId: string,
  input: { body: string; photoUri: string | null },
): boolean {
  const current = listFarmerFollowups(database, ownerIdentity, inquiryId).find((item) => item.roundId === roundId);
  if (!current || !isWaiting(current) || isFarmerFollowupInquiryClosed(database, ownerIdentity, inquiryId)) return false;
  const changed = database.update(farmerFollowupResponses).set({
    body: input.body, photoUri: input.photoUri, updatedAt: new Date().toISOString(),
  }).where(and(
    eq(farmerFollowupResponses.ownerIdentity, requireOwnerIdentity(ownerIdentity)),
    eq(farmerFollowupResponses.inquiryId, inquiryId), eq(farmerFollowupResponses.roundId, roundId),
    eq(farmerFollowupResponses.sendState, 'draft'), eq(farmerFollowupResponses.roundJson, current.roundJson),
  )).run().changes > 0;
  if (changed) emitSyncRecordsChanged();
  return changed;
}

function isWaiting(row: ResponseRow): boolean {
  try { return (JSON.parse(row.roundJson) as FarmerInquiryFollowup).state === 'waiting'; } catch { return false; }
}

export function queueFarmerFollowupResponse(
  database: CaneGuardDatabase, ownerIdentity: string, inquiryId: string, roundId: string,
): boolean {
  const row = listFarmerFollowups(database, ownerIdentity, inquiryId).find((item) => item.roundId === roundId);
  if (!row || (!row.body.trim() && !row.photoUri) || row.body.length > 500 || isFarmerFollowupInquiryClosed(database, ownerIdentity, inquiryId)) return false;
  let round: FarmerInquiryFollowup;
  try { round = JSON.parse(row.roundJson) as FarmerInquiryFollowup; } catch { return false; }
  if (round.state !== 'waiting') return false;
  const changed = database.update(farmerFollowupResponses).set({
    sendState: 'pending', updatedAt: new Date().toISOString(),
  }).where(and(
    eq(farmerFollowupResponses.ownerIdentity, requireOwnerIdentity(ownerIdentity)),
    eq(farmerFollowupResponses.inquiryId, inquiryId), eq(farmerFollowupResponses.roundId, roundId),
    eq(farmerFollowupResponses.sendState, 'draft'), eq(farmerFollowupResponses.roundJson, row.roundJson),
  )).run().changes > 0;
  if (changed) emitSyncRecordsChanged();
  return changed;
}

/** A process-local sync lock ensures no live attempt owns these claims at recovery. */
export function recoverFarmerFollowupClaims(database: CaneGuardDatabase, ownerIdentity: string): void {
  database.update(farmerFollowupResponses).set({ sendState: 'pending' }).where(and(
    eq(farmerFollowupResponses.ownerIdentity, requireOwnerIdentity(ownerIdentity)),
    eq(farmerFollowupResponses.sendState, 'sending'),
  )).run();
}

export function farmerFollowupClaimKey(row: Pick<ResponseRow, 'inquiryId' | 'roundId' | 'clientUuid'>): string {
  return JSON.stringify([row.inquiryId, row.roundId, row.clientUuid]);
}

/** Claim one payload at a time so a long upload cannot expire a later claim. */
export function claimFarmerFollowupResponses(database: CaneGuardDatabase, ownerIdentity: string, at: string, _staleBefore: string, refreshed?: ReadonlySet<string>): ResponseRow[] {
  const owner = requireOwnerIdentity(ownerIdentity);
  return database.transaction((tx) => {
    const rows = tx.select().from(farmerFollowupResponses).where(and(
      eq(farmerFollowupResponses.ownerIdentity, owner), eq(farmerFollowupResponses.sendState, 'pending'),
    )).all();
    for (const row of rows) {
      if (refreshed && !refreshed.has(farmerFollowupClaimKey(row))) continue;
      let state: FarmerInquiryFollowup['state'];
      try { state = (JSON.parse(row.roundJson) as FarmerInquiryFollowup).state; } catch { state = 'withdrawn'; }
      if (state === 'withdrawn' || ((state !== 'waiting' || isFarmerFollowupInquiryClosed(tx, owner, row.inquiryId)) && !row.attemptedAt)) {
        tx.update(farmerFollowupResponses).set({ sendState: 'failed', errorCode: 'WITHDRAWN' }).where(and(
          eq(farmerFollowupResponses.ownerIdentity, owner), eq(farmerFollowupResponses.inquiryId, row.inquiryId),
          eq(farmerFollowupResponses.roundId, row.roundId), eq(farmerFollowupResponses.sendState, 'pending'),
          eq(farmerFollowupResponses.roundJson, row.roundJson),
        )).run();
        continue;
      }
      const changed = tx.update(farmerFollowupResponses).set({ sendState: 'sending', attemptedAt: at, updatedAt: new Date().toISOString() }).where(and(
        eq(farmerFollowupResponses.ownerIdentity, owner), eq(farmerFollowupResponses.inquiryId, row.inquiryId),
        eq(farmerFollowupResponses.roundId, row.roundId), eq(farmerFollowupResponses.sendState, 'pending'),
        eq(farmerFollowupResponses.roundJson, row.roundJson),
      )).run().changes;
      if (changed) return [row];
    }
    return [];
  });
}

export function settleFarmerFollowupResponse(
  database: CaneGuardDatabase, ownerIdentity: string, row: ResponseRow, attemptedAt: string,
  state: 'sent' | 'pending' | 'failed' | 'draft', errorCode: string | null,
): boolean {
  const changed = database.update(farmerFollowupResponses).set({ sendState: state, errorCode, ...(state === 'draft' ? { clientUuid: randomUUID(), attemptedAt: null } : {}), ...(state === 'sent' ? { photoUri: null } : {}), updatedAt: new Date().toISOString() }).where(and(
    eq(farmerFollowupResponses.ownerIdentity, requireOwnerIdentity(ownerIdentity)),
    eq(farmerFollowupResponses.inquiryId, row.inquiryId), eq(farmerFollowupResponses.roundId, row.roundId),
    eq(farmerFollowupResponses.sendState, 'sending'), eq(farmerFollowupResponses.attemptedAt, attemptedAt),
  )).run().changes > 0;
  if (changed) emitSyncRecordsChanged();
  return changed;
}
