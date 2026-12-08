import {
  and,
  asc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';
import type { SQLiteUpdateSetSource } from 'drizzle-orm/sqlite-core/query-builders/update';

import type { CaneGuardDatabase } from '@/database/database';
import { StorageError, toStorageError } from '@/database/errors';
import {
  FIELD_VALIDATION_FOLLOW_UP_OUTCOMES,
  fieldValidationCompletions,
  type FieldValidationCompletionRow,
  type FieldValidationFollowUpOutcome,
  type SyncStatus,
} from '@/database/schema';
import type {
  FieldValidationCompletion,
  SaveFieldValidationCompletionInput,
} from '@/features/assignments/domain/fieldValidationCompletionTypes';
import { validateFieldValidationCompletionInput } from '@/features/assignments/domain/fieldValidationCompletionValidation';
import { SYNC_TRANSITIONS } from '@/features/sync/domain/outboxState';
import { AUTO_RETRYABLE_SYNC_ERROR_CODES } from '@/features/sync/errors/syncErrors';
import { emitSyncRecordsChanged } from '@/features/sync/services/syncEvents';

export const FIELD_VALIDATION_SYNC_RETRY_COOLDOWN_MS = 60_000;

export async function hasCoolingRetryableFieldValidationCompletion(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  failedBefore: string,
): Promise<boolean> {
  const row = await database
    .select({ id: fieldValidationCompletions.id })
    .from(fieldValidationCompletions)
    .where(and(
      eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)),
      or(
        eq(fieldValidationCompletions.syncStatus, 'syncing'),
        and(
          eq(fieldValidationCompletions.syncStatus, 'failed'),
          inArray(fieldValidationCompletions.lastSyncErrorCode, AUTO_RETRYABLE_SYNC_ERROR_CODES),
          gte(fieldValidationCompletions.lastSyncAttemptAt, failedBefore),
        ),
      ),
    ))
    .limit(1)
    .get();
  return row !== undefined;
}

export interface FieldValidationCompletionSyncRepository {
  countUnsynced(): Promise<number>;
  findById(id: string): Promise<FieldValidationCompletion>;
  findLastSuccessfulSyncAt(): Promise<string | null>;
  findSyncCandidates(
    limit: number,
    options?: { failedBefore?: string; includeRetryableFailed?: boolean },
  ): Promise<FieldValidationCompletion[]>;
  markFailed(id: string, errorCode: string, attemptedAt: string): Promise<void>;
  markSynced(id: string, remoteId: string, syncedAt: string): Promise<void>;
  markSyncing(id: string, attemptedAt: string): Promise<number>;
  releaseClaim(id: string): Promise<void>;
  resetStaleSyncing(staleBefore: string): Promise<void>;
}

export function createFieldValidationCompletionSyncRepository(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): FieldValidationCompletionSyncRepository {
  return {
    countUnsynced: () => countUnsyncedFieldValidationCompletions(database, ownerIdentity),
    findById: (id) => findFieldValidationCompletionById(database, id, ownerIdentity),
    findLastSuccessfulSyncAt: () => findLastSuccessfulFieldValidationCompletionSyncAt(database, ownerIdentity),
    findSyncCandidates: (limit, options) => findFieldValidationCompletionSyncCandidates(database, ownerIdentity, limit, options),
    markFailed: (id, code, at) => markFieldValidationCompletionFailed(database, id, ownerIdentity, code, at).then(() => undefined),
    markSynced: (id, remoteId, at) => markFieldValidationCompletionSynced(database, id, ownerIdentity, remoteId, at).then(() => undefined),
    markSyncing: (id, at) => markFieldValidationCompletionSyncing(database, id, ownerIdentity, at),
    releaseClaim: (id) => releaseFieldValidationCompletionClaim(database, id, ownerIdentity).then(() => undefined),
    resetStaleSyncing: (before) => resetStaleSyncingFieldValidationCompletions(database, ownerIdentity, before),
  };
}

