import { and, asc, desc, eq, isNotNull } from 'drizzle-orm';

import type { CaneGuardDatabase } from '@/database/database';
import { StorageError, toStorageError } from '@/database/errors';
import { fieldValidationAssignmentSnapshots, fieldValidationAssignments } from '@/database/schema';
import type {
  FieldValidationAssignment,
  FieldValidationAssignmentUpdate,
  OfficeAerialCheck,
  OfficeCase,
} from '@/features/assignments/domain/assignmentTypes';
import { NO_AI_SCAN_CACHE_LABEL } from '@/features/assignments/domain/assignmentTypes';
import {
  DEFAULT_ROUND_NUMBER,
  normalizeRoundPurpose,
  type AdvisoryContext,
  type PriorRound,
} from '@/features/assignments/domain/followUpRound';
import type { PreviousVisitContext } from '@/features/assignments/domain/previousVisit';
import { writeSyncCheckpoint, type SyncCheckpoint } from '@/features/sync/data/syncCheckpointRepository';
import { emitSyncRecordsChanged } from '@/features/sync/services/syncEvents';

export async function listCachedFieldValidationAssignments(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<FieldValidationAssignment[]> {
  const owner = requireOwner(ownerIdentity);
  try {
    const rows = await database
      .select()
      .from(fieldValidationAssignments)
      .where(eq(fieldValidationAssignments.ownerIdentity, owner))
      .orderBy(asc(fieldValidationAssignments.updatedAt), asc(fieldValidationAssignments.id));
    return rows.map(toAssignment);
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'QUERY_FAILED',
      'Reading cached visits failed.',
    );
  }
}

export async function findCachedFieldValidationAssignment(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  assignmentId: string,
): Promise<FieldValidationAssignment | null> {
  const owner = requireOwner(ownerIdentity);
  try {
    const row = await database
      .select()
      .from(fieldValidationAssignments)
      .where(
        and(
          eq(fieldValidationAssignments.ownerIdentity, owner),
          eq(fieldValidationAssignments.id, assignmentId),
        ),
      )
      .get();
    return row ? toAssignment(row) : null;
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'QUERY_FAILED',
      'Reading the cached visit failed.',
    );
  }
}

/**
 * Find this owner's cached office-case assignment for a case by its case
 * (report) UUID or reference code. Field-born assignments are excluded, so a
 * notification for one keeps resolving to its local Field Report.
 */
export async function findCachedFieldValidationAssignmentForCase(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  match: { caseUuid: string | null; referenceCode: string | null },
): Promise<FieldValidationAssignment | null> {
  const owner = requireOwner(ownerIdentity);
  const caseUuid = match.caseUuid?.trim();
  const referenceCode = match.referenceCode?.trim();
  if (!caseUuid && !referenceCode) return null;
  try {
    if (caseUuid) {
      const byCaseUuid = await database
        .select()
        .from(fieldValidationAssignments)
        .where(
          and(
            eq(fieldValidationAssignments.ownerIdentity, owner),
            eq(fieldValidationAssignments.reportUuid, caseUuid),
            isNotNull(fieldValidationAssignments.officeCaseJson),
          ),
        )
        .orderBy(
          desc(fieldValidationAssignments.roundNumber),
          asc(fieldValidationAssignments.id),
        )
        .limit(1)
        .get();
      if (byCaseUuid) return toAssignment(byCaseUuid);
    }
    if (referenceCode) {
      const byReference = await database
        .select()
        .from(fieldValidationAssignments)
        .where(
          and(
            eq(fieldValidationAssignments.ownerIdentity, owner),
            eq(fieldValidationAssignments.referenceCode, referenceCode),
            isNotNull(fieldValidationAssignments.officeCaseJson),
          ),
        )
        .orderBy(
          desc(fieldValidationAssignments.roundNumber),
          asc(fieldValidationAssignments.updatedAt),
          asc(fieldValidationAssignments.id),
        )
        .limit(1)
        .get();
      if (byReference) return toAssignment(byReference);
    }
    return null;
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'QUERY_FAILED',
      'Reading the cached visit failed.',
    );
  }
}

/** The skipped-record count saved by the owner's last successful refresh. */
export async function readCachedFieldValidationSkippedCount(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<number> {
  const owner = requireOwner(ownerIdentity);
  try {
    const rows = await database
      .select({ skippedCount: fieldValidationAssignmentSnapshots.skippedCount })
      .from(fieldValidationAssignmentSnapshots)
      .where(eq(fieldValidationAssignmentSnapshots.ownerIdentity, owner))
      .limit(1);
    return rows[0]?.skippedCount ?? 0;
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'QUERY_FAILED',
      'Reading cached visits failed.',
    );
  }
}

/**
 * Replace one authenticated owner's complete server snapshot only after the
 * feed has been fully validated. A successful refresh removes assignments
 * that were reassigned away, while a failed refresh leaves the old cache intact.
 */
