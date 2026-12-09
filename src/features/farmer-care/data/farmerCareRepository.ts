import { and, asc, desc, eq, gt, inArray, lt, notInArray, or, sql } from 'drizzle-orm';

import type { CaneGuardDatabase } from '@/database/database';
import { requireOwnerIdentity } from '@/database/ownerIdentity';
import {
  farmerAdvisories,
  farmerInquiries,
  farmerInquiryPhotos,
  scanRecords,
  type FarmerAdvisoryRow,
  type FarmerInquiryPhotoRow,
  type FarmerInquiryRow,
} from '@/database/schema';
import type { FarmerInquiryReply } from '@/features/farmer-care/domain/farmerCareTypes';
import { emitSyncRecordsChanged } from '@/features/sync/services/syncEvents';

/** A request that was tried a moment ago waits before the next automatic try. */
export const FARMER_INQUIRY_RETRY_COOLDOWN_MS = 60_000;
/** A row that has said "sending" for longer than this was left behind by a closed app. */
export const FARMER_INQUIRY_STALE_SYNCING_MS = 5 * 60_000;

export interface FarmerInquiryItem {
  id: string;
  scanRecordId: string;
  scanChainId: string;
  barangay: string;
  landmark: string | null;
  concern: string | null;
  aiLabel: string | null;
  aiConfidencePercent: number | null;
  syncStatus: FarmerInquiryRow['syncStatus'];
  remoteId: string | null;
  remoteStatus: string | null;
  replies: FarmerInquiryReply[];
  lastSyncErrorCode: string | null;
  /** A final refusal to a follow-up photo that still stands for this request, or null. */
  photoRefusalCode: string | null;
  createdAt: string;
}

export interface EnqueueFarmerInquiryInput {
  id: string;
  ownerIdentity: string;
  scanRecordId: string;
  barangay: string;
  landmark?: string | null;
  concern?: string | null;
  aiLabel?: string | null;
  aiConfidencePercent?: number | null;
  createdAt: string;
}

function toItem(row: FarmerInquiryRow): FarmerInquiryItem {
  return {
    id: row.id,
    scanRecordId: row.scanRecordId,
    scanChainId: row.scanChainId,
    barangay: row.barangay,
    landmark: row.landmark,
    concern: row.concern,
    aiLabel: row.aiLabel,
    aiConfidencePercent: row.aiConfidencePercent,
    syncStatus: row.syncStatus,
    remoteId: row.remoteId,
    remoteStatus: row.remoteStatus,
    replies: parseReplies(row.repliesJson),
    lastSyncErrorCode: row.lastSyncErrorCode,
    photoRefusalCode: row.photoRefusalCode,
    createdAt: row.createdAt,
  };
}

function parseReplies(value: string | null): FarmerInquiryReply[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as FarmerInquiryReply[]) : [];
  } catch {
    return [];
  }
}

/**
 * The first scan of a Check Again chain. A follow-up check belongs to the same
 * plant, so the whole chain shares one request.
 */
export function resolveScanChainId(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  scanRecordId: string,
): string | null {
  const owner = requireOwnerIdentity(ownerIdentity);
  let currentId = scanRecordId;
  const seen = new Set<string>();
  for (;;) {
    if (seen.has(currentId)) return currentId;
    seen.add(currentId);
    const row = database
      .select({ id: scanRecords.id, followsUpScanId: scanRecords.followsUpScanId })
      .from(scanRecords)
      .where(and(eq(scanRecords.id, currentId), eq(scanRecords.ownerIdentity, owner)))
      .get();
    if (!row) return seen.size === 1 ? null : currentId;
    if (!row.followsUpScanId) return row.id;
    currentId = row.followsUpScanId;
  }
}

/** The newest request for this plant, whatever its state. */
export function findFarmerInquiryForChain(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  scanChainId: string,
): FarmerInquiryItem | null {
  const owner = requireOwnerIdentity(ownerIdentity);
  const row = database
    .select()
    .from(farmerInquiries)
    .where(and(eq(farmerInquiries.ownerIdentity, owner), eq(farmerInquiries.scanChainId, scanChainId)))
    .orderBy(desc(farmerInquiries.createdAt))
    .get();
  return row ? toItem(row) : null;
}

