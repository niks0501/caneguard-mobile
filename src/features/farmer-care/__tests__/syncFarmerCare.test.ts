import type { DatabaseSync } from 'node:sqlite';
import waiting from './fixtures/farmer-inquiry-followup-waiting.json';
import answered from './fixtures/farmer-inquiry-followup-answered.json';

import type { CaneGuardDatabase } from '@/database/database';
import { farmerFollowupResponses } from '@/database/schema';
import {
  enqueueFarmerInquiry,
  enqueueFarmerInquiryPhoto,
  listFarmerAdvisories,
  listFarmerInquiries,
  listFarmerInquiryPhotos,
  deleteUnsentFarmerInquiryPhoto,
} from '@/features/farmer-care/data/farmerCareRepository';
import {
  resetFarmerCareHolds,
  syncFarmerCare,
  type FarmerCareApi,
} from '@/features/farmer-care/services/syncFarmerCare';
import { ApiHttpError, apiRequest } from '@/features/shared/api/apiClient';
import { fetchFarmerInquiry } from '@/features/farmer-care/api/farmerCareApi';
import { syncFarmerFollowups } from '@/features/farmer-care/services/syncFarmerFollowups';
import { FARMER_A, insertScan, openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';

jest.mock('expo-crypto', () => jest.requireActual('node:crypto'));
jest.mock('@/features/shared/api/apiClient', () => ({ ...jest.requireActual('@/features/shared/api/apiClient'), apiRequest: jest.fn() }));

const SCAN = '11111111-1111-4111-8111-111111111111';
const CHECK_AGAIN = '22222222-2222-4222-8222-222222222222';
const PHOTO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const REQ = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOW = Date.parse('2026-11-28T03:00:00.000Z');

describe('syncFarmerCare', () => {
  let database: CaneGuardDatabase;
  let native: DatabaseSync;
  let clock: number;
  let api: jest.Mocked<FarmerCareApi>;

  beforeEach(() => {
    resetFarmerCareHolds();
    ({ database, native } = openFarmerTestDatabase());
    insertScan(database, { id: SCAN, owner: FARMER_A });
    clock = NOW;
    api = {
      submit: jest.fn(),
      submitPhoto: jest.fn(),
      fetchInquiries: jest.fn().mockResolvedValue([]),
      fetchInquiry: jest.fn().mockRejectedValue(new ApiHttpError(404, "Missing fixture")),
      fetchAdvisories: jest.fn().mockResolvedValue({ items: [], homeBarangay: null }),
    };
    enqueueFarmerInquiry(database, {
      id: REQ,
      ownerIdentity: FARMER_A,
      scanRecordId: SCAN,
      barangay: 'Aga',
      concern: 'spreading',
      aiLabel: 'smut',
      aiConfidencePercent: 91,
      createdAt: '2026-11-28T02:00:00.000Z',
    });
  });
  afterEach(() => native.close());

  const prepareImage = jest.fn(async (input: { submissionImageUri: string | null; sourceUri: string }) => ({
    artifact: { uri: input.submissionImageUri ?? input.sourceUri, mimeType: 'image/jpeg' as const, sizeBytes: 1000 },
    created: false,
    requiresPersistence: false,
  }));
  const run = (extra: Partial<Parameters<typeof syncFarmerCare>[0]> = {}) =>
    syncFarmerCare({
      database, ownerIdentity: FARMER_A, token: 'token', api, imageExists: () => true, nowMs: () => clock,
      prepareImage: prepareImage as never, persistImage: jest.fn() as never, ...extra,
    });
  const row = () => listFarmerInquiries(database, FARMER_A)[0];

  it('catches up an open local request whose reply is outside the newest 50', async () => {
    api.submit.mockResolvedValueOnce({ remoteId: 'older-inquiry', clientUuid: REQ, status: 'new', replies: [] });
    await run();
    api.fetchInquiries.mockResolvedValue(Array.from({ length: 50 }, (_, index) => ({
      remoteId: 'newer-' + index, clientUuid: null, status: 'replied' as const, replies: [],
    })));
    api.fetchInquiry.mockRejectedValueOnce(new ApiHttpError(503, 'Unavailable'));
    await run();
    expect(row()).toMatchObject({ remoteStatus: 'new' });
    api.fetchInquiry.mockResolvedValueOnce({
      remoteId: 'older-inquiry', clientUuid: REQ, status: 'replied', replies: [],
    });
    await run();
    expect(api.fetchInquiry).toHaveBeenLastCalledWith('older-inquiry', 'token');
    expect(row()).toMatchObject({ remoteStatus: 'replied' });
  });

  // The follow-up contract puts a bounded state on list rows, not full rounds.
  it('refreshes a queued response before unrelated list rows and skips rows with no ask', async () => {
    api.submit.mockResolvedValueOnce({ remoteId: 'original', clientUuid: REQ, status: 'new', replies: [] });
    api.fetchInquiries.mockResolvedValue([
      ...Array.from({ length: 6 }, (_, index) => ({ remoteId: `other-${index}`, clientUuid: null, status: 'reviewing', replies: [], followupState: null })),
      { remoteId: 'queued-inquiry', clientUuid: null, status: 'reviewing', replies: [], followupState: 'withdrawn' },
    ]);
    database.insert(farmerFollowupResponses).values({ ownerIdentity: FARMER_A, inquiryId: 'queued-inquiry', roundId: 'round', roundJson: '{}', clientUuid: 'response-key', sendState: 'pending', body: 'A leaf', updatedAt: '2026-11-28' }).run();
    api.fetchInquiry.mockResolvedValue({ remoteId: 'queued-inquiry', clientUuid: null, status: 'reviewing', replies: [], followups: [] });
    const result = await run();
    expect(api.fetchInquiry.mock.calls[0][0]).toBe('queued-inquiry');
    expect(api.fetchInquiry.mock.calls.map(([id]) => id)).toEqual(['queued-inquiry', 'original']);
    expect(result.followupRefreshFailed).toBe(true);
    expect(result.followupReady).toEqual([]);
  });

  it('permits only the payload whose queued round detail was refreshed', async () => {
    api.submit.mockResolvedValueOnce({ remoteId: 'original', clientUuid: REQ, status: 'new', replies: [] });
    api.fetchInquiries.mockResolvedValue([{ remoteId: 'queued-inquiry', clientUuid: null, status: 'reviewing', replies: [], followupState: 'waiting' }]);
    const round = { id: 'round', round: 1, requested: 'both' as const, prompt: 'Show the leaf', state: 'waiting' as const, createdAt: null, answeredAt: null, withdrawnAt: null, answer: null, missingInformation: false, missingPhoto: false, hasPhoto: false };
    database.insert(farmerFollowupResponses).values({ ownerIdentity: FARMER_A, inquiryId: 'queued-inquiry', roundId: 'round', roundJson: JSON.stringify(round), clientUuid: 'response-key', sendState: 'pending', body: 'A leaf', updatedAt: '2026-11-28' }).run();
    api.fetchInquiry.mockResolvedValue({ remoteId: 'queued-inquiry', clientUuid: null, status: 'reviewing', replies: [], followups: [round] });
    const result = await run();
    expect(result.followupRefreshFailed).toBeUndefined();
    expect(result.followupReady).toEqual([JSON.stringify(['queued-inquiry', 'round', 'response-key'])]);
    expect(api.fetchInquiry).toHaveBeenCalledTimes(1);
  });

  // CAW-138: an unavailable inquiry must not block another inquiry's response.
  it('sends only a refreshed payload when another detail is missing or returns 404', async () => {
    const inquiry = waiting.data.uuid;
    const roundId = waiting.data.followups[0].uuid;
    jest.mocked(apiRequest).mockReset().mockResolvedValueOnce(waiting);
    const detail = await fetchFarmerInquiry(inquiry, 'token');
    const round = detail.followups![0];
    const unavailable = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab';
    for (const [id, roundKey, key] of [[unavailable, roundId, 'unavailable-key'], [inquiry, 'missing-round', 'missing-key'], [inquiry, roundId, 'ready-key']]) {
      database.insert(farmerFollowupResponses).values({ ownerIdentity: FARMER_A, inquiryId: id, roundId: roundKey, roundJson: JSON.stringify({ ...round, id: roundKey }), clientUuid: key, sendState: 'pending', body: 'A leaf', photoUri: id === unavailable ? 'file:///private-leaf.jpg' : null, updatedAt: '2026-11-28' }).run();
    }
    api.submit.mockResolvedValueOnce({ remoteId: 'original', clientUuid: REQ, status: 'new', replies: [] });
    api.fetchInquiry.mockImplementation(async (id) => {
      if (id === unavailable) throw new ApiHttpError(404, 'Not found');
      return detail;
    });
    jest.mocked(apiRequest).mockReset().mockResolvedValue(answered);
    const result = await run();
    expect(result.followupRefreshFailed).toBe(true);
    expect(result.followupReady).toEqual([JSON.stringify([inquiry, roundId, 'ready-key'])]);
    await syncFarmerFollowups(database, FARMER_A, 'token', clock, () => true, () => true, undefined, new Set(result.followupReady));
    expect(jest.mocked(apiRequest).mock.calls.map(([path]) => path)).toEqual([`/api/v1/mobile/farmer/inquiries/${inquiry}/followups/${roundId}/answer`]);
    const rows = database.select().from(farmerFollowupResponses).all();
    expect(rows.find((row) => row.clientUuid === 'unavailable-key')).toMatchObject({ sendState: 'pending', body: 'A leaf', photoUri: 'file:///private-leaf.jpg' });
    expect(rows.find((row) => row.clientUuid === 'missing-key')).toMatchObject({ sendState: 'pending', body: 'A leaf' });
    expect(rows.find((row) => row.clientUuid === 'ready-key')).toMatchObject({ sendState: 'sent' });
  });

  // CAW-138: an account denial stops all private follow-up uploads.
  it.each([401, 403])('does not send a refreshed response after a later detail returns %i', async (status) => {
    const round = { id: 'round', round: 1, requested: 'both' as const, prompt: 'Show the leaf', state: 'waiting' as const, createdAt: null, answeredAt: null, withdrawnAt: null, answer: null, missingInformation: false, missingPhoto: false, hasPhoto: false };
    for (const inquiryId of ['ready-inquiry', 'denied-inquiry']) {
      database.insert(farmerFollowupResponses).values({ ownerIdentity: FARMER_A, inquiryId, roundId: round.id, roundJson: JSON.stringify(round), clientUuid: `${inquiryId}-key`, sendState: 'pending', body: 'A leaf', photoUri: 'file:///private-leaf.jpg', updatedAt: '2026-11-28' }).run();
    }
    api.submit.mockResolvedValueOnce({ remoteId: 'original', clientUuid: REQ, status: 'new', replies: [] });
    api.fetchInquiry.mockImplementation(async (id) => {
      if (id === 'denied-inquiry') throw new ApiHttpError(status, 'Access denied');
      return { remoteId: id, clientUuid: null, status: 'reviewing', replies: [], followups: [round] };
    });
    jest.mocked(apiRequest).mockReset();
    const result = await run();
    expect(result.followupRefreshFailed).toBe(true);
    expect(result.followupReady).toEqual([]);
    await syncFarmerFollowups(database, FARMER_A, 'token', clock, () => true, () => true, undefined, new Set(result.followupReady));
    expect(apiRequest).not.toHaveBeenCalled();
    expect(database.select().from(farmerFollowupResponses).all().map((row) => row.sendState)).toEqual(['pending', 'pending']);
  });

  // CAW-138: a queued response must not hide final replies to older requests.
  it('catches up an older final reply when every queued response is unavailable', async () => {
    api.submit.mockResolvedValueOnce({ remoteId: 'older-inquiry', clientUuid: REQ, status: 'new', replies: [] });
    await run();
    api.fetchInquiries.mockResolvedValue(Array.from({ length: 50 }, (_, index) => ({ remoteId: `newer-${index}`, clientUuid: null, status: 'replied' as const, replies: [] })));
    database.insert(farmerFollowupResponses).values({ ownerIdentity: FARMER_A, inquiryId: 'unavailable-inquiry', roundId: 'round', roundJson: '{}', clientUuid: 'unavailable-key', sendState: 'pending', body: 'A leaf', photoUri: 'file:///private-leaf.jpg', updatedAt: '2026-11-28' }).run();
    api.fetchInquiry.mockReset().mockImplementation(async (id) => {
      if (id === 'unavailable-inquiry') throw new ApiHttpError(404, 'Not found');
      return { remoteId: id, clientUuid: REQ, status: 'replied', replies: [] };
    });
    const result = await run();
    expect(api.fetchInquiry.mock.calls.map(([id]) => id)).toEqual(['unavailable-inquiry', 'older-inquiry']);
    expect(row()).toMatchObject({ remoteStatus: 'replied' });
    expect(result.followupReady).toEqual([]);
    expect(database.select().from(farmerFollowupResponses).all()[0]).toMatchObject({ sendState: 'pending', body: 'A leaf', photoUri: 'file:///private-leaf.jpg' });
  });

  it('sends the saved photo and request once, with the plant and the unverified hint', async () => {
    api.submit.mockResolvedValue({ remoteId: 'remote-1', clientUuid: REQ, status: 'new', replies: [] });
    const result = await run();

    expect(result).toMatchObject({ sent: 1, waiting: 0, failed: 0 });
    expect(api.submit).toHaveBeenCalledTimes(1);
    expect(api.submit.mock.calls[0][0]).toMatchObject({
      clientUuid: REQ,
      scanChainId: SCAN,
      barangay: 'Aga',
      concern: 'spreading',
      aiLabel: 'smut',
      image: { uri: `file:///documents/${SCAN}-submit.jpg`, mimeType: 'image/jpeg' },
    });
    expect(row()).toMatchObject({ syncStatus: 'synced', remoteId: 'remote-1', remoteStatus: 'new' });
    // Already sent: a second run does not send it again.
    await run();
    expect(api.submit).toHaveBeenCalledTimes(1);
  });

  it('sends the prepared (resized) photo and persists its metadata before uploading', async () => {
    const persistImage = jest.fn();
    prepareImage.mockResolvedValueOnce({
      artifact: { uri: `file:///documents/${SCAN}-resized.jpg`, mimeType: 'image/jpeg', sizeBytes: 4_000_000 },
      created: true,
      requiresPersistence: true,
    });
    api.submit.mockResolvedValue({ remoteId: 'remote-1', clientUuid: REQ, status: 'new', replies: [] });

    await run({ persistImage: persistImage as never });

    expect(persistImage).toHaveBeenCalledWith(database, SCAN, FARMER_A, `file:///documents/${SCAN}.jpg`, expect.objectContaining({ sizeBytes: 4_000_000 }));
    expect(api.submit.mock.calls[0][0].image).toEqual({ uri: `file:///documents/${SCAN}-resized.jpg`, mimeType: 'image/jpeg' });
  });

  it('fails a request calmly, without calling the office, when its photo cannot be prepared', async () => {
    prepareImage.mockRejectedValueOnce(new Error('decode failed'));
    const result = await run();
    expect(result).toMatchObject({ sent: 0, failed: 1 });
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('reports the open-question limit explicitly instead of as a signal problem', async () => {
    api.submit.mockRejectedValue(new ApiHttpError(429, 'limit', {
      body: { code: 'INQUIRY_LIMIT', open_cap: 3, waiting: 3, retry_after_seconds: 900 },
    }));
    const result = await run();

    expect(result).toMatchObject({ sent: 0, waiting: 1, failed: 0, inquiryLimited: true });
    expect(row()).toMatchObject({ syncStatus: 'pending', lastSyncErrorCode: 'INQUIRY_LIMIT' });
    // Held for the server-provided wait, not retried on the next run.
    await run();
    expect(api.submit).toHaveBeenCalledTimes(1);
  });

  it('treats an old-server INQUIRY_LIMIT without numeric fields as the limit state', async () => {
    api.submit.mockRejectedValue(new ApiHttpError(429, 'limit', { body: { code: 'INQUIRY_LIMIT' } }));
    const result = await run();
    expect(result.inquiryLimited).toBe(true);
    expect(row().lastSyncErrorCode).toBe('INQUIRY_LIMIT');
  });

  it('keeps a 429 without the limit code as a generic rate limit', async () => {
    api.submit.mockRejectedValue(new ApiHttpError(429, 'slow', { body: { message: 'Too many' } }));
    const result = await run();
    expect(result.inquiryLimited).toBe(false);
    expect(row().lastSyncErrorCode).toBe('API_RATE_LIMITED');
  });

  it('keeps the request queued, without an error, when there is no signal', async () => {
    api.submit.mockRejectedValue(new ApiHttpError(503, 'down'));
    const result = await run();

    expect(result).toMatchObject({ sent: 0, waiting: 1, failed: 0 });
    expect(row()).toMatchObject({ syncStatus: 'pending', remoteId: null });
    // Not retried straight away, and retried after the cooldown.
    await run();
    expect(api.submit).toHaveBeenCalledTimes(1);
    clock += 61_000;
    api.submit.mockResolvedValue({ remoteId: 'remote-1', clientUuid: REQ, status: 'new', replies: [] });
    await run();
    expect(row().syncStatus).toBe('synced');
  });

  it('treats a paused or not-yet-ready office as "later", never as a failure', async () => {
    for (const status of [404, 403, 429]) {
      resetFarmerCareHolds();
      api.submit.mockRejectedValue(new ApiHttpError(status, 'later'));
      clock += 61_000;
      await run();
      expect(row().syncStatus).toBe('pending');
    }
  });

  it('holds uploads for Retry-After while continuing inquiry reads (CAW-132)', async () => {
    api.submit.mockRejectedValue(new ApiHttpError(429, 'slow down', { retryAfterMs: 600_000 }));
    await run();
    clock += 61_000;
    const held = await run();
    expect(held.held).toBe(true);
    expect(api.submit).toHaveBeenCalledTimes(1);
    expect(api.fetchInquiries).toHaveBeenCalledTimes(2);
  });

  it('joins the request the office already holds for that plant', async () => {
    api.submit.mockRejectedValue(new ApiHttpError(409, 'open', { body: { code: 'INQUIRY_ALREADY_OPEN', inquiry_uuid: 'remote-9' } }));
    const result = await run();
    expect(result.sent).toBe(1);
    expect(row()).toMatchObject({ syncStatus: 'synced', remoteId: 'remote-9' });
  });

  it('marks a request the office will never accept as failed', async () => {
    api.submit.mockRejectedValue(new ApiHttpError(422, 'bad photo', { body: { errors: { photos: ['Only JPEG'] } } }));
    expect((await run()).failed).toBe(1);
    expect(row()).toMatchObject({ syncStatus: 'failed', lastSyncErrorCode: 'API_VALIDATION_FAILED' });

  });

  it('fails a request whose saved photo is gone without calling the office', async () => {
    const result = await run({ imageExists: () => false });
    expect(result.failed).toBe(1);
    expect(api.submit).not.toHaveBeenCalled();
    expect(row()).toMatchObject({ syncStatus: 'failed', lastSyncErrorCode: 'IMAGE_MISSING' });
  });

  it('shows the office reply and counts it as newly answered once', async () => {
    api.submit.mockResolvedValue({ remoteId: 'remote-1', clientUuid: REQ, status: 'new', replies: [] });
    await run();
    api.fetchInquiries.mockResolvedValue([
      {
        remoteId: 'remote-1',
        clientUuid: REQ,
        status: 'replied',
        replies: [{ id: 'r1', kind: 'advice', body: 'Putulin ang usbong', advisoryTitle: 'Smut care', createdAt: null }],
      },
    ]);
    const result = await run();

    expect(result.newlyAnswered).toBe(1);
    expect(row()).toMatchObject({ remoteStatus: 'replied' });
    expect(row().replies[0]).toMatchObject({ advisoryTitle: 'Smut care', body: 'Putulin ang usbong' });
    expect((await run()).newlyAnswered).toBe(0);
  });

  it('keeps the last known state when the office cannot be reached for an update', async () => {
    api.submit.mockResolvedValue({ remoteId: 'remote-1', clientUuid: REQ, status: 'reviewing', replies: [] });
    await run();
    api.fetchInquiries.mockRejectedValue(new Error('offline'));
    await expect(run()).resolves.toBeDefined();
    expect(row().remoteStatus).toBe('reviewing');
  });

  it('downloads guidance when asked, reports advisoriesRefreshed accurately, and keeps the old copy when offline', async () => {
    const item = { remoteId: 'adv-1', headlineTl: 'Paalala', headlineEn: 'Reminder', bodyTl: 'Tl', bodyEn: 'En', publishedAt: '2026-11-28T00:00:00.000Z', expiresAt: '2099-01-01T00:00:00.000Z' };
    api.submit.mockResolvedValue({ remoteId: 'remote-1', clientUuid: REQ, status: 'new', replies: [] });
    api.fetchAdvisories.mockResolvedValue({ items: [item], homeBarangay: 'Aga' });
    const first = await run({ refreshAdvisories: true });
    expect(first.homeBarangay).toBe('Aga');
    expect(first.advisoriesRefreshed).toBe(true);
    expect(listFarmerAdvisories(database, FARMER_A)).toHaveLength(1);

    api.fetchAdvisories.mockRejectedValue(new Error('offline'));
    const failed = await run({ refreshAdvisories: true });
    expect(failed.advisoriesRefreshed).toBe(false);
    expect(listFarmerAdvisories(database, FARMER_A)).toHaveLength(1);

    api.fetchAdvisories.mockResolvedValue({ items: [], homeBarangay: null });
    const cleared = await run({ refreshAdvisories: true });
    expect(cleared.advisoriesRefreshed).toBe(true);
    expect(listFarmerAdvisories(database, FARMER_A)).toHaveLength(0);
  });

  it('still downloads guidance when inquiry submission fails with 503 or 429 Retry-After, but stops on 401 auth expiry', async () => {
    const item = { remoteId: 'adv-1', headlineTl: 'Paalala', headlineEn: 'Reminder', bodyTl: 'Tl', bodyEn: 'En', publishedAt: '2026-11-28T00:00:00.000Z', expiresAt: '2099-01-01T00:00:00.000Z' };
    api.submit.mockRejectedValueOnce(new ApiHttpError(503, 'inquiries paused', { body: { code: 'FEATURE_PAUSED' } }));
    api.fetchAdvisories.mockResolvedValue({ items: [item], homeBarangay: 'Aga' });

    const pausedResult = await run({ refreshAdvisories: true });
    expect(pausedResult.waiting).toBe(1);
    expect(pausedResult.advisoriesRefreshed).toBe(true);
    expect(api.fetchAdvisories).toHaveBeenCalledTimes(1);
    expect(listFarmerAdvisories(database, FARMER_A)).toHaveLength(1);

    // An inquiry 429 Retry-After holds inquiries without blocking guidance downloads.
    clock += 61_000;
    api.submit.mockRejectedValueOnce(new ApiHttpError(429, 'inquiry limit', { retryAfterMs: 600_000 }));
    const limitedFirst = await run({ refreshAdvisories: true });
    expect(limitedFirst.advisoriesRefreshed).toBe(true);
    expect(api.fetchAdvisories).toHaveBeenCalledTimes(2);

    clock += 61_000;
    const limitedSecond = await run({ refreshAdvisories: true });
    expect(limitedSecond.held).toBe(true);
    expect(limitedSecond.advisoriesRefreshed).toBe(true);
    expect(api.submit).toHaveBeenCalledTimes(2);
    expect(api.fetchAdvisories).toHaveBeenCalledTimes(3);

    // A 401 session expiry stops both channels cleanly.
    resetFarmerCareHolds();
    clock += 61_000;
    api.submit.mockRejectedValueOnce(new ApiHttpError(401, 'unauthorized'));
    const authResult = await run({ refreshAdvisories: true });
    expect(authResult.advisoriesRefreshed).toBe(false);
    expect(api.fetchAdvisories).toHaveBeenCalledTimes(3);
  });
});

describe('syncFarmerCare follow-up photos', () => {
  let database: CaneGuardDatabase;
  let native: DatabaseSync;
  let clock: number;
  let api: jest.Mocked<FarmerCareApi>;
  const remote = (status: 'new' | 'reviewing' | 'replied' = 'new') => ({
    remoteId: 'remote-1', clientUuid: REQ, status, replies: [],
  });

  beforeEach(() => {
    resetFarmerCareHolds();
    ({ database, native } = openFarmerTestDatabase());
    insertScan(database, { id: SCAN, owner: FARMER_A });
    insertScan(database, { id: CHECK_AGAIN, owner: FARMER_A, followsUpScanId: SCAN, createdAt: '2026-11-27T01:00:00.000Z' });
    clock = NOW;
    api = {
      submit: jest.fn().mockResolvedValue(remote()),
      submitPhoto: jest.fn().mockResolvedValue(remote()),
      fetchInquiries: jest.fn().mockResolvedValue([]),
      fetchInquiry: jest.fn().mockRejectedValue(new ApiHttpError(404, 'Missing fixture')),
      fetchAdvisories: jest.fn().mockResolvedValue({ items: [], homeBarangay: null }),
    };
    enqueueFarmerInquiry(database, {
      id: REQ, ownerIdentity: FARMER_A, scanRecordId: SCAN, barangay: 'Aga',
      createdAt: '2026-11-28T02:00:00.000Z',
    });
  });
  afterEach(() => native.close());

  const prepare = jest.fn(async (input: { submissionImageUri: string | null; sourceUri: string }) => ({
    artifact: { uri: input.submissionImageUri ?? input.sourceUri, mimeType: 'image/jpeg' as const, sizeBytes: 1000 },
    created: false,
    requiresPersistence: false,
  }));
  const run = (extra: Partial<Parameters<typeof syncFarmerCare>[0]> = {}) =>
    syncFarmerCare({
      database, ownerIdentity: FARMER_A, token: 'token', api, imageExists: () => true, nowMs: () => clock,
      prepareImage: prepare as never, persistImage: jest.fn() as never, ...extra,
    });
  const photo = () => listFarmerInquiryPhotos(database, FARMER_A)[0];
  const row = () => listFarmerInquiries(database, FARMER_A)[0];
  const queue = () =>
    enqueueFarmerInquiryPhoto(database, {
      id: PHOTO, ownerIdentity: FARMER_A, inquiryId: REQ, scanRecordId: CHECK_AGAIN,
      createdAt: '2026-11-28T02:30:00.000Z',
    });

  it('sends a queued Check Again photo to the office request after the request itself is sent', async () => {
    queue();
    const result = await run();

    expect(result).toMatchObject({ sent: 1, photosSent: 1, photosRefused: 0 });
    expect(api.submitPhoto).toHaveBeenCalledWith(
      'remote-1',
      { uri: `file:///documents/${CHECK_AGAIN}-submit.jpg`, mimeType: 'image/jpeg' },
      PHOTO,
      'token',
    );
    expect(photo()).toMatchObject({ syncStatus: 'synced', lastSyncErrorCode: null });
    // Sent once only.
    await run();
    expect(api.submitPhoto).toHaveBeenCalledTimes(1);
  });

  it('keeps the photo queued, with no error shown, while the request has not reached the office', async () => {
    api.submit.mockRejectedValue(new ApiHttpError(503, 'down'));
    queue();
    const result = await run();

    expect(api.submitPhoto).not.toHaveBeenCalled();
    expect(result.photosSent).toBe(0);
    expect(photo()).toMatchObject({ syncStatus: 'pending', lastSyncErrorCode: null });
  });

  it('keeps the photo queued and retries it after a lost signal', async () => {
    queue();
    api.submitPhoto.mockRejectedValueOnce(new ApiHttpError(503, 'down'));
    const first = await run();
    expect(first.waiting).toBe(1);
    expect(photo()).toMatchObject({ syncStatus: 'pending' });

    clock += 61_000;
    resetFarmerCareHolds();
    await run();
    expect(photo()).toMatchObject({ syncStatus: 'synced' });
  });

  it.each(['PHOTO_LIMIT', 'INQUIRY_CLOSED'] as const)('ends the photo calmly on %s and never retries it', async (code) => {
    queue();
    api.submitPhoto.mockRejectedValue(new ApiHttpError(409, code, { body: { code } }));
    const result = await run();

    expect(result).toMatchObject({ photosSent: 0, photosRefused: 1 });
    expect(photo()).toMatchObject({ syncStatus: 'failed', lastSyncErrorCode: code });
    clock += 61_000;
    await run();
    expect(api.submitPhoto).toHaveBeenCalledTimes(1);
  });

  it('holds follow-up photos for the Retry-After of a throttle, without losing them', async () => {
    queue();
    api.submitPhoto.mockRejectedValue(new ApiHttpError(429, 'slow down', { retryAfterMs: 600_000 }));
    await run();
    expect(photo()).toMatchObject({ syncStatus: 'pending', lastSyncErrorCode: 'API_RATE_LIMITED' });

    clock += 61_000;
    const held = await run();
    expect(held.held).toBe(true);
    expect(api.submitPhoto).toHaveBeenCalledTimes(1);

    clock += 900_000;
    api.submitPhoto.mockResolvedValue(remote());
    await run();
    expect(photo()).toMatchObject({ syncStatus: 'synced' });
  });

  it('ends a photo as "request gone" when the office no longer has the request, and stops retrying', async () => {
    queue();
    api.submitPhoto.mockRejectedValue(new ApiHttpError(404, 'Not found'));
    const result = await run();

    expect(result).toMatchObject({ photosSent: 0, photosRefused: 1 });
    expect(photo()).toMatchObject({ syncStatus: 'failed', lastSyncErrorCode: 'INQUIRY_GONE' });

    clock += 900_000;
    await run();
    expect(api.submitPhoto).toHaveBeenCalledTimes(1);
  });

  it('fails a photo whose saved file is gone without calling the office', async () => {
    queue();
    // The request goes out; only the follow-up photo's own file is missing.
    const result = await run({ imageExists: (uri: string) => !uri.includes(CHECK_AGAIN) });
    expect(result.failed).toBe(1);
    expect(api.submitPhoto).not.toHaveBeenCalled();
    expect(photo()).toMatchObject({ syncStatus: 'failed', lastSyncErrorCode: 'IMAGE_MISSING' });
  });

  it('sends the same client_uuid on every attempt, so a resend can never add a duplicate', async () => {
    queue();
    api.submitPhoto.mockRejectedValueOnce(new ApiHttpError(503, 'down'));
    await run();
    expect(photo()).toMatchObject({ id: PHOTO, syncStatus: 'pending' });

    clock += 900_000;
    await run();
    expect(api.submitPhoto).toHaveBeenCalledTimes(2);
    expect(api.submitPhoto.mock.calls.map((call) => call[2])).toEqual([PHOTO, PHOTO]);
  });

  it('marks a photo sent when the office replays an earlier success (200 with the normal body)', async () => {
    queue();
    // Same shape as a 201: the request even already shows replied and two photos.
    api.submitPhoto.mockResolvedValue({ ...remote('replied'), photoCount: 2 });
    const result = await run();
    expect(result).toMatchObject({ photosSent: 1, photosRefused: 0 });
    expect(photo()).toMatchObject({ syncStatus: 'synced', lastSyncErrorCode: null });
    expect(row().photoRefusalCode).toBeNull();
  });

  describe('remembering a final refusal', () => {
    it.each([
      ['PHOTO_LIMIT', new ApiHttpError(409, 'PHOTO_LIMIT', { body: { code: 'PHOTO_LIMIT' } })],
      ['INQUIRY_CLOSED', new ApiHttpError(409, 'INQUIRY_CLOSED', { body: { code: 'INQUIRY_CLOSED' } })],
      ['INQUIRY_GONE', new ApiHttpError(404, 'Not found')],
    ])('records %s on the request, and it stays after the photo is removed', async (code, error) => {
      queue();
      api.submitPhoto.mockRejectedValue(error);
      await run();
      expect(row().photoRefusalCode).toBe(code);
      deleteUnsentFarmerInquiryPhoto(database, FARMER_A, PHOTO);
      expect(listFarmerInquiryPhotos(database, FARMER_A)).toEqual([]);
      expect(row().photoRefusalCode).toBe(code);
    });

    it('lifts a photo-limit refusal once a later sync shows fewer than two photos, and not before', async () => {
      queue();
      api.submitPhoto.mockRejectedValue(new ApiHttpError(409, 'PHOTO_LIMIT', { body: { code: 'PHOTO_LIMIT' } }));
      api.fetchInquiries.mockResolvedValue([{ ...remote('new'), photoCount: 2 }]);
      await run();
      expect(row().photoRefusalCode).toBe('PHOTO_LIMIT');

      clock += 900_000;
      await run();
      expect(row().photoRefusalCode).toBe('PHOTO_LIMIT');

      api.fetchInquiries.mockResolvedValue([{ ...remote('reviewing'), photoCount: 1 }]);
      clock += 900_000;
      await run();
      expect(row().photoRefusalCode).toBeNull();
    });

    it('keeps INQUIRY_CLOSED even when a later sync lists no photos', async () => {
      queue();
      api.submitPhoto.mockRejectedValue(new ApiHttpError(409, 'INQUIRY_CLOSED', { body: { code: 'INQUIRY_CLOSED' } }));
      api.fetchInquiries.mockResolvedValue([{ ...remote('reviewing'), photoCount: 0 }]);
      await run();
      clock += 900_000;
      await run();
      expect(row().photoRefusalCode).toBe('INQUIRY_CLOSED');
    });
  });
});
