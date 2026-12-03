import { eq } from 'drizzle-orm';
import type { DatabaseSync } from 'node:sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import { scanRecords } from '@/database/schema';
import { backfillScanCardIds } from '@/features/records/data/scanCardIdBackfill';
import { getScanCardId } from '@/features/records/domain/scanId';
import { listScanRecords } from '@/features/records/data/scanRecordRepository';
import { FARMER_A, insertScan, openFarmerTestDatabase } from '../../../../../test/farmerCareTestDatabase';

const ONE = '11111111-1111-4111-8111-111111111111';
const TWO = '22222222-2222-4222-8222-222222222222';
const THREE = '33333333-3333-4333-8333-333333333333';

describe('listScanRecords farmer search and filters', () => {
  let database: CaneGuardDatabase;
  let native: DatabaseSync;

  beforeEach(() => {
    ({ database, native } = openFarmerTestDatabase());
    insertScan(database, { id: ONE, owner: FARMER_A, label: 'rust', createdAt: '2026-11-26T01:00:00.000Z' });
    insertScan(database, { id: TWO, owner: FARMER_A, label: 'healthy', createdAt: '2026-11-26T02:00:00.000Z' });
    insertScan(database, { id: THREE, owner: FARMER_A, label: 'smut', createdAt: '2026-11-26T03:00:00.000Z' });
    database.update(scanRecords).set({ personalPlace: 'Tabing-ilog sa Aga' }).where(eq(scanRecords.id, ONE)).run();
    database.update(scanRecords).set({ personalNote: 'Dilaw ang dulo ng dahon' }).where(eq(scanRecords.id, TWO)).run();
  });
  afterEach(() => native.close());

  const ids = async (query: Parameters<typeof listScanRecords>[1]) =>
    (await listScanRecords(database, query, FARMER_A, false)).map((record) => record.id).sort();

  it('finds a scan by the farmer\'s own place name', async () => {
    expect(await ids({ search: 'tabing' })).toEqual([ONE]);
  });

  it('finds a scan by the farmer\'s own note', async () => {
    expect(await ids({ search: 'dilaw' })).toEqual([TWO]);
  });

  it('finds scans whose displayed condition name matches', async () => {
    expect(await ids({ search: 'zzz', searchPredictedLabels: ['smut'] })).toEqual([THREE]);
  });

  it('filters by a computed state in SQL, so a match outside the first page still shows', async () => {
    const page = await listScanRecords(database, { recordIds: [ONE], limit: 1 }, FARMER_A, false);
    expect(page.map((record) => record.id)).toEqual([ONE]);
    expect(await ids({ recordIds: [] })).toEqual([]);
  });

  it('returns the place name and the last send error for the card', async () => {
    const [record] = await listScanRecords(database, { recordIds: [ONE] }, FARMER_A, false);
    expect(record).toMatchObject({ personalPlace: 'Tabing-ilog sa Aga', lastSyncErrorCode: null });
  });
  describe('CG-P scan id', () => {
    it('backfills scans saved before the column existed, once', () => {
      const idOf = (id: string) =>
        (native.prepare('SELECT scan_card_id AS c FROM scan_records WHERE id = ?').get(id) as { c: string | null }).c;
      expect(idOf(ONE)).toBeNull();

      expect(backfillScanCardIds(database)).toBe(3);
      expect(idOf(ONE)).toBe(getScanCardId(ONE));
      expect(backfillScanCardIds(database)).toBe(0);
    });

    it('finds a scan by its full id in any case, or by its digits', async () => {
      backfillScanCardIds(database);
      const card = getScanCardId(TWO);
      expect(await ids({ search: card })).toEqual([TWO]);
      expect(await ids({ search: card.toLowerCase() })).toEqual([TWO]);
      expect(await ids({ search: card.replace('CG-P-', '') })).toEqual([TWO]);
    });
  });
});