export function listFarmerInquiries(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): FarmerInquiryItem[] {
  const owner = requireOwnerIdentity(ownerIdentity);
  return database
    .select()
    .from(farmerInquiries)
    .where(eq(farmerInquiries.ownerIdentity, owner))
    .orderBy(desc(farmerInquiries.createdAt))
    .all()
    .map(toItem);
}

/** Requests saved on this phone that the office has not received yet (waiting, sending or failed). */
export function countUnsentFarmerInquiries(database: CaneGuardDatabase, ownerIdentity: string): number {
  const owner = requireOwnerIdentity(ownerIdentity);
  return database
    .select({ id: farmerInquiries.id })
    .from(farmerInquiries)
    .where(and(eq(farmerInquiries.ownerIdentity, owner), sql`${farmerInquiries.syncStatus} != 'synced'`))
    .all().length + countUnsentFarmerInquiryPhotos(database, owner);
}

/** Whether this request is still waiting on the office, so asking again would only repeat it. */
export function isInquiryOpen(item: Pick<FarmerInquiryItem, 'syncStatus' | 'remoteStatus'>): boolean {
  return item.syncStatus !== 'failed' && item.remoteStatus !== 'replied';
}

/**
 * Saves a request for sending. One live request per plant: asking again while
 * the first is still open returns the first instead of making a duplicate.
 */
export function enqueueFarmerInquiry(
  database: CaneGuardDatabase,
  input: EnqueueFarmerInquiryInput,
): { item: FarmerInquiryItem; created: boolean } {
  const owner = requireOwnerIdentity(input.ownerIdentity);
  const saved = database.transaction((transaction) => {
    const chainId = resolveScanChainId(transaction as unknown as CaneGuardDatabase, owner, input.scanRecordId);
    if (chainId === null) {
      throw new Error('The saved scan for this request was not found.');
    }
    const existing = findFarmerInquiryForChain(transaction as unknown as CaneGuardDatabase, owner, chainId);
    if (existing && isInquiryOpen(existing)) {
      return { item: existing, created: false };
    }
    transaction
      .insert(farmerInquiries)
      .values({
        id: input.id,
        ownerIdentity: owner,
        scanRecordId: input.scanRecordId,
        scanChainId: chainId,
        barangay: input.barangay,
        landmark: input.landmark?.trim() || null,
        concern: input.concern ?? null,
        aiLabel: input.aiLabel ?? null,
        aiConfidencePercent: input.aiConfidencePercent ?? null,
        syncStatus: 'pending',
        createdAt: input.createdAt,
        updatedAt: input.createdAt,
      })
      .run();
    const row = transaction.select().from(farmerInquiries).where(eq(farmerInquiries.id, input.id)).get();
    if (!row) throw new Error('The request could not be saved.');
    return { item: toItem(row), created: true };
  });
  // After the commit, so an open screen re-reads the saved request instead of staying stale.
  if (saved.created) emitSyncRecordsChanged();
  return saved;
}

/** Requests the phone should try to send now: waiting, or left "sending" by a closed app. */
export function findFarmerInquirySendCandidates(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  options: { nowMs?: number; limit?: number } = {},
): FarmerInquiryItem[] {
  const owner = requireOwnerIdentity(ownerIdentity);
  const nowMs = options.nowMs ?? Date.now();
  const cooledBefore = new Date(nowMs - FARMER_INQUIRY_RETRY_COOLDOWN_MS).toISOString();
  const staleBefore = new Date(nowMs - FARMER_INQUIRY_STALE_SYNCING_MS).toISOString();
  return database
    .select()
    .from(farmerInquiries)
    .where(
      and(
        eq(farmerInquiries.ownerIdentity, owner),
        or(
          and(
            eq(farmerInquiries.syncStatus, 'pending'),
            or(
              sql`${farmerInquiries.lastSyncAttemptAt} is null`,
              lt(farmerInquiries.lastSyncAttemptAt, cooledBefore),
            ),
          ),
          and(eq(farmerInquiries.syncStatus, 'syncing'), lt(farmerInquiries.lastSyncAttemptAt, staleBefore)),
        ),
      ),
    )
    .orderBy(asc(farmerInquiries.createdAt))
    .limit(options.limit ?? 5)
    .all()
    .map(toItem);
}

