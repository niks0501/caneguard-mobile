import {
  OWNER,
  REMOTE_ID,
  REPORT_ID,
  openDetailRequestTestDatabase,
} from '@/features/reports/test-utils/detailRequestTestDatabase';
import { purgeExpiredLocalData, clearLocalDataForOwner } from '@/database/localDataLifecycle';
import {
  findCachedDetailRequest,
  findOpenDetailRequestForCase,
  listCachedDetailRequests,
} from '@/features/reports/data/fieldReportDetailRequestRepository';
import {
  createDetailResponseSyncRepository,
  findDetailResponseForRequest,
  saveDetailResponse,
} from '@/features/reports/data/fieldReportDetailResponseRepository';
import { applyAuthorityReviewUpdates } from '@/features/reports/data/fieldReportReviewRepository';
import { selectUnansweredDetailRequests } from '@/features/reports/domain/detailRequestAttention';
import type { MobileDetailRequest } from '@/features/reports/domain/detailRequestTypes';
import type { AuthorityReviewStatusUpdate } from '@/features/reports/domain/reportReviewTypes';

const REQUEST_UUID = 'request-1';
const FETCHED_AT = '2026-09-20T10:05:00.000Z';

function openRequest(overrides: Partial<MobileDetailRequest> = {}): MobileDetailRequest {
  return {
    answeredAt: null,
    fields: ['crop_age', 'sugarcane_variety'],
    message: 'Age decides if this is early smut.',
    requestedAt: '2026-09-20T10:04:00.000Z',
    status: 'open',
    uuid: REQUEST_UUID,
    ...overrides,
  };
}

function update(detailRequest: MobileDetailRequest | null): AuthorityReviewStatusUpdate {
  return {
    clientUuid: REPORT_ID,
    detailRequest,
    feedback: null,
    rawStatus: 'submitted_unverified',
    referenceCode: 'CG-0142',
    remoteUuid: REMOTE_ID,
    reviewedAt: null,
    statusUpdatedAt: '2026-09-20T10:04:00.000Z',
  };
}

async function cacheRequest(database: ReturnType<typeof openDetailRequestTestDatabase>['database'], request = openRequest()) {
  await applyAuthorityReviewUpdates(database, OWNER, [update(request)], FETCHED_AT);
  const cached = await findCachedDetailRequest(database, OWNER, request.uuid);
  if (!cached) throw new Error('request was not cached');
  return cached;
}

describe('detail request cache', () => {
  it('upserts the request from the status feed with the report place', async () => {
    const { database } = openDetailRequestTestDatabase();
    await cacheRequest(database);
    expect(await listCachedDetailRequests(database, OWNER)).toEqual([
      {
        answeredAt: null,
        barangay: 'Lumbangan',
        fields: ['crop_age', 'sugarcane_variety'],
        message: 'Age decides if this is early smut.',
        referenceCode: 'CG-0142',
        reportClientId: REPORT_ID,
        reportRemoteId: REMOTE_ID,
        requestedAt: '2026-09-20T10:04:00.000Z',
        status: 'open',
        uuid: REQUEST_UUID,
      },
    ]);
    expect(await listCachedDetailRequests(database, 'someone-else')).toEqual([]);
  });

  it('moves a request to its end state and never reopens it', async () => {
    const { database } = openDetailRequestTestDatabase();
    await cacheRequest(database);
    await cacheRequest(database, openRequest({ status: 'withdrawn' }));
    expect((await findCachedDetailRequest(database, OWNER, REQUEST_UUID))?.status).toBe('withdrawn');
    await cacheRequest(database, openRequest());
    expect((await findCachedDetailRequest(database, OWNER, REQUEST_UUID))?.status).toBe('withdrawn');
    expect(await findOpenDetailRequestForCase(database, OWNER, { caseUuid: REMOTE_ID })).toBeNull();
  });

  it('finds the open request by case uuid or reference code', async () => {
    const { database } = openDetailRequestTestDatabase();
    await cacheRequest(database);
    expect((await findOpenDetailRequestForCase(database, OWNER, { caseUuid: REMOTE_ID }))?.uuid).toBe(REQUEST_UUID);
    expect((await findOpenDetailRequestForCase(database, OWNER, { referenceCode: 'CG-0142' }))?.uuid).toBe(REQUEST_UUID);
    expect(await findOpenDetailRequestForCase(database, OWNER, { caseUuid: 'other' })).toBeNull();
  });
});

