import { and, eq, ne } from 'drizzle-orm';

import type { CaneGuardDatabase } from '@/database/database';
import { StorageError } from '@/database/errors';
import { requireOwnerIdentity } from '@/database/ownerIdentity';
import { fieldReports, fieldSurveys, scanRecords } from '@/database/schema';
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