/** Claims a request for sending. False when another send already holds it or it is no longer waiting. */
export function markFarmerInquirySyncing(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  id: string,
  attemptedAt: string,
  staleBefore: string,
): boolean {
  const owner = requireOwnerIdentity(ownerIdentity);
  const result = database
    .update(farmerInquiries)
    .set({
      syncStatus: 'syncing',
      syncAttemptCount: sql`${farmerInquiries.syncAttemptCount} + 1`,
      lastSyncAttemptAt: attemptedAt,
      updatedAt: attemptedAt,
    })
    .where(
      and(
        eq(farmerInquiries.id, id),
        eq(farmerInquiries.ownerIdentity, owner),
        or(
          eq(farmerInquiries.syncStatus, 'pending'),
          and(eq(farmerInquiries.syncStatus, 'syncing'), lt(farmerInquiries.lastSyncAttemptAt, staleBefore)),
        ),
      ),
    )
    .run();
  return result.changes === 1;
}

export function markFarmerInquirySent(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  id: string,
  remote: { remoteId: string; status: string; replies: FarmerInquiryReply[] },
  syncedAt: string,
  attemptedAt?: string,
): void {
  const owner = requireOwnerIdentity(ownerIdentity);
  const result = database
    .update(farmerInquiries)
    .set({
      syncStatus: 'synced',
      remoteId: remote.remoteId,
      remoteStatus: remote.status,
      repliesJson: JSON.stringify(remote.replies),
      lastSyncErrorCode: null,
      lastSyncedAt: syncedAt,
      updatedAt: syncedAt,
    })
    .where(and(eq(farmerInquiries.id, id), eq(farmerInquiries.ownerIdentity, owner),
      ...(attemptedAt ? [eq(farmerInquiries.syncStatus, 'syncing'), eq(farmerInquiries.lastSyncAttemptAt, attemptedAt)] : [])))
    .run();
  if (result.changes > 0) emitSyncRecordsChanged();
}

/** The request goes back to waiting. Used for signal loss, a paused office, or any answer that says "later". */
export function markFarmerInquiryWaiting(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  id: string,
  errorCode: string,
  at: string,
  attemptedAt?: string,
): void {
  const owner = requireOwnerIdentity(ownerIdentity);
  const result = database
    .update(farmerInquiries)
    .set({ syncStatus: 'pending', lastSyncErrorCode: errorCode, lastSyncAttemptAt: at, updatedAt: at })
    .where(and(eq(farmerInquiries.id, id), eq(farmerInquiries.ownerIdentity, owner),
      ...(attemptedAt ? [eq(farmerInquiries.syncStatus, 'syncing'), eq(farmerInquiries.lastSyncAttemptAt, attemptedAt)] : [])))
    .run();
  if (result.changes > 0) emitSyncRecordsChanged();
}

/** The office will never accept this request as it stands: shown to the farmer, who can ask again. */
export function markFarmerInquiryFailed(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  id: string,
  errorCode: string,
  at: string,
  attemptedAt?: string,
): void {
  const owner = requireOwnerIdentity(ownerIdentity);
  const result = database
    .update(farmerInquiries)
    .set({ syncStatus: 'failed', lastSyncErrorCode: errorCode, lastSyncAttemptAt: at, updatedAt: at })
    .where(and(eq(farmerInquiries.id, id), eq(farmerInquiries.ownerIdentity, owner),
      ...(attemptedAt ? [eq(farmerInquiries.syncStatus, 'syncing'), eq(farmerInquiries.lastSyncAttemptAt, attemptedAt)] : [])))
    .run();
  if (result.changes > 0) emitSyncRecordsChanged();
}