describe('saving an answer', () => {
  it('writes the values to the local report in the same transaction as the outbox row', async () => {
    const { database, native } = openDetailRequestTestDatabase();
    const request = await cacheRequest(database);
    const row = await saveDetailResponse(database, {
      answers: { crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } },
      id: 'client-1',
      ownerIdentity: OWNER,
      request,
    });
    expect(row).toMatchObject({ id: 'client-1', requestUuid: REQUEST_UUID, syncStatus: 'pending', reportRemoteId: REMOTE_ID });
    expect(row.answers).toEqual({ crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } });
    expect(
      native.prepare('SELECT crop_age, sugarcane_variety, cane_class FROM field_reports WHERE id = ?').get(REPORT_ID),
    ).toEqual({ crop_age: '7 months', sugarcane_variety: null, cane_class: null });
  });

  it('writes nothing when the outbox insert fails', async () => {
    const { database, native } = openDetailRequestTestDatabase();
    const request = await cacheRequest(database);
    native.exec('DROP TABLE field_report_detail_responses');
    await expect(
      saveDetailResponse(database, {
        answers: { crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } },
        id: 'client-1',
        ownerIdentity: OWNER,
        request,
      }),
    ).rejects.toBeDefined();
    expect(native.prepare('SELECT crop_age FROM field_reports WHERE id = ?').get(REPORT_ID)).toEqual({ crop_age: null });
  });

  it('is idempotent per request and refuses incomplete, extra or closed answers', async () => {
    const { database } = openDetailRequestTestDatabase();
    const request = await cacheRequest(database);
    const answers = { crop_age: { value: ' 7 months ' }, sugarcane_variety: { unknown: true as const } };
    const first = await saveDetailResponse(database, { answers, id: 'client-1', ownerIdentity: OWNER, request });
    const second = await saveDetailResponse(database, { answers, id: 'client-2', ownerIdentity: OWNER, request });
    expect(second.id).toBe(first.id);
    expect(first.answers.crop_age).toEqual({ value: '7 months' });

    const fresh = openDetailRequestTestDatabase();
    const other = await cacheRequest(fresh.database);
    const save = (answersToSave: object, req = other) =>
      saveDetailResponse(fresh.database, { answers: answersToSave as never, id: 'c', ownerIdentity: OWNER, request: req });
    await expect(save({ crop_age: { value: '7 months' } })).rejects.toBeDefined();
    await expect(save({ crop_age: { value: '   ' }, sugarcane_variety: { unknown: true } })).rejects.toBeDefined();
    await expect(save({ crop_age: { value: 'x'.repeat(101) }, sugarcane_variety: { unknown: true } })).rejects.toBeDefined();
    await expect(
      save({ crop_age: { value: '1' }, sugarcane_variety: { unknown: true }, cane_class: { value: 'A' } }),
    ).rejects.toBeDefined();
    await expect(
      save({ crop_age: { value: '1' }, sugarcane_variety: { unknown: true } }, { ...other, status: 'withdrawn' }),
    ).rejects.toBeDefined();
  });
});

describe('answer outbox state', () => {
  it('follows the same guarded transitions as the completion outbox', async () => {
    const { database } = openDetailRequestTestDatabase();
    const request = await cacheRequest(database);
    await saveDetailResponse(database, {
      answers: { crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } },
      id: 'client-1',
      ownerIdentity: OWNER,
      request,
    });
    const repo = createDetailResponseSyncRepository(database, OWNER);
    expect(await repo.countUnsynced()).toBe(1);
    expect((await repo.findSyncCandidates(10)).map((row) => row.id)).toEqual(['client-1']);

    expect(await repo.markSyncing('client-1', '2026-09-20T11:00:00.000Z')).toBe(1);
    expect(await repo.markSyncing('client-1', '2026-09-20T11:00:01.000Z')).toBe(0);
    await repo.markFailed('client-1', 'SERVER_ERROR', '2026-09-20T11:00:02.000Z');
    const failed = await repo.findById('client-1');
    expect(failed).toMatchObject({ syncStatus: 'failed', lastSyncErrorCode: 'SERVER_ERROR', syncAttemptCount: 1 });

    // A retryable failure only returns after the cool-down.
    expect(await repo.findSyncCandidates(10, { failedBefore: '2026-09-20T10:00:00.000Z', includeRetryableFailed: true })).toEqual([]);
    expect(await repo.hasCoolingRetryable('2026-09-20T10:00:00.000Z')).toBe(true);
    expect((await repo.findSyncCandidates(10, { failedBefore: '2026-09-20T12:00:00.000Z', includeRetryableFailed: true })).length).toBe(1);

    await repo.markSyncing('client-1', '2026-09-20T11:05:00.000Z');
    await repo.resetStaleSyncing('2026-09-20T12:00:00.000Z');
    expect((await repo.findById('client-1')).syncStatus).toBe('pending');

    await repo.markSyncing('client-1', '2026-09-20T12:05:00.000Z');
    await repo.markSynced('client-1', '2026-09-20T12:06:00.000Z');
    expect(await repo.countUnsynced()).toBe(0);
    expect((await findDetailResponseForRequest(database, OWNER, REQUEST_UUID))?.syncStatus).toBe('synced');
  });
});

