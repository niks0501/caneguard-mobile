import type { CaneGuardDatabase } from '@/database/database';
import {
  createDetailResponseSyncRepository,
  DETAIL_RESPONSE_SYNC_RETRY_COOLDOWN_MS,
} from '@/features/reports/data/fieldReportDetailResponseRepository';
import {
  syncDetailResponse,
  type DetailResponseSyncResult,
} from '@/features/reports/services/syncDetailResponse';
import { staleSyncingCutoff } from '@/features/sync/domain/outboxState';
import { isAutoRetryableSyncErrorCode } from '@/features/sync/errors/syncErrors';
import type {
  SyncBatchResult,
  SyncHaltReason,
  SyncTriggerSource,
} from '@/features/sync/services/syncPendingFieldReports';

export interface DetailResponseSyncBatchResult extends Omit<SyncBatchResult, 'results'> {
  results: DetailResponseSyncResult[];
}

interface ActiveRun {
  promise: Promise<DetailResponseSyncBatchResult>;
  token: string | null;
}

interface DatabaseRunState {
  runs: Map<string, ActiveRun>;
  tail: Promise<void>;
}

const activeRuns = new WeakMap<CaneGuardDatabase, DatabaseRunState>();

interface BatchOptions {
  database: CaneGuardDatabase;
  isSendHeld?: () => boolean;
  limit?: number;
  onOutcome?: (result: DetailResponseSyncResult) => void;
  ownerIdentity: string;
  source: SyncTriggerSource;
  token: string | null;
}

/** Sends the saved answers to office detail requests; one run per owner at a time. */
export function syncPendingDetailResponses(options: BatchOptions): Promise<DetailResponseSyncBatchResult> {
  const ownerIdentity = options.ownerIdentity.trim();
  let state = activeRuns.get(options.database);
  if (!state) {
    state = { runs: new Map(), tail: Promise.resolve() };
    activeRuns.set(options.database, state);
  }
  const active = state.runs.get(ownerIdentity);
  if (active?.token === options.token) return active.promise;

  const execution = state.tail.catch(() => undefined).then(() => executeBatch({ ...options, ownerIdentity }));
  const promise = execution.finally(() => {
    if (state?.runs.get(ownerIdentity)?.promise === promise) state.runs.delete(ownerIdentity);
  });
  state.runs.set(ownerIdentity, { promise, token: options.token });
  state.tail = promise.then(() => undefined, () => undefined);
  return promise;
}

async function executeBatch(options: BatchOptions): Promise<DetailResponseSyncBatchResult> {
  const repository = createDetailResponseSyncRepository(options.database, options.ownerIdentity);
  const batchSize = Math.min(Math.max(Math.trunc(options.limit ?? 10), 1), 50);
  const results: DetailResponseSyncResult[] = [];
  await repository.resetStaleSyncing(staleSyncingCutoff());
  let authRequired = false;
  let haltReason: SyncHaltReason = null;

  while (results.length < 50) {
    const failedBefore = new Date(Date.now() - DETAIL_RESPONSE_SYNC_RETRY_COOLDOWN_MS).toISOString();
    const candidates = await repository.findSyncCandidates(Math.min(batchSize, 50 - results.length), {
      failedBefore,
      includeRetryableFailed: true,
    });
    if (candidates.length === 0) {
      haltReason = (await repository.hasCoolingRetryable(failedBefore)) ? 'transient-blocker' : 'empty';
      break;
    }
    for (const candidate of candidates) {
      if (options.isSendHeld?.()) {
        haltReason = 'transient-blocker';
        break;
      }
      const result = await syncDetailResponse({
        allowImmediateRetries: options.source === 'manual',
        isSendHeld: options.isSendHeld,
        onOutcome: options.onOutcome,
        repository,
        responseId: candidate.id,
        token: options.token,
      });
      results.push(result);
      if (result.status !== 'failed') continue;
      if (result.error.code === 'AUTH_REQUIRED') {
        authRequired = true;
        haltReason = 'auth-required';
        break;
      }
      if (isAutoRetryableSyncErrorCode(result.error.code)) {
        haltReason = 'transient-blocker';
        break;
      }
    }
    if (haltReason) break;
  }

  if (!haltReason && results.length >= 50) haltReason = 'run-limit';
  return {
    attempted: results.length,
    authRequired,
    failed: results.filter((result) => result.status === 'failed').length,
    haltReason,
    results,
    source: options.source,
    synced: results.filter((result) => result.status === 'synced').length,
  };
}
