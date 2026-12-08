import { and, asc, eq, gte, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { SQLiteUpdateSetSource } from 'drizzle-orm/sqlite-core/query-builders/update';

import type { CaneGuardDatabase } from '@/database/database';
import { StorageError, toStorageError } from '@/database/errors';
import {
  fieldReportDetailRequests,
  fieldReportDetailResponses,
  fieldReports,
  type FieldReportDetailResponseRow,
  type SyncStatus,
} from '@/database/schema';
import { buildDetailAnswers, isUnknownAnswer } from '@/features/reports/domain/detailAnswerValidation';
import {
  DETAIL_REQUEST_LOCAL_FIELD,
  isDetailRequestField,
  type CachedDetailRequest,
  type DetailAnswerOutcomes,
  type DetailAnswers,
  type DetailRequestStatus,
} from '@/features/reports/domain/detailRequestTypes';
import { SYNC_TRANSITIONS } from '@/features/sync/domain/outboxState';
import { AUTO_RETRYABLE_SYNC_ERROR_CODES } from '@/features/sync/errors/syncErrors';
import { emitSyncRecordsChanged } from '@/features/sync/services/syncEvents';

export const DETAIL_RESPONSE_SYNC_RETRY_COOLDOWN_MS = 60_000;

/** The office closed or withdrew the request before the answer arrived. */
export const REQUEST_CLOSED_CODE = 'REQUEST_CLOSED';

export interface DetailResponse {
  answers: DetailAnswers;
  createdAt: string;
  id: string;
  lastSyncAttemptAt: string | null;
  lastSyncErrorCode: string | null;
  lastSyncedAt: string | null;
  ownerIdentity: string;
  reportRemoteId: string;
  requestUuid: string;
  syncAttemptCount: number;
  syncStatus: SyncStatus;
  updatedAt: string;
}

export interface SaveDetailResponseInput {
  answers: DetailAnswers;
  id: string;
  now?: Date;
  ownerIdentity: string;
  request: CachedDetailRequest;
}

/**
 * Saves the answer: the outbox row and the values on the local report go in one
 * transaction, so the report summary shows them at once. "Doesn't know" leaves
 * the column as it was. Saving twice for one request returns the first row.
 */
export async function saveDetailResponse(
  database: CaneGuardDatabase,
  input: SaveDetailResponseInput,
): Promise<DetailResponse> {
  const owner = requireOwner(input.ownerIdentity);
  const { request } = input;
  if (request.status !== 'open') {
    throw new StorageError('UPDATE_FAILED', 'The office no longer needs these details.');
  }
  const checked = buildDetailAnswers(
    request,
    Object.fromEntries(
      Object.entries(input.answers).map(([field, answer]) => [
        field,
        answer && isUnknownAnswer(answer)
          ? { unknown: true, value: '' }
          : { unknown: false, value: answer?.value ?? '' },
      ]),
    ),
  );
  if (Object.keys(checked.problems).length > 0) {
    throw new StorageError('UPDATE_FAILED', 'Every requested detail needs an answer.');
  }
  const extra = Object.keys(input.answers).filter(
    (field) => !(request.fields as readonly string[]).includes(field),
  );
  if (extra.length > 0) {
    throw new StorageError('UPDATE_FAILED', 'An answer was given for a detail the office did not ask for.');
  }
  const stamp = (input.now ?? new Date()).toISOString();

  try {
    return database.transaction((transaction) => {
      const existing = transaction
        .select()
        .from(fieldReportDetailResponses)
        .where(
          and(
            eq(fieldReportDetailResponses.ownerIdentity, owner),
            eq(fieldReportDetailResponses.requestUuid, request.uuid),
          ),
        )
        .get();
      if (existing) return toResponse(existing);

      transaction
        .insert(fieldReportDetailResponses)
        .values({
          answersJson: JSON.stringify(checked.answers),
          createdAt: stamp,
          id: input.id,
          ownerIdentity: owner,
          reportRemoteId: request.reportRemoteId,
          requestUuid: request.uuid,
          syncStatus: 'pending',
          updatedAt: stamp,
        })
        .run();

      const columns: SQLiteUpdateSetSource<typeof fieldReports> = {};
      for (const [field, answer] of Object.entries(checked.answers)) {
        if (!isDetailRequestField(field) || !answer || isUnknownAnswer(answer)) continue;
        columns[DETAIL_REQUEST_LOCAL_FIELD[field]] = answer.value;
      }
      if (Object.keys(columns).length > 0) {
        transaction
          .update(fieldReports)
          .set({ ...columns, updatedAt: stamp })
          .where(
            and(
              eq(fieldReports.id, request.reportClientId),
              eq(fieldReports.submitterIdentity, owner),
            ),
          )
          .run();
      }

      const created = transaction
        .select()
        .from(fieldReportDetailResponses)
        .where(eq(fieldReportDetailResponses.id, input.id))
        .get();
      if (!created) {
        throw new StorageError('UPDATE_FAILED', 'The saved answer could not be reloaded.');
      }
      return toResponse(created);
    });
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Saving the answer failed.');
  } finally {
    emitSyncRecordsChanged();
  }
}

export async function listDetailResponses(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<DetailResponse[]> {
  try {
    const rows = await database
      .select()
      .from(fieldReportDetailResponses)
      .where(eq(fieldReportDetailResponses.ownerIdentity, requireOwner(ownerIdentity)))
      .orderBy(asc(fieldReportDetailResponses.createdAt));
    return rows.map(toResponse);
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Reading saved answers failed.');
  }
}

export async function findDetailResponseForRequest(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  requestUuid: string,
): Promise<DetailResponse | null> {
  try {
    const row = await database
      .select()
      .from(fieldReportDetailResponses)
      .where(
        and(
          eq(fieldReportDetailResponses.ownerIdentity, requireOwner(ownerIdentity)),
          eq(fieldReportDetailResponses.requestUuid, requestUuid),
        ),
      )
      .get();
    return row ? toResponse(row) : null;
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Reading the saved answer failed.');
  }
}

/** What a 409 REQUEST_CLOSED said about the request and the case's open one. */
export interface DetailRequestClosure {
  activeRequestUuid?: string | null;
  status?: DetailRequestStatus | null;
}

export interface DetailResponseSyncRepository {
  countUnsynced(): Promise<number>;
  findById(id: string): Promise<DetailResponse>;
  findLastSuccessfulSyncAt(): Promise<string | null>;
  findSyncCandidates(
    limit: number,
    options?: { failedBefore?: string; includeRetryableFailed?: boolean },
  ): Promise<DetailResponse[]>;
  hasCoolingRetryable(failedBefore: string): Promise<boolean>;
  markClosed(id: string, closedAt: string, closed?: DetailRequestClosure): Promise<void>;
  markFailed(id: string, errorCode: string, attemptedAt: string): Promise<void>;
  markSynced(id: string, syncedAt: string, outcomes?: DetailAnswerOutcomes | null): Promise<void>;
  markSyncing(id: string, attemptedAt: string): Promise<number>;
  releaseClaim(id: string): Promise<void>;
  resetStaleSyncing(staleBefore: string): Promise<void>;
}

export function createDetailResponseSyncRepository(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): DetailResponseSyncRepository {
  const owner = requireOwner(ownerIdentity);
  const table = fieldReportDetailResponses;
  const ownedBy = (id: string) => and(eq(table.id, id), eq(table.ownerIdentity, owner));

  async function update(
    id: string,
    values: SQLiteUpdateSetSource<typeof table>,
    allowed: readonly SyncStatus[],
  ): Promise<number> {
    try {
      const result = await database
        .update(table)
        .set(values)
        .where(and(ownedBy(id), inArray(table.syncStatus, [...allowed])));
      emitSyncRecordsChanged();
      return result.changes;
    } catch (error: unknown) {
      throw toStorageError(error, 'UPDATE_FAILED', 'Updating answer synchronization state failed.');
    }
  }

  return {
    countUnsynced: async () => {
      const row = await database
        .select({ count: sql<number>`count(*)` })
        .from(table)
        .where(and(eq(table.ownerIdentity, owner), inArray(table.syncStatus, ['pending', 'syncing', 'failed'])))
        .get();
      return Number(row?.count ?? 0);
    },
    findById: async (id) => {
      const row = await database.select().from(table).where(ownedBy(id)).get();
      if (!row) throw new StorageError('QUERY_FAILED', 'The saved answer does not exist.');
      return toResponse(row);
    },
    findLastSuccessfulSyncAt: async () => {
      const row = await database
        .select({ value: sql<string | null>`max(${table.lastSyncedAt})` })
        .from(table)
        .where(eq(table.ownerIdentity, owner))
        .get();
      return row?.value ?? null;
    },
    findSyncCandidates: async (limit, options = {}) => {
      const failedBefore =
        options.failedBefore ?? new Date(Date.now() - DETAIL_RESPONSE_SYNC_RETRY_COOLDOWN_MS).toISOString();
      const eligible = options.includeRetryableFailed
        ? or(
            eq(table.syncStatus, 'pending'),
            and(
              eq(table.syncStatus, 'failed'),
              inArray(table.lastSyncErrorCode, AUTO_RETRYABLE_SYNC_ERROR_CODES),
              or(isNull(table.lastSyncAttemptAt), lt(table.lastSyncAttemptAt, failedBefore)),
            ),
          )
        : eq(table.syncStatus, 'pending');
      const rows = await database
        .select()
        .from(table)
        .where(and(eq(table.ownerIdentity, owner), eligible))
        .orderBy(asc(table.createdAt))
        .limit(Math.min(Math.max(Math.trunc(limit), 1), 100));
      return rows.map(toResponse);
    },
    hasCoolingRetryable: async (failedBefore) => {
      const row = await database
        .select({ id: table.id })
        .from(table)
        .where(
          and(
            eq(table.ownerIdentity, owner),
            or(
              eq(table.syncStatus, 'syncing'),
              and(
                eq(table.syncStatus, 'failed'),
                inArray(table.lastSyncErrorCode, AUTO_RETRYABLE_SYNC_ERROR_CODES),
                gte(table.lastSyncAttemptAt, failedBefore),
              ),
            ),
          ),
        )
        .limit(1)
        .get();
      return row !== undefined;
    },
    markClosed: async (id, closedAt, closed = {}) => {
      // The request is over: the answer leaves the queue as done and keeps its
      // REQUEST_CLOSED code, so the saved draft stays visible as no longer answerable.
      try {
        database.transaction((transaction) => {
          const row = transaction.select().from(table).where(ownedBy(id)).get();
          if (!row) return;
          transaction
            .update(table)
            .set({ syncStatus: 'synced', lastSyncedAt: closedAt, lastSyncErrorCode: REQUEST_CLOSED_CODE, updatedAt: closedAt })
            .where(and(ownedBy(id), inArray(table.syncStatus, [...SYNC_TRANSITIONS.synced])))
            .run();
          retireClosedRequests(transaction, owner, row, closed, closedAt);
        });
      } catch (error: unknown) {
        throw toStorageError(error, 'UPDATE_FAILED', 'Updating answer synchronization state failed.');
      }
      emitSyncRecordsChanged();
    },
    markFailed: async (id, errorCode, attemptedAt) => {
      await update(
        id,
        { syncStatus: 'failed', lastSyncAttemptAt: attemptedAt, lastSyncErrorCode: errorCode, updatedAt: attemptedAt },
        SYNC_TRANSITIONS.failed,
      );
    },
    markSynced: async (id, syncedAt, outcomes) => {
      // The receipt's outcomes reach the local report in the same transaction
      // that marks the answer synced; a replay finds it synced and changes nothing.
      try {
        database.transaction((transaction) => {
          const moved = transaction
            .update(table)
            .set({
              syncStatus: 'synced',
              lastSyncedAt: syncedAt,
              lastSyncErrorCode: null,
              outcomesJson: outcomes ? JSON.stringify(outcomes) : null,
              updatedAt: syncedAt,
            })
            .where(and(ownedBy(id), inArray(table.syncStatus, [...SYNC_TRANSITIONS.synced])))
            .run();
          if (moved.changes === 0 || !outcomes) return;
          const row = transaction.select().from(table).where(ownedBy(id)).get();
          if (row) applyOutcomesToReport(transaction, owner, row.reportRemoteId, outcomes, syncedAt);
        });
      } catch (error: unknown) {
        throw toStorageError(error, 'UPDATE_FAILED', 'Updating answer synchronization state failed.');
      }
      emitSyncRecordsChanged();
    },
    markSyncing: (id, attemptedAt) =>
      update(
        id,
        {
          syncStatus: 'syncing',
          lastSyncAttemptAt: attemptedAt,
          lastSyncErrorCode: null,
          syncAttemptCount: sql`${table.syncAttemptCount} + 1`,
          updatedAt: attemptedAt,
        },
        SYNC_TRANSITIONS.syncing,
      ),
    releaseClaim: async (id) => {
      await update(
        id,
        { syncStatus: 'pending', lastSyncErrorCode: null, updatedAt: new Date().toISOString() },
        ['syncing'],
      );
    },
    resetStaleSyncing: async (staleBefore) => {
      try {
        await database
          .update(table)
          .set({ syncStatus: 'pending', lastSyncErrorCode: 'STALE_SYNC_RECOVERED', updatedAt: new Date().toISOString() })
          .where(
            and(
              eq(table.ownerIdentity, owner),
              eq(table.syncStatus, 'syncing'),
              or(isNull(table.lastSyncAttemptAt), lt(table.lastSyncAttemptAt, staleBefore)),
            ),
          );
        emitSyncRecordsChanged();
      } catch (error: unknown) {
        throw toStorageError(error, 'UPDATE_FAILED', 'Recovering interrupted answer synchronization failed.');
      }
    },
  };
}

type WriteQueryable = Pick<CaneGuardDatabase, 'select' | 'update'>;

/**
 * Accepted values are already on the report from when the answer was saved;
 * an ignored field takes the office's value, which won. "Doesn't know" accepted
 * answers leave the column as it was.
 */
function applyOutcomesToReport(
  transaction: WriteQueryable,
  owner: string,
  reportRemoteId: string,
  outcomes: DetailAnswerOutcomes,
  appliedAt: string,
): void {
  const columns: SQLiteUpdateSetSource<typeof fieldReports> = {};
  for (const [field, outcome] of Object.entries(outcomes)) {
    if (!isDetailRequestField(field) || !outcome) continue;
    if (outcome.status === 'accepted') {
      if (outcome.value !== null) columns[DETAIL_REQUEST_LOCAL_FIELD[field]] = outcome.value;
    } else {
      columns[DETAIL_REQUEST_LOCAL_FIELD[field]] = outcome.value;
    }
  }
  if (Object.keys(columns).length === 0) return;
  transaction
    .update(fieldReports)
    .set({ ...columns, updatedAt: appliedAt })
    .where(and(eq(fieldReports.remoteId, reportRemoteId), eq(fieldReports.submitterIdentity, owner)))
    .run();
}

/**
 * A closed request ends, with the status the server gave (withdrawn when it did
 * not say), and so does every other open request of the case except the one the
 * server named as active. The saved answer is never removed.
 */
function retireClosedRequests(
  transaction: Pick<CaneGuardDatabase, 'update'>,
  owner: string,
  response: FieldReportDetailResponseRow,
  closed: DetailRequestClosure,
  closedAt: string,
): void {
  const requests = fieldReportDetailRequests;
  const scope = and(
    eq(requests.ownerIdentity, owner),
    eq(requests.status, 'open'),
    eq(requests.reportRemoteId, response.reportRemoteId),
  );
  transaction
    .update(requests)
    .set({ status: closed.status && closed.status !== 'open' ? closed.status : 'withdrawn', cachedAt: closedAt })
    .where(and(scope, eq(requests.id, response.requestUuid)))
    .run();
  if (closed.activeRequestUuid !== undefined) {
    transaction
      .update(requests)
      .set({ status: 'withdrawn', cachedAt: closedAt })
      .where(and(scope, ne(requests.id, closed.activeRequestUuid ?? '')))
      .run();
  }
}

/** Counts unsent answers for the sync badge. */
export function countUnsyncedDetailResponses(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<number> {
  return createDetailResponseSyncRepository(database, ownerIdentity).countUnsynced();
}

export function findLastSuccessfulDetailResponseSyncAt(
  database: CaneGuardDatabase,
  ownerIdentity: string,
): Promise<string | null> {
  return createDetailResponseSyncRepository(database, ownerIdentity).findLastSuccessfulSyncAt();
}

/** Puts failed answers whose last error is one of `codes` back in the queue. */
export async function requeueFailedDetailResponses(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  codes: readonly string[],
): Promise<number> {
  try {
    const result = await database
      .update(fieldReportDetailResponses)
      .set({ syncStatus: 'pending', lastSyncErrorCode: null, updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(fieldReportDetailResponses.ownerIdentity, requireOwner(ownerIdentity)),
          eq(fieldReportDetailResponses.syncStatus, 'failed'),
          inArray(fieldReportDetailResponses.lastSyncErrorCode, [...codes]),
        ),
      );
    emitSyncRecordsChanged();
    return result.changes;
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Re-queuing failed answers failed.');
  }
}

export function resetStaleSyncingDetailResponses(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  staleBefore: string,
): Promise<void> {
  return createDetailResponseSyncRepository(database, ownerIdentity).resetStaleSyncing(staleBefore);
}

function toResponse(row: FieldReportDetailResponseRow): DetailResponse {
  let answers: DetailAnswers = {};
  try {
    const parsed: unknown = JSON.parse(row.answersJson);
    if (parsed && typeof parsed === 'object') answers = parsed as DetailAnswers;
  } catch {
    answers = {};
  }
  return {
    answers,
    createdAt: row.createdAt,
    id: row.id,
    lastSyncAttemptAt: row.lastSyncAttemptAt,
    lastSyncErrorCode: row.lastSyncErrorCode,
    lastSyncedAt: row.lastSyncedAt,
    ownerIdentity: row.ownerIdentity,
    reportRemoteId: row.reportRemoteId,
    requestUuid: row.requestUuid,
    syncAttemptCount: row.syncAttemptCount,
    syncStatus: row.syncStatus,
    updatedAt: row.updatedAt,
  };
}

function requireOwner(value: string): string {
  const owner = value.trim();
  if (!owner) throw new StorageError('UPDATE_FAILED', 'The answer owner is invalid.');
  return owner;
}
