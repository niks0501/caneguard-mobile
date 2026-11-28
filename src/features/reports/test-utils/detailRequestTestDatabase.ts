import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import type { SQLiteDatabase, SQLiteStatement } from 'expo-sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import * as schema from '@/database/schema';

export const OWNER = 'owner-1';
export const REPORT_ID = 'report-1';
export const REMOTE_ID = 'remote-1';
const STAMP = '2026-08-10T00:00:00.000Z';

function statementAdapter(statement: StatementSync): SQLiteStatement {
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

/** An in-memory database with every shipped migration and one synced finalized report. */
export function openDetailRequestTestDatabase(): { database: CaneGuardDatabase; native: DatabaseSync } {
  const native = new DatabaseSync(':memory:');
  native.exec('PRAGMA foreign_keys = ON');
  const journal = JSON.parse(readFileSync(join(process.cwd(), 'drizzle/meta/_journal.json'), 'utf8')) as {
    entries: { tag: string }[];
  };
  for (const entry of journal.entries) {
    native.exec(
      readFileSync(join(process.cwd(), 'drizzle', `${entry.tag}.sql`), 'utf8').replaceAll(
        '--> statement-breakpoint',
        '',
      ),
    );
  }
  native
    .prepare(
      `INSERT INTO scan_records (id, managed_image_uri, image_source_type, predicted_label, confidence,
        checklist_consistency, model_version, preprocess_ms, inference_ms, total_ms, created_at, updated_at)
       VALUES ('scan-1', 'file:///scan-1.jpg', 'camera', 'rust', 0.8, 'consistent', 'v0.1-baseline', 1, 2, 3, ?, ?)`,
    )
    .run(STAMP, STAMP);
  native
    .prepare(
      `INSERT INTO field_reports (id, scan_record_id, authoring_state, submitter_identity, submitter_role,
        barangay, observed_at, sync_status, remote_id, created_at, updated_at)
       VALUES (?, 'scan-1', 'finalized', ?, 'field_reporter', 'Lumbangan', ?, 'synced', ?, ?, ?)`,
    )
    .run(REPORT_ID, OWNER, STAMP, REMOTE_ID, STAMP, STAMP);

  const client = {
    prepareSync: (sql: string) => statementAdapter(native.prepare(sql)),
  } as unknown as SQLiteDatabase;
  return { database: drizzle(client, { schema }) as CaneGuardDatabase, native };
}