/** Cache an office request that has no matching row on this phone. Empty scan IDs mean no local scan. */
export function cacheRemoteFarmerInquiry(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  remote: { remoteId: string; clientUuid: string | null; status: string; replies: FarmerInquiryReply[]; photoCount?: number | null; barangay?: string; landmark?: string | null; concern?: string | null; createdAt?: string | null },
  at: string,
): void {
  const owner = requireOwnerIdentity(ownerIdentity);
  const existing = database.select().from(farmerInquiries).where(and(
    eq(farmerInquiries.ownerIdentity, owner),
    or(eq(farmerInquiries.remoteId, remote.remoteId), ...(remote.clientUuid ? [eq(farmerInquiries.id, remote.clientUuid)] : [])),
  )).get();
  if (existing) {
    // A matching client UUID confirms that the office received this exact local submission.
    if (!existing.remoteId && remote.clientUuid === existing.id) {
      markFarmerInquirySent(database, owner, existing.id, remote, at);
    } else if (existing.remoteId === remote.remoteId) {
      const current = toItem(existing);
      const olderStatus = (current.remoteStatus === 'replied' && remote.status !== 'replied') ||
        (current.remoteStatus === 'reviewing' && remote.status === 'new');
      if (!olderStatus && (remote.status !== 'replied' || remote.replies.length >= current.replies.length)) {
        applyFarmerInquiryRemoteState(database, owner, remote.remoteId, remote, at);
      }
    }
    return;
  }
  const result = database.insert(farmerInquiries).values({
    id: remote.remoteId, ownerIdentity: owner, scanRecordId: '', scanChainId: '',
    barangay: remote.barangay ?? '', landmark: remote.landmark ?? null, concern: remote.concern ?? null,
    syncStatus: 'synced', remoteId: remote.remoteId, remoteStatus: remote.status,
    repliesJson: JSON.stringify(remote.replies), lastSyncedAt: at,
    createdAt: remote.createdAt ?? '', updatedAt: at,
  }).onConflictDoNothing().run();
  if (result.changes > 0) emitSyncRecordsChanged();
}

/** Mirrors the office's progress and replies onto a request the office already holds. */
export function applyFarmerInquiryRemoteState(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  remoteId: string,
  remote: { status: string; replies: FarmerInquiryReply[]; photoCount?: number | null },
  at: string,
): void {
  const owner = requireOwnerIdentity(ownerIdentity);
  const existing = database.select().from(farmerInquiries).where(and(
    eq(farmerInquiries.remoteId, remoteId), eq(farmerInquiries.ownerIdentity, owner),
  )).get();
  if (!existing) return;
  // Do not replace a newer status or more complete reply history with an older response.
  if ((existing.remoteStatus === 'replied' && remote.status !== 'replied') ||
      (existing.remoteStatus === 'reviewing' && remote.status === 'new') ||
      (remote.status === 'replied' && remote.replies.length < parseReplies(existing.repliesJson).length)) return;
  const clearRefusal = existing.photoRefusalCode === PHOTO_LIMIT_CODE &&
    typeof remote.photoCount === 'number' && remote.photoCount < FARMER_INQUIRY_PHOTO_LIMIT;
  const repliesJson = JSON.stringify(remote.replies);
  if (existing.syncStatus === 'synced' && existing.remoteStatus === remote.status &&
      existing.repliesJson === repliesJson && !clearRefusal) return;
  const result = database
    .update(farmerInquiries)
    .set({
      syncStatus: 'synced',
      remoteStatus: remote.status,
      repliesJson,
      photoRefusalCode: clearRefusal ? null : existing.photoRefusalCode,
      lastSyncedAt: at,
      updatedAt: at,
    })
    .where(and(eq(farmerInquiries.remoteId, remoteId), eq(farmerInquiries.ownerIdentity, owner)))
    .run();
  // An office reply must re-render a screen that is already open.
  if (result.changes > 0) emitSyncRecordsChanged();
}

