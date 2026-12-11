import type { DatabaseSync } from 'node:sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import type { FarmerInquiryFollowup } from '@/features/farmer-care/domain/farmerCareTypes';
import { cacheFarmerFollowups, claimFarmerFollowupResponses, listFarmerFollowups, queueFarmerFollowupResponse, saveFarmerFollowupDraft, settleFarmerFollowupResponse } from '@/features/farmer-care/data/farmerFollowupRepository';
import { FARMER_A, FARMER_B, openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';

jest.mock('expo-crypto', () => jest.requireActual('node:crypto'));

// CAW-138 requires a partial answer, scoped by account, request and round, with a stable retry key.
const round: FarmerInquiryFollowup = {
  id: '01a25ba6-448b-70b0-8559-53882346aaa5', round: 1, requested: 'both',
  prompt: 'Show the underside of the leaf.', state: 'waiting', createdAt: '2026-12-09T16:32:32.000000Z',
  withdrawnAt: null, answeredAt: null, answer: null, missingInformation: false, missingPhoto: false, hasPhoto: false,
};
const inquiry = '41576d8a-3d6a-49f5-8d04-0b2971757ea6';

describe('farmer follow-up outbox', () => {
  let database: CaneGuardDatabase;
  let native: DatabaseSync;
  beforeEach(() => { ({ database, native } = openFarmerTestDatabase()); });
  afterEach(() => native.close());

  it('keeps partial drafts isolated and reuses the same key after a failed send', () => {
    cacheFarmerFollowups(database, FARMER_A, inquiry, [round]);
    cacheFarmerFollowups(database, FARMER_B, inquiry, [round]);
    expect(queueFarmerFollowupResponse(database, FARMER_A, inquiry, round.id)).toBe(false);
    expect(saveFarmerFollowupDraft(database, FARMER_A, inquiry, round.id, { body: 'I cannot take a photo today.', photoUri: null })).toBe(true);
    expect(queueFarmerFollowupResponse(database, FARMER_A, inquiry, round.id)).toBe(true);
    const [first] = claimFarmerFollowupResponses(database, FARMER_A, '2026-12-10T01:00:00Z', '2026-12-10T00:55:00Z');
    expect(first.body).toBe('I cannot take a photo today.');
    expect(saveFarmerFollowupDraft(database, FARMER_A, inquiry, round.id, { body: 'changed', photoUri: null })).toBe(false);
    expect(listFarmerFollowups(database, FARMER_B, inquiry)[0].body).toBe('');
    settleFarmerFollowupResponse(database, FARMER_A, first, '2026-12-10T01:00:00Z', 'pending', null);
    const [retry] = claimFarmerFollowupResponses(database, FARMER_A, '2026-12-10T01:01:00Z', '2026-12-10T00:56:00Z');
    expect(retry.clientUuid).toBe(first.clientUuid);
    expect(retry.body).toBe(first.body);
    expect(listFarmerFollowups(database, FARMER_A, 'another-inquiry')).toEqual([]);
  });
});