export async function replaceCachedFieldValidationAssignments(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  updates: FieldValidationAssignmentUpdate[],
  cachedAt: string,
  isCurrent?: () => boolean,
  skippedCount = 0,
  checkpoint?: SyncCheckpoint,
): Promise<void> {
  const owner = requireOwner(ownerIdentity);
  if (!cachedAt || Number.isNaN(Date.parse(cachedAt))) {
    throw new StorageError('UPDATE_FAILED', 'The visit cache timestamp is invalid.');
  }

  try {
    const current = await listCachedFieldValidationAssignments(database, owner);
    if (isCurrent && !isCurrent()) {
      throw new StorageError(
        'UPDATE_FAILED',
        'The visit refresh was superseded before its cache could be updated.',
      );
    }
    const incoming = new Map(updates.map((update) => [update.id, update]));
    const currentById = new Map(current.map((assignment) => [assignment.id, assignment]));
    const removed = current.some((assignment) => !incoming.has(assignment.id));
    const changed = updates.some((update) => {
      const previous = currentById.get(update.id);
      if (!previous) return true;
      const { ownerIdentity: _owner, cachedAt: _cachedAt, ...previousData } = previous;
      return stableFingerprint(previousData) !== stableFingerprint(update);
    });

    const saveSkippedCount = (executor: Pick<CaneGuardDatabase, 'insert'>) =>
      executor
        .insert(fieldValidationAssignmentSnapshots)
        .values({ ownerIdentity: owner, skippedCount })
        .onConflictDoUpdate({
          target: fieldValidationAssignmentSnapshots.ownerIdentity,
          set: { skippedCount },
        })
        .run();

    if (!removed && !changed) {
      database.transaction((transaction) => {
        transaction
          .update(fieldValidationAssignments)
          .set({ cachedAt })
          .where(eq(fieldValidationAssignments.ownerIdentity, owner))
          .run();
        saveSkippedCount(transaction);
        if (checkpoint) writeSyncCheckpoint(transaction, owner, checkpoint);
      });
      return;
    }

    database.transaction((transaction) => {
      saveSkippedCount(transaction);
      if (checkpoint) writeSyncCheckpoint(transaction, owner, checkpoint);
      for (const assignment of current) {
        if (!incoming.has(assignment.id)) {
          transaction
            .delete(fieldValidationAssignments)
            .where(
              and(
                eq(fieldValidationAssignments.ownerIdentity, owner),
                eq(fieldValidationAssignments.id, assignment.id),
              ),
            )
            .run();
        }
      }

      transaction
        .update(fieldValidationAssignments)
        .set({ cachedAt })
        .where(eq(fieldValidationAssignments.ownerIdentity, owner))
        .run();

      for (const update of updates) {
        const previous = currentById.get(update.id);
        const { ownerIdentity: _owner, cachedAt: _cachedAt, ...previousData } = previous ?? {};
        if (!previous || stableFingerprint(previousData) !== stableFingerprint(update)) {
          if (previous) {
            transaction
              .delete(fieldValidationAssignments)
              .where(
                and(
                  eq(fieldValidationAssignments.ownerIdentity, owner),
                  eq(fieldValidationAssignments.id, update.id),
                ),
              )
              .run();
          }
          transaction
            .insert(fieldValidationAssignments)
            .values(toRow(update, owner, cachedAt))
            .run();
        }
      }
    });
    emitSyncRecordsChanged();
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'UPDATE_FAILED',
      'Updating cached visits failed.',
    );
  }
}

/**
 * The server confirmed the cached snapshot is still current: keep every row,
 * refresh when it was last confirmed, and move the checkpoint forward.
 */
export async function confirmCachedFieldValidationAssignments(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  cachedAt: string,
  checkpoint: SyncCheckpoint,
  isCurrent?: () => boolean,
): Promise<void> {
  const owner = requireOwner(ownerIdentity);
  try {
    if (isCurrent && !isCurrent()) {
      throw new StorageError(
        'UPDATE_FAILED',
        'The visit refresh was superseded before its cache could be updated.',
      );
    }
    database.transaction((transaction) => {
      transaction
        .update(fieldValidationAssignments)
        .set({ cachedAt })
        .where(eq(fieldValidationAssignments.ownerIdentity, owner))
        .run();
      writeSyncCheckpoint(transaction, owner, checkpoint);
    });
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'UPDATE_FAILED',
      'Updating cached visits failed.',
    );
  }
}

/**
 * Store the latest server-computed aerial check brief inside the owner's
 * cached assignment row without altering ground visit fields or checkpoints.
 */
export async function updateCachedAssignmentAerialCheck(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  assignmentId: string,
  aerialCheck: OfficeAerialCheck | null,
): Promise<void> {
  const owner = requireOwner(ownerIdentity);
  try {
    await database
      .update(fieldValidationAssignments)
      .set({
        aerialCheckJson: aerialCheck ? JSON.stringify(aerialCheck) : null,
      })
      .where(
        and(
          eq(fieldValidationAssignments.ownerIdentity, owner),
          eq(fieldValidationAssignments.id, assignmentId),
        ),
      )
      .run();
    emitSyncRecordsChanged();
  } catch (error: unknown) {
    throw toStorageError(
      error,
      'UPDATE_FAILED',
      'Updating the cached aerial brief failed.',
    );
  }
}

