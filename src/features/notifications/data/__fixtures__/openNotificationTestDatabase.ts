import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import type { SQLiteDatabase, SQLiteStatement } from 'expo-sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import * as schema from '@/database/schema';
import migrationBundle from '../../../../../drizzle/migrations';

/** A real in-memory SQLite with every shipped migration applied, behind the app's drizzle layer. */
export function openNotificationTestDatabase(options: { through?: number } = {}): {
  database: CaneGuardDatabase;
  native: DatabaseSync;
} {
  const native = new DatabaseSync(':memory:');
  native.exec('PRAGMA foreign_keys = ON');
  for (const entry of migrationBundle.journal.entries) {
    if (options.through !== undefined && entry.idx > options.through) break;
    const key = `m${String(entry.idx).padStart(4, '0')}` as keyof typeof migrationBundle.migrations;
    native.exec(migrationBundle.migrations[key].replaceAll('--> statement-breakpoint', ''));
  }
  const client = {
    prepareSync: (sql: string) => adapter(native.prepare(sql)),
  } as unknown as SQLiteDatabase;
  return { database: drizzle(client, { schema }) as CaneGuardDatabase, native };
}

export function readMigrationSql(filename: string): string {
  return readFileSync(join(process.cwd(), 'drizzle', filename), 'utf8').replaceAll(
    '--> statement-breakpoint',
    '',
  );
}

function adapter(statement: StatementSync): SQLiteStatement {
  return {
    executeSync: (params: unknown[] = []) => {
      const result = statement.run(...(params as SQLInputValue[]));
      return {
        changes: Number(result.changes),
        lastInsertRowId: Number(result.lastInsertRowid),
        getAllSync: () => [],
        getFirstSync: () => null,
      };
    },
    executeForRawResultSync: (params: unknown[] = []) => {
      const rows = statement.all(...(params as SQLInputValue[])) as Record<string, unknown>[];
      const columns = statement.columns();
      return { getAllSync: () => rows.map((row) => columns.map((column) => row[column.name])) };
    },
  } as unknown as SQLiteStatement;
}
