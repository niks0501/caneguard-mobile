import {
  DetailRequestClosedError,
  isDetailResponseIdentityConflict,
  uploadDetailResponse,
} from '@/features/reports/api/mobileDetailResponseApi';
import type {
  DetailResponse,
  DetailResponseSyncRepository,
} from '@/features/reports/data/fieldReportDetailResponseRepository';
import { SyncError, toSyncError } from '@/features/sync/errors/syncErrors';

const RETRY_DELAYS_MS = [2_000, 5_000, 15_000] as const;

export type DetailResponseSyncResult =
  | { reportId: string; status: 'already-synced' | 'synced'; remoteId: string | null }
  | { reportId: string; status: 'failed'; error: SyncError }
  | { reportId: string; status: 'skipped' };

export interface SyncDetailResponseOptions {
  allowImmediateRetries?: boolean;
  delay?: (milliseconds: number) => Promise<void>;
  isSendHeld?: () => boolean;
  now?: () => Date;
  onOutcome?: (result: DetailResponseSyncResult) => void;
  repository: DetailResponseSyncRepository;
  responseId: string;
  token: string | null;
  upload?: typeof uploadDetailResponse;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function syncDetailResponse({
  allowImmediateRetries = true,
  delay = wait,
  isSendHeld,
  now = () => new Date(),
  onOutcome,
  repository,
  responseId,
  token,
  upload = uploadDetailResponse,
}: SyncDetailResponseOptions): Promise<DetailResponseSyncResult> {
  const response: DetailResponse = await repository.findById(responseId);
  if (response.syncStatus === 'synced') {
    return { reportId: responseId, remoteId: null, status: 'already-synced' };
  }
  const fail = async (error: SyncError): Promise<DetailResponseSyncResult> => {
    const result: DetailResponseSyncResult = { reportId: responseId, status: 'failed', error };
    onOutcome?.(result);
    await repository.markFailed(responseId, error.code, now().toISOString());
    return result;
  };
  if (!token) {
    return fail(new SyncError('AUTH_REQUIRED', 'Sign in before sending these details.'));
  }
  if ((await repository.markSyncing(responseId, now().toISOString())) === 0) {
    return { reportId: responseId, status: 'skipped' };
  }
  try {
    if (isSendHeld?.()) {
      await repository.releaseClaim(responseId);
      return { reportId: responseId, status: 'skipped' };
    }
    let retryIndex = 0;
    while (true) {
      try {
        const receipt = await upload(
          {
            answers: response.answers,
            clientUuid: response.id,
            reportRemoteId: response.reportRemoteId,
            requestUuid: response.requestUuid,
          },
          token,
        );
        const result: DetailResponseSyncResult = { reportId: responseId, remoteId: null, status: 'synced' };
        onOutcome?.(result);
        await repository.markSynced(responseId, now().toISOString(), receipt.outcomes);
        return result;
      } catch (error: unknown) {
        if (error instanceof DetailRequestClosedError) {
          // Leaves the queue as done; the row keeps REQUEST_CLOSED so the phone can say the office no longer needs it.
          const result: DetailResponseSyncResult = { reportId: responseId, remoteId: null, status: 'synced' };
          onOutcome?.(result);
          await repository.markClosed(responseId, now().toISOString(), {
            activeRequestUuid: error.activeRequest === undefined ? undefined : (error.activeRequest?.uuid ?? null),
            status: error.requestStatus,
          });
          return result;
        }
        const syncError = isDetailResponseIdentityConflict(error)
          ? new SyncError('CLIENT_UUID_CONFLICT', 'These details were already sent from another answer.')
          : toSyncError(error, { endpoint: 'report' });
        if (
          !syncError.retryable ||
          !allowImmediateRetries ||
          syncError.retryAfterMs !== null ||
          retryIndex >= RETRY_DELAYS_MS.length
        ) {
          throw syncError;
        }
        const retryDelay = RETRY_DELAYS_MS[retryIndex];
        retryIndex += 1;
        await delay(retryDelay);
        if (isSendHeld?.()) throw syncError;
      }
    }
  } catch (error: unknown) {
    return fail(toSyncError(error));
  }
}
