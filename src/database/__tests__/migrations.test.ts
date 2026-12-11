import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { LEGACY_UNASSIGNED_OWNER_IDENTITY } from '@/database/ownerIdentity';
import { farmerLinkStateOf } from '@/features/reports/domain/linkedFarmer';
import migrationBundle from '../../../drizzle/migrations';

const migration0 = readMigration('0000_complex_johnny_blaze.sql');
const migration1 = readMigration('0001_loving_amazoness.sql');
const migration2 = readMigration('0002_talented_kat_farrell.sql');
const migration3 = readMigration('0003_careful_marauders.sql');
const migration4 = readMigration('0004_sour_namora.sql');
const migration5 = readMigration('0005_tricky_the_santerians.sql');
const migration6 = readMigration('0006_curvy_piledriver.sql');
const migration7 = readMigration('0007_familiar_old_lace.sql');
const migration8 = readMigration('0008_field_validation_assignments.sql');
const migration9 = readMigration('0009_scope_field_validation_assignment_cache_by_owner.sql');
const migration10 = readMigration('0010_numerous_princess_powerful.sql');
const migration11 = readMigration('0011_tidy_meteorite.sql');
const migration12 = readMigration('0012_dapper_sumo.sql');
const migration13 = readMigration('0013_v1_local_scan_migration.sql');
const migration14 = readMigration('0014_safe_songbird.sql');
const migration15 = readMigration('0015_sour_riptide.sql');
const migration16 = readMigration('0016_nervous_gateway.sql');
const migration17 = readMigration('0017_silky_rick_jones.sql');
const migration18 = readMigration('0018_notification_advisory_content_cache.sql');
const migration19 = readMigration('0019_add_field_surveys.sql');
const migration20 = readMigration('0020_nasty_captain_midlands.sql');
const migration25 = readMigration('0025_field_survey_author_role.sql');
const migration27 = readMigration('0027_loud_rachel_grey.sql');
const migrationJournal = migrationBundle.journal;

function readMigration(filename: string): string {
  return readFileSync(join(process.cwd(), 'drizzle', filename), 'utf8').replaceAll(
    '--> statement-breakpoint',
    '',
  );
}

function openDatabase(): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys = ON');
  return database;
}

function applyLatest(database: DatabaseSync): void {
  database.exec(migration0);
  database.exec(migration1);
  database.exec(migration2);
  database.exec(migration3);
  database.exec(migration4);
  database.exec(migration5);
  database.exec(migration6);
  database.exec(migration7);
  database.exec(migration8);
  database.exec(migration9);
  database.exec(migration10);
  database.exec(migration11);
  database.exec(migration12);
  database.exec(migration13);
}

function applyFieldSurveyMigrations(database: DatabaseSync): void {
  for (const migration of [
    migration14,
    migration15,
    migration16,
    migration17,
    migration18,
    migration19,
  ]) {
    database.exec(migration);
  }
}

function insertScanRecord(
  database: DatabaseSync,
  id = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2',
): void {
  database
    .prepare(`
      INSERT INTO scan_records (
        id, managed_image_uri, image_source_type, predicted_label, confidence,
        checklist_consistency, model_version, preprocess_ms, inference_ms,
        total_ms, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      id,
      `file:///caneguard/scan-images/${id}.jpg`,
      'camera',
      'rust',
      0.8,
      'consistent',
      'v0.1-baseline',
      5,
      8,
      13,
      '2026-07-25T00:00:00.000Z',
      '2026-07-25T00:00:00.000Z',
    );
}

