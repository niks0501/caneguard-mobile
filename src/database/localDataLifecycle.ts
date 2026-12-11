import { and, eq, inArray, lt, ne, sql } from 'drizzle-orm';

import type { CaneGuardDatabase } from '@/database/database';
import { toStorageError, type StorageError } from '@/database/errors';
import { requireOwnerIdentity } from '@/database/ownerIdentity';
import {
  aerialAnalysisOutbox,
  farmerAdvisories,
  farmerFollowupResponses,
  farmerInquiries,
  farmerInquiryPhotos,
  fieldReportDetailRequests,
  fieldReportDetailResponses,
  fieldReports,
  fieldSurveys,
  fieldValidationAssignmentSnapshots,
  fieldValidationAssignments,
  fieldValidationCompletions,
  localDrafts,
  mobileNotifications,
  notificationSeenOutbox,
  notificationStateOutbox,
  scanRecords,
  syncCheckpoints,
} from '@/database/schema';
import {
  deleteAerialUploadPhoto,
  listAerialUploadPhotoUris,
} from '@/features/assignments/services/aerialPhotoStorage';
import {
  deleteFieldValidationPhoto,
  listFieldValidationPhotoUris,
} from '@/features/assignments/services/fieldValidationPhotoStorage';
import { clearOfficeMediaForOwner } from '@/features/assignments/services/officeMediaCache';
import { invalidateFieldValidationAssignmentsRefresh } from '@/features/assignments/services/refreshFieldValidationAssignments';
import {
  deleteManagedScanImage,
  listManagedScanImageUris,
  managedDisplayImageUri,
} from '@/features/records/services/scanImageStorage';
import { discardRescuedPhotos, listRescuedPhotoUris } from '@/features/detection/imagePicker/pickerLaunchRecord';
import { isLiveScanImage } from '@/features/records/services/liveScanImages';
import { invalidateMobileNotificationsRefresh } from '@/features/notifications/services/refreshMobileNotifications';
import { beginInquiryClear, endInquiryClear } from '@/features/farmer-care/services/inquiryReadGeneration';
import { clearFarmerFollowupPhotos, deleteFarmerFollowupPhoto, listFarmerFollowupPhotoUris } from '@/features/farmer-care/services/farmerFollowupPhoto';
import {
  beginAuthorityReviewClear,
  endAuthorityReviewClear,
} from '@/features/reports/services/refreshAuthorityReviewStatus';
import { clearHomeBarangay } from '@/features/farmer-care/data/homeBarangayStorage';
import { resetAdvisoryRefreshClock } from '@/features/farmer-care/services/advisoryRefreshClock';
import { emitSyncRecordsChanged } from '@/features/sync/services/syncEvents';
import { clearOwnerMobileDataStore } from '@/features/mobile-data/data/mobileDataStore';
import { clearSyncDownloadProgress } from '@/features/sync/data/syncDownloadProgressStorage';
import { readFieldValidationCheckpoint } from '@/features/assignments/drafts/fieldValidationDraft';
import { readScanDraftCheckpoint } from '@/features/detection/drafts/scanDraftCheckpoint';

/** Keep completed, successfully synchronized local PII for a bounded period. */
export const LOCAL_DATA_RETENTION_DAYS = 90;

export interface LocalDataCleanupResult {
  deletedRows: number;
  imageCleanupErrors: StorageError[];
}

interface ImageCleanupTargets {
  draftScanImages: string[];
  draftValidationPhotos: string[];
  managedScanImages: string[];
  fieldValidationPhotos: string[];
  aerialUploadPhotos: string[];
}

export interface LocalDataRemovalPreview {
  aerialUploads?: number;
  assignments: number;
  boundaries: number;
  /** Answers to office detail requests kept on this phone. */
  detailAnswers?: number;
  draftCheckpoints: number;
  draftReports: number;
  farmerAdvisories?: number;
  farmerRequests?: number;
  farmerFollowups?: number;
  finalizedUnsentReports: number;
  notifications: number;
  reports: number;
  scans: number;
  totalRecords: number;
  totalUnsent: number;
  unsentAerialUploads?: number;
  unsentFarmerRequests?: number;
  unsentBoundaries: number;
  unsentDetailAnswers?: number;
  unsentScans: number;
  unsentVisits: number;
  uploadInFlight: boolean;
  visits: number;
}

/**
 * Counts exactly what a permanent owner-data removal would delete. The same
 * counts are recomputed inside the deletion transaction so a confirmation can
 * never act on a stale list.
 */
export function getLocalDataRemovalPreview(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): LocalDataRemovalPreview {
  const owner = requireOwnerIdentity(ownerIdentity);
  return readRemovalPreview(database, owner);
}