/** Removes a request that never reached the office. A sent request stays as the farmer's record. */
export function deleteUnsentFarmerInquiry(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  id: string,
): boolean {
  const owner = requireOwnerIdentity(ownerIdentity);
  const result = database
    .delete(farmerInquiries)
    .where(
      and(
        eq(farmerInquiries.id, id),
        eq(farmerInquiries.ownerIdentity, owner),
        inArray(farmerInquiries.syncStatus, ['pending', 'failed']),
      ),
    )
    .run();
  emitSyncRecordsChanged();
  return result.changes === 1;
}

/** A follow-up photo the farmer added to a request. */
export interface FarmerInquiryPhotoItem {
  id: string;
  inquiryId: string;
  scanRecordId: string;
  syncStatus: FarmerInquiryPhotoRow['syncStatus'];
  lastSyncErrorCode: string | null;
  createdAt: string;
}

/** The office has this many photos already (the request's first one counts). Never retried. */
export const PHOTO_LIMIT_CODE = 'PHOTO_LIMIT';
/** The office closed the request, so it takes no more photos. Never retried. */
export const INQUIRY_CLOSED_CODE = 'INQUIRY_CLOSED';
/** The office no longer has the request the photo was meant for (a 404 on a request it once accepted). */
export const INQUIRY_GONE_CODE = 'INQUIRY_GONE';
/** Refusals no retry can change: the farmer can only read them and dismiss the photo. */
export const PERMANENT_PHOTO_REFUSALS: readonly string[] = [PHOTO_LIMIT_CODE, INQUIRY_CLOSED_CODE, INQUIRY_GONE_CODE];
/** Photos the office keeps per request, the request's own first one included. */
export const FARMER_INQUIRY_PHOTO_LIMIT = 2;

/**
 * Remembers on the request that the office refused a follow-up photo for good, so the attach action
 * stays away after the refused photo is removed and across restarts.
 */
export function rememberFarmerInquiryPhotoRefusal(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  inquiryId: string,
  code: string,
): void {
  const owner = requireOwnerIdentity(ownerIdentity);
  if (!PERMANENT_PHOTO_REFUSALS.includes(code)) return;
  database
    .update(farmerInquiries)
    .set({ photoRefusalCode: code })
    .where(and(eq(farmerInquiries.id, inquiryId), eq(farmerInquiries.ownerIdentity, owner)))
    .run();
  emitSyncRecordsChanged();
}

function toPhotoItem(row: FarmerInquiryPhotoRow): FarmerInquiryPhotoItem {
  return {
    id: row.id,
    inquiryId: row.inquiryId,
    scanRecordId: row.scanRecordId,
    syncStatus: row.syncStatus,
    lastSyncErrorCode: row.lastSyncErrorCode,
    createdAt: row.createdAt,
  };
}

export interface EnqueueFarmerInquiryPhotoInput {
  id: string;
  ownerIdentity: string;
  inquiryId: string;
  scanRecordId: string;
  createdAt: string;
}

/**
 * Saves a Check Again photo for sending to the request the office already holds.
 * Only a later scan of the same plant can be added (the request's own photo was
 * sent with it), only while the request is still open, and the same scan is
 * never queued twice.
 */