describe('CaneGuard database migrations', () => {
  it('initializes an empty database with the required tables and indexes', () => {
    const database = openDatabase();

    applyLatest(database);
    applyFieldSurveyMigrations(database);

    const tables = database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map((row) => row.name);
    const indexes = database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'scan_records_%' ORDER BY name",
      )
      .all()
      .map((row) => row.name);

    expect(tables).toEqual([
      'compatibility_probe',
      'field_reports',
      'field_surveys',
      'field_validation_assignments',
      'field_validation_completions',
      'notifications_cache',
      'scan_class_scores',
      'scan_quality_warnings',
      'scan_records',
      'scan_symptoms',
    ]);
    expect(indexes).toEqual([
      'scan_records_barangay_created_at_idx',
      'scan_records_created_at_idx',
      'scan_records_label_created_at_idx',
      'scan_records_owner_created_at_idx',
      'scan_records_remote_id_unique',
      'scan_records_sync_created_at_idx',
    ]);
    expect(
      database
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'field_surveys_%' ORDER BY name",
        )
        .all()
        .map((row) => row.name),
    ).toEqual([
      'field_surveys_owner_status_updated_idx',
      'field_surveys_owner_updated_idx',
      'field_surveys_remote_id_unique',
    ]);

    database.close();
  });

  it('adds the owner-scoped field survey outbox through an additive migration', () => {
    const database = openDatabase();
    applyLatest(database);
    applyFieldSurveyMigrations(database);
    const columns = database
      .prepare('PRAGMA table_info(field_surveys)')
      .all()
      .map((column) => column.name);
    expect(columns).toEqual([
      'client_uuid', 'owner_identity', 'district_code', 'waypoints_json',
      'polygon_json', 'area_sqm', 'captured_at', 'status', 'remote_id',
      'field_errors_json', 'sync_attempt_count', 'last_sync_error_code',
      'last_synced_at', 'created_at', 'updated_at',
    ]);
    expect(() => database.prepare(`
      INSERT INTO field_surveys (
        client_uuid, owner_identity, district_code, waypoints_json, captured_at,
        status, created_at, updated_at
      ) VALUES ('survey-1', 'owner-1', 'D-01', '[]', 'now', 'unknown', 'now', 'now')
    `).run()).toThrow();
    database.close();
  });

  it('treats surveys saved before authorship was recorded as not inspector work', () => {
    const database = openDatabase();
    applyLatest(database);
    applyFieldSurveyMigrations(database);
    database
      .prepare(`
        INSERT INTO field_surveys (
          client_uuid, owner_identity, district_code, waypoints_json, captured_at,
          status, created_at, updated_at
        ) VALUES ('legacy-survey', 'owner-1', 'D-01', '[]', 'now', 'pending', 'now', 'now')
      `)
      .run();

    database.exec(migration25);

    expect(
      database.prepare('SELECT author_role FROM field_surveys WHERE client_uuid = ?').get('legacy-survey'),
    ).toEqual({ author_role: 'farmer' });

    database
      .prepare(`
        INSERT INTO field_surveys (
          client_uuid, owner_identity, district_code, waypoints_json, captured_at,
          status, author_role, created_at, updated_at
        ) VALUES ('inspector-survey', 'owner-2', 'D-01', '[]', 'now', 'pending', 'field_reporter', 'now', 'now')
      `)
      .run();
    expect(
      database.prepare('SELECT author_role FROM field_surveys WHERE client_uuid = ?').get('inspector-survey'),
    ).toEqual({ author_role: 'field_reporter' });

    expect(() =>
      database
        .prepare(`
          INSERT INTO field_surveys (
            client_uuid, owner_identity, district_code, waypoints_json, captured_at,
            status, author_role, created_at, updated_at
          ) VALUES ('unknown-role', 'owner-3', 'D-01', '[]', 'now', 'pending', 'admin', 'now', 'now')
        `)
        .run(),
    ).toThrow();
    database.close();
  });

  it('enforces Field Survey outbox identity and value invariants in SQLite', () => {
    const database = openDatabase();
    applyLatest(database);
    applyFieldSurveyMigrations(database);

    const insertSurvey = database.prepare(`
      INSERT INTO field_surveys (
        client_uuid, owner_identity, district_code, waypoints_json, area_sqm,
        status, remote_id, sync_attempt_count, captured_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const timestamp = '2026-10-20T00:00:00.000Z';
    const addSurvey = (
      clientUuid: string,
      overrides: Partial<{
        areaSqm: number | null;
        status: string;
        remoteId: string | null;
        syncAttemptCount: number;
      }> = {},
    ) => {
      const {
        areaSqm = null,
        status = 'draft',
        remoteId = null,
        syncAttemptCount = 0,
      } = overrides;
      insertSurvey.run(
        clientUuid,
        'owner-1',
        'D-01',
        '[]',
        areaSqm,
        status,
        remoteId,
        syncAttemptCount,
        timestamp,
        timestamp,
        timestamp,
      );
    };

    addSurvey('survey-defaults');
    expect(() => addSurvey('survey-defaults')).toThrow();
    expect(
      database
        .prepare(
          'SELECT status, remote_id, sync_attempt_count FROM field_surveys WHERE client_uuid = ?',
        )
        .get('survey-defaults'),
    ).toEqual({ status: 'draft', remote_id: null, sync_attempt_count: 0 });
    addSurvey('survey-null-remote-2');
    addSurvey('survey-remote-1', {
      status: 'synced',
      remoteId: 'remote-1',
      areaSqm: 1,
    });

    expect(() => addSurvey('survey-bad-status', { status: 'unknown' })).toThrow();
    expect(() => addSurvey('survey-zero-area', { areaSqm: 0 })).toThrow();
    expect(() => addSurvey('survey-negative-attempt', { syncAttemptCount: -1 })).toThrow();
    expect(() =>
      addSurvey('survey-duplicate-remote', { status: 'synced', remoteId: 'remote-1' }),
    ).toThrow();
    expect(
      database
        .prepare('PRAGMA index_info(field_surveys_owner_status_updated_idx)')
        .all()
        .map((column) => column.name),
    ).toEqual(['owner_identity', 'status', 'updated_at']);

    database.close();
  });

  it('adds Field Reports without changing existing scan evidence', () => {
    const database = openDatabase();
    database.exec(migration0);
    database.exec(migration1);
    insertScanRecord(database);

    const scanBefore = database
      .prepare(
        `SELECT id, managed_image_uri, image_source_type, predicted_label,
                confidence, checklist_consistency, reported_severity, barangay,
                model_version, preprocess_ms, inference_ms, total_ms, sync_status,
                remote_id, sync_attempt_count, last_sync_error_code,
                last_sync_attempt_at, last_synced_at, created_at, updated_at
           FROM scan_records WHERE id = ?`,
      )
      .get('2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2');

    database.exec(migration2);

    expect(
      database
        .prepare(
          `SELECT id, managed_image_uri, image_source_type, predicted_label,
                  confidence, checklist_consistency, reported_severity, barangay,
                  model_version, preprocess_ms, inference_ms, total_ms, sync_status,
                  remote_id, sync_attempt_count, last_sync_error_code,
                  last_sync_attempt_at, last_synced_at, created_at, updated_at
             FROM scan_records WHERE id = ?`,
        )
        .get('2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2'),
    ).toEqual(scanBefore);
    database.exec(migration7);
    expect(
      database
        .prepare(
          `SELECT id, managed_image_uri, image_source_type, predicted_label,
                  confidence, checklist_consistency, reported_severity, barangay,
                  model_version, preprocess_ms, inference_ms, total_ms, sync_status,
                  remote_id, sync_attempt_count, last_sync_error_code,
                  last_sync_attempt_at, last_synced_at, created_at, updated_at
             FROM scan_records WHERE id = ?`,
        )
        .get('2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2'),
    ).toEqual(scanBefore);
    expect(
      database
        .prepare(
          'SELECT submission_image_uri, submission_image_mime_type, submission_image_size_bytes FROM scan_records',
        )
        .get(),
    ).toEqual({
      submission_image_uri: null,
      submission_image_mime_type: null,
      submission_image_size_bytes: null,
    });
    expect(
      database.prepare('SELECT count(*) AS count FROM field_reports').get(),
    ).toEqual({ count: 0 });
    database.close();
  });

  it('quarantines pre-owner scan rows instead of assigning them to a future account', () => {
    const database = openDatabase();
    database.exec(migration0);
    database.exec(migration1);
    insertScanRecord(database);
    database.exec(migration2);
    database.exec(migration3);
    database.exec(migration4);
    database.exec(migration5);
    database.exec(migration6);
    database.exec(migration7);
    database.exec(migration8);
    database.exec(migration9);
    database.exec(migration10);
    database.exec(migration11);
    database.exec(migration12);

    expect(
      database.prepare('SELECT owner_identity FROM scan_records').get(),
    ).toEqual({ owner_identity: LEGACY_UNASSIGNED_OWNER_IDENTITY });
    database.close();
  });

  it('removes unsynchronized V0 scans and local reports while preserving synchronized server evidence', () => {
    const database = openDatabase();
    database.exec(migration0);
    database.exec(migration1);
    database.exec(migration2);
    database.exec(migration3);
    database.exec(migration4);
    database.exec(migration5);
    database.exec(migration6);
    database.exec(migration7);
    database.exec(migration8);
    database.exec(migration9);
    database.exec(migration10);
    database.exec(migration11);
    database.exec(migration12);

    const scanIds = {
      scanOnly: '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2',
      draft: 'c863a5af-e9ad-44fe-a0dc-73f9d3436cac',
      pending: '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
      failed: 'd4f6c5e6-9c02-4d4e-8e8b-42e0c85df0fb',
      synchronized: '51214146-7439-48e0-aef4-d0e003f194b4',
    } as const;
    for (const id of Object.values(scanIds)) {
      insertScanRecord(database, id);
    }
    const timestamp = '2026-08-10T01:00:00.000Z';
    const report = database.prepare(`
      INSERT INTO field_reports (
        id, scan_record_id, authoring_state, observed_at, sync_status,
        remote_id, last_synced_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    report.run('report-draft', scanIds.draft, 'draft', timestamp, 'local_only', null, null, timestamp, timestamp);
    report.run('report-pending', scanIds.pending, 'finalized', timestamp, 'pending', null, null, timestamp, timestamp);
    report.run('report-failed', scanIds.failed, 'finalized', timestamp, 'failed', null, null, timestamp, timestamp);
    report.run('report-synced', scanIds.synchronized, 'finalized', timestamp, 'synced', 'remote-84', timestamp, timestamp, timestamp);

    database.exec(migration13);

    expect(
      database.prepare('SELECT id FROM scan_records ORDER BY id').all(),
    ).toEqual([{ id: scanIds.synchronized }]);
    expect(
      database.prepare('SELECT id, scan_record_id, sync_status, remote_id FROM field_reports').all(),
    ).toEqual([
      {
        id: 'report-synced',
        scan_record_id: scanIds.synchronized,
        sync_status: 'synced',
        remote_id: 'remote-84',
      },
    ]);
    expect(
      database.prepare('SELECT decision_support_wording FROM scan_records').get(),
    ).toEqual({
      decision_support_wording: 'Possible result only. This output does not confirm a disease.',
    });
    database.close();
  });

  it('adds GPS outcome provenance without changing existing Draft data', () => {
    const database = openDatabase();
    database.exec(migration0);
    database.exec(migration1);
    database.exec(migration2);
    insertScanRecord(database);
    database
      .prepare(`
        INSERT INTO field_reports (
          id, scan_record_id, farmer_or_farm_owner_name, barangay,
          submitter_identity, submitter_role, observed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
        '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2',
        'Maria Santos',
        'Lumbangan',
        'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
        'field_reporter',
        '2026-07-25T00:00:00.000Z',
        '2026-08-10T01:00:00.000Z',
        '2026-08-10T01:05:00.000Z',
      );

    database.exec(migration3);

    const reportBefore = database
      .prepare('SELECT * FROM field_reports WHERE id = ?')
      .get('7ea3e6f0-b893-4fd3-b414-0b797e62ec8e');
    if (!reportBefore) {
      throw new Error('Expected the seeded Field Report before migration 4.');
    }

    database.exec(migration4);

    expect(
      database
        .prepare(`
          SELECT farmer_or_farm_owner_name, barangay, submitter_identity,
                 gps_capture_outcome, gps_outcome_recorded_at,
                 authority_status_raw, authority_feedback, authority_updated_at
          FROM field_reports
        `)
        .get(),
    ).toEqual({
      farmer_or_farm_owner_name: 'Maria Santos',
      barangay: 'Lumbangan',
      submitter_identity: 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
      gps_capture_outcome: null,
      gps_outcome_recorded_at: null,
      authority_status_raw: null,
      authority_feedback: null,
      authority_updated_at: null,
    });
    const reportAfter = database
      .prepare('SELECT * FROM field_reports WHERE id = ?')
      .get('7ea3e6f0-b893-4fd3-b414-0b797e62ec8e');
    if (!reportAfter) {
      throw new Error('Expected the seeded Field Report after migration 4.');
    }
    for (const key of Object.keys(reportBefore)) {
      expect(reportAfter[key]).toEqual(reportBefore[key]);
    }
    database.close();
  });

  it('enforces the zero-or-one Field Report relationship', () => {
    const database = openDatabase();
    applyLatest(database);
    insertScanRecord(database);

    const insertReport = database.prepare(`
      INSERT INTO field_reports (
        id, scan_record_id, observed_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?)
    `);
    const timestamp = '2026-07-25T00:00:00.000Z';

    expect(() =>
      insertReport.run(
        '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
        'missing-scan',
        timestamp,
        timestamp,
        timestamp,
      ),
    ).toThrow();

    insertReport.run(
      '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
      '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2',
      timestamp,
      timestamp,
      timestamp,
    );

    expect(() =>
      insertReport.run(
        '51214146-7439-48e0-aef4-d0e003f194b4',
        '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2',
        timestamp,
        timestamp,
        timestamp,
      ),
    ).toThrow();
    expect(
      database
        .prepare(
          'SELECT id, scan_record_id, authoring_state, sync_status FROM field_reports',
        )
        .get(),
    ).toEqual({
      id: '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
      scan_record_id: '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2',
      authoring_state: 'draft',
      sync_status: 'local_only',
    });
    database.close();
  });

  it('upgrades the Phase 0 database without deleting its seeded probe', () => {
    const database = openDatabase();
    database.exec(migration0);
    database
      .prepare('INSERT INTO compatibility_probe (id, created_at) VALUES (?, ?)')
      .run(1, '2026-07-25T00:00:00.000Z');

    database.exec(migration1);

    expect(
      database.prepare('SELECT id, created_at FROM compatibility_probe').get(),
    ).toEqual({
      id: 1,
      created_at: '2026-07-25T00:00:00.000Z',
    });
    expect(
      database
        .prepare(
          "SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'scan_records'",
        )
        .get(),
    ).toEqual({ count: 1 });

    database.close();
  });

  it('enforces value constraints and cascades child rows', () => {
    const database = openDatabase();
    applyLatest(database);

    const insertRecord = database.prepare(`
      INSERT INTO scan_records (
        id, managed_image_uri, image_source_type, predicted_label, confidence,
        checklist_consistency, model_version, preprocess_ms, inference_ms,
        total_ms, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const values = [
      '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2',
      'file:///caneguard/scan-images/2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2.jpg',
      'camera',
      'rust',
      0.8,
      'consistent',
      'v0.1-baseline',
      5,
      8,
      13,
      '2026-07-25T00:00:00.000Z',
      '2026-07-25T00:00:00.000Z',
    ] as const;

    insertRecord.run(...values);
    database
      .prepare(
        'INSERT INTO scan_class_scores (scan_record_id, label, score) VALUES (?, ?, ?)',
      )
      .run(values[0], 'rust', 0.8);

    expect(() =>
      insertRecord.run(
        values[0],
        values[1],
        values[2],
        values[3],
        1.1,
        values[5],
        values[6],
        values[7],
        values[8],
        values[9],
        values[10],
        values[11],
      ),
    ).toThrow();

    database.prepare('DELETE FROM scan_records WHERE id = ?').run(values[0]);

    expect(
      database.prepare('SELECT count(*) AS count FROM scan_class_scores').get(),
    ).toEqual({ count: 0 });
    database.close();
  });

  it('stores a null follow-up outcome but still rejects unknown values', () => {
    const database = openDatabase();
    applyLatest(database);
    applyFieldSurveyMigrations(database);
    database.exec(migration27);
    const insert = database.prepare(`
      INSERT INTO field_validation_completions (
        id, owner_identity, assignment_id, report_uuid, field_observation,
        field_finding, action_taken, follow_up_outcome, visited_at, gps_outcome,
        gps_attempted_at, created_at, updated_at
      ) VALUES (?, 'o', ?, 'r', 'obs', 'fin', 'act', ?, 't', 'unavailable', 't', 't', 't')
    `);
    insert.run('c1', 'a1', null);
    expect(database.prepare('SELECT follow_up_outcome FROM field_validation_completions').get()).toEqual({
      follow_up_outcome: null,
    });
    expect(() => insert.run('c2', 'a2', 'bogus')).toThrow();
    database.close();
  });

  it('defaults follow-up outcome when an existing completion crosses the migration', () => {
    const database = openDatabase();
    applyLatest(database);
    database.prepare(`
      INSERT INTO field_validation_completions (
        id, owner_identity, assignment_id, report_uuid, field_observation,
        field_finding, action_taken, visited_at, gps_outcome, gps_attempted_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'completion-legacy',
      'owner-legacy',
      'assignment-legacy',
      'report-legacy',
      'observation',
      'finding',
      'action',
      '2026-09-01T00:00:00.000Z',
      'unavailable',
      '2026-09-01T00:00:00.000Z',
      '2026-09-01T00:00:00.000Z',
      '2026-09-01T00:00:00.000Z',
    );
    database.exec(migration15);
    expect(database.prepare('SELECT follow_up_outcome FROM field_validation_completions').get()).toEqual({
      follow_up_outcome: 'unable_to_determine',
    });
    database.close();
  });

  it('drops the assignment checkpoint version when the office-case projection lands', () => {
    const database = openDatabase();
    applyLatest(database);
    database.exec(readMigration('0031_gorgeous_ben_grimm.sql'));
    const insertCheckpoint = database.prepare(`
      INSERT INTO sync_checkpoints (
        owner_identity, feed, version, total, truncated, page_count, sync_before, fetched_at
      ) VALUES (?, ?, ?, 3, 0, 1, '2026-11-10T00:00:00.000Z', '2026-11-10T00:00:00.000Z')
    `);
    insertCheckpoint.run('owner-1', 'assignments', 'v-downloaded-without-projection');
    insertCheckpoint.run('owner-1', 'notifications', 'v-notifications');

    database.exec(readMigration('0032_office_case_projection.sql'));

    expect(
      database.prepare('SELECT feed, version FROM sync_checkpoints ORDER BY feed').all(),
    ).toEqual([
      { feed: 'assignments', version: null },
      { feed: 'notifications', version: 'v-notifications' },
    ]);
    database.close();
  });

  it('marks reports sent before farmer-link receipts as not recorded, and nothing else', () => {
    const database = openDatabase();
    const tags = migrationBundle.journal.entries.map((entry: { tag: string }) => entry.tag);
    const upTo0047 = tags.slice(0, tags.indexOf('0048_farmer_link_legacy_marker'));
    for (const tag of upTo0047) database.exec(readMigration(`${tag}.sql`));
    for (const id of ['legacy', 'legacy-rejected', 'linked', 'no-farmer', 'pending']) {
      insertScanRecord(database, id);
    }
    const FARMER = '0b6f5a3e-4d6a-4a83-9f1e-3f6d2c1a9b10';
    const insert = database.prepare(`
      INSERT INTO field_reports (
        id, scan_record_id, observed_at, created_at, updated_at, authoring_state, sync_status,
        farmer_user_uuid, farmer_user_name, farmer_link_status, farmer_link_reason_code, farmer_link_rejected_at
      ) VALUES (?, ?, '2026-07-25T00:00:00.000Z', '2026-07-25T00:00:00.000Z', '2026-07-25T00:00:00.000Z',
        ?, ?, ?, 'Ana', ?, ?, ?)
    `);
    database.exec('PRAGMA foreign_keys = OFF');
    const rows: [string, string, string, string | null, string | null, string | null, string | null][] = [
      ['legacy', 'finalized', 'synced', FARMER, null, null, null],
      ['legacy-rejected', 'finalized', 'synced', FARMER, null, null, '2026-07-26T00:00:00.000Z'],
      ['linked', 'finalized', 'synced', FARMER, 'linked', null, null],
      ['no-farmer', 'finalized', 'synced', null, null, null, null],
      ['pending', 'finalized', 'pending', FARMER, null, null, null],
    ];
    for (const [id, authoring, sync, farmer, status, reason, rejectedAt] of rows) {
      insert.run(id, id, authoring, sync, farmer, status, reason, rejectedAt);
    }

    database.exec(readMigration('0048_farmer_link_legacy_marker.sql'));

    // A report this build syncs afterwards with no receipt carries its own marker.
    database
      .prepare("UPDATE field_reports SET sync_status = 'synced', farmer_link_reason_code = 'receipt_missing' WHERE id = 'pending'")
      .run();
    type Row = { id: string } & NonNullable<Parameters<typeof farmerLinkStateOf>[0]>;
    const result = database
      .prepare(
        'SELECT id, sync_status AS syncStatus, farmer_user_uuid AS farmerUserUuid, farmer_link_status AS farmerLinkStatus, farmer_link_reason_code AS farmerLinkReasonCode, farmer_link_rejected_at AS farmerLinkRejectedAt FROM field_reports',
      )
      .all() as unknown as Row[];
    const states = Object.fromEntries(result.map((row) => [row.id, farmerLinkStateOf(row)]));
    expect(states).toEqual({
      legacy: 'not_recorded',
      'legacy-rejected': 'rejected',
      linked: 'linked',
      'no-farmer': null,
      pending: 'unconfirmed',
    });
    database.close();
  });

  it('keeps the bundled migration module aligned with the journal and SQL files', () => {
    const consumedMigrations = migrationJournal.entries.map((entry) => {
      const key = `m${String(entry.idx).padStart(4, '0')}`;
      const sql = migrationBundle.migrations[key];

      expect(typeof sql).toBe('string');
      return {
        sql: sql.replaceAll('--> statement-breakpoint', ''),
        tag: entry.tag,
      };
    });

    expect(consumedMigrations.map(({ tag }) => tag)).toEqual([
      '0000_complex_johnny_blaze',
      '0001_loving_amazoness',
      '0002_talented_kat_farrell',
      '0003_careful_marauders',
      '0004_sour_namora',
      '0005_tricky_the_santerians',
      '0006_curvy_piledriver',
      '0007_familiar_old_lace',
      '0008_field_validation_assignments',
      '0009_scope_field_validation_assignment_cache_by_owner',
      '0010_numerous_princess_powerful',
      '0011_tidy_meteorite',
      '0012_dapper_sumo',
      '0013_v1_local_scan_migration',
      '0014_safe_songbird',
      '0015_sour_riptide',
      '0016_nervous_gateway',
      '0017_silky_rick_jones',
      '0018_notification_advisory_content_cache',
      '0019_add_field_surveys',
      '0020_nasty_captain_midlands',
      '0021_field_survey_affected_areas',
      '0022_peaceful_titania',
      '0023_affected_area_waypoints',
      '0024_active_affected_waypoints',
      '0025_field_survey_author_role',
      '0026_scan_follow_up_check',
      '0027_loud_rachel_grey',
      '0028_field_report_survey_link',
      '0029_scan_personal_place',
      '0030_field_validation_snapshot_skipped',
      '0031_gorgeous_ben_grimm',
      '0032_office_case_projection',
      '0033_notification_seen_outbox',
      '0034_authority_workflow_status',
      '0035_authority_status_redownload',
      '0036_net3_report_provenance',
      '0037_net3_survey_provenance',
      '0038_net3_visit_provenance',
      '0039_field_map_label_outline',
      '0040_aerial_check_brief',
      '0041_aerial_check_outbox',
      '0042_farmer_care_loop',
      '0043_measured_zero_plot_area',
      '0044_detail_requests',
      '0045_notification_phase2_state',
      '0046_farmer_user_link',
      '0047_farmer_link_receipt',
      '0048_farmer_link_legacy_marker',
      '0049_cane_truckload_cross_check',
      '0050_detail_response_outcomes',
      '0051_follow_up_case_rounds',
      '0052_scan_saved_for_report',
      '0053_scan_card_id',
      '0054_farmer_inquiry_photos',
      '0055_farmer_inquiry_photo_refusal',
      '0056_farmer_followup_responses',
    ]);
    expect(Object.keys(migrationBundle.migrations)).toEqual([
      'm0000',
      'm0001',
      'm0002',
      'm0003',
      'm0004',
      'm0005',
      'm0006',
      'm0007',
      'm0008',
      'm0009',
      'm0010',
      'm0011',
      'm0012',
      'm0013',
      'm0014',
      'm0015',
      'm0016',
      'm0017',
      'm0018',
      'm0019',
      'm0020',
      'm0021',
      'm0022',
      'm0023',
      'm0024',
      'm0025',
      'm0026',
      'm0027',
      'm0028',
      'm0029',
      'm0030',
      'm0031',
      'm0032',
      'm0033',
      'm0034',
      'm0035',
      'm0036',
      'm0037',
      'm0038',
      'm0039',
      'm0040',
      'm0041',
      'm0042',
      'm0043',
      'm0044',
      'm0045',
      'm0046',
      'm0047',
      'm0048',
      'm0049',
      'm0050',
      'm0051',
      'm0052',
      'm0053',
      'm0054',
      'm0055',
      'm0056',
    ]);
    expect(consumedMigrations.map(({ sql }) => sql)).toEqual([
      migration0,
      migration1,
      migration2,
      migration3,
      migration4,
      migration5,
      migration6,
      migration7,
      migration8,
      migration9,
      migration10,
      migration11,
      migration12,
      migration13,
      migration14,
      migration15,
      migration16,
      migration17,
      migration18,
      migration19,
      migration20,
      readMigration('0021_field_survey_affected_areas.sql'),
      readMigration('0022_peaceful_titania.sql'),
      readMigration('0023_affected_area_waypoints.sql'),
      readMigration('0024_active_affected_waypoints.sql'),
      migration25,
      readMigration('0026_scan_follow_up_check.sql'),
      migration27,
      readMigration('0028_field_report_survey_link.sql'),
      readMigration('0029_scan_personal_place.sql'),
      readMigration('0030_field_validation_snapshot_skipped.sql'),
      readMigration('0031_gorgeous_ben_grimm.sql'),
      readMigration('0032_office_case_projection.sql'),
      readMigration('0033_notification_seen_outbox.sql'),
      readMigration('0034_authority_workflow_status.sql'),
      readMigration('0035_authority_status_redownload.sql'),
      readMigration('0036_net3_report_provenance.sql'),
      readMigration('0037_net3_survey_provenance.sql'),
      readMigration('0038_net3_visit_provenance.sql'),
      readMigration('0039_field_map_label_outline.sql'),
      readMigration('0040_aerial_check_brief.sql'),
      readMigration('0041_aerial_check_outbox.sql'),
      readMigration('0042_farmer_care_loop.sql'),
      readMigration('0043_measured_zero_plot_area.sql'),
      readMigration('0044_detail_requests.sql'),
      readMigration('0045_notification_phase2_state.sql'),
      readMigration('0046_farmer_user_link.sql'),
      readMigration('0047_farmer_link_receipt.sql'),
      readMigration('0048_farmer_link_legacy_marker.sql'),
      readMigration('0049_cane_truckload_cross_check.sql'),
      readMigration('0050_detail_response_outcomes.sql'),
      readMigration('0051_follow_up_case_rounds.sql'),
      readMigration('0052_scan_saved_for_report.sql'),
      readMigration('0053_scan_card_id.sql'),
      readMigration('0054_farmer_inquiry_photos.sql'),
      readMigration('0055_farmer_inquiry_photo_refusal.sql'),
      readMigration('0056_farmer_followup_responses.sql'),
    ]);
  });
});