describe('retention', () => {
  const NOW = new Date('2026-12-30T00:00:00.000Z');

  async function seed() {
    const { database, native } = openDetailRequestTestDatabase();
    await cacheRequest(database, openRequest({ uuid: 'open-old', requestedAt: '2026-06-01T00:00:00.000Z' }));
    for (const [uuid, status] of [['answered-old', 'answered'], ['closed-old', 'closed_with_case'], ['answered-new', 'answered']] as const) {
      native
        .prepare(
          `INSERT INTO field_report_detail_requests (id, owner_identity, report_client_id, report_remote_id, fields_json, status, requested_at, answered_at, cached_at)
           VALUES (?, ?, ?, ?, '["crop_age"]', ?, ?, NULL, ?)`,
        )
        .run(uuid, OWNER, REPORT_ID, REMOTE_ID, status, uuid === 'answered-new' ? '2026-12-20T00:00:00.000Z' : '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z');
    }
    return { database, native };
  }

  it('never purges an open request but ages out ended ones', async () => {
    const { database } = await seed();
    await purgeExpiredLocalData(database, OWNER, NOW);
    const left = (await listCachedDetailRequests(database, OWNER)).map((request) => request.uuid).sort();
    expect(left).toEqual(['answered-new', 'open-old']);
  });

  it('removes requests and answers with the rest of the owner data', async () => {
    const { database, native } = await seed();
    await clearLocalDataForOwner(database, OWNER);
    expect(native.prepare('SELECT count(*) AS n FROM field_report_detail_requests').get()).toEqual({ n: 0 });
  });
});

describe('a request superseded while the phone was offline', () => {
  const NEW_UUID = 'request-2';
  const newer = () =>
    openRequest({ requestedAt: '2026-09-20T11:00:00.000Z', uuid: NEW_UUID, fields: ['cane_class'] });

  it('offers only the new request after the feed carries it', async () => {
    const { database } = openDetailRequestTestDatabase();
    await cacheRequest(database);
    await applyAuthorityReviewUpdates(database, OWNER, [update(newer())], FETCHED_AT);

    const open = await listCachedDetailRequests(database, OWNER, { openOnly: true });
    expect(open.map((request) => request.uuid)).toEqual([NEW_UUID]);
    expect((await findCachedDetailRequest(database, OWNER, REQUEST_UUID))?.status).toBe('withdrawn');
    const forCase = await findOpenDetailRequestForCase(database, OWNER, { reportClientId: REPORT_ID });
    expect(forCase?.uuid).toBe(NEW_UUID);
    expect(selectUnansweredDetailRequests(await listCachedDetailRequests(database, OWNER), []).map((r) => r.uuid)).toEqual([
      NEW_UUID,
    ]);
  });

  it('keeps a draft saved for the superseded request', async () => {
    const { database } = openDetailRequestTestDatabase();
    const request = await cacheRequest(database);
    await saveDetailResponse(database, {
      answers: { crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } },
      id: 'client-1',
      ownerIdentity: OWNER,
      request,
    });
    await applyAuthorityReviewUpdates(database, OWNER, [update(newer())], FETCHED_AT);
    expect(await findDetailResponseForRequest(database, OWNER, REQUEST_UUID)).toMatchObject({ id: 'client-1' });
    expect((await findCachedDetailRequest(database, OWNER, NEW_UUID))?.status).toBe('open');
  });

  it('does not retire open requests on other reports', async () => {
    const { database } = openDetailRequestTestDatabase();
    await cacheRequest(database);
    await applyAuthorityReviewUpdates(
      database,
      OWNER,
      [{ ...update(newer()), clientUuid: 'other-report', remoteUuid: 'other-remote' }],
      FETCHED_AT,
    );
    expect((await findCachedDetailRequest(database, OWNER, REQUEST_UUID))?.status).toBe('open');
  });

  it('hides an older open request in the attention list even if its row is stale', () => {
    const base = {
      answeredAt: null,
      barangay: null,
      fields: ['crop_age' as const],
      message: null,
      referenceCode: null,
      reportClientId: REPORT_ID,
      reportRemoteId: REMOTE_ID,
      status: 'open' as const,
    };
    const list = selectUnansweredDetailRequests(
      [
        { ...base, requestedAt: '2026-09-20T10:04:00.000Z', uuid: REQUEST_UUID },
        { ...base, requestedAt: '2026-09-20T11:00:00.000Z', uuid: NEW_UUID },
      ],
      [],
    );
    expect(list.map((request) => request.uuid)).toEqual([NEW_UUID]);
  });

  it('retires the request and keeps the draft when the answer gets REQUEST_CLOSED', async () => {
    const { database } = openDetailRequestTestDatabase();
    const request = await cacheRequest(database);
    await saveDetailResponse(database, {
      answers: { crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } },
      id: 'client-1',
      ownerIdentity: OWNER,
      request,
    });
    const repo = createDetailResponseSyncRepository(database, OWNER);
    await repo.markSyncing('client-1', FETCHED_AT);
    await repo.markClosed('client-1', FETCHED_AT);
    expect((await findCachedDetailRequest(database, OWNER, REQUEST_UUID))?.status).toBe('withdrawn');
    expect(await findDetailResponseForRequest(database, OWNER, REQUEST_UUID)).toMatchObject({
      lastSyncErrorCode: 'REQUEST_CLOSED',
    });
  });
});