export function enqueueFarmerInquiryPhoto(
  database: CaneGuardDatabase,
  input: EnqueueFarmerInquiryPhotoInput,
): { item: FarmerInquiryPhotoItem; created: boolean } {
  const owner = requireOwnerIdentity(input.ownerIdentity);
  const saved = database.transaction((transaction) => {
    const tx = transaction as unknown as CaneGuardDatabase;
    const inquiry = tx
      .select()
      .from(farmerInquiries)
      .where(and(eq(farmerInquiries.id, input.inquiryId), eq(farmerInquiries.ownerIdentity, owner)))
      .get();
    if (!inquiry || !isInquiryOpen(toItem(inquiry)) || inquiry.photoRefusalCode) {
      throw new Error('This request is not open for another photo.');
    }
    if (input.scanRecordId === inquiry.scanRecordId || resolveScanChainId(tx, owner, input.scanRecordId) !== inquiry.scanChainId) {
      throw new Error('This photo does not belong to the same plant as the request.');
    }
    const existing = tx
      .select()
      .from(farmerInquiryPhotos)
      .where(
        and(
          eq(farmerInquiryPhotos.inquiryId, input.inquiryId),
          eq(farmerInquiryPhotos.scanRecordId, input.scanRecordId),
          eq(farmerInquiryPhotos.ownerIdentity, owner),
        ),
      )
      .get();
    if (existing) return { item: toPhotoItem(existing), created: false };
    transaction
      .insert(farmerInquiryPhotos)
      .values({
        id: input.id,
        ownerIdentity: owner,
        inquiryId: input.inquiryId,
        scanRecordId: input.scanRecordId,
        syncStatus: 'pending',
        createdAt: input.createdAt,
        updatedAt: input.createdAt,
      })
      .run();
    const row = transaction.select().from(farmerInquiryPhotos).where(eq(farmerInquiryPhotos.id, input.id)).get();
    if (!row) throw new Error('The photo could not be saved.');
    return { item: toPhotoItem(row), created: true };
  });
  if (saved.created) emitSyncRecordsChanged();
  return saved;
}

export function listFarmerInquiryPhotos(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): FarmerInquiryPhotoItem[] {
  const owner = requireOwnerIdentity(ownerIdentity);
  return database
    .select()
    .from(farmerInquiryPhotos)
    .where(eq(farmerInquiryPhotos.ownerIdentity, owner))
    .orderBy(asc(farmerInquiryPhotos.createdAt))
    .all()
    .map(toPhotoItem);
}

/** Photos saved on this phone that the office has not received yet (waiting or sending). */
export function countUnsentFarmerInquiryPhotos(database: CaneGuardDatabase, ownerIdentity: string): number {
  const owner = requireOwnerIdentity(ownerIdentity);
  return database
    .select({ id: farmerInquiryPhotos.id })
    .from(farmerInquiryPhotos)
    .where(
      and(
        eq(farmerInquiryPhotos.ownerIdentity, owner),
        inArray(farmerInquiryPhotos.syncStatus, ['pending', 'syncing']),
      ),
    )
    .all().length;
}

/**
 * Photos the phone should try to send now: waiting, or left "sending" by a closed app, and only
 * once the office holds the request they belong to (they carry its office id).
 */
export function findFarmerInquiryPhotoSendCandidates(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  options: { nowMs?: number; limit?: number } = {},
): { photo: FarmerInquiryPhotoItem; remoteInquiryId: string }[] {
  const owner = requireOwnerIdentity(ownerIdentity);
  const nowMs = options.nowMs ?? Date.now();
  const cooledBefore = new Date(nowMs - FARMER_INQUIRY_RETRY_COOLDOWN_MS).toISOString();
  const staleBefore = new Date(nowMs - FARMER_INQUIRY_STALE_SYNCING_MS).toISOString();
  return database
    .select({ photo: farmerInquiryPhotos, remoteInquiryId: farmerInquiries.remoteId })
    .from(farmerInquiryPhotos)
    .innerJoin(farmerInquiries, eq(farmerInquiries.id, farmerInquiryPhotos.inquiryId))
    .where(
      and(
        eq(farmerInquiryPhotos.ownerIdentity, owner),
        sql`${farmerInquiries.remoteId} is not null`,
        or(
          and(
            eq(farmerInquiryPhotos.syncStatus, 'pending'),
            or(
              sql`${farmerInquiryPhotos.lastSyncAttemptAt} is null`,
              lt(farmerInquiryPhotos.lastSyncAttemptAt, cooledBefore),
            ),
          ),
          and(eq(farmerInquiryPhotos.syncStatus, 'syncing'), lt(farmerInquiryPhotos.lastSyncAttemptAt, staleBefore)),
        ),
      ),
    )
    .orderBy(asc(farmerInquiryPhotos.createdAt))
    .limit(options.limit ?? 5)
    .all()
    .flatMap((row) => (row.remoteInquiryId ? [{ photo: toPhotoItem(row.photo), remoteInquiryId: row.remoteInquiryId }] : []));
}