export async function saveFieldValidationCompletion(
  database: CaneGuardDatabase,
  input: SaveFieldValidationCompletionInput,
): Promise<FieldValidationCompletion> {
  validateFieldValidationCompletionInput(input);
  const owner = requireOwner(input.ownerIdentity);
  try {
    return database.transaction((transaction) => {
      const existing = transaction
        .select()
        .from(fieldValidationCompletions)
        .where(
          and(
            eq(fieldValidationCompletions.ownerIdentity, owner),
            eq(fieldValidationCompletions.assignmentId, input.assignmentId),
          ),
        )
        .get();
      if (existing) {
        if (existing.id !== input.id) {
          throw new StorageError(
            'UPDATE_FAILED',
            'This visit already has saved visit evidence.',
          );
        }
        return toCompletion(existing);
      }

      transaction
        .insert(fieldValidationCompletions)
        .values({
          id: input.id,
          ownerIdentity: owner,
          assignmentId: input.assignmentId,
          reportUuid: input.reportUuid,
          fieldObservation: input.fieldObservation,
          fieldFinding: input.fieldFinding,
          actionTaken: input.actionTaken,
          followUpOutcome: input.followUpOutcome,
          visitedAt: input.visitedAt,
          gpsOutcome: input.gpsOutcome,
          gpsAttemptedAt: input.gpsAttemptedAt,
          gpsLatitude: input.gpsLatitude ?? null,
          gpsLongitude: input.gpsLongitude ?? null,
          gpsAccuracy: input.gpsAccuracy ?? null,
          freshPhotoUri: input.freshPhotoUri ?? null,
          freshPhotoMimeType: input.freshPhotoMimeType ?? null,
          freshPhotoSizeBytes: input.freshPhotoSizeBytes ?? null,
          authorizationBasis: input.provenance?.basis ?? null,
          capabilitiesVerifiedAt: input.provenance?.verifiedAt ?? null,
          syncStatus: 'pending',
          createdAt: input.visitedAt,
          updatedAt: input.visitedAt,
        })
        .run();

      const created = transaction
        .select()
        .from(fieldValidationCompletions)
        .where(eq(fieldValidationCompletions.id, input.id))
        .get();
      if (!created) {
        throw new StorageError('UPDATE_FAILED', 'The saved visit evidence could not be reloaded.');
      }
      return toCompletion(created);
    });
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Saving visit evidence failed.');
  }
}

export async function listFieldValidationCompletions(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<FieldValidationCompletion[]> {
  try {
    const rows = await database
      .select()
      .from(fieldValidationCompletions)
      .where(eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)))
      .orderBy(asc(fieldValidationCompletions.visitedAt), asc(fieldValidationCompletions.createdAt));
    return rows.map(toCompletion);
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Reading saved visits failed.');
  }
}

export async function listFieldValidationCompletionSummaries(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<{ assignmentId: string; lastSyncErrorCode?: string | null; syncStatus: SyncStatus; visitedAt: string }[]> {
  try {
    const rows = await database
      .select({
        assignmentId: fieldValidationCompletions.assignmentId,
        lastSyncErrorCode: fieldValidationCompletions.lastSyncErrorCode,
        syncStatus: fieldValidationCompletions.syncStatus,
        visitedAt: fieldValidationCompletions.visitedAt,
      })
      .from(fieldValidationCompletions)
      .where(eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)))
      .orderBy(asc(fieldValidationCompletions.visitedAt));
    // The failure code is reported only when one is set, so a clean row keeps
    // its plain shape.
    return rows.map(({ lastSyncErrorCode, ...row }) =>
      lastSyncErrorCode ? { ...row, lastSyncErrorCode } : row,
    );
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Reading saved visits failed.');
  }
}

export async function findFieldValidationCompletion(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  assignmentId: string,
): Promise<FieldValidationCompletion | null> {
  try {
    const row = await database
      .select()
      .from(fieldValidationCompletions)
      .where(
        and(
          eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)),
          eq(fieldValidationCompletions.assignmentId, assignmentId),
        ),
      )
      .get();
    return row ? toCompletion(row) : null;
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Reading saved visit evidence failed.');
  }
}

export async function findFieldValidationCompletionById(
  database: CaneGuardDatabase,
  id: string,
  ownerIdentity: string,
): Promise<FieldValidationCompletion> {
  try {
    const row = await database
      .select()
      .from(fieldValidationCompletions)
      .where(
        and(
          eq(fieldValidationCompletions.id, id),
          eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)),
        ),
      )
      .get();
    if (!row) {
      throw new StorageError('FIELD_VALIDATION_COMPLETION_NOT_FOUND', 'The saved visit evidence does not exist.');
    }
    return toCompletion(row);
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Reading saved visit evidence failed.');
  }
}

