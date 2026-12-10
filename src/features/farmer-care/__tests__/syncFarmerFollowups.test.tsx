import type { DatabaseSync } from 'node:sqlite';
import waiting from './fixtures/farmer-inquiry-followup-waiting.json';
import answered from './fixtures/farmer-inquiry-followup-answered.json';
import type { CaneGuardDatabase } from '@/database/database';
import { fetchFarmerInquiry } from '@/features/farmer-care/api/farmerCareApi';
import { cacheFarmerFollowups, listFarmerFollowups, queueFarmerFollowupResponse, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { syncFarmerFollowups } from '@/features/farmer-care/services/syncFarmerFollowups';
import { ApiHttpError, apiRequest } from '@/features/shared/api/apiClient';
import { FARMER_A, openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';

jest.mock('expo-crypto', () => jest.requireActual('node:crypto'));
jest.mock('@/features/shared/api/apiClient', () => ({ ...jest.requireActual('@/features/shared/api/apiClient'), apiRequest: jest.fn() }));

// CAW-138: only acknowledgement is sent; a conflict must stop automatic retries.
describe('farmer follow-up send', () => {
  let database: CaneGuardDatabase;
  let native: DatabaseSync;
  const inquiryId = waiting.data.uuid;
  const roundId = waiting.data.followups[0].uuid;
  beforeEach(async () => {
    ({ database, native } = openFarmerTestDatabase());
    jest.mocked(apiRequest).mockReset().mockResolvedValueOnce(waiting);
    const remote = await fetchFarmerInquiry(inquiryId, 'token');
    cacheFarmerFollowups(database, FARMER_A, inquiryId, remote.followups ?? []);
    saveFarmerFollowupDraft(database, FARMER_A, inquiryId, roundId, { body: '', photoUri: 'file:///leaf.jpg' });
    queueFarmerFollowupResponse(database, FARMER_A, inquiryId, roundId);
  });
  afterEach(() => native.close());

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
