import { File } from 'expo-file-system';
import { and, eq } from 'drizzle-orm';

import type { CaneGuardDatabase } from '@/database/database';
import { scanRecords } from '@/database/schema';
import {
  fetchFarmerAdvisories,
  fetchFarmerInquiries,
  fetchFarmerInquiry,
  readInquiryLimit,
  readOpenInquiryUuid,
  readPhotoRefusal,
  submitFarmerInquiry,
  submitFarmerInquiryPhoto,
  type FarmerAdvisoriesResult,
  type FarmerInquirySubmission,
  type RemoteFarmerInquiry,
} from '@/features/farmer-care/api/farmerCareApi';
import {
  FARMER_INQUIRY_STALE_SYNCING_MS,
  applyFarmerInquiryRemoteState,
  cacheRemoteFarmerInquiry,
  findFarmerInquiryPhotoSendCandidates,
  findFarmerInquirySendCandidates,
  listFarmerInquiries,
  INQUIRY_GONE_CODE,
  markFarmerInquiryPhotoFailed,
  markFarmerInquiryPhotoSent,
  markFarmerInquiryPhotoSyncing,
  markFarmerInquiryPhotoWaiting,
  markFarmerInquiryFailed,
  markFarmerInquirySent,
  markFarmerInquirySyncing,
  markFarmerInquiryWaiting,
  rememberFarmerInquiryPhotoRefusal,
  replaceFarmerAdvisories,
  type FarmerInquiryItem,
  type FarmerInquiryPhotoItem,
} from '@/features/farmer-care/data/farmerCareRepository';
import { ApiHttpError } from '@/features/shared/api/apiClient';
import { INQUIRY_LIMIT_CODE } from '@/features/farmer-care/domain/farmerCareTypes';
import { persistSubmissionImageMetadata } from '@/features/records/data/submissionImageRepository';
import {
  prepareSubmissionImage,
  type SubmissionImagePreparationInput,
} from '@/features/records/services/submissionImageStorage';
import { SyncError, toSyncError } from '@/features/sync/errors/syncErrors';
import { inquiryReadIsCurrent } from '@/features/farmer-care/services/inquiryReadGeneration';

export interface FarmerCareApi {
  submit(submission: FarmerInquirySubmission, token: string): Promise<RemoteFarmerInquiry>;
  submitPhoto(
    remoteInquiryId: string,
    image: { uri: string; mimeType: string },
    clientUuid: string,
    token: string,
  ): Promise<RemoteFarmerInquiry>;
  fetchInquiries(token: string): Promise<RemoteFarmerInquiry[]>;
  fetchInquiry(uuid: string, token: string): Promise<RemoteFarmerInquiry>;
  fetchAdvisories(token: string): Promise<FarmerAdvisoriesResult>;
}

const defaultApi: FarmerCareApi = {
  submit: submitFarmerInquiry,
  submitPhoto: submitFarmerInquiryPhoto,
  fetchInquiries: fetchFarmerInquiries,
  fetchInquiry: fetchFarmerInquiry,
  fetchAdvisories: fetchFarmerAdvisories,
};

export interface SyncFarmerCareOptions {
  database: CaneGuardDatabase;
  ownerIdentity: string;
  token: string;
  /** Also download guidance for the home barangay. Skipped on a quick refresh. */
  refreshAdvisories?: boolean;
  /** Recheck the local selection before publishing a completed download. */
  canApplyAdvisories?: (homeBarangay: string | null | undefined) => boolean;
  api?: FarmerCareApi;
  imageExists?: (uri: string) => boolean;
  /** Resizes / re-encodes the saved photo to what the office accepts; replaceable in tests. */
  prepareImage?: typeof prepareSubmissionImage;
  persistImage?: typeof persistSubmissionImageMetadata;
  nowMs?: () => number;
}

export interface SyncFarmerCareResult {
  sent: number;
  waiting: number;
  failed: number;
  /** Follow-up photos the office accepted in this run. */
  photosSent?: number;
  /** Follow-up photos the office refused for good (limit reached or request closed). */
  photosRefused?: number;
  /** The farmer's requests the office has now answered, newly seen in this run. */
  newlyAnswered: number;
  held: boolean;
  /** True when the office's open-question cap held a request back this run. */
  inquiryLimited?: boolean;
  /** True only when the guidance endpoint succeeded and updated the local cache. */
  advisoriesRefreshed: boolean;
  /** Set when guidance was downloaded: the home barangay the office holds for this farmer. */
  homeBarangay?: string | null;
}