export async function findFieldValidationCompletionSyncCandidates(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  limit: number,
  options: { failedBefore?: string; includeRetryableFailed?: boolean } = {},
): Promise<FieldValidationCompletion[]> {
  const normalizedLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
  const failedBefore = options.failedBefore ?? new Date(Date.now() - FIELD_VALIDATION_SYNC_RETRY_COOLDOWN_MS).toISOString();
  const eligibleStatus = options.includeRetryableFailed
    ? or(
        eq(fieldValidationCompletions.syncStatus, 'pending'),
        and(
          eq(fieldValidationCompletions.syncStatus, 'failed'),
          inArray(fieldValidationCompletions.lastSyncErrorCode, AUTO_RETRYABLE_SYNC_ERROR_CODES),
          or(
            isNull(fieldValidationCompletions.lastSyncAttemptAt),
            lt(fieldValidationCompletions.lastSyncAttemptAt, failedBefore),
          ),
        ),
      )
    : eq(fieldValidationCompletions.syncStatus, 'pending');

  try {
    const rows = await database
      .select({ id: fieldValidationCompletions.id })
      .from(fieldValidationCompletions)
      .where(and(eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)), eligibleStatus))
      .orderBy(asc(fieldValidationCompletions.visitedAt), asc(fieldValidationCompletions.createdAt))
      .limit(normalizedLimit);
    return Promise.all(rows.map(({ id }) => findFieldValidationCompletionById(database, id, ownerIdentity)));
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Reading pending visit evidence failed.');
  }
}

export async function markFieldValidationCompletionPending(
  database: CaneGuardDatabase,
  id: string,
  ownerIdentity: string,
): Promise<number> {
  return updateSyncState(database, id, ownerIdentity, {
    syncStatus: 'pending',
    lastSyncErrorCode: null,
    updatedAt: new Date().toISOString(),
  }, SYNC_TRANSITIONS.pending);
}

/**
 * Gives a visit the office refused for a missing follow-up outcome its answer and
 * puts it back in the queue. Only that refusal can be edited: every other saved
 * visit stays immutable. The observation, finding, action and photo are untouched.
 * Returns 0 when the visit is not waiting on an outcome.
 */
export async function resubmitFieldValidationCompletionWithOutcome(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  assignmentId: string,
  outcome: FieldValidationFollowUpOutcome,
): Promise<number> {
  if (!(FIELD_VALIDATION_FOLLOW_UP_OUTCOMES as readonly string[]).includes(outcome)) {
    throw new StorageError('INVALID_FIELD_VALIDATION_COMPLETION', 'Choose one of the follow-up outcomes.');
  }
  try {
    const result = await database
      .update(fieldValidationCompletions)
      .set({
        followUpOutcome: outcome,
        syncStatus: 'pending',
        lastSyncErrorCode: null,
        updatedAt: new Date().toISOString(),
      })
      .where(and(
        eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)),
        eq(fieldValidationCompletions.assignmentId, assignmentId),
        eq(fieldValidationCompletions.syncStatus, 'failed'),
        eq(fieldValidationCompletions.lastSyncErrorCode, 'FOLLOW_UP_OUTCOME_REQUIRED'),
      ));
    emitSyncRecordsChanged();
    return result.changes;
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Saving the follow-up outcome failed.');
  }
}

/** Puts failed visit evidence whose last error is one of `codes` back in the queue. */
export async function requeueFailedFieldValidationCompletions(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  codes: readonly string[],
): Promise<number> {
  try {
    const result = await database
      .update(fieldValidationCompletions)
      .set({ syncStatus: 'pending', lastSyncErrorCode: null, updatedAt: new Date().toISOString() })
      .where(and(
        eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)),
        eq(fieldValidationCompletions.syncStatus, 'failed'),
        inArray(fieldValidationCompletions.lastSyncErrorCode, [...codes]),
      ));
    emitSyncRecordsChanged();
    return result.changes;
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Re-queuing failed visit evidence failed.');
  }
}

export async function releaseFieldValidationCompletionClaim(
  database: CaneGuardDatabase,
  id: string,
  ownerIdentity: string,
): Promise<number> {
  return updateSyncState(database, id, ownerIdentity, {
    syncStatus: 'pending',
    lastSyncErrorCode: null,
    updatedAt: new Date().toISOString(),
  }, ['syncing']);
}

export async function markFieldValidationCompletionSyncing(
  database: CaneGuardDatabase,
  id: string,
  ownerIdentity: string,
  attemptedAt: string,
): Promise<number> {
  return updateSyncState(database, id, ownerIdentity, {
    syncStatus: 'syncing',
    lastSyncAttemptAt: attemptedAt,
    lastSyncErrorCode: null,
    syncAttemptCount: sql`${fieldValidationCompletions.syncAttemptCount} + 1`,
    updatedAt: attemptedAt,
  }, SYNC_TRANSITIONS.syncing);
}

export async function markFieldValidationCompletionSynced(
  database: CaneGuardDatabase,
  id: string,
  ownerIdentity: string,
  remoteId: string,
  syncedAt: string,
): Promise<number> {
  return updateSyncState(database, id, ownerIdentity, {
    syncStatus: 'synced',
    remoteId,
    lastSyncedAt: syncedAt,
    lastSyncErrorCode: null,
    updatedAt: syncedAt,
  }, SYNC_TRANSITIONS.synced);
}

