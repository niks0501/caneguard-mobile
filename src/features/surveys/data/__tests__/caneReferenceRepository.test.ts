import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import type { SQLiteDatabase, SQLiteStatement } from 'expo-sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import * as schema from '@/database/schema';
import { clearCachedCaneReference, readCachedCaneReference, saveCachedCaneReference } from '@/features/surveys/data/caneReferenceRepository';

function openDatabase(): { database: CaneGuardDatabase; native: DatabaseSync } {
  const native = new DatabaseSync(':memory:');
  native.exec(readFileSync('drizzle/0049_cane_truckload_cross_check.sql', 'utf8').split('--> statement-breakpoint')[0]);
  const client = {
    prepareSync(sql: string) {
      const statement = native.prepare(sql);
      return {
        executeSync(params: unknown[] = []) {
          const result = statement.run(...(params as SQLInputValue[]));
          return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid), getAllSync: () => [], getFirstSync: () => null };
        },
        executeForRawResultSync(params: unknown[] = []) {
          const rows = statement.all(...(params as SQLInputValue[])) as Record<string, unknown>[];
          const columns = statement.columns();
          return { getAllSync: () => rows.map((row) => columns.map((column) => row[column.name])) };
        },
      } as unknown as SQLiteStatement;
    },
  } as unknown as SQLiteDatabase;
  return { database: drizzle(client, { schema }) as CaneGuardDatabase, native };
}

describe('cane reference cache', () => {
  it('is empty until the office has answered once', () => {
    expect(readCachedCaneReference(openDatabase().database)).toBeNull();
  });

  it('keeps one row that a newer reference replaces', () => {
    const { database, native } = openDatabase();
    saveCachedCaneReference(database, { version: 1, yieldTPerHa: 40, truckloadT: 12 }, '2026-11-30T01:00:00.000Z');
    saveCachedCaneReference(database, { version: 2, yieldTPerHa: 45, truckloadT: 12 }, '2026-12-01T01:00:00.000Z');
    expect(readCachedCaneReference(database)).toEqual({ version: 2, yieldTPerHa: 45, truckloadT: 12 });
    expect(native.prepare('SELECT COUNT(*) AS n FROM cane_reference_cache').get()).toEqual({ n: 1 });
    expect(Object.keys(native.prepare('SELECT * FROM cane_reference_cache').get() as object).sort()).toEqual(['fetched_at', 'id', 'truckload_t', 'version', 'yield_t_per_ha']);
  });

  it('can be cleared when the office no longer holds a usable reference', () => {
    const { database } = openDatabase();
    saveCachedCaneReference(database, { version: 1, yieldTPerHa: 40, truckloadT: 12 });
    clearCachedCaneReference(database);
    expect(readCachedCaneReference(database)).toBeNull();
  });
});
