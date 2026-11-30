import { DetailRequestClosedError } from '@/features/reports/api/mobileDetailResponseApi';
import {
  OWNER,
  REMOTE_ID,
  REPORT_ID,
  openDetailRequestTestDatabase,
} from '@/features/reports/test-utils/detailRequestTestDatabase';
import {
  findCachedDetailRequest,
  listCachedDetailRequests,
} from '@/features/reports/data/fieldReportDetailRequestRepository';
import {
  createDetailResponseSyncRepository,
  findDetailResponseForRequest,
  saveDetailResponse,
} from '@/features/reports/data/fieldReportDetailResponseRepository';
import { applyAuthorityReviewUpdates } from '@/features/reports/data/fieldReportReviewRepository';
import type { DetailAnswerOutcomes, MobileDetailRequest } from '@/features/reports/domain/detailRequestTypes';
import type { AuthorityReviewStatusUpdate } from '@/features/reports/domain/reportReviewTypes';
import { syncDetailResponse } from '@/features/reports/services/syncDetailResponse';

const AT = '2026-09-20T10:05:00.000Z';

const request = (uuid: string, status: MobileDetailRequest['status'] = 'open'): MobileDetailRequest => ({
  answeredAt: null,
  fields: ['crop_age'],
  message: null,
  requestedAt: uuid === 'A' ? '2026-09-20T10:00:00.000Z' : '2026-09-20T11:00:00.000Z',
  status,
  uuid,
});

const feed = (extra: Partial<AuthorityReviewStatusUpdate>): AuthorityReviewStatusUpdate => ({
  clientUuid: REPORT_ID,
  feedback: null,
  rawStatus: 'submitted_unverified',
  referenceCode: 'CG-0142',
  remoteUuid: REMOTE_ID,
  reviewedAt: null,
  statusUpdatedAt: '2026-09-20T10:04:00.000Z',
  ...extra,
});

async function open(uuid: string, database: ReturnType<typeof openDetailRequestTestDatabase>['database']) {
  await applyAuthorityReviewUpdates(database, OWNER, [feed({ detailRequest: request(uuid) })], AT);
  return (await findCachedDetailRequest(database, OWNER, uuid))!;
}

const statusOf = async (
  database: ReturnType<typeof openDetailRequestTestDatabase>['database'],
  uuid: string,
) => (await findCachedDetailRequest(database, OWNER, uuid))?.status;

describe('reconciling cached requests from active_request', () => {
  it('retires A when the phone missed A -> B -> B closed, and keeps a draft on A', async () => {
    const { database } = openDetailRequestTestDatabase();
    const a = await open('A', database);
    await saveDetailResponse(database, {
      answers: { crop_age: { value: '7 months' } },
      id: 'draft-a',
      ownerIdentity: OWNER,
      request: a,
    });
    // The phone only sees the final state: B closed with the case, nothing active.
    await applyAuthorityReviewUpdates(
      database,
      OWNER,
      [
        feed({
          activeRequest: null,
          detailRequest: request('B', 'closed_with_case'),
          detailRequests: [
            { revision: 2, status: 'closed_with_case', uuid: 'B' },
            { revision: 1, status: 'withdrawn', uuid: 'A' },
          ],
        }),
      ],
      AT,
    );
    expect(await statusOf(database, 'A')).toBe('withdrawn');
    expect(await statusOf(database, 'B')).toBe('closed_with_case');
    expect(await listCachedDetailRequests(database, OWNER, { openOnly: true })).toEqual([]);
    expect(await findDetailResponseForRequest(database, OWNER, 'A')).toMatchObject({
      id: 'draft-a',
      syncStatus: 'pending',
    });
  });

  it('uses the listed terminal status and retires a request missing from the list', async () => {
    const { database } = openDetailRequestTestDatabase();
    await open('A', database);
    await applyAuthorityReviewUpdates(
      database,
      OWNER,
      [feed({ activeRequest: { revision: 2, uuid: 'B' }, detailRequest: request('B'), detailRequests: [{ revision: 2, status: 'open', uuid: 'B' }] })],
      AT,
    );
    expect(await statusOf(database, 'A')).toBe('withdrawn');
    expect(await statusOf(database, 'B')).toBe('open');
    await applyAuthorityReviewUpdates(
      database,
      OWNER,
      [feed({ activeRequest: { revision: 2, uuid: 'B' }, detailRequest: request('B'), detailRequests: [{ revision: 2, status: 'open', uuid: 'B' }, { revision: 1, status: 'answered', uuid: 'A' }] })],
      AT,
    );
    expect(await statusOf(database, 'B')).toBe('open');
  });

  it('keeps today\'s behaviour on a server without the new fields', async () => {
    const { database } = openDetailRequestTestDatabase();
    await open('A', database);
    // No active_request / detail_requests and no detail_request: nothing is retired.
    await applyAuthorityReviewUpdates(database, OWNER, [feed({ detailRequest: null })], AT);
    expect(await statusOf(database, 'A')).toBe('open');
    // An open B still supersedes A the legacy way.
    await open('B', database);
    expect(await statusOf(database, 'A')).toBe('withdrawn');
  });
});

