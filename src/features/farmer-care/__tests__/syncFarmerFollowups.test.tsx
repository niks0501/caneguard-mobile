import type { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import waiting from './fixtures/farmer-inquiry-followup-waiting.json';
import answered from './fixtures/farmer-inquiry-followup-answered.json';
import type { CaneGuardDatabase } from '@/database/database';
import { farmerInquiries } from '@/database/schema';
import { fetchFarmerInquiry } from '@/features/farmer-care/api/farmerCareApi';
import { cacheFarmerFollowups, claimFarmerFollowupResponses, listFarmerFollowups, queueFarmerFollowupResponse, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { syncFarmerFollowups } from '@/features/farmer-care/services/syncFarmerFollowups';
import { resetFarmerCareHolds } from '@/features/farmer-care/services/syncFarmerCare';
import { ApiHttpError, apiRequest } from '@/features/shared/api/apiClient';
import { FARMER_A, openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';

jest.mock('expo-crypto', () => jest.requireActual('node:crypto'));
jest.mock('@/features/shared/api/apiClient', () => ({ ...jest.requireActual('@/features/shared/api/apiClient'), apiRequest: jest.fn() }));

// CAW-138: only acknowledgement is sent; a conflict must stop automatic retries.
describe('farmer follow-up send', () => {
  let database: CaneGuardDatabase;
  let native: DatabaseSync;
  let tempFolder: string | null = null;
  const inquiryId = waiting.data.uuid;
  const roundId = waiting.data.followups[0].uuid;
  beforeEach(async () => {
    resetFarmerCareHolds();
    ({ database, native } = openFarmerTestDatabase());
    jest.mocked(apiRequest).mockReset().mockResolvedValueOnce(waiting);
    const remote = await fetchFarmerInquiry(inquiryId, 'token');
    cacheFarmerFollowups(database, FARMER_A, inquiryId, remote.followups ?? []);
    saveFarmerFollowupDraft(database, FARMER_A, inquiryId, roundId, { body: '', photoUri: 'file:///leaf.jpg' });
    queueFarmerFollowupResponse(database, FARMER_A, inquiryId, roundId);
  });
  afterEach(() => { native.close(); if (tempFolder) rmSync(tempFolder, { recursive: true }); tempFolder = null; });

  it('retains its key after a lost acknowledgement and marks sent only after a Laravel response', async () => {
    jest.mocked(apiRequest).mockRejectedValueOnce(new Error('offline'));
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:00Z'), () => true);
    const pending = listFarmerFollowups(database, FARMER_A, inquiryId)[0];
    expect(pending.sendState).toBe('pending');
    jest.mocked(apiRequest).mockResolvedValueOnce(answered);
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:01:00Z'), () => true);
    const sent = listFarmerFollowups(database, FARMER_A, inquiryId)[0];
    expect(sent.sendState).toBe('sent');
    expect(sent.clientUuid).toBe(pending.clientUuid);
    const calls = jest.mocked(apiRequest).mock.calls.slice(1);
    expect(calls.map(([path]) => path)).toEqual([
      `/api/v1/mobile/farmer/inquiries/${inquiryId}/followups/${roundId}/answer`,
      `/api/v1/mobile/farmer/inquiries/${inquiryId}/followups/${roundId}/answer`,
    ]);
    const forms = calls.map(([, options]) => options?.body as FormData);
    expect(forms.map((form) => form.get('client_uuid'))).toEqual([pending.clientUuid, pending.clientUuid]);
    expect(forms.map((form) => form.getAll('photo').length)).toEqual([1, 1]);
    expect(forms[0].get('photo')).toEqual(forms[1].get('photo'));
    expect(forms.map((form) => form.get('body'))).toEqual([null, null]);
  });

  it('recovers an interrupted claim immediately with the same idempotency key', async () => {
    const original = listFarmerFollowups(database, FARMER_A, inquiryId)[0];
    claimFarmerFollowupResponses(database, FARMER_A, '2026-12-10T01:00:00Z', '');
    jest.mocked(apiRequest).mockResolvedValueOnce(answered);
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:01Z'), () => true);
    const sent = listFarmerFollowups(database, FARMER_A, inquiryId)[0];
    expect(sent.sendState).toBe('sent');
    const request = jest.mocked(apiRequest).mock.calls.at(-1)?.[1]?.body as FormData;
    expect(request.get('client_uuid')).toBe(original.clientUuid);
  });

  it('reopens SQLite and sends the interrupted response with its original payload and key', async () => {
    const round = JSON.parse(listFarmerFollowups(database, FARMER_A, inquiryId)[0].roundJson);
    native.close();
    tempFolder = mkdtempSync(join(tmpdir(), 'farmer-followup-'));
    const path = join(tempFolder, 'profile.sqlite');
    ({ database, native } = openFarmerTestDatabase(path));
    cacheFarmerFollowups(database, FARMER_A, inquiryId, [round]);
    saveFarmerFollowupDraft(database, FARMER_A, inquiryId, roundId, { body: 'The leaf is dry', photoUri: 'file:///leaf.jpg' });
    queueFarmerFollowupResponse(database, FARMER_A, inquiryId, roundId);
    const original = listFarmerFollowups(database, FARMER_A, inquiryId)[0];
    claimFarmerFollowupResponses(database, FARMER_A, '2026-12-10T01:00:00Z', '');
    native.close();
    ({ database, native } = openFarmerTestDatabase(path, false));
    jest.mocked(apiRequest).mockResolvedValueOnce(answered);
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:01Z'), () => true);
    const form = jest.mocked(apiRequest).mock.calls.at(-1)?.[1]?.body as FormData;
    expect(form.get('client_uuid')).toBe(original.clientUuid);
    expect(form.get('body')).toBe('The leaf is dry');
    expect(form.getAll('photo')).toHaveLength(1);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].sendState).toBe('sent');
  });

  it('does not reclaim an in-flight photo when another refresh starts later', async () => {
    let acknowledge!: (value: typeof answered) => void;
    jest.mocked(apiRequest).mockImplementationOnce(() => new Promise((resolve) => { acknowledge = resolve; }));
    const start = Date.parse('2026-12-10T01:00:00Z');
    const first = syncFarmerFollowups(database, FARMER_A, 'token', start, () => true);
    await syncFarmerFollowups(database, FARMER_A, 'token', start + 6 * 60 * 1000, () => true);
    expect(jest.mocked(apiRequest)).toHaveBeenCalledTimes(2);
    acknowledge(answered);
    await first;
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].sendState).toBe('sent');
  });

  it('keeps a rejected photo editable without automatically retrying it', async () => {
    jest.mocked(apiRequest).mockRejectedValueOnce(new ApiHttpError(422, 'invalid photo'));
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:00Z'), () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0]).toMatchObject({ sendState: 'draft', errorCode: '422', photoUri: 'file:///leaf.jpg' });
    const calls = jest.mocked(apiRequest).mock.calls.length;
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:01:00Z'), () => true);
    expect(jest.mocked(apiRequest)).toHaveBeenCalledTimes(calls);
  });

  it('requests a new sync after a concurrent worker finishes', async () => {
    let acknowledge!: (value: typeof answered) => void;
    jest.mocked(apiRequest).mockImplementationOnce(() => new Promise((resolve) => { acknowledge = resolve; }));
    const start = Date.parse('2026-12-10T01:00:00Z');
    const first = syncFarmerFollowups(database, FARMER_A, 'token', start, () => true);
    const wake = jest.fn();
    await syncFarmerFollowups(database, FARMER_A, 'token', start, () => true, () => true, wake);
    expect(wake).not.toHaveBeenCalled();
    acknowledge(answered);
    await first;
    expect(wake).toHaveBeenCalledTimes(1);
  });

  it('does not send a response queued after the detail snapshot', async () => {
    const calls = jest.mocked(apiRequest).mock.calls.length;
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:00Z'), () => true, () => true, undefined, new Set());
    expect(jest.mocked(apiRequest)).toHaveBeenCalledTimes(calls);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].sendState).toBe('pending');
  });

  it('does not start a photo upload after the originating session ends', async () => {
    const calls = jest.mocked(apiRequest).mock.calls.length;
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:00Z'), () => true, () => false);
    expect(jest.mocked(apiRequest)).toHaveBeenCalledTimes(calls);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].sendState).toBe('pending');
  });

  it('does not apply an acknowledgement after its session ends', async () => {
    let resolve!: (value: typeof answered) => void;
    let activeSession = true;
    jest.mocked(apiRequest).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const pending = syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:00Z'), () => true, () => activeSession);
    activeSession = false;
    resolve(answered);
    await pending;
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].sendState).toBe('sending');
  });

  it('does not send an unattempted response after the parent inquiry closes', async () => {
    database.insert(farmerInquiries).values({ id: inquiryId, ownerIdentity: FARMER_A, scanRecordId: '', scanChainId: '', barangay: '', remoteId: inquiryId, remoteStatus: 'replied', syncStatus: 'synced', createdAt: '2026-12-01', updatedAt: '2026-12-01' }).run();
    const calls = jest.mocked(apiRequest).mock.calls.length;
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:00Z'), () => true);
    expect(jest.mocked(apiRequest)).toHaveBeenCalledTimes(calls);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].sendState).toBe('failed');
  });

  it('replays the same key after an uncertain attempt even when the inquiry later closes', async () => {
    jest.mocked(apiRequest).mockRejectedValueOnce(new Error('connection lost'));
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:00Z'), () => true);
    const key = listFarmerFollowups(database, FARMER_A, inquiryId)[0].clientUuid;
    database.insert(farmerInquiries).values({ id: inquiryId, ownerIdentity: FARMER_A, scanRecordId: '', scanChainId: '', barangay: '', remoteId: inquiryId, remoteStatus: 'replied', syncStatus: 'synced', createdAt: '2026-12-01', updatedAt: '2026-12-01' }).run();
    jest.mocked(apiRequest).mockResolvedValueOnce(answered);
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:01:00Z'), () => true);
    const form = jest.mocked(apiRequest).mock.calls.at(-1)?.[1]?.body as FormData;
    expect(form.get('client_uuid')).toBe(key);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].sendState).toBe('sent');
  });

  it('does not replay a previously attempted answer after the round is withdrawn', async () => {
    jest.mocked(apiRequest).mockRejectedValueOnce(new Error('connection lost'));
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:00Z'), () => true);
    const row = listFarmerFollowups(database, FARMER_A, inquiryId)[0];
    cacheFarmerFollowups(database, FARMER_A, inquiryId, [{ ...JSON.parse(row.roundJson), state: 'withdrawn' }]);
    const calls = jest.mocked(apiRequest).mock.calls.length;
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:01:00Z'), () => true);
    expect(jest.mocked(apiRequest)).toHaveBeenCalledTimes(calls);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].sendState).toBe('failed');
  });

  it('does not upload a locally known withdrawn round', async () => {
    const row = listFarmerFollowups(database, FARMER_A, inquiryId)[0];
    const round = JSON.parse(row.roundJson);
    cacheFarmerFollowups(database, FARMER_A, inquiryId, [{ ...round, state: 'withdrawn' }]);
    const calls = jest.mocked(apiRequest).mock.calls.length;
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:00Z'), () => true);
    expect(jest.mocked(apiRequest)).toHaveBeenCalledTimes(calls);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0]).toMatchObject({ sendState: 'failed', errorCode: 'WITHDRAWN' });
  });

  it('honors an inquiry Retry-After hold before trying the response again', async () => {
    jest.mocked(apiRequest).mockRejectedValueOnce(new ApiHttpError(429, 'rate limited', { retryAfterMs: 60000 }));
    const start = Date.parse('2026-12-10T01:00:00Z');
    await syncFarmerFollowups(database, FARMER_A, 'token', start, () => true);
    const calls = jest.mocked(apiRequest).mock.calls.length;
    await syncFarmerFollowups(database, FARMER_A, 'token', start + 30000, () => true);
    expect(jest.mocked(apiRequest)).toHaveBeenCalledTimes(calls);
    jest.mocked(apiRequest).mockResolvedValueOnce(answered);
    await syncFarmerFollowups(database, FARMER_A, 'token', start + 61000, () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].sendState).toBe('sent');
  });

  it('stops retrying a withdrawn or closed round', async () => {
    jest.mocked(apiRequest).mockRejectedValueOnce(new ApiHttpError(409, 'closed'));
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:00Z'), () => true);
    expect(listFarmerFollowups(database, FARMER_A, inquiryId)[0].sendState).toBe('failed');
    const calls = jest.mocked(apiRequest).mock.calls.length;
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:01:00Z'), () => true);
    expect(jest.mocked(apiRequest)).toHaveBeenCalledTimes(calls);
  });
});