export async function markFieldValidationCompletionFailed(
  database: CaneGuardDatabase,
  id: string,
  ownerIdentity: string,
  errorCode: string,
  attemptedAt: string,
): Promise<number> {
  return updateSyncState(database, id, ownerIdentity, {
    syncStatus: 'failed',
    lastSyncAttemptAt: attemptedAt,
    lastSyncErrorCode: errorCode,
    updatedAt: attemptedAt,
  }, SYNC_TRANSITIONS.failed);
}

export async function resetStaleSyncingFieldValidationCompletions(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  staleBefore: string,
): Promise<void> {
  try {
    await database
      .update(fieldValidationCompletions)
      .set({
        syncStatus: 'pending',
        lastSyncErrorCode: 'STALE_SYNC_RECOVERED',
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)),
          eq(fieldValidationCompletions.syncStatus, 'syncing'),
          or(
            isNull(fieldValidationCompletions.lastSyncAttemptAt),
            lt(fieldValidationCompletions.lastSyncAttemptAt, staleBefore),
          ),
        ),
      );
    emitSyncRecordsChanged();
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Recovering interrupted visit synchronization failed.');
  }
}

export async function countUnsyncedFieldValidationCompletions(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<number> {
  try {
    const row = await database
      .select({ count: sql<number>`count(*)` })
      .from(fieldValidationCompletions)
      .where(
        and(
          eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)),
          inArray(fieldValidationCompletions.syncStatus, ['pending', 'syncing', 'failed']),
        ),
      )
      .get();
    return Number(row?.count ?? 0);
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Counting pending visit evidence failed.');
  }
}

export async function findLastSuccessfulFieldValidationCompletionSyncAt(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<string | null> {
  try {
    const row = await database
      .select({ value: sql<string | null>`max(${fieldValidationCompletions.lastSyncedAt})` })
      .from(fieldValidationCompletions)
      .where(eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)))
      .get();
    return row?.value ?? null;
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Reading the last visit synchronization time failed.');
  }
}

/** Returns the number of rows changed; 0 means the guard refused the update. */
async function updateSyncState(
  database: CaneGuardDatabase,
  id: string,
  ownerIdentity: string,
  values: SQLiteUpdateSetSource<typeof fieldValidationCompletions>,
  allowedStatuses: readonly SyncStatus[],
): Promise<number> {
  try {
    const result = await database
      .update(fieldValidationCompletions)
      .set(values)
      .where(
        and(
          eq(fieldValidationCompletions.id, id),
          eq(fieldValidationCompletions.ownerIdentity, requireOwner(ownerIdentity)),
          inArray(fieldValidationCompletions.syncStatus, [...allowedStatuses]),
        ),
      );
    emitSyncRecordsChanged();
    return result.changes;
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Updating visit synchronization state failed.');
  }
}

function toCompletion(row: FieldValidationCompletionRow): FieldValidationCompletion {
  return {
    ...(row.authorizationBasis === 'verified' || row.authorizationBasis === 'carryover'
      ? {
          authorizationBasis: row.authorizationBasis,
          ...(row.capabilitiesVerifiedAt ? { capabilitiesVerifiedAt: row.capabilitiesVerifiedAt } : {}),
        }
      : {}),
    id: row.id,
    ownerIdentity: row.ownerIdentity,
    assignmentId: row.assignmentId,
    reportUuid: row.reportUuid,
    fieldObservation: row.fieldObservation,
    fieldFinding: row.fieldFinding,
    actionTaken: row.actionTaken,
    followUpOutcome: row.followUpOutcome,
    visitedAt: row.visitedAt,
    gpsOutcome: row.gpsOutcome,
    gpsAttemptedAt: row.gpsAttemptedAt,
    gpsLatitude: row.gpsLatitude,
    gpsLongitude: row.gpsLongitude,
    gpsAccuracy: row.gpsAccuracy,
    freshPhotoUri: row.freshPhotoUri,
    freshPhotoMimeType: row.freshPhotoMimeType,
    freshPhotoSizeBytes: row.freshPhotoSizeBytes,
    syncStatus: row.syncStatus,
    remoteId: row.remoteId,
    syncAttemptCount: row.syncAttemptCount,
    lastSyncErrorCode: row.lastSyncErrorCode,
    lastSyncAttemptAt: row.lastSyncAttemptAt,
    lastSyncedAt: row.lastSyncedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function requireOwner(value: string): string {
  const owner = value.trim();
  if (!owner) throw new StorageError('UPDATE_FAILED', 'The visit owner is invalid.');
  return owner;
}
