import { eq, isNull } from 'drizzle-orm';

import type { CaneGuardDatabase } from '@/database/database';
import { scanRecords } from '@/database/schema';
import { getScanCardId } from '@/features/records/domain/scanId';

/**
 * Scans saved before the `scan_card_id` column existed have none. Fills them in once so the
 * `CG-P-xxxxxx` id can be searched in SQLite. Safe to repeat: only rows without an id are touched.
 * Returns how many scans were updated.
 */
export function backfillScanCardIds(database: CaneGuardDatabase): number {
  return database.transaction((transaction) => {
    const rows = transaction
      .select({ id: scanRecords.id })
      .from(scanRecords)
      .where(isNull(scanRecords.scanCardId))
      .all();
    for (const row of rows) {
      transaction
        .update(scanRecords)
        .set({ scanCardId: getScanCardId(row.id) })
        .where(eq(scanRecords.id, row.id))
        .run();
    }
    return rows.length;
  });
}