/**
 * Per-channel server "wait" holds (Retry-After, rate limit, paused office) so an
 * inquiry throttle or feature pause never blocks barangay guidance downloads.
 */
const inquiryHoldsUntilMs = new Map<string, number>();
const advisoryHoldsUntilMs = new Map<string, number>();
const missingInquiryOffsets = new Map<string, number>();
const MAX_INQUIRY_DETAIL_READS = 5;

export function resetFarmerCareHolds(): void {
  inquiryHoldsUntilMs.clear();
  advisoryHoldsUntilMs.clear();
  missingInquiryOffsets.clear();
}

/**
 * Sends waiting requests, then mirrors the office's progress and downloads
 * guidance. Never throws on a network problem: a request that cannot go yet
 * simply stays queued. Independent of inspector sync, so a shared phone's
 * inspector uploads are never blocked by this.
 */
export async function syncFarmerCare(options: SyncFarmerCareOptions): Promise<SyncFarmerCareResult> {
  const { database, ownerIdentity, token } = options;
  const isInquiryReadCurrent = inquiryReadIsCurrent(database, ownerIdentity);
  const api = options.api ?? defaultApi;
  const now = options.nowMs ?? Date.now;
  const imageExists = options.imageExists ?? ((uri: string) => new File(uri).exists);
  const result: SyncFarmerCareResult = {
    sent: 0,
    waiting: 0,
    failed: 0,
    photosSent: 0,
    photosRefused: 0,
    newlyAnswered: 0,
    held: false,
    inquiryLimited: false,
    advisoriesRefreshed: false,
  };

  const inquiryHeld = (inquiryHoldsUntilMs.get(ownerIdentity) ?? 0) > now();
  const advisoryHeld = (advisoryHoldsUntilMs.get(ownerIdentity) ?? 0) > now();
  if (inquiryHeld) {
    result.held = true;
  }

  let inquiryStopped = inquiryHeld;
  let globalStopped = false;

  if (!inquiryHeld) {
    const candidates = findFarmerInquirySendCandidates(database, ownerIdentity, { nowMs: now() });
    for (const candidate of candidates) {
      if (inquiryStopped || globalStopped) break;
      const attemptedAt = new Date(now()).toISOString();
      const staleBefore = new Date(now() - FARMER_INQUIRY_STALE_SYNCING_MS).toISOString();
      if (!markFarmerInquirySyncing(database, ownerIdentity, candidate.id, attemptedAt, staleBefore)) continue;

      let submission: FarmerInquirySubmission;
      try {
        submission = await buildSubmission(database, ownerIdentity, candidate, {
          imageExists,
          prepareImage: options.prepareImage ?? prepareSubmissionImage,
          persistImage: options.persistImage ?? persistSubmissionImageMetadata,
        });
      } catch (error: unknown) {
        const code = error instanceof SyncError ? error.code : 'INVALID_LOCAL_RECORD';
        markFarmerInquiryFailed(database, ownerIdentity, candidate.id, code, attemptedAt, attemptedAt);
        result.failed += 1;
        continue;
      }

      try {
        const remote = await api.submit(submission, token);
        markFarmerInquirySent(database, ownerIdentity, candidate.id, remote, new Date(now()).toISOString(), attemptedAt);
        result.sent += 1;
      } catch (error: unknown) {
        const at = new Date(now()).toISOString();
        const openUuid = error instanceof ApiHttpError && error.status === 409 ? readOpenInquiryUuid(error.body) : null;
        if (openUuid) {
          // The office already holds a request for this plant: this one joins it rather than repeating it.
          markFarmerInquirySent(
            database,
            ownerIdentity,
            candidate.id,
            { remoteId: openUuid, status: 'new', replies: [] },
            at,
            attemptedAt,
          );
          result.sent += 1;
          continue;
        }
        const limit = error instanceof ApiHttpError && error.status === 429 ? readInquiryLimit(error.body) : null;
        if (limit) {
          // An explicit cap, not a signal problem: say so, and hold only inquiries (guidance still downloads).
          markFarmerInquiryWaiting(database, ownerIdentity, candidate.id, INQUIRY_LIMIT_CODE, at, attemptedAt);
          result.waiting += 1;
          result.inquiryLimited = true;
          const waitMs = limit.retryAfterMs ?? (error instanceof ApiHttpError ? error.retryAfterMs : null);
          if (waitMs) inquiryHoldsUntilMs.set(ownerIdentity, now() + jitter(waitMs));
          inquiryStopped = true;
          continue;
        }
        const syncError = toSyncError(error, { endpoint: 'report' });
        if (isLater(syncError)) {
          markFarmerInquiryWaiting(database, ownerIdentity, candidate.id, syncError.code, at, attemptedAt);
          result.waiting += 1;
          if (syncError.retryAfterMs) {
            inquiryHoldsUntilMs.set(ownerIdentity, now() + jitter(syncError.retryAfterMs));
          }
          // Inquiry failures stop further inquiry tries, but only session/network outages block guidance downloads.
          inquiryStopped = true;
          if (isGlobalStop(syncError)) {
            globalStopped = true;
          }
        } else {
          markFarmerInquiryFailed(database, ownerIdentity, candidate.id, syncError.code, at, attemptedAt);
          result.failed += 1;
        }
      }
    }
  }

  if (!inquiryStopped && !globalStopped) {
    const photos = await sendFollowUpPhotos(database, ownerIdentity, token, api, now, {
      imageExists,
      prepareImage: options.prepareImage ?? prepareSubmissionImage,
      persistImage: options.persistImage ?? persistSubmissionImageMetadata,
    });
    result.photosSent = photos.sent;
    result.photosRefused = photos.refused;
    result.waiting += photos.waiting;
    result.failed += photos.failed;
    if (photos.stopped) inquiryStopped = true;
    if (photos.globalStop) globalStopped = true;
  }

  if (!globalStopped) {
    result.newlyAnswered = await refreshRemoteState(database, ownerIdentity, token, api, now, isInquiryReadCurrent);
  }
  if (options.refreshAdvisories && !globalStopped && !advisoryHeld) {
    const refreshed = await refreshAdvisories(database, ownerIdentity, token, api, now, options.canApplyAdvisories);
    result.advisoriesRefreshed = refreshed.refreshed;
    result.homeBarangay = refreshed.homeBarangay;
  }
  return result;
}