/** Claims a photo for sending. False when another send already holds it or it is no longer waiting. */
export function markFarmerInquiryPhotoSyncing(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  id: string,
  attemptedAt: string,
  staleBefore: string,
): boolean {
  const owner = requireOwnerIdentity(ownerIdentity);
  const result = database
    .update(farmerInquiryPhotos)
    .set({
      syncStatus: 'syncing',
      syncAttemptCount: sql`${farmerInquiryPhotos.syncAttemptCount} + 1`,
      lastSyncAttemptAt: attemptedAt,
      updatedAt: attemptedAt,
    })
    .where(
      and(
        eq(farmerInquiryPhotos.id, id),
        eq(farmerInquiryPhotos.ownerIdentity, owner),
        or(
          eq(farmerInquiryPhotos.syncStatus, 'pending'),
          and(eq(farmerInquiryPhotos.syncStatus, 'syncing'), lt(farmerInquiryPhotos.lastSyncAttemptAt, staleBefore)),
        ),
      ),
    )
    .run();
  return result.changes === 1;
}

export function markFarmerInquiryPhotoSent(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  id: string,
  syncedAt: string,
): void {
  const owner = requireOwnerIdentity(ownerIdentity);
  database
    .update(farmerInquiryPhotos)
    .set({ syncStatus: 'synced', lastSyncErrorCode: null, lastSyncedAt: syncedAt, updatedAt: syncedAt })
    .where(and(eq(farmerInquiryPhotos.id, id), eq(farmerInquiryPhotos.ownerIdentity, owner)))
    .run();
  emitSyncRecordsChanged();
}

/** The photo goes back to waiting: signal loss, a throttle, or any answer that says "later". */
export function markFarmerInquiryPhotoWaiting(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  id: string,
  errorCode: string,
  at: string,
): void {
  const owner = requireOwnerIdentity(ownerIdentity);
  database
    .update(farmerInquiryPhotos)
    .set({ syncStatus: 'pending', lastSyncErrorCode: errorCode, lastSyncAttemptAt: at, updatedAt: at })
    .where(and(eq(farmerInquiryPhotos.id, id), eq(farmerInquiryPhotos.ownerIdentity, owner)))
    .run();
  emitSyncRecordsChanged();
}

/** The office will never take this photo (limit reached, request closed, or the file is gone). */
export function markFarmerInquiryPhotoFailed(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  id: string,
  errorCode: string,
  at: string,
): void {
  const owner = requireOwnerIdentity(ownerIdentity);
  database
    .update(farmerInquiryPhotos)
    .set({ syncStatus: 'failed', lastSyncErrorCode: errorCode, lastSyncAttemptAt: at, updatedAt: at })
    .where(and(eq(farmerInquiryPhotos.id, id), eq(farmerInquiryPhotos.ownerIdentity, owner)))
    .run();
  emitSyncRecordsChanged();
}

/** A failed photo goes back in the queue for one more try. Only a failed one moves. */
export function retryFarmerInquiryPhoto(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  id: string,
  at: string,
): boolean {
  const owner = requireOwnerIdentity(ownerIdentity);
  const result = database
    .update(farmerInquiryPhotos)
    .set({ syncStatus: 'pending', lastSyncErrorCode: null, updatedAt: at })
    .where(
      and(
        eq(farmerInquiryPhotos.id, id),
        eq(farmerInquiryPhotos.ownerIdentity, owner),
        eq(farmerInquiryPhotos.syncStatus, 'failed'),
      ),
    )
    .run();
  emitSyncRecordsChanged();
  return result.changes === 1;
}

