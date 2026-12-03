import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DatabaseSync,
  type SQLInputValue,
  type StatementSync,
} from 'node:sqlite';

import { drizzle } from 'drizzle-orm/expo-sqlite';
import type { SQLiteDatabase, SQLiteStatement } from 'expo-sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import * as schema from '@/database/schema';
import { StorageError } from '@/database/errors';
import {
  deleteScanRecordById,
  findScanRecordById,
  listManagedImageUris,
  listScanRecords,
} from '@/features/records/data/scanRecordRepository';
import { insertScanRecord } from '@/features/records/data/scanRecordWriteRepository';
import type { SaveCompletedScanInput } from '@/features/records/domain/recordTypes';
import { getLocalReportSummary } from '@/features/reports/data/reportRepository';
import {
  getManagedScanImageDirectory,
  getSubmissionImageUri,
} from '@/features/records/services/scanImageStorage';
import {
  getSyncRecordsRevision,
  subscribeSyncRecords,
} from '@/features/sync/services/syncEvents';

const RECORD_ID = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
const SECOND_RECORD_ID = 'c863a5af-e9ad-44fe-a0dc-73f9d3436cac';
const SUBMITTER_ID = 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17';
const OTHER_SUBMITTER_ID = '51214146-7439-48e0-aef4-d0e003f194b4';
const MANAGED_ROOT = getManagedScanImageDirectory(SUBMITTER_ID).uri;

function readMigration(filename: string): string {
  return readFileSync(join(process.cwd(), 'drizzle', filename), 'utf8').replaceAll(
    '--> statement-breakpoint',
    '',
  );
}

function openTestDatabase(): {
  database: CaneGuardDatabase;
  native: DatabaseSync;
} {
  const native = new DatabaseSync(':memory:');
  native.exec('PRAGMA foreign_keys = ON');
  native.exec(readMigration('0000_complex_johnny_blaze.sql'));
  native.exec(readMigration('0001_loving_amazoness.sql'));
  native.exec(readMigration('0002_talented_kat_farrell.sql'));
  native.exec(readMigration('0003_careful_marauders.sql'));
  native.exec(readMigration('0004_sour_namora.sql'));
  native.exec(readMigration('0005_tricky_the_santerians.sql'));
  native.exec(readMigration('0006_curvy_piledriver.sql'));
  native.exec(readMigration('0007_familiar_old_lace.sql'));
  native.exec(readMigration('0012_dapper_sumo.sql'));
  native.exec(readMigration('0013_v1_local_scan_migration.sql'));
  native.exec(readMigration('0026_scan_follow_up_check.sql'));
  native.exec(readMigration('0029_scan_personal_place.sql'));
  native.exec(readMigration('0052_scan_saved_for_report.sql'));
  native.exec(readMigration('0053_scan_card_id.sql'));
  native.exec(readMigration('0034_authority_workflow_status.sql'));
  const client = {
    prepareSync(sql: string) {
      return createStatementAdapter(native.prepare(sql));
    },
  } as unknown as SQLiteDatabase;

  return {
    database: drizzle(client, { schema }) as CaneGuardDatabase,
    native,
  };
}

function createStatementAdapter(statement: StatementSync): SQLiteStatement {
  function execute(params: unknown[]) {
    const result = statement.run(...(params as SQLInputValue[]));
    return {
      changes: Number(result.changes),
      lastInsertRowId: Number(result.lastInsertRowid),
      getAllSync: () => [],
      getFirstSync: () => null,
    };
  }

  return {
    executeSync: (params: unknown[] = []) => execute(params),
    executeForRawResultSync: (params: unknown[] = []) => {
      const rows = statement.all(
        ...(params as SQLInputValue[]),
      ) as Record<string, unknown>[];
      const columns = statement.columns();
      return {
        getAllSync: () =>
          rows.map((row) => columns.map((column) => row[column.name])),
      };
    },
  } as unknown as SQLiteStatement;
}

