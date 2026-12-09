import type { DatabaseSync } from 'node:sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import { listFarmerInquiries } from '@/features/farmer-care/data/farmerCareRepository';
import { resetFarmerCareHolds, syncFarmerCare, type FarmerCareApi } from '@/features/farmer-care/services/syncFarmerCare';
import { FARMER_A, FARMER_B, openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';

describe('reviewer replies on a clean phone (CAW-132)', () => {
  let database: CaneGuardDatabase;
  let native: DatabaseSync;

  beforeEach(() => {
    resetFarmerCareHolds();
    ({ database, native } = openFarmerTestDatabase());
  });
  afterEach(() => native.close());

  it('recovers the farmer’s request and reply without a local scan or request', async () => {
    const api: FarmerCareApi = {
      submit: jest.fn(),
      submitPhoto: jest.fn(),
      fetchInquiry: jest.fn(),
      fetchAdvisories: jest.fn(),
      fetchInquiries: jest.fn().mockResolvedValue([{
        remoteId: '8400404f-cedd-4e16-9287-9c14c1602490',
        clientUuid: 'cfa167ae-c920-49ad-b81d-7358e28d822f',
        status: 'replied',
        replies: [{ id: 'reply-1', kind: 'note', body: 'Check the nearby shoots after rain.', advisoryTitle: null, advisoryContent: null, officerNote: null, createdAt: '2026-12-08T02:00:00Z' }],
      }]),
    };
    await syncFarmerCare({ database, ownerIdentity: FARMER_A, token: 'token', api });
    expect(listFarmerInquiries(database, FARMER_A)).toEqual(expect.arrayContaining([
      expect.objectContaining({ remoteId: '8400404f-cedd-4e16-9287-9c14c1602490', remoteStatus: 'replied', replies: [expect.objectContaining({ body: 'Check the nearby shoots after rain.' })] }),
    ]));
    expect(listFarmerInquiries(database, FARMER_B)).toEqual([]);
    await syncFarmerCare({ database, ownerIdentity: FARMER_A, token: 'token', api });
    expect(listFarmerInquiries(database, FARMER_A)).toHaveLength(1);
  });
});
