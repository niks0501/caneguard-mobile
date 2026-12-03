import { and, asc, eq, ne } from 'drizzle-orm';

import type { CaneGuardDatabase } from '@/database/database';
import { StorageError } from '@/database/errors';
import { requireOwnerIdentity } from '@/database/ownerIdentity';
import { farmerInquiries, fieldReports, fieldSurveys, scanRecords } from '@/database/schema';
import {
  deleteManagedScanImage,
  managedDisplayImageUri,
} from '@/features/records/services/scanImageStorage';
import { boundaryCanDelete, boundaryState } from '@/features/surveys/domain/boundaryState';
import { emitSyncRecordsChanged } from '@/features/sync/services/syncEvents';

type Transaction = Parameters<Parameters<CaneGuardDatabase['transaction']>[0]>[0];

/**
 * The one place that decides what a person may delete on their own phone: a scan
 * with no report, or a scan whose Field Report is still an unfinished Draft. A
 * finalized report (waiting, sending, failed or sent) and a scan the office
 * already has are never deleted. The rule is enforced here, inside the
 * transaction, so no screen can bypass it.
 *
 * Removes, together: the scan, its Draft report (by cascade), a plot map that is
 * still a Draft and used by no other report, and the scan's rows. Returns the
 * image files to delete once the transaction has committed.
 */
export function deleteUnsentScanInTransaction(
  transaction: Transaction,
  ownerIdentity: string,
  scanId: string,
): string[] {
  const owner = requireOwnerIdentity(ownerIdentity);
  const scan = transaction
    .select({
      managedImageUri: scanRecords.managedImageUri,
      followsUpScanId: scanRecords.followsUpScanId,
      remoteId: scanRecords.remoteId,
      submissionImageUri: scanRecords.submissionImageUri,
      syncStatus: scanRecords.syncStatus,
    })
    .from(scanRecords)
    .where(and(eq(scanRecords.id, scanId), eq(scanRecords.ownerIdentity, owner)))
    .get();
  if (!scan) {
    throw new StorageError('RECORD_NOT_FOUND', 'The scan record does not exist.');
  }
  if (scan.remoteId || scan.syncStatus !== 'local_only') {
    throw new StorageError('DELETE_FAILED', 'A scan the office already has cannot be deleted.');
  }

  const report = transaction
    .select({
      authoringState: fieldReports.authoringState,
      fieldSurveyClientUuid: fieldReports.fieldSurveyClientUuid,
      id: fieldReports.id,
      submitterIdentity: fieldReports.submitterIdentity,
    })
    .from(fieldReports)
    .where(eq(fieldReports.scanRecordId, scanId))
    .get();
  if (report) {
    if (report.submitterIdentity !== owner) {
      throw new StorageError(
        'DELETE_FAILED',
        'A report started by someone else cannot be deleted from this account.',
      );
    }
    if (report.authoringState !== 'draft') {
      throw new StorageError(
        'DELETE_FAILED',
        'Only an unfinished Draft report can be deleted.',
      );
    }
    deleteDraftPlotOfReportInTransaction(transaction, owner, report);
  }

  guardAndRepairFarmerCheckChain(transaction, owner, scanId, scan.followsUpScanId);

  const others = transaction
    .select({
      managedImageUri: scanRecords.managedImageUri,
      submissionImageUri: scanRecords.submissionImageUri,
    })
    .from(scanRecords)
    .where(ne(scanRecords.id, scanId))
    .all();
  const stillReferenced = new Set(
    others.flatMap((row) =>
      [row.managedImageUri, row.submissionImageUri].filter((uri): uri is string => Boolean(uri)),
    ),
  );
  transaction.delete(scanRecords).where(eq(scanRecords.id, scanId)).run();

  return [scan.managedImageUri, scan.submissionImageUri]
    .filter((uri): uri is string => Boolean(uri) && !stillReferenced.has(uri as string))
    .flatMap((uri) => {
      const display = managedDisplayImageUri(uri);
      return display ? [uri, display] : [uri];
    });
}

/**
 * A farmer's Check Again chain and the question sent to the office hang off the scans in it.
 * Before one scan goes:
 * - a question the office already holds for this very photo keeps the scan (it is the farmer's
 *   record, and the office reply is read against it);
 * - a question still waiting for this photo goes with it, since it could never be sent;
 * - the later checks are re-parented, so removing the first (or a middle) check does not cut the
 *   chain in two, and the office question for the plant keeps following the chain's new first check.
 */