function readRemovalPreview(
  database: Pick<CaneGuardDatabase, 'select'>,
  owner: string,
): LocalDataRemovalPreview {
  const reports = database.select().from(fieldReports).where(eq(fieldReports.submitterIdentity, owner)).all();
  const visits = database
    .select()
    .from(fieldValidationCompletions)
    .where(eq(fieldValidationCompletions.ownerIdentity, owner))
    .all();
  const aerialUploads = database
    .select()
    .from(aerialAnalysisOutbox)
    .where(eq(aerialAnalysisOutbox.ownerIdentity, owner))
    .all();
  const farmerRequests = database
    .select()
    .from(farmerInquiries)
    .where(eq(farmerInquiries.ownerIdentity, owner))
    .all();
  const followupResponses = database.select().from(farmerFollowupResponses)
    .where(eq(farmerFollowupResponses.ownerIdentity, owner)).all();
  const detailAnswers = database
    .select({ syncStatus: fieldReportDetailResponses.syncStatus })
    .from(fieldReportDetailResponses)
    .where(eq(fieldReportDetailResponses.ownerIdentity, owner))
    .all();
  const farmerGuidance = database
    .select({ id: farmerAdvisories.id })
    .from(farmerAdvisories)
    .where(eq(farmerAdvisories.ownerIdentity, owner))
    .all();
  const boundaries = database.select().from(fieldSurveys).where(eq(fieldSurveys.ownerIdentity, owner)).all();
  const scans = database.select().from(scanRecords).where(eq(scanRecords.ownerIdentity, owner)).all();
  const assignments = database
    .select()
    .from(fieldValidationAssignments)
    .where(eq(fieldValidationAssignments.ownerIdentity, owner))
    .all();
  const notifications = database
    .select()
    .from(mobileNotifications)
    .where(eq(mobileNotifications.ownerIdentity, owner))
    .all();
  const checkpoints = database.select().from(localDrafts).where(eq(localDrafts.ownerIdentity, owner)).all();

  const draftReports = reports.filter((row) => row.authoringState === 'draft').length;
  const finalizedUnsentReports = reports.filter(
    (row) => row.authoringState === 'finalized' && row.syncStatus !== 'synced',
  ).length;
  const unsentVisits = visits.filter((row) => row.syncStatus !== 'synced').length;
  const unsentAerialUploads = aerialUploads.filter((row) => row.syncStatus !== 'synced').length;
  const unsentDetailAnswers = detailAnswers.filter((row) => row.syncStatus !== 'synced').length;
  const unsentFarmerRequests = farmerRequests.filter((row) => row.syncStatus !== 'synced').length +
    followupResponses.filter((row) => row.sendState !== 'sent' && (row.body.trim() !== '' || row.photoUri !== null)).length;
  const unsentBoundaries = boundaries.filter((row) => row.status !== 'synced').length;
  const reportSyncStatusByScanId = new Map(
    reports.map((row) => [row.scanRecordId, row.syncStatus]),
  );
  const unsentScans = scans.filter(
    (row) => (reportSyncStatusByScanId.get(row.id) ?? 'local_only') !== 'synced',
  ).length;
  const uploadInFlight =
    reports.some((row) => row.syncStatus === 'syncing') ||
    visits.some((row) => row.syncStatus === 'syncing') ||
    aerialUploads.some((row) => row.syncStatus === 'syncing') ||
    farmerRequests.some((row) => row.syncStatus === 'syncing') ||
    followupResponses.some((row) => row.sendState === 'sending') ||
    detailAnswers.some((row) => row.syncStatus === 'syncing') ||
    boundaries.some((row) => row.status === 'syncing');

  return {
    aerialUploads: aerialUploads.length,
    assignments: assignments.length,
    boundaries: boundaries.length,
    detailAnswers: detailAnswers.length,
    draftCheckpoints: checkpoints.length,
    draftReports,
    farmerAdvisories: farmerGuidance.length,
    farmerRequests: farmerRequests.length,
    farmerFollowups: followupResponses.length,
    finalizedUnsentReports,
    notifications: notifications.length,
    reports: reports.length,
    scans: scans.length,
    totalRecords:
      reports.length +
      visits.length +
      aerialUploads.length +
      farmerRequests.length +
      followupResponses.length +
      farmerGuidance.length +
      boundaries.length +
      scans.length +
      assignments.length +
      notifications.length +
      checkpoints.length,
    totalUnsent:
      draftReports +
      finalizedUnsentReports +
      unsentVisits +
      unsentAerialUploads +
      unsentDetailAnswers +
      unsentFarmerRequests +
      unsentBoundaries +
      unsentScans +
      checkpoints.length,
    unsentAerialUploads,
    unsentBoundaries,
    unsentDetailAnswers,
    unsentFarmerRequests,
    unsentScans,
    unsentVisits,
    uploadInFlight,
    visits: visits.length,
  };
}

/**
 * Routine cleanup: removes only office data that can be downloaded again
 * (cached assignments and notifications). Every scan, draft, local-only,
 * pending and failed record — and its referenced image — is preserved.
 */
