import { eq } from 'drizzle-orm';

import type { CaneGuardDatabase } from '@/database/database';
import { caneReferenceCache } from '@/database/schema';
import type { CaneReference } from '@/features/surveys/api/caneReferenceApi';

const ROW_ID = 'current';

/** The last reference the office sent, or null when none was ever received (or it was cleared). */
export function readCachedCaneReference(database: Pick<CaneGuardDatabase, 'select'>): CaneReference | null {
  const row = database.select().from(caneReferenceCache).where(eq(caneReferenceCache.id, ROW_ID)).get();
  return row ? { version: row.version, yieldTPerHa: row.yieldTPerHa, truckloadT: row.truckloadT } : null;
}

export function saveCachedCaneReference(
  database: Pick<CaneGuardDatabase, 'insert'>,
  reference: CaneReference,
  fetchedAt: string = new Date().toISOString(),
): void {
  const values = { version: reference.version, yieldTPerHa: reference.yieldTPerHa, truckloadT: reference.truckloadT, fetchedAt };
  database.insert(caneReferenceCache).values({ id: ROW_ID, ...values })
    .onConflictDoUpdate({ target: caneReferenceCache.id, set: values }).run();
}

/** Used when the office reports it has no usable reference, so a stale figure is not shown. */
export function clearCachedCaneReference(database: Pick<CaneGuardDatabase, 'delete'>): void {
  database.delete(caneReferenceCache).where(eq(caneReferenceCache.id, ROW_ID)).run();
}
