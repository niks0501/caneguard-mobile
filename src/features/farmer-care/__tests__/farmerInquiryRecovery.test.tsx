import type { DatabaseSync } from 'node:sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import { enqueueFarmerInquiry, listFarmerInquiries } from '@/features/farmer-care/data/farmerCareRepository';
import { invalidateInquiryReads } from '@/features/farmer-care/services/inquiryReadGeneration';
import { resetFarmerCareHolds, syncFarmerCare, type FarmerCareApi } from '@/features/farmer-care/services/syncFarmerCare';
import { FARMER_A, FARMER_B, insertScan, openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';

describe('reviewer replies on a clean phone (CAW-132)', () => {
  let database: CaneGuardDatabase;
  let native: DatabaseSync;

  beforeEach(() => {
    resetFarmerCareHolds();
    ({ database, native } = openFarmerTestDatabase());
  });
  afterEach(() => native.close());

  it('reconciles an accepted client UUID while preserving its local scan (CAW-132)', async () => {
    insertScan(database, { id: 'scan-1', owner: FARMER_A });
    enqueueFarmerInquiry(database, { id: 'client-1', ownerIdentity: FARMER_A, scanRecordId: 'scan-1', barangay: 'Aga', createdAt: '2026-12-08T02:00:00Z' });
    const api: FarmerCareApi = {
      submit: jest.fn().mockRejectedValue(new Error('offline')), submitPhoto: jest.fn(), fetchInquiry: jest.fn(), fetchAdvisories: jest.fn(),
      fetchInquiries: jest.fn().mockResolvedValue([{ remoteId: 'remote-1', clientUuid: 'client-1', status: 'replied', replies: [{ id: 'reply-1', kind: 'note', body: 'Check the nearby shoots after rain.' }] }]),
    };
    // A held send must not hold the independent history read.
    await syncFarmerCare({ database, ownerIdentity: FARMER_A, token: 'token', api });
    expect(listFarmerInquiries(database, FARMER_A)).toEqual([expect.objectContaining({ id: 'client-1', scanRecordId: 'scan-1', remoteId: 'remote-1', syncStatus: 'synced', replies: [expect.objectContaining({ body: 'Check the nearby shoots after rain.' })] })]);
  });

  it('does not restore a response read before local data removal (CAW-132)', async () => {
    let finish!: (rows: Awaited<ReturnType<FarmerCareApi['fetchInquiries']>>) => void;
    const api: FarmerCareApi = { submit: jest.fn(), submitPhoto: jest.fn(), fetchInquiry: jest.fn(), fetchAdvisories: jest.fn(), fetchInquiries: jest.fn(() => new Promise((resolve) => { finish = resolve; })) };
    const syncing = syncFarmerCare({ database, ownerIdentity: FARMER_A, token: 'token', api });
    await Promise.resolve();
    invalidateInquiryReads(database, FARMER_A);
    finish([{ remoteId: 'remote-1', clientUuid: null, status: 'replied', replies: [] }]);
    await syncing;
    expect(listFarmerInquiries(database, FARMER_A)).toEqual([]);
  });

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