/** Everything that means "not now" rather than "never": the request stays queued, calmly. */
function isLater(error: SyncError): boolean {
  return (
    error.retryable ||
    error.code === 'AUTH_REQUIRED' ||
    error.code === 'API_FORBIDDEN' ||
    error.code === 'CAPABILITY_REVOKED' ||
    error.code === 'NETWORK_UNAVAILABLE'
  );
}

/** Only auth expiry or no transport prevents unrelated guidance downloads in the same run. */
function isGlobalStop(error: SyncError): boolean {
  return error.code === 'AUTH_REQUIRED' || error.code === 'NETWORK_UNAVAILABLE';
}

function jitter(ms: number): number {
  return Math.round(ms + Math.random() * ms * 0.5);
}

interface ScanPhotoDeps {
  imageExists: (uri: string) => boolean;
  prepareImage: typeof prepareSubmissionImage;
  persistImage: typeof persistSubmissionImageMetadata;
}

/**
 * The saved scan's photo in the form the office accepts: a >5 MB or HEIC photo is resized or
 * re-encoded here instead of reaching the office and being refused for good with a 422.
 */
async function prepareScanPhoto(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  scanRecordId: string,
  deps: ScanPhotoDeps,
): Promise<{ uri: string; mimeType: string }> {
  const { imageExists } = deps;
  const scan = database
    .select({
      managedImageUri: scanRecords.managedImageUri,
      imageMimeType: scanRecords.imageMimeType,
      submissionImageUri: scanRecords.submissionImageUri,
      submissionImageMimeType: scanRecords.submissionImageMimeType,
      imageSizeBytes: scanRecords.imageSizeBytes,
      submissionImageSizeBytes: scanRecords.submissionImageSizeBytes,
      sourceHeight: scanRecords.sourceHeight,
      sourceWidth: scanRecords.sourceWidth,
    })
    .from(scanRecords)
    .where(and(eq(scanRecords.id, scanRecordId), eq(scanRecords.ownerIdentity, ownerIdentity)))
    .get();
  if (!scan) {
    throw new SyncError('IMAGE_MISSING', 'The saved scan for this request is no longer on this phone.');
  }
  const uri = scan.submissionImageUri ?? scan.managedImageUri;
  if (!imageExists(uri)) {
    throw new SyncError('IMAGE_MISSING', 'The saved photo for this request is missing from this phone.');
  }
  const input: SubmissionImagePreparationInput = {
    ownerIdentity,
    recordId: scanRecordId,
    sourceHeight: scan.sourceHeight,
    sourceMimeType: scan.imageMimeType ?? null,
    sourceSizeBytes: scan.imageSizeBytes ?? null,
    sourceUri: scan.managedImageUri,
    sourceWidth: scan.sourceWidth,
    submissionImageMimeType: scan.submissionImageMimeType,
    submissionImageSizeBytes: scan.submissionImageSizeBytes,
    submissionImageUri: scan.submissionImageUri,
  };
  try {
    const prepared = await deps.prepareImage(input);
    if (prepared.requiresPersistence) {
      await deps.persistImage(database, scanRecordId, ownerIdentity, scan.managedImageUri, prepared.artifact);
    }
    return { uri: prepared.artifact.uri, mimeType: prepared.artifact.mimeType };
  } catch {
    throw new SyncError('INVALID_LOCAL_RECORD', 'The saved photo for this request could not be prepared for sending.');
  }
}