function validInput(
  overrides: Partial<SaveCompletedScanInput> = {},
): SaveCompletedScanInput {
  return {
    id: RECORD_ID,
    ownerIdentity: SUBMITTER_ID,
    managedImageUri: `${MANAGED_ROOT}/${RECORD_ID}.jpg`,
    imageMimeType: 'image/jpeg',
    imageSizeBytes: 4096,
    imageSourceType: 'camera',
    sourceWidth: 1200,
    sourceHeight: 900,
    predictedLabel: 'rust',
    confidence: 0.82,
    classScores: [
      { label: 'healthy', score: 0.05 },
      { label: 'mosaic', score: 0.13 },
      { label: 'rust', score: 0.82 },
      { label: 'smut', score: 0 },
    ],
    symptoms: ['rust'],
    checklistConsistency: 'consistent',
    reportedSeverity: 'Moderate',
    qualityWarnings: ['too-dark'],
    barangay: 'Wawa',
    decisionSupportWording: 'Possible result only. This output does not confirm a disease.',
    modelVersion: 'v1.0-mobilenetv2',
    preprocessMs: 4.25,
    inferenceMs: 8.5,
    totalMs: 12.75,
    createdAt: '2026-07-25T05:30:00.000Z',
    updatedAt: '2026-07-25T05:30:00.000Z',
    ...overrides,
  };
}