function guardAndRepairFarmerCheckChain(
  transaction: Transaction,
  owner: string,
  scanId: string,
  parentId: string | null,
): void {
  const linked = transaction
    .select({ id: farmerInquiries.id, remoteId: farmerInquiries.remoteId, syncStatus: farmerInquiries.syncStatus })
    .from(farmerInquiries)
    .where(and(eq(farmerInquiries.scanRecordId, scanId), eq(farmerInquiries.ownerIdentity, owner)))
    .all();
  if (linked.some((inquiry) => inquiry.remoteId || inquiry.syncStatus === 'synced' || inquiry.syncStatus === 'syncing')) {
    throw new StorageError(
      'DELETE_FAILED',
      'A scan with a question the office already holds cannot be deleted.',
    );
  }
  for (const inquiry of linked) {
    transaction.delete(farmerInquiries).where(eq(farmerInquiries.id, inquiry.id)).run();
  }

  const followUps = transaction
    .select({ id: scanRecords.id })
    .from(scanRecords)
    .where(and(eq(scanRecords.followsUpScanId, scanId), eq(scanRecords.ownerIdentity, owner)))
    .orderBy(asc(scanRecords.createdAt), asc(scanRecords.id))
    .all();
  if (followUps.length === 0) return;

  if (parentId) {
    // A middle check: its follow-ups now follow its own parent.
    transaction
      .update(scanRecords)
      .set({ followsUpScanId: parentId })
      .where(and(eq(scanRecords.followsUpScanId, scanId), eq(scanRecords.ownerIdentity, owner)))
      .run();
    return;
  }
  // The first check: the oldest follow-up becomes the new first check of the same plant.
  const [newRoot, ...rest] = followUps;
  transaction
    .update(scanRecords)
    .set({ followsUpScanId: null })
    .where(eq(scanRecords.id, newRoot.id))
    .run();
  for (const follower of rest) {
    transaction
      .update(scanRecords)
      .set({ followsUpScanId: newRoot.id })
      .where(eq(scanRecords.id, follower.id))
      .run();
  }
  transaction
    .update(farmerInquiries)
    .set({ scanChainId: newRoot.id })
    .where(and(eq(farmerInquiries.scanChainId, scanId), eq(farmerInquiries.ownerIdentity, owner)))
    .run();
}

/**
 * Removes the plot map a Draft report used, only while it is still a Draft and
 * no other report uses it. A queued or sent plot map is never touched.
 */
export function deleteDraftPlotOfReportInTransaction(
  transaction: Transaction,
  owner: string,
  report: { fieldSurveyClientUuid: string | null; id: string },
): void {
  const surveyUuid = report.fieldSurveyClientUuid;
  if (surveyUuid) {
    const sharedWithAnotherReport = transaction
      .select({ id: fieldReports.id })
      .from(fieldReports)
      .where(
        and(
          eq(fieldReports.fieldSurveyClientUuid, surveyUuid),
          ne(fieldReports.id, report.id),
        ),
      )
      .get();
    const survey = sharedWithAnotherReport
      ? undefined
      : transaction
          .select()
          .from(fieldSurveys)
          .where(
            and(
              eq(fieldSurveys.clientUuid, surveyUuid),
              eq(fieldSurveys.ownerIdentity, owner),
            ),
          )
          .get();
    if (survey && boundaryCanDelete(boundaryState(survey))) {
      transaction
        .delete(fieldSurveys)
        .where(
          and(
            eq(fieldSurveys.clientUuid, surveyUuid),
            eq(fieldSurveys.ownerIdentity, owner),
            eq(fieldSurveys.status, survey.status),
          ),
        )
        .run();
    }
  }
}

/** Deletes image files after commit. A file error never brings a deleted record back. */
export function deleteImagesBestEffort(
  uris: string[],
  ownerIdentity: string,
  deleteImage: typeof deleteManagedScanImage = deleteManagedScanImage,
): void {
  for (const uri of new Set(uris)) {
    try {
      deleteImage(uri, ownerIdentity);
    } catch {
      // An orphaned owner-partitioned file is better than a resurrected record.
    }
  }
}

export interface DeleteUnsentScansResult {
  deletedIds: string[];
  /** Ids the rule refused (finalized report, sent scan, not yours) or that failed. */
  refusedIds: string[];
}

/**
 * Deletes several scans one transaction each, so one refusal never blocks the
 * rest. The caller shows what was deleted and what was refused.
 */
export function deleteUnsentScans(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  scanIds: string[],
  dependencies: { deleteImage?: typeof deleteManagedScanImage } = {},
): DeleteUnsentScansResult {
  const owner = requireOwnerIdentity(ownerIdentity);
  const deletedIds: string[] = [];
  const refusedIds: string[] = [];
  for (const scanId of new Set(scanIds)) {
    try {
      const imageUris = database.transaction((transaction) =>
        deleteUnsentScanInTransaction(transaction, owner, scanId),
      );
      deleteImagesBestEffort(imageUris, owner, dependencies.deleteImage);
      deletedIds.push(scanId);
    } catch {
      refusedIds.push(scanId);
    }
  }
  if (deletedIds.length > 0) {
    emitSyncRecordsChanged();
  }
  return { deletedIds, refusedIds };
}