async function buildSubmission(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  item: FarmerInquiryItem,
  deps: ScanPhotoDeps,
): Promise<FarmerInquirySubmission> {
  const image = await prepareScanPhoto(database, ownerIdentity, item.scanRecordId, deps);
  return {
    clientUuid: item.id,
    barangay: item.barangay,
    landmark: item.landmark,
    concern: item.concern,
    scanChainId: item.scanChainId,
    aiLabel: item.aiLabel,
    aiConfidencePercent: item.aiConfidencePercent,
    image,
  };
}

/**
 * Sends the follow-up photos the farmer added to requests the office already holds. A photo the
 * office will never take (it has its two already, or the request is closed) ends as a plain
 * "not added" the farmer can read; a throttle or lost signal leaves it queued, calmly.
 */
async function sendFollowUpPhotos(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  token: string,
  api: FarmerCareApi,
  now: () => number,
  deps: ScanPhotoDeps,
): Promise<{ sent: number; refused: number; waiting: number; failed: number; stopped: boolean; globalStop: boolean }> {
  const out = { sent: 0, refused: 0, waiting: 0, failed: 0, stopped: false, globalStop: false };
  const candidates = findFarmerInquiryPhotoSendCandidates(database, ownerIdentity, { nowMs: now() });
  for (const { photo, remoteInquiryId } of candidates) {
    if (out.stopped || out.globalStop) break;
    const attemptedAt = new Date(now()).toISOString();
    const staleBefore = new Date(now() - FARMER_INQUIRY_STALE_SYNCING_MS).toISOString();
    if (!markFarmerInquiryPhotoSyncing(database, ownerIdentity, photo.id, attemptedAt, staleBefore)) continue;
    await sendOnePhoto(database, ownerIdentity, token, api, now, deps, photo, remoteInquiryId, out);
  }
  return out;
}

async function sendOnePhoto(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  token: string,
  api: FarmerCareApi,
  now: () => number,
  deps: ScanPhotoDeps,
  photo: FarmerInquiryPhotoItem,
  remoteInquiryId: string,
  out: { sent: number; refused: number; waiting: number; failed: number; stopped: boolean; globalStop: boolean },
): Promise<void> {
  const attemptedAt = new Date(now()).toISOString();
  let image: { uri: string; mimeType: string };
  try {
    image = await prepareScanPhoto(database, ownerIdentity, photo.scanRecordId, deps);
  } catch (error: unknown) {
    const code = error instanceof SyncError ? error.code : 'INVALID_LOCAL_RECORD';
    markFarmerInquiryPhotoFailed(database, ownerIdentity, photo.id, code, attemptedAt);
    out.failed += 1;
    return;
  }
  try {
    // The photo's own id is its stable idempotency key; a 200 replay is a success like a 201.
    await api.submitPhoto(remoteInquiryId, image, photo.id, token);
    markFarmerInquiryPhotoSent(database, ownerIdentity, photo.id, new Date(now()).toISOString());
    out.sent += 1;
  } catch (error: unknown) {
    const at = new Date(now()).toISOString();
    const refusal = error instanceof ApiHttpError && error.status === 409 ? readPhotoRefusal(error.body) : null;
    if (refusal) {
      markFarmerInquiryPhotoFailed(database, ownerIdentity, photo.id, refusal, at);
      rememberFarmerInquiryPhotoRefusal(database, ownerIdentity, photo.inquiryId, refusal);
      out.refused += 1;
      return;
    }
    // The office accepted this request earlier (we hold its id), so the photo route exists; a 404
    // now means the request itself is gone. It will never take the photo, so stop retrying.
    if (error instanceof ApiHttpError && error.status === 404) {
      markFarmerInquiryPhotoFailed(database, ownerIdentity, photo.id, INQUIRY_GONE_CODE, at);
      rememberFarmerInquiryPhotoRefusal(database, ownerIdentity, photo.inquiryId, INQUIRY_GONE_CODE);
      out.refused += 1;
      return;
    }
    const syncError = toSyncError(error, { endpoint: 'report' });
    if (isLater(syncError)) {
      markFarmerInquiryPhotoWaiting(database, ownerIdentity, photo.id, syncError.code, at);
      out.waiting += 1;
      if (syncError.retryAfterMs) {
        inquiryHoldsUntilMs.set(ownerIdentity, now() + jitter(syncError.retryAfterMs));
      }
      out.stopped = true;
      if (isGlobalStop(syncError)) out.globalStop = true;
    } else {
      markFarmerInquiryPhotoFailed(database, ownerIdentity, photo.id, syncError.code, at);
      out.failed += 1;
    }
  }
}