describe('scan record write repository', () => {
  it('commits the parent, all scores, and optional observations atomically', async () => {
    const { database, native } = openTestDatabase();

    await expect(insertScanRecord(database, validInput())).resolves.toEqual({
      id: RECORD_ID,
    });

    expect(
      native
        .prepare(
          `SELECT predicted_label, confidence, barangay, sync_status,
                  remote_id, sync_attempt_count, created_at
             FROM scan_records WHERE id = ?`,
        )
        .get(RECORD_ID),
    ).toEqual({
      predicted_label: 'rust',
      confidence: 0.82,
      barangay: 'Wawa',
      sync_status: 'local_only',
      remote_id: null,
      sync_attempt_count: 0,
      created_at: '2026-07-25T05:30:00.000Z',
    });
    expect(
      native.prepare('SELECT decision_support_wording FROM scan_records WHERE id = ?').get(RECORD_ID),
    ).toEqual({
      decision_support_wording: 'Possible result only. This output does not confirm a disease.',
    });
    expect(
      native
        .prepare(
          'SELECT label, score FROM scan_class_scores WHERE scan_record_id = ? ORDER BY label',
        )
        .all(RECORD_ID),
    ).toEqual([
      { label: 'healthy', score: 0.05 },
      { label: 'mosaic', score: 0.13 },
      { label: 'rust', score: 0.82 },
      { label: 'smut', score: 0 },
    ]);
    expect(
      native
        .prepare(
          'SELECT symptom_key FROM scan_symptoms WHERE scan_record_id = ?',
        )
        .all(RECORD_ID),
    ).toEqual([{ symptom_key: 'rust' }]);
    expect(
      native
        .prepare(
          'SELECT warning_key FROM scan_quality_warnings WHERE scan_record_id = ?',
        )
        .all(RECORD_ID),
    ).toEqual([{ warning_key: 'too-dark' }]);
    native.close();
  });

  it('rolls back the parent when a child insert fails', async () => {
    const { database, native } = openTestDatabase();
    native.exec(`
      CREATE TRIGGER reject_score
      BEFORE INSERT ON scan_class_scores
      BEGIN
        SELECT RAISE(FAIL, 'forced child failure');
      END
    `);

    await expect(insertScanRecord(database, validInput())).rejects.toMatchObject<
      Partial<StorageError>
    >({ code: 'SAVE_TRANSACTION_FAILED' });
    expect(
      native.prepare('SELECT count(*) AS count FROM scan_records').get(),
    ).toEqual({ count: 0 });
    native.close();
  });

  it('reports a save as saved when the driver throws after the record is committed', async () => {
    const { database, native } = openTestDatabase();
    const revisionBefore = getSyncRecordsRevision();
    const runTransaction = database.transaction.bind(database) as unknown as (
      callback: (transaction: unknown) => void,
    ) => void;
    // The write reaches the database and then the driver reports an error, which
    // is how a lost commit acknowledgement looks to the caller.
    const commitLostDatabase = new Proxy(database, {
      get(target, property, receiver) {
        if (property !== 'transaction') {
          return Reflect.get(target, property, receiver);
        }
        return (callback: (transaction: unknown) => void) => {
          runTransaction(callback);
          throw new Error('commit acknowledgement lost');
        };
      },
    });

    await expect(
      insertScanRecord(commitLostDatabase, validInput()),
    ).resolves.toEqual({ id: RECORD_ID });

    expect(
      native.prepare('SELECT count(*) AS count FROM scan_records').get(),
    ).toEqual({ count: 1 });
    expect(getSyncRecordsRevision()).toBe(revisionBefore + 1);
    native.close();
  });

  it('keeps a committed save when a records-changed listener fails', async () => {
    const { database, native } = openTestDatabase();
    const unsubscribe = subscribeSyncRecords(() => {
      throw new Error('records-changed listener failed');
    });

    try {
      await expect(insertScanRecord(database, validInput())).resolves.toEqual({
        id: RECORD_ID,
      });
    } finally {
      unsubscribe();
    }

    expect(
      native.prepare('SELECT count(*) AS count FROM scan_records').get(),
    ).toEqual({ count: 1 });
    native.close();
  });

  it('commits a valid record when optional symptoms and warnings are empty', async () => {
    const { database, native } = openTestDatabase();

    await insertScanRecord(
      database,
      validInput({
        symptoms: [],
        qualityWarnings: [],
        reportedSeverity: null,
        checklistConsistency: 'not-enough-information',
      }),
    );

    expect(
      native.prepare('SELECT count(*) AS count FROM scan_records').get(),
    ).toEqual({ count: 1 });
    expect(
      native.prepare('SELECT count(*) AS count FROM scan_symptoms').get(),
    ).toEqual({ count: 0 });
    expect(
      native.prepare('SELECT count(*) AS count FROM scan_quality_warnings').get(),
    ).toEqual({ count: 0 });
    native.close();
  });

  it('rejects a persisted submission URI outside the Scan Record boundary', async () => {
    const { database, native } = openTestDatabase();
    const invalidSubmissionUri = getSubmissionImageUri(SECOND_RECORD_ID, SUBMITTER_ID);

    await expect(
      insertScanRecord(
        database,
        validInput({
          submissionImageMimeType: 'image/jpeg',
          submissionImageSizeBytes: 4096,
          submissionImageUri: invalidSubmissionUri,
        }),
      ),
    ).rejects.toMatchObject<Partial<StorageError>>({
      code: 'INVALID_SCAN_RECORD',
    });
    expect(native.prepare('SELECT count(*) AS count FROM scan_records').get()).toEqual({
      count: 0,
    });
    native.close();
  });

  it('rejects a managed source URI owned by another Scan Record', async () => {
    const { database, native } = openTestDatabase();

    await expect(
      insertScanRecord(
        database,
        validInput({
          managedImageUri: `${MANAGED_ROOT}/${SECOND_RECORD_ID}.jpg`,
        }),
      ),
    ).rejects.toMatchObject<Partial<StorageError>>({
      code: 'INVALID_SCAN_RECORD',
    });
    expect(native.prepare('SELECT count(*) AS count FROM scan_records').get()).toEqual({
      count: 0,
    });
    native.close();
  });

  it('maps a repeated stable identifier to a duplicate-record error', async () => {
    const { database, native } = openTestDatabase();
    await insertScanRecord(database, validInput());

    await expect(insertScanRecord(database, validInput())).rejects.toMatchObject<
      Partial<StorageError>
    >({ code: 'DUPLICATE_RECORD' });
    expect(
      native.prepare('SELECT count(*) AS count FROM scan_records').get(),
    ).toEqual({ count: 1 });
    native.close();
  });

  it('lists lightweight records newest-first with pagination and SQL filters', async () => {
    const { database, native } = openTestDatabase();

    for (let index = 0; index < 30; index += 1) {
      const id = `2b4666c0-ad10-4d0d-a233-${index.toString(16).padStart(12, '0')}`;
      const label = (['healthy', 'mosaic', 'rust'] as const)[index % 3];
      const day = String((index % 28) + 1).padStart(2, '0');
      await insertScanRecord(
        database,
        validInput({
          id,
          managedImageUri: `${MANAGED_ROOT}/${id}.jpg`,
          predictedLabel: label,
          confidence: 0.5 + index / 100,
          barangay: index === 10 ? 'Wawa' : 'San Jose',
          createdAt: `2026-07-${day}T05:30:00.000Z`,
          updatedAt: `2026-07-${day}T05:30:00.000Z`,
        }),
      );
    }

    const firstPage = await listScanRecords(database, { limit: 10 }, SUBMITTER_ID);
    const secondPage = await listScanRecords(database, {
      limit: 10,
      offset: 10,
    }, SUBMITTER_ID);
    const rust = await listScanRecords(database, {
      predictedLabel: 'rust',
      limit: 100,
    }, SUBMITTER_ID);
    const searched = await listScanRecords(database, {
      search: 'WaWa',
      limit: 100,
    }, SUBMITTER_ID);
    const barangay = await listScanRecords(database, {
      barangay: 'awa',
      limit: 100,
    }, SUBMITTER_ID);
    const ranged = await listScanRecords(database, {
      dateRange: {
        from: '2026-07-20T00:00:00.000Z',
        to: '2026-07-22T23:59:59.999Z',
      },
      limit: 100,
    }, SUBMITTER_ID);

    expect(firstPage).toHaveLength(10);
    expect(firstPage[0].createdAt >= firstPage[1].createdAt).toBe(true);
    expect(
      new Set([...firstPage, ...secondPage].map((row) => row.id)).size,
    ).toBe(20);
    expect(rust).toHaveLength(10);
    expect(rust.every((row) => row.predictedLabel === 'rust')).toBe(true);
    expect(searched).toHaveLength(1);
    expect(searched[0].barangay).toBe('Wawa');
    expect(barangay).toHaveLength(1);
    expect(ranged.map((row) => row.createdAt.slice(8, 10)).sort()).toEqual([
      '20',
      '21',
      '22',
    ]);

    native.prepare(`
      INSERT INTO field_reports (
        id, scan_record_id, authoring_state, farmer_or_farm_owner_name,
        barangay, final_latitude, final_longitude, location_source,
        submitter_identity,
        observed_at, submitted_at, sync_status, created_at, updated_at
      ) VALUES (?, ?, 'finalized', ?, ?, ?, ?, 'manual_map', ?, ?, ?, 'failed', ?, ?)
    `).run(
      '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
      '2b4666c0-ad10-4d0d-a233-000000000010',
      'Maria Santos',
      'Wawa',
      14.071,
      120.635,
      SUBMITTER_ID,
      '2026-07-17T05:30:00.000Z',
      '2026-07-17T06:00:00.000Z',
      '2026-07-17T06:00:00.000Z',
      '2026-07-17T06:00:00.000Z',
    );
    await expect(
      listScanRecords(database, { syncStatus: 'failed', limit: 100 }, SUBMITTER_ID),
    ).resolves.toHaveLength(1);
    native.close();
  });

  it('only merges Field Report metadata for the authenticated submitter', async () => {
    const { database, native } = openTestDatabase();
    await insertScanRecord(database, validInput());
    native
      .prepare(`
        INSERT INTO field_reports (
          id, scan_record_id, authoring_state, submitter_identity,
          barangay, observed_at, sync_status, created_at, updated_at
        ) VALUES (?, ?, 'finalized', ?, ?, ?, 'failed', ?, ?)
      `)
      .run(
        '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
        RECORD_ID,
        SUBMITTER_ID,
        'Lumbangan',
        '2026-07-25T05:30:00.000Z',
        '2026-08-10T01:00:00.000Z',
        '2026-08-10T01:00:00.000Z',
      );

    await expect(
      listScanRecords(database, {}, SUBMITTER_ID),
    ).resolves.toEqual([
      expect.objectContaining({
        barangay: 'Lumbangan',
        hasFieldReport: true,
        syncStatus: 'failed',
      }),
    ]);
    await expect(
      listScanRecords(database, { hasFieldReport: true }, SUBMITTER_ID),
    ).resolves.toEqual([
      expect.objectContaining({ id: RECORD_ID, hasFieldReport: true }),
    ]);
    await expect(
      listScanRecords(database, { hasFieldReport: false }, SUBMITTER_ID),
    ).resolves.toEqual([]);
    await expect(
      findScanRecordById(database, RECORD_ID, SUBMITTER_ID),
    ).resolves.toMatchObject({ hasLinkedFieldReport: true });
    await expect(
      listScanRecords(database, {}, OTHER_SUBMITTER_ID),
    ).resolves.toEqual([]);
    native.close();
  });

  it('hides Field Report-derived list metadata when reports are not visible', async () => {
    const { database, native } = openTestDatabase();
    await insertScanRecord(database, validInput({ barangay: 'Wawa' }));
    native
      .prepare(`
        INSERT INTO field_reports (
          id, scan_record_id, authoring_state, submitter_identity,
          barangay, sync_status, authority_status_raw, authority_updated_at,
          observed_at, created_at, updated_at
        ) VALUES (?, ?, 'finalized', ?, ?, 'failed', 'verified', ?, ?, ?, ?)
      `)
      .run(
        '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
        RECORD_ID,
        SUBMITTER_ID,
        'Lumbangan',
        '2026-08-10T01:00:00.000Z',
        '2026-07-25T05:30:00.000Z',
        '2026-08-10T01:00:00.000Z',
        '2026-08-10T01:00:00.000Z',
      );

    await expect(
      listScanRecords(database, {}, SUBMITTER_ID, false),
    ).resolves.toEqual([
      expect.objectContaining({
        authorityReview: null,
        barangay: 'Wawa',
        hasFieldReport: false,
        syncStatus: 'local_only',
      }),
    ]);
    await expect(
      listScanRecords(database, { hasFieldReport: true }, SUBMITTER_ID, false),
    ).resolves.toEqual([]);
    await expect(
      listScanRecords(database, { hasFieldReport: false }, SUBMITTER_ID, false),
    ).resolves.toHaveLength(1);
    await expect(
      listScanRecords(database, { syncStatus: 'failed' }, SUBMITTER_ID, false),
    ).resolves.toEqual([]);
    await expect(
      listScanRecords(database, { syncStatus: 'local_only' }, SUBMITTER_ID, false),
    ).resolves.toHaveLength(1);
    await expect(
      listScanRecords(database, { barangay: 'Lumbangan' }, SUBMITTER_ID, false),
    ).resolves.toEqual([]);
    await expect(
      listScanRecords(database, { barangay: 'wawa' }, SUBMITTER_ID, false),
    ).resolves.toHaveLength(1);
    await expect(
      listScanRecords(database, { search: 'Lumbangan' }, SUBMITTER_ID, false),
    ).resolves.toEqual([]);
    await expect(
      listScanRecords(database, { search: 'wawa' }, SUBMITTER_ID, false),
    ).resolves.toHaveLength(1);
    native.close();
  });

  it('counts only the authenticated submitter Field Reports in the pending summary', async () => {
    const { database, native } = openTestDatabase();
    await insertScanRecord(database, validInput());
    native
      .prepare(`
        INSERT INTO field_reports (
          id, scan_record_id, authoring_state, submitter_identity,
          barangay, observed_at, sync_status, created_at, updated_at
        ) VALUES (?, ?, 'finalized', ?, ?, ?, 'failed', ?, ?)
      `)
      .run(
        '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
        RECORD_ID,
        SUBMITTER_ID,
        'Lumbangan',
        '2026-07-25T05:30:00.000Z',
        '2026-08-10T01:00:00.000Z',
        '2026-08-10T01:00:00.000Z',
      );

    await expect(getLocalReportSummary(database, SUBMITTER_ID)).resolves.toMatchObject({
      totalSavedScans: 1,
      pendingSyncRecords: 1,
    });
    await expect(getLocalReportSummary(database, SUBMITTER_ID, { includeFieldReports: false })).resolves.toMatchObject({
      pendingSyncRecords: 0,
      recentRecords: [
        expect.objectContaining({
          barangay: 'Wawa',
          hasFieldReport: false,
          syncStatus: 'local_only',
        }),
      ],
    });
    await expect(getLocalReportSummary(database, OTHER_SUBMITTER_ID)).resolves.toMatchObject({
      totalSavedScans: 0,
      pendingSyncRecords: 0,
    });
    native.close();
  });

  it('loads full details independently and deletes children by cascade', async () => {
    const { database, native } = openTestDatabase();
    await insertScanRecord(database, validInput());
    const revisionBeforeDelete = getSyncRecordsRevision();

    await expect(findScanRecordById(database, RECORD_ID, SUBMITTER_ID)).resolves.toMatchObject({
      hasLinkedFieldReport: false,
      id: RECORD_ID,
      predictedLabel: 'rust',
      classScores: [
        { label: 'healthy', score: 0.05 },
        { label: 'mosaic', score: 0.13 },
        { label: 'rust', score: 0.82 },
        { label: 'smut', score: 0 },
      ],
      symptoms: ['rust'],
      qualityWarnings: ['too-dark'],
    });
    await expect(listManagedImageUris(database, SUBMITTER_ID)).resolves.toEqual([
      `${MANAGED_ROOT}/${RECORD_ID}.jpg`,
    ]);
    await expect(
      deleteScanRecordById(database, RECORD_ID, SUBMITTER_ID),
    ).resolves.toEqual({
      managedImageUri: `${MANAGED_ROOT}/${RECORD_ID}.jpg`,
      submissionImageUri: null,
    });
    expect(getSyncRecordsRevision()).toBe(revisionBeforeDelete + 1);

    for (const table of [
      'scan_records',
      'scan_class_scores',
      'scan_symptoms',
      'scan_quality_warnings',
    ]) {
      expect(
        native.prepare(`SELECT count(*) AS count FROM ${table}`).get(),
      ).toEqual({ count: 0 });
    }
    await expect(findScanRecordById(database, RECORD_ID, SUBMITTER_ID)).rejects.toMatchObject({
      code: 'RECORD_NOT_FOUND',
    });
    native.close();
  });

  it('lists source and submission image references without duplicates', async () => {
    const { database, native } = openTestDatabase();
    const submissionImageUri = getSubmissionImageUri(RECORD_ID, SUBMITTER_ID);
    await insertScanRecord(
      database,
      validInput({
        submissionImageMimeType: 'image/jpeg',
        submissionImageSizeBytes: 4096,
        submissionImageUri,
      }),
    );

    await expect(listManagedImageUris(database, SUBMITTER_ID)).resolves.toEqual([
      `${MANAGED_ROOT}/${RECORD_ID}.jpg`,
      submissionImageUri,
    ]);
    native.close();
  });

  it('does not hand shared image references to cleanup after deleting one record', async () => {
    const { database, native } = openTestDatabase();
    const sharedManagedImageUri = validInput().managedImageUri;
    await insertScanRecord(database, validInput({ managedImageUri: sharedManagedImageUri }));
    native
      .prepare(`
        INSERT INTO scan_records (
          id, managed_image_uri, image_source_type, predicted_label, confidence,
          checklist_consistency, model_version, preprocess_ms, inference_ms,
          total_ms, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        SECOND_RECORD_ID,
        sharedManagedImageUri,
        'camera',
        'rust',
        0.8,
        'consistent',
        'v0.1-baseline',
        5,
        8,
        13,
        '2026-07-25T05:30:00.000Z',
        '2026-07-25T05:30:00.000Z',
      );

    await expect(
      deleteScanRecordById(database, RECORD_ID, SUBMITTER_ID),
    ).resolves.toEqual({
      managedImageUri: null,
      submissionImageUri: null,
    });
    expect(
      native.prepare('SELECT count(*) AS count FROM scan_records').get(),
    ).toEqual({ count: 1 });
    native.close();
  });

  it('does not treat legacy scan synchronization metadata as a submission state', async () => {
    const { database, native } = openTestDatabase();
    await insertScanRecord(database, validInput());
    native
      .prepare(
        "UPDATE scan_records SET sync_status = 'failed', last_sync_error_code = 'NETWORK_UNAVAILABLE' WHERE id = ?",
      )
      .run(RECORD_ID);

    await expect(
      listScanRecords(database, { syncStatus: 'failed' }, SUBMITTER_ID),
    ).resolves.toEqual([]);
    await expect(
      listScanRecords(database, { syncStatus: 'local_only' }, SUBMITTER_ID),
    ).resolves.toEqual([expect.objectContaining({ id: RECORD_ID, syncStatus: 'local_only' })]);

    native
      .prepare(
        "UPDATE scan_records SET sync_status = 'synced', remote_id = 'legacy-remote-id', last_synced_at = ? WHERE id = ?",
      )
      .run('2026-07-25T06:00:00.000Z', RECORD_ID);
    await expect(findScanRecordById(database, RECORD_ID, SUBMITTER_ID)).resolves.toMatchObject({
      remoteId: null,
      syncStatus: 'local_only',
      syncAttemptCount: 0,
      lastSyncErrorCode: null,
      lastSyncAttemptAt: null,
      lastSyncedAt: null,
    });
    native.close();
  });

  it('hides a scan from a different submitter during deletion', async () => {
    const { database, native } = openTestDatabase();
    await insertScanRecord(database, validInput());
    native
      .prepare(`
        INSERT INTO field_reports (
          id, scan_record_id, submitter_identity, submitter_role,
          observed_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'field_reporter', ?, ?, ?)
      `)
      .run(
        '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
        RECORD_ID,
        SUBMITTER_ID,
        '2026-07-25T05:30:00.000Z',
        '2026-08-10T01:00:00.000Z',
        '2026-08-10T01:00:00.000Z',
      );

    await expect(
      deleteScanRecordById(database, RECORD_ID, OTHER_SUBMITTER_ID),
    ).rejects.toMatchObject<Partial<StorageError>>({ code: 'RECORD_NOT_FOUND' });
    expect(
      native.prepare('SELECT count(*) AS count FROM scan_records').get(),
    ).toEqual({ count: 1 });
    await expect(
      deleteScanRecordById(database, RECORD_ID, SUBMITTER_ID),
    ).resolves.toMatchObject({ managedImageUri: expect.any(String) });
    native.close();
  });

  it('refuses to cascade-delete a linked Field Report for a demoted inspector', async () => {
    const { database, native } = openTestDatabase();
    await insertScanRecord(database, validInput());
    native
      .prepare(`
        INSERT INTO field_reports (
          id, scan_record_id, submitter_identity, submitter_role,
          observed_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'field_reporter', ?, ?, ?)
      `)
      .run(
        '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
        RECORD_ID,
        SUBMITTER_ID,
        '2026-07-25T05:30:00.000Z',
        '2026-08-10T01:00:00.000Z',
        '2026-08-10T01:00:00.000Z',
      );

    await expect(
      deleteScanRecordById(database, RECORD_ID, SUBMITTER_ID, false),
    ).rejects.toMatchObject<Partial<StorageError>>({ code: 'DELETE_FAILED' });
    expect(
      native.prepare('SELECT count(*) AS count FROM scan_records').get(),
    ).toEqual({ count: 1 });
    expect(
      native.prepare('SELECT count(*) AS count FROM field_reports').get(),
    ).toEqual({ count: 1 });

    await insertScanRecord(
      database,
      validInput({
        id: SECOND_RECORD_ID,
        managedImageUri: `${MANAGED_ROOT}/${SECOND_RECORD_ID}.jpg`,
      }),
    );
    await expect(
      deleteScanRecordById(database, SECOND_RECORD_ID, SUBMITTER_ID, false),
    ).resolves.toMatchObject({ managedImageUri: expect.any(String) });
    expect(
      native.prepare('SELECT count(*) AS count FROM scan_records').get(),
    ).toEqual({ count: 1 });
    expect(
      native.prepare('SELECT count(*) AS count FROM field_reports').get(),
    ).toEqual({ count: 1 });
    native.close();
  });

  it('calculates report aggregates in SQL with date-range and recent limits', async () => {
    const { database, native } = openTestDatabase();
    const fixtures = [
      ['healthy', 0.9, '2026-07-01T00:00:00.000Z'],
      ['mosaic', 0.4, '2026-07-02T00:00:00.000Z'],
      ['rust', 0.49, '2026-07-03T00:00:00.000Z'],
      ['rust', 0.8, '2026-07-04T00:00:00.000Z'],
      ['healthy', 0.3, '2026-06-30T00:00:00.000Z'],
    ] as const;

    for (let index = 0; index < fixtures.length; index += 1) {
      const [predictedLabel, confidence, createdAt] = fixtures[index];
      const id = `2b4666c0-ad10-4d0d-a233-${index.toString(16).padStart(12, '0')}`;
      await insertScanRecord(
        database,
        validInput({
          id,
          managedImageUri: `${MANAGED_ROOT}/${id}.jpg`,
          predictedLabel,
          confidence,
          createdAt,
          updatedAt: createdAt,
        }),
      );
    }
    native
      .prepare("UPDATE scan_records SET sync_status = 'failed' WHERE created_at = ?")
      .run('2026-07-04T00:00:00.000Z');

    await expect(
      getLocalReportSummary(database, SUBMITTER_ID, { recentLimit: 3 }),
    ).resolves.toMatchObject({
      totalSavedScans: 5,
      healthyPredictions: 2,
      possibleDiseasePredictions: 3,
      pendingSyncRecords: 0,
      lowScorePredictions: 3,
      recordsByLabel: [
        { label: 'healthy', count: 2 },
        { label: 'rust', count: 2 },
        { label: 'mosaic', count: 1 },
      ],
      recentRecords: [
        expect.objectContaining({ createdAt: '2026-07-04T00:00:00.000Z' }),
        expect.objectContaining({ createdAt: '2026-07-03T00:00:00.000Z' }),
        expect.objectContaining({ createdAt: '2026-07-02T00:00:00.000Z' }),
      ],
    });

    await expect(
      getLocalReportSummary(database, SUBMITTER_ID, {
        dateRange: {
          from: '2026-07-01T00:00:00.000Z',
          to: '2026-07-31T23:59:59.999Z',
        },
      }),
    ).resolves.toMatchObject({
      totalSavedScans: 4,
      healthyPredictions: 1,
      possibleDiseasePredictions: 3,
      pendingSyncRecords: 0,
      lowScorePredictions: 2,
    });

    await deleteScanRecordById(
      database,
      '2b4666c0-ad10-4d0d-a233-000000000003',
      SUBMITTER_ID,
    );
    await expect(getLocalReportSummary(database, SUBMITTER_ID)).resolves.toMatchObject({
      totalSavedScans: 4,
      possibleDiseasePredictions: 2,
      pendingSyncRecords: 0,
    });
    native.close();
  });

  // Proves: field-report low-score counts use each saved record's model cutoff, preserving V1 records while applying provisional V2.
  it('counts low-score predictions with the stored model version cutoff', async () => {
    const { database, native } = openTestDatabase();
    await insertScanRecord(
      database,
      validInput({
        id: '2b4666c0-ad10-4d0d-a233-000000000010',
        managedImageUri: `${MANAGED_ROOT}/2b4666c0-ad10-4d0d-a233-000000000010.jpg`,
        confidence: 0.6,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z',
      }),
    );
    await insertScanRecord(
      database,
      validInput({
        id: '2b4666c0-ad10-4d0d-a233-000000000011',
        managedImageUri: `${MANAGED_ROOT}/2b4666c0-ad10-4d0d-a233-000000000011.jpg`,
        confidence: 0.6,
        modelVersion: 'v2.0-mobilenetv2',
        classScores: [
          { label: 'healthy', score: 0.05 },
          { label: 'mosaic', score: 0.13 },
          { label: 'rust', score: 0.82 },
          { label: 'smut', score: 0 },
          { label: 'rssi', score: 0 },
        ],
        createdAt: '2026-07-02T00:00:00.000Z',
        updatedAt: '2026-07-02T00:00:00.000Z',
      }),
    );

    await expect(getLocalReportSummary(database, SUBMITTER_ID)).resolves.toMatchObject({
      totalSavedScans: 2,
      lowScorePredictions: 1,
    });
    native.close();
  });

  it('returns zeroed report aggregates for an empty database', async () => {
    const { database, native } = openTestDatabase();

    await expect(getLocalReportSummary(database, SUBMITTER_ID)).resolves.toEqual({
      totalSavedScans: 0,
      healthyPredictions: 0,
      possibleDiseasePredictions: 0,
      pendingSyncRecords: 0,
      lowScorePredictions: 0,
      recordsByLabel: [],
      recentRecords: [],
    });
    native.close();
  });

});
