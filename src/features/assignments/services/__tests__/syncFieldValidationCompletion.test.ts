import type { FieldValidationCompletionSyncRepository } from '@/features/assignments/data/fieldValidationCompletionRepository';
import type { FieldValidationCompletion } from '@/features/assignments/domain/fieldValidationCompletionTypes';
import { syncFieldValidationCompletion } from '@/features/assignments/services/syncFieldValidationCompletion';
import { ApiHttpError, apiRequest } from '@/features/shared/api/apiClient';
import { SyncError } from '@/features/sync/errors/syncErrors';

jest.mock('@/features/shared/api/apiClient', () => {
  const actual = jest.requireActual('@/features/shared/api/apiClient');
  return { ...actual, apiRequest: jest.fn() };
});

const COMPLETION: FieldValidationCompletion = {
  id: '9cc6a6a0-b20f-4ca8-bb7e-1a34cd191e0f',
  ownerIdentity: 'd4f4c3b8-4f27-49c7-9ec7-3ab7ea6fc91d',
  assignmentId: '3fbd7f77-7d6b-4eb0-a1c7-b673f5a2f39f',
  reportUuid: '7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f',
  fieldObservation: 'Fresh observation',
  fieldFinding: 'Fresh finding',
  actionTaken: 'Fresh action',
  followUpOutcome: 'unable_to_determine',
  visitedAt: '2026-09-02T04:05:06.123Z',
  gpsOutcome: 'unavailable',
  gpsAttemptedAt: '2026-09-02T04:05:01.123Z',
  gpsLatitude: null,
  gpsLongitude: null,
  gpsAccuracy: null,
  freshPhotoUri: null,
  freshPhotoMimeType: null,
  freshPhotoSizeBytes: null,
  syncStatus: 'pending',
  remoteId: null,
  syncAttemptCount: 0,
  lastSyncErrorCode: null,
  lastSyncAttemptAt: null,
  lastSyncedAt: null,
  createdAt: '2026-09-02T04:05:06.123Z',
  updatedAt: '2026-09-02T04:05:06.123Z',
};

function repository(): FieldValidationCompletionSyncRepository {
  return {
    countUnsynced: jest.fn(),
    findById: jest.fn(async () => COMPLETION),
    findLastSuccessfulSyncAt: jest.fn(),
    findSyncCandidates: jest.fn(),
    markFailed: jest.fn(),
    releaseClaim: jest.fn(),
    markSynced: jest.fn(),
    markSyncing: jest.fn(),
    resetStaleSyncing: jest.fn(),
  };
}

describe('field validation completion synchronization', () => {
  it('marks completion synced when the server already recorded it and echoes its client UUID', async () => {
    const repo = repository();
    jest.mocked(apiRequest).mockRejectedValueOnce(
      new ApiHttpError(409, 'Already completed', {
        body: {
          data: {
            completion: {
              uuid: 'server-completion-uuid',
              client_uuid: COMPLETION.id,
            },
          },
        },
      }),
    );

    await expect(syncFieldValidationCompletion({
      allowImmediateRetries: false,
      completionId: COMPLETION.id,
      repository: repo,
      token: 'secure-token',
    })).resolves.toEqual({
      reportId: COMPLETION.id,
      remoteId: 'server-completion-uuid',
      status: 'synced',
    });

    expect(repo.markSynced).toHaveBeenCalledWith(
      COMPLETION.id,
      'server-completion-uuid',
      expect.any(String),
    );
    expect(repo.markFailed).not.toHaveBeenCalled();
  });

  // Proves: a queued round 2+ visit with no outcome is kept as a named failure after one attempt, not retried or dropped.
  it('keeps a visit the office refused for its missing follow-up outcome, with one attempt and its saved evidence', async () => {
    const repo = repository();
    jest.mocked(apiRequest).mockRejectedValueOnce(
      new ApiHttpError(422, 'The follow-up outcome is required for a follow-up round.', {
        body: { errors: { follow_up_outcome: ['The follow-up outcome is required for a follow-up round.'] } },
      }),
    );
    const delay = jest.fn(async () => undefined);

    const result = await syncFieldValidationCompletion({
      completionId: COMPLETION.id,
      delay,
      repository: repo,
      token: 'secure-token',
    });

    expect(result).toMatchObject({ reportId: COMPLETION.id, status: 'failed', error: { code: 'FOLLOW_UP_OUTCOME_REQUIRED' } });
    expect(apiRequest).toHaveBeenCalledTimes(1);
    expect(delay).not.toHaveBeenCalled();
    expect(repo.markFailed).toHaveBeenCalledWith(COMPLETION.id, 'FOLLOW_UP_OUTCOME_REQUIRED', expect.any(String));
    expect(repo.markSynced).not.toHaveBeenCalled();
  });

  it('keeps offline evidence after a network failure and synchronizes the same completion on reconnect', async () => {
    const firstRepository = repository();
    const upload = jest.fn(async () => {
      throw new SyncError('NETWORK_REQUEST_FAILED', 'offline');
    });
    const first = await syncFieldValidationCompletion({
      allowImmediateRetries: false,
      completionId: COMPLETION.id,
      repository: firstRepository,
      token: 'secure-token',
      upload,
    });

    expect(first).toMatchObject({ reportId: COMPLETION.id, status: 'failed' });
    expect(firstRepository.markFailed).toHaveBeenCalledWith(
      COMPLETION.id,
      'NETWORK_REQUEST_FAILED',
      expect.any(String),
    );

    const secondRepository = repository();
    const retry = await syncFieldValidationCompletion({
      allowImmediateRetries: false,
      completionId: COMPLETION.id,
      repository: secondRepository,
      token: 'secure-token',
      upload: jest.fn(async (record) => {
        expect(record.completion.id).toBe(COMPLETION.id);
        return { remoteId: 'server-completion-uuid' };
      }),
    });

    expect(retry).toEqual({
      reportId: COMPLETION.id,
      remoteId: 'server-completion-uuid',
      status: 'synced',
    });
    expect(secondRepository.markSyncing).toHaveBeenCalled();
    expect(secondRepository.markSynced).toHaveBeenCalledWith(
      COMPLETION.id,
      'server-completion-uuid',
      expect.any(String),
    );
  });
});