describe('answer receipts', () => {
  async function answered() {
    const { database, native } = openDetailRequestTestDatabase();
    const a = await open('A', database);
    await saveDetailResponse(database, {
      answers: { crop_age: { value: '7 months' } },
      id: 'client-1',
      ownerIdentity: OWNER,
      request: a,
    });
    return { database, native, repository: createDetailResponseSyncRepository(database, OWNER) };
  }
  const cropAge = (native: ReturnType<typeof openDetailRequestTestDatabase>['native']) =>
    (native.prepare('SELECT crop_age FROM field_reports WHERE id = ?').get(REPORT_ID) as { crop_age: string | null }).crop_age;
  const send = (repository: Awaited<ReturnType<typeof answered>>['repository'], upload: jest.Mock) =>
    syncDetailResponse({ allowImmediateRetries: false, repository, responseId: 'client-1', token: 't', upload });
  const ignored: DetailAnswerOutcomes = { crop_age: { reason: 'office_corrected', status: 'ignored', value: '9 months' } };

  it('writes the office value for an ignored crop_age and syncs only after applying it', async () => {
    const { database, native, repository } = await answered();
    expect(cropAge(native)).toBe('7 months');
    const upload = jest.fn().mockImplementation(async () => {
      expect(cropAge(native)).toBe('7 months'); // not yet applied nor synced
      expect(await findDetailResponseForRequest(database, OWNER, 'A')).toMatchObject({ syncStatus: 'syncing' });
      return { ignoredFields: ['crop_age'], outcomes: ignored, replayed: false };
    });
    await send(repository, upload);
    expect(cropAge(native)).toBe('9 months');
    expect(await findDetailResponseForRequest(database, OWNER, 'A')).toMatchObject({ syncStatus: 'synced' });
    const stored = native.prepare('SELECT outcomes_json FROM field_report_detail_responses').get() as { outcomes_json: string };
    expect(JSON.parse(stored.outcomes_json)).toEqual(ignored);
  });

  it('applies nothing and stays unsynced if the report write fails', async () => {
    const { database, native, repository } = await answered();
    native.exec('CREATE TRIGGER fail_report BEFORE UPDATE ON field_reports BEGIN SELECT RAISE(ABORT, \'boom\'); END');
    await send(repository, jest.fn().mockResolvedValue({ ignoredFields: [], outcomes: ignored, replayed: false }));
    expect(await findDetailResponseForRequest(database, OWNER, 'A')).toMatchObject({ syncStatus: 'failed' });
    expect(cropAge(native)).toBe('7 months');
  });

  it('is idempotent when the receipt is replayed', async () => {
    const { database, native, repository } = await answered();
    const upload = jest.fn().mockResolvedValue({ ignoredFields: ['crop_age'], outcomes: ignored, replayed: false });
    await send(repository, upload);
    native.prepare('UPDATE field_reports SET crop_age = ? WHERE id = ?').run('edited later', REPORT_ID);
    await repository.markSynced('client-1', AT, ignored);
    expect(cropAge(native)).toBe('edited later');
    expect(await findDetailResponseForRequest(database, OWNER, 'A')).toMatchObject({ syncStatus: 'synced' });
  });

  it('keeps today\'s behaviour when the server sends no outcomes', async () => {
    const { database, native, repository } = await answered();
    await send(repository, jest.fn().mockResolvedValue({ ignoredFields: ['crop_age'], outcomes: null, replayed: false }));
    expect(cropAge(native)).toBe('7 months');
    expect(await findDetailResponseForRequest(database, OWNER, 'A')).toMatchObject({ syncStatus: 'synced' });
  });

  it('closes on a late 409, follows active_request and keeps the draft without retrying', async () => {
    const { database, repository } = await answered();
    await open('B', database); // B supersedes A the legacy way; reopen A to model a stale cache
    const upload = jest
      .fn()
      .mockRejectedValue(new DetailRequestClosedError('withdrawn', { revision: 2, uuid: 'B' }));
    await send(repository, upload);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(await statusOf(database, 'A')).toBe('withdrawn');
    expect(await statusOf(database, 'B')).toBe('open');
    expect(await findDetailResponseForRequest(database, OWNER, 'A')).toMatchObject({
      lastSyncErrorCode: 'REQUEST_CLOSED',
      requestUuid: 'A',
    });
  });
});