/** Removes a photo that never reached the office. A sent one stays as the farmer's record. */
export function deleteUnsentFarmerInquiryPhoto(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  id: string,
): boolean {
  const owner = requireOwnerIdentity(ownerIdentity);
  const result = database
    .delete(farmerInquiryPhotos)
    .where(
      and(
        eq(farmerInquiryPhotos.id, id),
        eq(farmerInquiryPhotos.ownerIdentity, owner),
        inArray(farmerInquiryPhotos.syncStatus, ['pending', 'failed']),
      ),
    )
    .run();
  emitSyncRecordsChanged();
  return result.changes === 1;
}

export interface FarmerAdvisoryItem {
  remoteId: string;
  headlineTl: string;
  headlineEn: string;
  bodyTl: string;
  bodyEn: string;
  publishedAt: string;
  expiresAt: string;
  downloadedAt?: string;
}

function toAdvisory(row: FarmerAdvisoryRow): FarmerAdvisoryItem {
  return {
    remoteId: row.remoteId,
    headlineTl: row.headlineTl,
    headlineEn: row.headlineEn,
    bodyTl: row.bodyTl,
    bodyEn: row.bodyEn,
    publishedAt: row.publishedAt,
    expiresAt: row.expiresAt,
    downloadedAt: row.downloadedAt,
  };
}

/** Guidance still in date, newest first. Reads offline. */
export function listFarmerAdvisories(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  nowIso: string = new Date().toISOString(),
): FarmerAdvisoryItem[] {
  const owner = requireOwnerIdentity(ownerIdentity);
  return database
    .select()
    .from(farmerAdvisories)
    .where(and(eq(farmerAdvisories.ownerIdentity, owner), gt(farmerAdvisories.expiresAt, nowIso)))
    .orderBy(desc(farmerAdvisories.publishedAt))
    .all()
    .map(toAdvisory);
}

/**
 * Makes the cache match what the office currently publishes for this farmer:
 * withdrawn or retired guidance disappears, new guidance arrives.
 */
export function replaceFarmerAdvisories(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  items: FarmerAdvisoryItem[],
  downloadedAt: string,
): void {
  const owner = requireOwnerIdentity(ownerIdentity);
  database.transaction((transaction) => {
    const keep = items.map((item) => item.remoteId);
    transaction
      .delete(farmerAdvisories)
      .where(
        keep.length === 0
          ? eq(farmerAdvisories.ownerIdentity, owner)
          : and(eq(farmerAdvisories.ownerIdentity, owner), notInArray(farmerAdvisories.remoteId, keep)),
      )
      .run();
    for (const item of items) {
      transaction
        .insert(farmerAdvisories)
        .values({ id: `${owner}:${item.remoteId}`, ownerIdentity: owner, downloadedAt, ...item })
        .onConflictDoUpdate({
          target: [farmerAdvisories.ownerIdentity, farmerAdvisories.remoteId],
          set: { ...item, downloadedAt },
        })
        .run();
    }
  });
  emitSyncRecordsChanged();
}

/** Removes the farmer's whole local care record: requests and downloaded guidance. */
export function deleteFarmerCareForOwner(
  database: Pick<CaneGuardDatabase, 'delete'>,
  ownerIdentity: string,
): number {
  const owner = requireOwnerIdentity(ownerIdentity);
  return (
    database.delete(farmerInquiryPhotos).where(eq(farmerInquiryPhotos.ownerIdentity, owner)).run().changes +
    database.delete(farmerInquiries).where(eq(farmerInquiries.ownerIdentity, owner)).run().changes +
    database.delete(farmerAdvisories).where(eq(farmerAdvisories.ownerIdentity, owner)).run().changes
  );
}

/** Removes only what can be downloaded again. Requests are the farmer's own record and stay. */
export function deleteCachedFarmerAdvisoriesForOwner(
  database: Pick<CaneGuardDatabase, 'delete'>,
  ownerIdentity: string,
): number {
  const owner = requireOwnerIdentity(ownerIdentity);
  return database.delete(farmerAdvisories).where(eq(farmerAdvisories.ownerIdentity, owner)).run().changes;
}