export async function clearCachedOfficeDataForOwner(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<LocalDataCleanupResult> {
  const owner = requireOwnerIdentity(ownerIdentity);
  invalidateFieldValidationAssignmentsRefresh(database, owner);
  invalidateMobileNotificationsRefresh(database, owner);
  beginAuthorityReviewClear(database, owner);
  try {
    let deletedRows = 0;
    try {
      database.transaction((transaction) => {
        deletedRows += transaction
          .delete(fieldValidationAssignments)
          .where(eq(fieldValidationAssignments.ownerIdentity, owner))
          .run().changes;
        transaction
          .delete(fieldValidationAssignmentSnapshots)
          .where(eq(fieldValidationAssignmentSnapshots.ownerIdentity, owner))
          .run();
        transaction
          .delete(syncCheckpoints)
          .where(eq(syncCheckpoints.ownerIdentity, owner))
          .run();
        deletedRows += transaction
          .delete(mobileNotifications)
          .where(eq(mobileNotifications.ownerIdentity, owner))
          .run().changes;
        // Guidance can be downloaded again. A farmer's own requests are their record and stay.
        deletedRows += transaction
          .delete(farmerAdvisories)
          .where(eq(farmerAdvisories.ownerIdentity, owner))
          .run().changes;
      });
    } catch (error: unknown) {
      throw toStorageError(
        error,
        'DELETE_FAILED',
        'Clearing downloaded office data failed.',
      );
    }
    const progressError = await clearOwnerProgress(owner);
    clearOwnerMobileDataStore(database, owner);
    // Guidance was deleted: the next open must download it again, not wait out the interval.
    resetAdvisoryRefreshClock();
    const imageCleanupErrors = clearOwnerOfficeMedia(owner);
    emitSyncRecordsChanged();
    if (progressError) throw progressError;
    return { deletedRows, imageCleanupErrors };
  } finally {
    endAuthorityReviewClear(database, owner);
  }
}

export async function clearLocalDataForOwner(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  options: {
    expectedPreview?: LocalDataRemovalPreview;
    refuseUploadInFlight?: boolean;
  } = {},
): Promise<LocalDataCleanupResult> {
  const owner = requireOwnerIdentity(ownerIdentity);
  invalidateFieldValidationAssignmentsRefresh(database, owner);
  invalidateMobileNotificationsRefresh(database, owner);
  beginInquiryClear(database, owner);
  beginAuthorityReviewClear(database, owner);
  try {
    const targets = await readCleanupTargets(database, owner);
    let deletedRows = 0;

    try {
      validateRemovalConfirmation(database, owner, options);
      database.transaction((transaction) => {
        deletedRows += transaction
          .delete(fieldReports)
          .where(eq(fieldReports.submitterIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(fieldSurveys)
          .where(eq(fieldSurveys.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(scanRecords)
          .where(eq(scanRecords.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(fieldValidationCompletions)
          .where(eq(fieldValidationCompletions.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(aerialAnalysisOutbox)
          .where(eq(aerialAnalysisOutbox.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(farmerFollowupResponses)
          .where(eq(farmerFollowupResponses.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(farmerInquiryPhotos)
          .where(eq(farmerInquiryPhotos.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(farmerInquiries)
          .where(eq(farmerInquiries.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(fieldReportDetailRequests)
          .where(eq(fieldReportDetailRequests.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(fieldReportDetailResponses)
          .where(eq(fieldReportDetailResponses.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(farmerAdvisories)
          .where(eq(farmerAdvisories.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(fieldValidationAssignments)
          .where(eq(fieldValidationAssignments.ownerIdentity, owner))
          .run().changes;
        transaction
          .delete(fieldValidationAssignmentSnapshots)
          .where(eq(fieldValidationAssignmentSnapshots.ownerIdentity, owner))
          .run();
        transaction
          .delete(syncCheckpoints)
          .where(eq(syncCheckpoints.ownerIdentity, owner))
          .run();
        deletedRows += transaction
          .delete(mobileNotifications)
          .where(eq(mobileNotifications.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(notificationSeenOutbox)
          .where(eq(notificationSeenOutbox.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(notificationStateOutbox)
          .where(eq(notificationStateOutbox.ownerIdentity, owner))
          .run().changes;
        deletedRows += transaction
          .delete(localDrafts)
          .where(eq(localDrafts.ownerIdentity, owner))
          .run().changes;
      });
    } catch (error: unknown) {
      throw toStorageError(
        error,
        'DELETE_FAILED',
        'Clearing local data failed before the stored images were removed.',
      );
    }

    const progressError = await clearOwnerProgress(owner);
    clearOwnerMobileDataStore(database, owner);
    resetAdvisoryRefreshClock();
    const homeBarangayError = await clearOwnerHomeBarangay(owner);
    let followupPhotoError: StorageError | null = null;
    let rescueError: StorageError | null = null;
    // A pending photo that cannot be invalidated could return after a refresh, so removal reports it.
    try { await discardRescuedPhotos(owner); } catch (error) {
      rescueError = toStorageError(error, 'DELETE_FAILED', 'A pending response photo could not be removed.');
    }
    try { clearFarmerFollowupPhotos(owner); } catch (error) {
      followupPhotoError = toStorageError(error, 'DELETE_FAILED', 'Clearing response photos failed.');
    }
    const imageCleanupErrors = [
      ...(followupPhotoError ? [followupPhotoError] : []),
      ...(rescueError ? [rescueError] : []),
      ...(homeBarangayError ? [homeBarangayError] : []),
      ...cleanupImages(targets, owner),
      ...sweepOrphanedOwnerImages(database, owner),
      ...clearOwnerOfficeMedia(owner),
    ];
    emitSyncRecordsChanged();
    if (progressError) throw progressError;
    return { deletedRows, imageCleanupErrors };
  } finally {
    endInquiryClear(database, owner);
    endAuthorityReviewClear(database, owner);
  }
}

function clearOwnerOfficeMedia(owner: string): StorageError[] {
  try {
    clearOfficeMediaForOwner(owner);
    return [];
  } catch (error: unknown) {
    return [toStorageError(error, 'DELETE_FAILED', 'Clearing the downloaded case photos failed.')];
  }
}

async function clearOwnerHomeBarangay(owner: string): Promise<StorageError | null> {
  try {
    await clearHomeBarangay(owner);
    return null;
  } catch (error: unknown) {
    return toStorageError(error, 'DELETE_FAILED', 'Clearing the saved home barangay failed.');
  }
}

async function clearOwnerProgress(owner: string): Promise<StorageError | null> {
  try {
    await clearSyncDownloadProgress(owner);
    return null;
  } catch (error: unknown) {
    return toStorageError(
      error,
      'DELETE_FAILED',
      'Clearing the sync download progress failed.',
    );
  }
}

/**
 * Purge only synchronized data past the retention window. Pending, failed,
 * draft, and local-only work is intentionally retained so an offline reporter
 * does not lose retryable evidence.
 */
export async function purgeExpiredLocalData(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  now = new Date(),
  retentionDays = LOCAL_DATA_RETENTION_DAYS,
): Promise<LocalDataCleanupResult> {
  const owner = requireOwnerIdentity(ownerIdentity);
  if (!Number.isFinite(retentionDays) || retentionDays < 1) {
    throw toStorageError(
      new Error('Invalid local data retention period.'),
      'UPDATE_FAILED',
      'The local data retention period is invalid.',
    );
  }
  const cutoff = new Date(
    now.getTime() - Math.trunc(retentionDays) * 24 * 60 * 60 * 1000,
  ).toISOString();

  const [scanRows, allReportRows, surveyRows, completionRows, aerialRows, assignmentRows, notificationRows] = await Promise.all([
    database
      .select({
        id: scanRecords.id,
        managedImageUri: scanRecords.managedImageUri,
        submissionImageUri: scanRecords.submissionImageUri,
        syncStatus: scanRecords.syncStatus,
        createdAt: scanRecords.createdAt,
      })
      .from(scanRecords)
      .where(eq(scanRecords.ownerIdentity, owner)),
    database
      .select({
        id: fieldReports.id,
        scanRecordId: fieldReports.scanRecordId,
        submitterIdentity: fieldReports.submitterIdentity,
        syncStatus: fieldReports.syncStatus,
        updatedAt: fieldReports.updatedAt,
      })
      .from(fieldReports),
    database
      .select({ clientUuid: fieldSurveys.clientUuid })
      .from(fieldSurveys)
      .where(and(
        eq(fieldSurveys.ownerIdentity, owner),
        eq(fieldSurveys.status, 'synced'),
        lt(fieldSurveys.updatedAt, cutoff),
      )),
    database
      .select({ freshPhotoUri: fieldValidationCompletions.freshPhotoUri })
      .from(fieldValidationCompletions)
      .where(
        and(
          eq(fieldValidationCompletions.ownerIdentity, owner),
          eq(fieldValidationCompletions.syncStatus, 'synced'),
          lt(fieldValidationCompletions.createdAt, cutoff),
        ),
      ),
    database
      .select({ imageUri: aerialAnalysisOutbox.imageUri })
      .from(aerialAnalysisOutbox)
      .where(
        and(
          eq(aerialAnalysisOutbox.ownerIdentity, owner),
          eq(aerialAnalysisOutbox.syncStatus, 'synced'),
          lt(aerialAnalysisOutbox.createdAt, cutoff),
        ),
      ),
    database
      .select({ id: fieldValidationAssignments.id })
      .from(fieldValidationAssignments)
      .where(
        and(
          eq(fieldValidationAssignments.ownerIdentity, owner),
          lt(fieldValidationAssignments.updatedAt, cutoff),
        ),
      ),
    database
      .select({ id: mobileNotifications.id })
      .from(mobileNotifications)
      .where(
        and(
          eq(mobileNotifications.ownerIdentity, owner),
          lt(mobileNotifications.cachedAt, cutoff),
        ),
      ),
  ]);

  const reportByScanId = new Map(
    allReportRows.map((row) => [row.scanRecordId, row]),
  );
  const isExpiredSyncedReport = (
    report: { submitterIdentity: string | null; syncStatus: string; updatedAt: string } | undefined,
  ) =>
    report !== undefined &&
    report.submitterIdentity === owner &&
    report.syncStatus === 'synced' &&
    report.updatedAt < cutoff;
  // A scan's own syncStatus stays `local_only` for a sent report: the Field Report
  // owns synchronization. A scan expires with its synced report, or on its own when
  // it has no report and was itself marked synchronized (legacy uploads).
  const expiredScanRows = scanRows.filter((row) => {
    if (row.createdAt >= cutoff) return false;
    const report = reportByScanId.get(row.id);
    return report ? isExpiredSyncedReport(report) : row.syncStatus === 'synced';
  });
  const scanIds = expiredScanRows.map((row) => row.id);
  const expiredScanIdSet = new Set(scanIds);
  const localScanIds = new Set(scanRows.map((row) => row.id));
  // Never delete a report while its scan stays behind: that would resurrect the
  // sent scan as an unsent local one.
  const reportIds = allReportRows
    .filter(
      (row) =>
        isExpiredSyncedReport(row) &&
        (expiredScanIdSet.has(row.scanRecordId) || !localScanIds.has(row.scanRecordId)),
    )
    .map((row) => row.id);
  const targets: ImageCleanupTargets = {
    draftScanImages: [],
    draftValidationPhotos: [],
    managedScanImages: expiredScanRows
      .flatMap((row) => [row.managedImageUri, row.submissionImageUri])
      .filter((uri): uri is string => Boolean(uri)),
    fieldValidationPhotos: completionRows
      .map((row) => row.freshPhotoUri)
      .filter((uri): uri is string => Boolean(uri)),
    aerialUploadPhotos: aerialRows
      .map((row) => row.imageUri)
      .filter((uri): uri is string => Boolean(uri)),
  };
  let deletedRows = 0;
  const removedFollowupPhotos: string[] = [];
  if (
    scanIds.length > 0 ||
    reportIds.length > 0 ||
    surveyRows.length > 0 ||
    completionRows.length > 0 ||
    aerialRows.length > 0 ||
    assignmentRows.length > 0 ||
    notificationRows.length > 0
  ) {
    invalidateFieldValidationAssignmentsRefresh(database, owner);
    invalidateMobileNotificationsRefresh(database, owner);
  }

  try {
    database.transaction((transaction) => {
      if (reportIds.length > 0) {
        deletedRows += transaction
          .delete(fieldReports)
          .where(
            and(
              eq(fieldReports.submitterIdentity, owner),
              inArray(fieldReports.id, reportIds),
            ),
          )
          .run().changes;
      }
      if (surveyRows.length > 0) {
        deletedRows += transaction
          .delete(fieldSurveys)
          .where(and(
            eq(fieldSurveys.ownerIdentity, owner),
            eq(fieldSurveys.status, 'synced'),
            lt(fieldSurveys.updatedAt, cutoff),
          ))
          .run().changes;
      }
      if (scanIds.length > 0) {
        deletedRows += transaction
          .delete(scanRecords)
          .where(
            and(
              eq(scanRecords.ownerIdentity, owner),
              inArray(scanRecords.id, scanIds),
            ),
          )
          .run().changes;
      }
      deletedRows += transaction
        .delete(fieldValidationCompletions)
        .where(
          and(
            eq(fieldValidationCompletions.ownerIdentity, owner),
            eq(fieldValidationCompletions.syncStatus, 'synced'),
            lt(fieldValidationCompletions.createdAt, cutoff),
          ),
        )
        .run().changes;
      deletedRows += transaction
        .delete(aerialAnalysisOutbox)
        .where(
          and(
            eq(aerialAnalysisOutbox.ownerIdentity, owner),
            eq(aerialAnalysisOutbox.syncStatus, 'synced'),
            lt(aerialAnalysisOutbox.createdAt, cutoff),
          ),
        )
        .run().changes;
      // Keep a request and its rounds while any response contains unsent evidence.
      const requests = transaction.select().from(farmerInquiries).where(eq(farmerInquiries.ownerIdentity, owner)).all();
      const responses = transaction.select().from(farmerFollowupResponses).where(eq(farmerFollowupResponses.ownerIdentity, owner)).all();
      const expired = (row: typeof requests[number]) => row.syncStatus === 'synced' && row.remoteStatus === 'replied' && row.createdAt < cutoff;
      const removable = requests.filter((row) => expired(row) && (!row.remoteId || (
        requests.filter((other) => other.remoteId === row.remoteId).every(expired) &&
        !responses.some((response) => response.inquiryId === row.remoteId && response.sendState !== 'sent' &&
          (response.body.trim() !== '' || response.photoUri !== null))
      )));
      const remoteIds = [...new Set(removable.flatMap((row) => row.remoteId ? [row.remoteId] : []))];
      if (remoteIds.length) {
        for (const response of responses) {
          if (remoteIds.includes(response.inquiryId) && response.photoUri) removedFollowupPhotos.push(response.photoUri);
        }
        deletedRows += transaction.delete(farmerFollowupResponses).where(and(
          eq(farmerFollowupResponses.ownerIdentity, owner), inArray(farmerFollowupResponses.inquiryId, remoteIds),
        )).run().changes;
      }
      if (removable.length) deletedRows += transaction.delete(farmerInquiries).where(and(
        eq(farmerInquiries.ownerIdentity, owner), inArray(farmerInquiries.id, removable.map((row) => row.id)),
      )).run().changes;
      // Earlier cleanups may have removed a parent without its completed response.
      for (const row of responses) {
        if (row.sendState !== 'sent' || row.updatedAt >= cutoff || requests.some((request) => request.remoteId === row.inquiryId)) continue;
        const removed = transaction.delete(farmerFollowupResponses).where(and(
          eq(farmerFollowupResponses.ownerIdentity, owner), eq(farmerFollowupResponses.inquiryId, row.inquiryId),
          eq(farmerFollowupResponses.roundId, row.roundId), eq(farmerFollowupResponses.sendState, 'sent'),
        )).run().changes;
        deletedRows += removed;
        if (removed && row.photoUri) removedFollowupPhotos.push(row.photoUri);
      }
      // An open office request is never purged; an ended one keeps for the retention window.
      deletedRows += transaction
        .delete(fieldReportDetailRequests)
        .where(
          and(
            eq(fieldReportDetailRequests.ownerIdentity, owner),
            ne(fieldReportDetailRequests.status, 'open'),
            lt(
              sql`coalesce(${fieldReportDetailRequests.answeredAt}, ${fieldReportDetailRequests.requestedAt})`,
              cutoff,
            ),
          ),
        )
        .run().changes;
      deletedRows += transaction
        .delete(fieldReportDetailResponses)
        .where(
          and(
            eq(fieldReportDetailResponses.ownerIdentity, owner),
            eq(fieldReportDetailResponses.syncStatus, 'synced'),
            lt(fieldReportDetailResponses.createdAt, cutoff),
          ),
        )
        .run().changes;
      deletedRows += transaction
        .delete(farmerAdvisories)
        .where(
          and(
            eq(farmerAdvisories.ownerIdentity, owner),
            lt(farmerAdvisories.expiresAt, now.toISOString()),
          ),
        )
        .run().changes;
      deletedRows += transaction
        .delete(fieldValidationAssignments)
        .where(
          and(
            eq(fieldValidationAssignments.ownerIdentity, owner),
            lt(fieldValidationAssignments.updatedAt, cutoff),
          ),
        )
        .run().changes;
      deletedRows += transaction
        .delete(mobileNotifications)
        .where(
          and(
            eq(mobileNotifications.ownerIdentity, owner),
            lt(mobileNotifications.cachedAt, cutoff),
          ),
        )
        .run().changes;
    });
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'DELETE_FAILED',
      'Purging expired local data failed before stored images were removed.',
    );
  }

  if (deletedRows > 0) {
    clearOwnerMobileDataStore(database, owner, { cacheFetchedAt: 0 });
  }
  let rescuedPhotos: Set<string> | null = null;
  // An unreadable index is not an empty one: follow-up photos are left alone until it can be read.
  try { rescuedPhotos = new Set(await listRescuedPhotoUris(owner)); } catch { /* Skipped below. */ }
  const imageCleanupErrors = [
    ...cleanupImages(targets, owner),
    ...sweepOrphanedOwnerImages(database, owner, rescuedPhotos),
  ];
  for (const uri of removedFollowupPhotos) {
    try { deleteFarmerFollowupPhoto(owner, uri); } catch (error) {
      imageCleanupErrors.push(toStorageError(error, 'DELETE_FAILED', 'Removing expired response photos failed.'));
    }
  }
  if (deletedRows > 0 || imageCleanupErrors.length > 0) {
    emitSyncRecordsChanged();
  }
  return { deletedRows, imageCleanupErrors };
}

function validateRemovalConfirmation(
  database: CaneGuardDatabase,
  owner: string,
  options: {
    expectedPreview?: LocalDataRemovalPreview;
    refuseUploadInFlight?: boolean;
  },
): void {
  const current = readRemovalPreview(database, owner);
  if (options.refuseUploadInFlight !== false && current.uploadInFlight) {
    throw toStorageError(
      new Error('An upload is in progress.'),
      'UPDATE_FAILED',
      'An upload is still running. Wait for it to finish before removing local records.',
    );
  }
  if (
    options.expectedPreview &&
    !sameRemovalPreview(current, options.expectedPreview)
  ) {
    throw toStorageError(
      new Error('The local record list changed.'),
      'DELETE_FAILED',
      'Local records changed since the confirmation. Review the updated counts and confirm again.',
    );
  }
}

function sameRemovalPreview(
  current: LocalDataRemovalPreview,
  expected: LocalDataRemovalPreview,
): boolean {
  const keys = Object.keys(current) as (keyof LocalDataRemovalPreview)[];
  return keys.every((key) => current[key] === expected[key]);
}

async function readCleanupTargets(
  database: CaneGuardDatabase,
  owner: string,
): Promise<ImageCleanupTargets> {
  const [scanRows, completionRows, aerialRows] = await Promise.all([
    database
      .select({
        managedImageUri: scanRecords.managedImageUri,
        submissionImageUri: scanRecords.submissionImageUri,
      })
      .from(scanRecords)
      .where(eq(scanRecords.ownerIdentity, owner)),
    database
      .select({ freshPhotoUri: fieldValidationCompletions.freshPhotoUri })
      .from(fieldValidationCompletions)
      .where(eq(fieldValidationCompletions.ownerIdentity, owner)),
    database
      .select({ imageUri: aerialAnalysisOutbox.imageUri })
      .from(aerialAnalysisOutbox)
      .where(eq(aerialAnalysisOutbox.ownerIdentity, owner)),
  ]);
  const draftScanImages: string[] = [];
  const draftValidationPhotos: string[] = [];
  const draftRows = database
    .select({
      draftKey: localDrafts.draftKey,
      kind: localDrafts.kind,
    })
    .from(localDrafts)
    .where(eq(localDrafts.ownerIdentity, owner))
    .all();
  for (const draft of draftRows) {
    if (draft.kind === 'scan') {
      const record = readScanDraftCheckpoint(database, owner);
      if (record) {
        draftScanImages.push(record.checkpoint.managedImageUri);
      }
    }
    if (draft.kind === 'field_validation') {
      const record = readFieldValidationCheckpoint(database, owner, draft.draftKey);
      if (record?.checkpoint.photo) {
        draftValidationPhotos.push(record.checkpoint.photo.uri);
      }
    }
  }
  return {
    draftScanImages,
    draftValidationPhotos,
    managedScanImages: scanRows
      .flatMap((row) => [row.managedImageUri, row.submissionImageUri])
      .filter((uri): uri is string => Boolean(uri)),
    fieldValidationPhotos: completionRows
      .map((row) => row.freshPhotoUri)
      .filter((uri): uri is string => Boolean(uri)),
    aerialUploadPhotos: aerialRows
      .map((row) => row.imageUri)
      .filter((uri): uri is string => Boolean(uri)),
  };
}

function cleanupImages(
  targets: ImageCleanupTargets,
  ownerIdentity: string,
): StorageError[] {  const errors: StorageError[] = [];
  for (const uri of new Set(targets.draftScanImages)) {
    try {
      deleteManagedScanImage(uri, ownerIdentity);
    } catch (error: unknown) {
      errors.push(
        toStorageError(
          error,
          'IMAGE_DELETE_FAILED',
          'A saved scan draft image could not be removed during local-data cleanup.',
        ),
      );
    }
  }
  for (const uri of new Set(targets.draftValidationPhotos)) {
    try {
      deleteFieldValidationPhoto(uri, ownerIdentity);
    } catch (error: unknown) {
      errors.push(
        toStorageError(
          error,
          'IMAGE_DELETE_FAILED',
          'A saved visit draft photo could not be removed during local-data cleanup.',
        ),
      );
    }
  }
  for (const uri of new Set(targets.managedScanImages)) {
    // The display derivative is deleted with the image it was generated from:
    // it is recorded nowhere else, so nothing would ever clean it up later.
    const displayUri = managedDisplayImageUri(uri);
    for (const candidate of displayUri ? [uri, displayUri] : [uri]) {
      try {
        deleteManagedScanImage(candidate, ownerIdentity);
      } catch (error: unknown) {
        errors.push(
          toStorageError(
            error,
            'IMAGE_DELETE_FAILED',
            'A managed scan image could not be removed during local-data cleanup.',
          ),
        );
      }
    }
  }
  for (const uri of new Set(targets.fieldValidationPhotos)) {
    try {
      deleteFieldValidationPhoto(uri, ownerIdentity);
    } catch (error: unknown) {
      errors.push(
        toStorageError(
          error,
          'IMAGE_DELETE_FAILED',
          'A field-validation photo could not be removed during local-data cleanup.',
        ),
      );
    }
  }
  for (const uri of new Set(targets.aerialUploadPhotos)) {
    try {
      deleteAerialUploadPhoto(uri, ownerIdentity);
    } catch (error: unknown) {
      errors.push(
        toStorageError(
          error,
          'IMAGE_DELETE_FAILED',
          'A queued drone photo could not be removed during local-data cleanup.',
        ),
      );
    }
  }
  return errors;
}

/**
 * Removes owner image files that no draft checkpoint, scan record, completion,
 * or aerial outbox row names any more, so leftovers cannot survive cleanup.
 */
function sweepOrphanedOwnerImages(
  database: CaneGuardDatabase,
  owner: string,
  /** Null when the rescue index could not be read: nothing it might protect may be deleted then. */
  rescuedPhotos: ReadonlySet<string> | null = new Set(),
): StorageError[] {
  const referenced = readReferencedImageUris(database, owner);
  const errors: StorageError[] = [];
  for (const uri of listManagedScanImageUris(owner)) {
    // A photo still on screen (a Guard-rejected one) has no record yet: not an orphan.
    if (referenced.has(uri) || isLiveScanImage(uri)) {
      continue;
    }
    try {
      deleteManagedScanImage(uri, owner);
    } catch (error: unknown) {
      errors.push(
        toStorageError(
          error,
          'IMAGE_DELETE_FAILED',
          'A leftover scan image could not be removed during local-data cleanup.',
        ),
      );
    }
  }
  for (const uri of listFieldValidationPhotoUris(owner)) {
    if (referenced.has(uri)) {
      continue;
    }
    try {
      deleteFieldValidationPhoto(uri, owner);
    } catch (error: unknown) {
      errors.push(
        toStorageError(
          error,
          'IMAGE_DELETE_FAILED',
          'A leftover visit photo could not be removed during local-data cleanup.',
        ),
      );
    }
  }
  try {
    for (const uri of rescuedPhotos ? listFarmerFollowupPhotoUris(owner) : []) {
      // A rescued picker photo waits for its draft, so it is not an orphan.
      if (referenced.has(uri) || isLiveScanImage(uri) || rescuedPhotos?.has(uri)) continue;
      try { deleteFarmerFollowupPhoto(owner, uri); } catch (error: unknown) {
        errors.push(toStorageError(error, 'IMAGE_DELETE_FAILED', 'A leftover follow-up photo could not be removed during local-data cleanup.'));
      }
    }
  } catch (error: unknown) {
    errors.push(toStorageError(error, 'IMAGE_DELETE_FAILED', 'Follow-up photos could not be listed during local-data cleanup.'));
  }
  for (const uri of listAerialUploadPhotoUris(owner)) {
    if (referenced.has(uri)) {
      continue;
    }
    try {
      deleteAerialUploadPhoto(uri, owner);
    } catch (error: unknown) {
      errors.push(
        toStorageError(
          error,
          'IMAGE_DELETE_FAILED',
          'A leftover drone photo could not be removed during local-data cleanup.',
        ),
      );
    }
  }
  return errors;
}

function readReferencedImageUris(
  database: CaneGuardDatabase,
  owner: string,
): Set<string> {
  const referenced = new Set<string>();
  const scanRows = database
    .select({
      managedImageUri: scanRecords.managedImageUri,
      submissionImageUri: scanRecords.submissionImageUri,
    })
    .from(scanRecords)
    .where(eq(scanRecords.ownerIdentity, owner))
    .all();
  for (const row of scanRows) {
    for (const uri of [row.managedImageUri, row.submissionImageUri]) {
      if (!uri) {
        continue;
      }
      referenced.add(uri);
      const displayUri = managedDisplayImageUri(uri);
      if (displayUri) {
        referenced.add(displayUri);
      }
    }
  }
  for (const row of database.select({ photoUri: farmerFollowupResponses.photoUri, state: farmerFollowupResponses.sendState }).from(farmerFollowupResponses).where(eq(farmerFollowupResponses.ownerIdentity, owner)).all()) {
    if (row.photoUri && row.state !== 'sent') referenced.add(row.photoUri);
  }
  const completionRows = database
    .select({ freshPhotoUri: fieldValidationCompletions.freshPhotoUri })
    .from(fieldValidationCompletions)
    .where(eq(fieldValidationCompletions.ownerIdentity, owner))
    .all();
  for (const row of completionRows) {
    if (row.freshPhotoUri) {
      referenced.add(row.freshPhotoUri);
    }
  }
  const aerialRows = database
    .select({ imageUri: aerialAnalysisOutbox.imageUri })
    .from(aerialAnalysisOutbox)
    .where(eq(aerialAnalysisOutbox.ownerIdentity, owner))
    .all();
  for (const row of aerialRows) {
    if (row.imageUri) {
      referenced.add(row.imageUri);
    }
  }
  const draftRows = database
    .select({ draftKey: localDrafts.draftKey, kind: localDrafts.kind })
    .from(localDrafts)
    .where(eq(localDrafts.ownerIdentity, owner))
    .all();
  for (const draft of draftRows) {
    if (draft.kind === 'scan') {
      const record = readScanDraftCheckpoint(database, owner);
      if (record) {
        referenced.add(record.checkpoint.managedImageUri);
      }
    }
    if (draft.kind === 'field_validation') {
      const record = readFieldValidationCheckpoint(database, owner, draft.draftKey);
      const photo = record?.checkpoint.photo;
      if (photo) {
        referenced.add(photo.uri);
      }
    }
  }
  return referenced;
}