function toRow(
  update: FieldValidationAssignmentUpdate,
  ownerIdentity: string,
  cachedAt: string,
): typeof fieldValidationAssignments.$inferInsert {
  return {
    id: update.id,
    ownerIdentity,
    reportUuid: update.reportUuid,
    reportClientUuid: update.reportClientUuid,
    referenceCode: update.referenceCode,
    submitterUuid: update.submitter.uuid,
    submitterName: update.submitter.name,
    assigneeUuid: update.assignee.uuid,
    assigneeName: update.assignee.name,
    submitterIsAssignee: update.submitterIsAssignee,
    targetVisitDate: update.targetVisitDate,
    fieldValidationState: update.fieldValidationState,
    assignedAt: update.assignedAt,
    updatedAt: update.updatedAt,
    cachedAt,
    barangay: update.case.barangay,
    province: update.case.province,
    municipality: update.case.municipality,
    farmerOrFarmOwnerName: update.case.farmerOrFarmOwnerName,
    affectedAreaHectares: update.case.affectedAreaHectares,
    affectedPortionPercent: update.case.affectedPortionPercent,
    capturedAt: update.case.capturedAt,
    observedAt: update.case.observedAt,
    submittedAt: update.case.submittedAt,
    predictedLabel: update.case.predictedLabel ?? NO_AI_SCAN_CACHE_LABEL,
    confidence: update.case.confidence ?? 0,
    previousVisitJson: update.previousVisit ? JSON.stringify(update.previousVisit) : null,
    officeCaseJson: update.officeCase ? JSON.stringify(update.officeCase) : null,
    aerialCheckJson: update.aerialCheck ? JSON.stringify(update.aerialCheck) : null,
    roundNumber: update.roundNumber ?? DEFAULT_ROUND_NUMBER,
    purpose: normalizeRoundPurpose(update.purpose),
    advisoryContextJson: update.advisoryContext ? JSON.stringify(update.advisoryContext) : null,
    priorRoundsJson: update.priorRounds?.length ? JSON.stringify(update.priorRounds) : null,
  };
}

function toAssignment(
  row: typeof fieldValidationAssignments.$inferSelect,
): FieldValidationAssignment {
  return {
    id: row.id,
    ownerIdentity: row.ownerIdentity,
    reportUuid: row.reportUuid,
    reportClientUuid: row.reportClientUuid,
    referenceCode: row.referenceCode,
    submitter: { uuid: row.submitterUuid, name: row.submitterName },
    assignee: { uuid: row.assigneeUuid, name: row.assigneeName },
    submitterIsAssignee: row.submitterIsAssignee,
    targetVisitDate: row.targetVisitDate,
    fieldValidationState: row.fieldValidationState,
    roundNumber: row.roundNumber >= 1 ? row.roundNumber : DEFAULT_ROUND_NUMBER,
    purpose: normalizeRoundPurpose(row.purpose),
    advisoryContext: parseJsonObject<AdvisoryContext>(row.advisoryContextJson),
    priorRounds: parsePriorRounds(row.priorRoundsJson),
    assignedAt: row.assignedAt,
    updatedAt: row.updatedAt,
    cachedAt: row.cachedAt,
    case: {
      barangay: row.barangay,
      province: row.province,
      municipality: row.municipality,
      farmerOrFarmOwnerName: row.farmerOrFarmOwnerName,
      affectedAreaHectares: row.affectedAreaHectares,
      affectedPortionPercent: row.affectedPortionPercent,
      capturedAt: row.capturedAt,
      observedAt: row.observedAt,
      submittedAt: row.submittedAt,
      predictedLabel: row.predictedLabel === NO_AI_SCAN_CACHE_LABEL ? null : row.predictedLabel,
      confidence: row.predictedLabel === NO_AI_SCAN_CACHE_LABEL ? null : row.confidence,
    },
    previousVisit: parsePreviousVisit(row.previousVisitJson),
    officeCase: parseOfficeCase(row.officeCaseJson),
    aerialCheck: parseAerialCheck(row.aerialCheckJson),
  };
}

function parseJsonObject<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

function parsePriorRounds(value: string | null): PriorRound[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as PriorRound[]) : [];
  } catch {
    return [];
  }
}

function parseAerialCheck(value: string | null): OfficeAerialCheck | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as OfficeAerialCheck;
  } catch {
    return null;
  }
}

function parseOfficeCase(value: string | null): OfficeCase | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as OfficeCase;
  } catch {
    return null;
  }
}

function parsePreviousVisit(value: string | null): PreviousVisitContext | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as PreviousVisitContext;
  } catch {
    return null;
  }
}

function stableFingerprint(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableFingerprint).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableFingerprint(entry)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function requireOwner(value: string): string {
  const owner = value.trim();
  if (!owner) {
    throw new StorageError('UPDATE_FAILED', 'The visit cache owner is invalid.');
  }
  return owner;
}