async function refreshRemoteState(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  token: string,
  api: FarmerCareApi,
  now: () => number,
  isCurrent: () => boolean,
): Promise<number> {
  if (!isCurrent()) return 0;
  const openIds = new Set(
    listFarmerInquiries(database, ownerIdentity).flatMap(
      (item) => item.remoteId && item.remoteStatus !== 'replied' ? [item.remoteId] : [],
    ),
  );
  try {
    const remote = new Map((await api.fetchInquiries(token)).map((row) => [row.remoteId, row]));
    const missing = [...openIds].filter((uuid) => !remote.has(uuid));
    if (missing.length > 0) {
      const offset = (missingInquiryOffsets.get(ownerIdentity) ?? 0) % missing.length;
      const count = Math.min(MAX_INQUIRY_DETAIL_READS, missing.length);
      missingInquiryOffsets.set(ownerIdentity, offset + count);
      for (let index = 0; index < count; index += 1) {
        const uuid = missing[(offset + index) % missing.length];
        try {
          remote.set(uuid, await api.fetchInquiry(uuid, token));
        } catch (error: unknown) {
          // Preserve the local state if the detail is temporarily unavailable.
          if (error instanceof ApiHttpError && error.status === 404) continue;
          if (isLater(toSyncError(error, { endpoint: 'report' }))) break;
        }
      }
    } else {
      missingInquiryOffsets.delete(ownerIdentity);
    }
    if (!isCurrent()) return 0;
    let answered = 0;
    const at = new Date(now()).toISOString();
    const current = listFarmerInquiries(database, ownerIdentity);
    const knownIds = new Set(current.map((item) => item.remoteId));
    const answeredIds = new Set(current.filter((item) => item.remoteStatus === 'replied').map((item) => item.remoteId));
    for (const inquiry of remote.values()) {
      if (!knownIds.has(inquiry.remoteId) || answeredIds.has(inquiry.remoteId)) {
        cacheRemoteFarmerInquiry(database, ownerIdentity, inquiry, at);
      }
    }
    const reviewingIds = new Set(current.filter((item) => item.remoteStatus === 'reviewing').map((item) => item.remoteId));
    for (const uuid of openIds) {
      const match = remote.get(uuid);
      if (match?.remoteId !== uuid || answeredIds.has(uuid) || (match.status === 'new' && reviewingIds.has(uuid))) continue;
      if (match.status === 'replied') answered += 1;
      applyFarmerInquiryRemoteState(
        database,
        ownerIdentity,
        match.remoteId,
        { status: match.status, replies: match.replies, photoCount: match.photoCount },
        at,
      );
    }
    return answered;
  } catch {
    // Offline or paused: the last known state keeps reading fine.
    return 0;
  }
}

async function refreshAdvisories(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  token: string,
  api: FarmerCareApi,
  now: () => number,
  canApply?: SyncFarmerCareOptions['canApplyAdvisories'],
): Promise<{ refreshed: boolean; homeBarangay?: string | null }> {
  try {
    const { items, homeBarangay } = await api.fetchAdvisories(token);
    if (canApply && !canApply(homeBarangay)) return { refreshed: false };
    replaceFarmerAdvisories(database, ownerIdentity, items, new Date(now()).toISOString());
    return { refreshed: true, homeBarangay };
  } catch (error: unknown) {
    const syncError = toSyncError(error, { endpoint: 'report' });
    if (syncError.retryAfterMs) {
      advisoryHoldsUntilMs.set(ownerIdentity, now() + jitter(syncError.retryAfterMs));
    }
    // Keep what is already downloaded; guidance reads offline.
    return { refreshed: false };
  }
}
