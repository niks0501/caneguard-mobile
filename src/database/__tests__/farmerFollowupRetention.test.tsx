import { eq } from 'drizzle-orm';

import { getLocalDataRemovalPreview, purgeExpiredLocalData } from '@/database/localDataLifecycle';
import { farmerFollowupResponses, farmerInquiries } from '@/database/schema';
import { FARMER_A, openFarmerTestDatabase } from '../../../test/farmerCareTestDatabase';

// CAW-138: retention must not discard unsent follow-up evidence.
it('keeps an unsent response and removes completed expired history', async () => {
  const { database, native } = openFarmerTestDatabase();
  try {
    const createdAt = '2025-01-01T00:00:00.000Z';
    for (const id of ['waiting-evidence', 'completed']) {
      database.insert(farmerInquiries).values({ id, ownerIdentity: FARMER_A, scanRecordId: '', scanChainId: id, barangay: 'Sample', syncStatus: 'synced', remoteId: id, remoteStatus: 'replied', createdAt, updatedAt: createdAt }).run();
      database.insert(farmerFollowupResponses).values({ ownerIdentity: FARMER_A, inquiryId: id, roundId: `${id}-round`, roundJson: '{}', clientUuid: `${id}-key`, body: id === 'waiting-evidence' ? 'The leaf is dry' : '', sendState: id === 'waiting-evidence' ? 'draft' : 'sent', updatedAt: createdAt }).run();
    }
    const preview = getLocalDataRemovalPreview(database, FARMER_A);
    await purgeExpiredLocalData(database, FARMER_A, new Date('2026-12-10T00:00:00.000Z'));
    expect(database.select().from(farmerInquiries).all().map((row) => row.id)).toEqual(['waiting-evidence']);
    expect(database.select().from(farmerFollowupResponses).where(eq(farmerFollowupResponses.ownerIdentity, FARMER_A)).all().map((row) => row.inquiryId)).toEqual(['waiting-evidence']);
    expect(preview.farmerFollowups).toBe(2);
  } finally { native.close(); }
});
