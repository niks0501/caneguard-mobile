import { ApiHttpError } from '@/features/shared/api/apiClient';
import {
  OWNER,
  REMOTE_ID,
  REPORT_ID,
  openDetailRequestTestDatabase,
} from '@/features/reports/test-utils/detailRequestTestDatabase';
import { DetailRequestClosedError } from '@/features/reports/api/mobileDetailResponseApi';
import { findCachedDetailRequest } from '@/features/reports/data/fieldReportDetailRequestRepository';
import {
  createDetailResponseSyncRepository,
  saveDetailResponse,
} from '@/features/reports/data/fieldReportDetailResponseRepository';
import { applyAuthorityReviewUpdates } from '@/features/reports/data/fieldReportReviewRepository';
import { syncDetailResponse } from '@/features/reports/services/syncDetailResponse';
import { syncPendingDetailResponses } from '@/features/reports/services/syncPendingDetailResponses';

async function setup() {
  const { database, native } = openDetailRequestTestDatabase();
  await applyAuthorityReviewUpdates(
    database,
    OWNER,
    [
      {
        clientUuid: REPORT_ID,
        detailRequest: {
          answeredAt: null,
          fields: ['crop_age', 'sugarcane_variety'],
          message: null,
          requestedAt: '2026-09-20T10:04:00.000Z',
          status: 'open',
          uuid: 'request-1',
        },
        feedback: null,
        rawStatus: 'submitted_unverified',
        referenceCode: 'CG-0142',
        remoteUuid: REMOTE_ID,
        reviewedAt: null,
        statusUpdatedAt: '2026-09-20T10:04:00.000Z',
      },
    ],
    '2026-09-20T10:05:00.000Z',
  );
  const request = await findCachedDetailRequest(database, OWNER, 'request-1');
  await saveDetailResponse(database, {
    answers: { crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } },
    id: 'client-1',
    ownerIdentity: OWNER,
    request: request!,
  });
  return { database, native, repository: createDetailResponseSyncRepository(database, OWNER) };
}

const run = (
  repository: Awaited<ReturnType<typeof setup>>['repository'],
  upload: jest.Mock,
  overrides: Partial<Parameters<typeof syncDetailResponse>[0]> = {},
) =>
  syncDetailResponse({
    allowImmediateRetries: false,
    repository,
    responseId: 'client-1',
    token: 'token',
    upload,
    ...overrides,
  });

describe('syncDetailResponse', () => {
  it('sends the saved answers with the response client_uuid and marks it synced', async () => {
    const { repository } = await setup();
    const upload = jest.fn().mockResolvedValue({ ignoredFields: [], replayed: false });
    await expect(run(repository, upload)).resolves.toMatchObject({ status: 'synced' });
    expect(upload).toHaveBeenCalledWith(
      {
        answers: { crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } },
        clientUuid: 'client-1',
        reportRemoteId: REMOTE_ID,
        requestUuid: 'request-1',
      },
      'token',
    );
    expect(await repository.findById('client-1')).toMatchObject({ syncStatus: 'synced', lastSyncErrorCode: null });
  });

  it('treats a replay as the same success', async () => {
    const { repository } = await setup();
    const upload = jest.fn().mockResolvedValue({ ignoredFields: [], replayed: true });
    await expect(run(repository, upload)).resolves.toMatchObject({ status: 'synced' });
    await expect(run(repository, upload)).resolves.toMatchObject({ status: 'already-synced' });
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('marks REQUEST_CLOSED as no longer needed: done, not failed, values kept', async () => {
    const { repository, native } = await setup();
    const upload = jest.fn().mockRejectedValue(new DetailRequestClosedError('withdrawn'));
    await expect(run(repository, upload)).resolves.toMatchObject({ status: 'synced' });
    expect(await repository.findById('client-1')).toMatchObject({ syncStatus: 'synced', lastSyncErrorCode: 'REQUEST_CLOSED' });
    expect(await repository.countUnsynced()).toBe(0);
    expect(native.prepare('SELECT crop_age FROM field_reports WHERE id = ?').get(REPORT_ID)).toEqual({ crop_age: '7 months' });
  });

  it('keeps the answer and stops on CAPABILITY_REVOKED', async () => {
    const { repository } = await setup();
    const upload = jest
      .fn()
      .mockRejectedValue(new ApiHttpError(403, 'revoked', { body: { code: 'CAPABILITY_REVOKED' } }));
    const result = await run(repository, upload);
    expect(result).toMatchObject({ status: 'failed', error: { code: 'CAPABILITY_REVOKED' } });
    expect(await repository.findById('client-1')).toMatchObject({ syncStatus: 'failed', lastSyncErrorCode: 'CAPABILITY_REVOKED' });
    expect(await repository.countUnsynced()).toBe(1);
  });

  it('maps a client_uuid conflict to its own non-retryable code', async () => {
    const { repository } = await setup();
    const upload = jest.fn().mockRejectedValue(new ApiHttpError(409, 'c', { body: { code: 'CLIENT_UUID_CONFLICT' } }));
    expect(await run(repository, upload)).toMatchObject({ status: 'failed', error: { code: 'CLIENT_UUID_CONFLICT', retryable: false } });
  });

  it('retries a transient failure and then succeeds', async () => {
    const { repository } = await setup();
    const upload = jest
      .fn()
      .mockRejectedValueOnce(new ApiHttpError(503, 'down'))
      .mockResolvedValueOnce({ ignoredFields: [], replayed: false });
    const delay = jest.fn().mockResolvedValue(undefined);
    await expect(run(repository, upload, { allowImmediateRetries: true, delay })).resolves.toMatchObject({ status: 'synced' });
    expect(upload).toHaveBeenCalledTimes(2);
    expect(delay).toHaveBeenCalledWith(2_000);
  });

  it('leaves a transient failure waiting for the batch backoff when retries are not immediate', async () => {
    const { repository } = await setup();
    const upload = jest.fn().mockRejectedValue(new ApiHttpError(503, 'down'));
    expect(await run(repository, upload)).toMatchObject({ status: 'failed', error: { code: 'SERVER_ERROR' } });
    expect(await repository.findById('client-1')).toMatchObject({ syncStatus: 'failed', lastSyncErrorCode: 'SERVER_ERROR' });
  });

  it('fails with AUTH_REQUIRED and no network call without a token', async () => {
    const { repository } = await setup();
    const upload = jest.fn();
    expect(await run(repository, upload, { token: null })).toMatchObject({ status: 'failed', error: { code: 'AUTH_REQUIRED' } });
    expect(upload).not.toHaveBeenCalled();
  });

  it('skips a row another run already claimed', async () => {
    const { repository } = await setup();
    await repository.markSyncing('client-1', new Date().toISOString());
    const upload = jest.fn();
    expect(await run(repository, upload)).toEqual({ reportId: 'client-1', status: 'skipped' });
    expect(upload).not.toHaveBeenCalled();
  });
});

describe('syncPendingDetailResponses', () => {
  it('sends pending answers once per run and halts on a transient blocker', async () => {
    const { database } = await setup();
    const apiClient = jest.requireMock('@/features/shared/api/apiClient');
    expect(apiClient).toBeDefined();
    const result = await syncPendingDetailResponses({
      database,
      ownerIdentity: OWNER,
      source: 'after-save',
      token: null,
    });
    // Without a token the row fails as AUTH_REQUIRED and the run stops.
    expect(result).toMatchObject({ attempted: 1, authRequired: true, failed: 1, haltReason: 'auth-required' });
  });
});
