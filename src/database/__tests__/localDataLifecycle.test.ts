import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DatabaseSync,
  type SQLInputValue,
  type StatementSync,
} from 'node:sqlite';

import { drizzle } from 'drizzle-orm/expo-sqlite';
import type { SQLiteDatabase, SQLiteStatement } from 'expo-sqlite';

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { CaneGuardDatabase } from '@/database/database';
import {
  clearCachedOfficeDataForOwner,
  clearLocalDataForOwner,
  getLocalDataRemovalPreview,
  purgeExpiredLocalData,
} from '@/database/localDataLifecycle';
import * as schema from '@/database/schema';
import { holdLiveScanImage, releaseLiveScanImage } from '@/features/records/services/liveScanImages';
import { lastAdvisoryRefreshAt } from '@/features/farmer-care/services/advisoryRefreshClock';
import { getAerialUploadPhotoDirectory } from '@/features/assignments/services/aerialPhotoStorage';
import { getFieldValidationPhotoDirectory } from '@/features/assignments/services/fieldValidationPhotoStorage';
import { getOwnerMobileDataStore } from '@/features/mobile-data/data/mobileDataStore';
import { getManagedScanImageDirectory } from '@/features/records/services/scanImageStorage';

const mockFsFiles = new Map<string, { size: number }>();
const mockFsDirectories = new Set<string>();

jest.mock('expo-file-system', () => {
  function joinParts(parts: unknown[]): string {
    const values = parts.map((part) =>
      typeof part === 'string' ? part : (part as { uri: string }).uri,
    );
    const [first, ...rest] = values;
    return [
      first.replace(/\/+$/, ''),
      ...rest.map((value) => value.replace(/^\/+|\/+$/g, '')),
    ]
      .filter(Boolean)
      .join('/');
  }

  class MockFile {
    readonly uri: string;

    constructor(...parts: unknown[]) {
      this.uri = joinParts(parts);
    }

    get exists() {
      return mockFsFiles.has(this.uri);
    }

    delete() {
      if (!mockFsFiles.delete(this.uri)) {
        throw new Error('File missing.');
      }
    }
  }

  class MockDirectory {
    readonly uri: string;

    constructor(...parts: unknown[]) {
      this.uri = joinParts(parts);
    }

    get exists() {
      return mockFsDirectories.has(this.uri);
    }

    create() {
      mockFsDirectories.add(this.uri);
    }

    delete() {
      const prefix = `${this.uri}/`;
      mockFsDirectories.delete(this.uri);
      for (const uri of [...mockFsFiles.keys()]) {
        if (uri.startsWith(prefix)) mockFsFiles.delete(uri);
      }
    }

    list() {
      if (!mockFsDirectories.has(this.uri)) {
        throw new Error('Directory missing.');
      }
      const prefix = `${this.uri}/`;
      return [...mockFsFiles.keys()]
        .filter(
          (uri) =>
            uri.startsWith(prefix) && !uri.slice(prefix.length).includes('/'),
        )
        .map((uri) => new MockFile(uri));
    }
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: { document: new MockDirectory('file:///documents') },
  };
});

const OWNER_ID = 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17';
const OTHER_OWNER_ID = '51214146-7439-48e0-aef4-d0e003f194b4';
const NOW = '2026-10-01T00:00:00.000Z';
const OLD = '2026-01-01T00:00:00.000Z';
const RECENT = '2026-09-01T00:00:00.000Z';

const MIGRATIONS = [
  '0000_complex_johnny_blaze.sql',
  '0001_loving_amazoness.sql',
  '0002_talented_kat_farrell.sql',
  '0003_careful_marauders.sql',
  '0004_sour_namora.sql',
  '0005_tricky_the_santerians.sql',
  '0006_curvy_piledriver.sql',
  '0007_familiar_old_lace.sql',
  '0008_field_validation_assignments.sql',
  '0009_scope_field_validation_assignment_cache_by_owner.sql',
  '0010_numerous_princess_powerful.sql',
  '0011_tidy_meteorite.sql',
  '0012_dapper_sumo.sql',
  '0013_v1_local_scan_migration.sql',
    '0014_safe_songbird.sql',
  '0015_sour_riptide.sql',
  '0016_nervous_gateway.sql',
  '0017_silky_rick_jones.sql',
  '0018_notification_advisory_content_cache.sql',
  '0019_add_field_surveys.sql',
  '0020_nasty_captain_midlands.sql',
  '0021_field_survey_affected_areas.sql',
  '0022_peaceful_titania.sql',
  '0023_affected_area_waypoints.sql',
  '0024_active_affected_waypoints.sql',
  '0025_field_survey_author_role.sql',
  '0026_scan_follow_up_check.sql',
  '0028_field_report_survey_link.sql',
  '0029_scan_personal_place.sql',
  '0052_scan_saved_for_report.sql', '0053_scan_card_id.sql', '0054_farmer_inquiry_photos.sql',
  '0030_field_validation_snapshot_skipped.sql',
  '0031_gorgeous_ben_grimm.sql',
  '0032_office_case_projection.sql',
  '0033_notification_seen_outbox.sql',
  '0034_authority_workflow_status.sql',
  '0035_authority_status_redownload.sql',
  '0036_net3_report_provenance.sql',
  '0037_net3_survey_provenance.sql',
  '0038_net3_visit_provenance.sql',
  '0039_field_map_label_outline.sql',
  '0040_aerial_check_brief.sql',
  '0051_follow_up_case_rounds.sql',
  '0041_aerial_check_outbox.sql',
  '0042_farmer_care_loop.sql',
  '0043_measured_zero_plot_area.sql',
  '0044_detail_requests.sql',
  '0045_notification_phase2_state.sql',
  '0046_farmer_user_link.sql',
  '0047_farmer_link_receipt.sql',
  '0049_cane_truckload_cross_check.sql',
  '0048_farmer_link_legacy_marker.sql',
  '0055_farmer_inquiry_photo_refusal.sql',
  '0056_farmer_followup_responses.sql',
] as const;

function readMigration(filename: string): string {
  return readFileSync(join(process.cwd(), 'drizzle', filename), 'utf8').replaceAll(
    '--> statement-breakpoint',
    '',
  );
}

function openTestDatabase(): { database: CaneGuardDatabase; native: DatabaseSync } {
  const native = new DatabaseSync(':memory:');
  native.exec('PRAGMA foreign_keys = ON');
  for (const migration of MIGRATIONS) {
    native.exec(readMigration(migration));
  }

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

function insertScan(
  native: DatabaseSync,
  id: string,
  ownerIdentity: string,
  syncStatus: 'local_only' | 'pending' | 'synced' | 'syncing',
  createdAt: string,
): void {
  native
    .prepare(`
      INSERT INTO scan_records (
        id, owner_identity, managed_image_uri, image_source_type,
        predicted_label, confidence, checklist_consistency, model_version,
        preprocess_ms, inference_ms, total_ms, sync_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      id,
      ownerIdentity,
      `${getManagedScanImageDirectory(ownerIdentity).uri}/${id}.jpg`,
      'camera',
      'rust',
      0.8,
      'consistent',
      'v0.1-baseline',
      5,
      8,
      13,
      syncStatus,
      createdAt,
      createdAt,
    );
}

function insertReport(
  native: DatabaseSync,
  id: string,
  scanRecordId: string,
  ownerIdentity: string,
  updatedAt: string,
): void {
  native
    .prepare(`
      INSERT INTO field_reports (
        id, scan_record_id, authoring_state, submitter_identity,
        submitter_role, observed_at, sync_status, created_at, updated_at
      ) VALUES (?, ?, 'finalized', ?, 'field_reporter', ?, 'synced', ?, ?)
    `)
    .run(id, scanRecordId, ownerIdentity, updatedAt, updatedAt, updatedAt);
}

function insertAssignment(
  native: DatabaseSync,
  id: string,
  ownerIdentity: string,
  updatedAt: string,
): void {
  native
    .prepare(`
      INSERT INTO field_validation_assignments (
        id, owner_identity, report_uuid, report_client_uuid, reference_code,
        submitter_uuid, submitter_name, assignee_uuid, assignee_name,
        submitter_is_assignee, field_validation_state, assigned_at, updated_at,
        cached_at, barangay, captured_at, submitted_at, predicted_label, confidence
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'assigned', ?, ?, ?, ?, ?, ?, 'rust', 0.8)
    `)
    .run(
      id,
      ownerIdentity,
      `${id}-report`,
      `${id}-client`,
      `REF-${id}`,
      ownerIdentity,
      'Field Reporter',
      ownerIdentity,
      'Field Reporter',
      updatedAt,
      updatedAt,
      updatedAt,
      'Wawa',
      updatedAt,
      updatedAt,
    );
}

function insertCompletion(
  native: DatabaseSync,
  id: string,
  ownerIdentity: string,
  createdAt: string,
): void {
  native
    .prepare(`
      INSERT INTO field_validation_completions (
        id, owner_identity, assignment_id, report_uuid, field_observation,
        field_finding, action_taken, visited_at, gps_outcome, gps_attempted_at,
        fresh_photo_uri, created_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, 'observation', 'finding', 'action', ?, 'unavailable', ?, ?, ?, ?, 'synced')
    `)
    .run(
      id,
      ownerIdentity,
      `${id}-assignment`,
      `${id}-report`,
      createdAt,
      createdAt,
      `${getFieldValidationPhotoDirectory(ownerIdentity).uri}/${id}.jpg`,
      createdAt,
      createdAt,
    );
}

function insertNotification(
  native: DatabaseSync,
  id: string,
  ownerIdentity: string,
  cachedAt: string,
): void {
  native
    .prepare(`
      INSERT INTO notifications_cache (
        id, owner_identity, event_type, title, message, is_read, cached_at
      ) VALUES (?, ?, 'assignment.updated', 'Title', 'Message', 0, ?)
    `)
    .run(id, ownerIdentity, cachedAt);
}

function insertSurvey(
  native: DatabaseSync,
  clientUuid: string,
  ownerIdentity: string,
  status: 'pending' | 'synced',
  updatedAt: string,
): void {
  native.prepare(`
    INSERT INTO field_surveys (
      client_uuid, owner_identity, district_code, waypoints_json, captured_at,
      status, created_at, updated_at
    ) VALUES (?, ?, 'D-01', '[]', ?, ?, ?, ?)
  `).run(clientUuid, ownerIdentity, updatedAt, status, updatedAt, updatedAt);
}

function insertLocalDraft(
  native: DatabaseSync,
  ownerIdentity: string,
  kind: 'scan' | 'field_report' | 'field_validation',
  draftKey: string,
  updatedAt: string,
): void {
  native
    .prepare(`
      INSERT INTO local_drafts (
        owner_identity, kind, draft_key, version, payload_json, created_at, updated_at
      ) VALUES (?, ?, ?, 1, '{}', ?, ?)
    `)
    .run(ownerIdentity, kind, draftKey, updatedAt, updatedAt);
}

function countRows(
  native: DatabaseSync,
  table: string,
  ownerIdentity: string,
  ownerColumn = 'owner_identity',
): number {
  const row = native
    .prepare(`SELECT count(*) AS count FROM ${table} WHERE ${ownerColumn} = ?`)
    .get(ownerIdentity) as { count?: number } | undefined;
  return Number(row?.count ?? 0);
}

describe('local data lifecycle', () => {
  beforeEach(() => {
    mockFsFiles.clear();
    mockFsDirectories.clear();
  });

  it('purges only old synchronized data for the requested owner', async () => {
    const { database, native } = openTestDatabase();
    const oldScanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
    const recentScanId = 'c863a5af-e9ad-44fe-a0dc-73f9d3436cac';
    const pendingScanId = '51214146-7439-48e0-aef4-d0e003f194b4';
    const localScanId = '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e';
    const otherScanId = 'd4f6c5e6-9c02-4d4e-8e8b-42e0c85df0fb';

    insertScan(native, oldScanId, OWNER_ID, 'synced', OLD);
    insertReport(native, `${oldScanId}-report`, oldScanId, OWNER_ID, OLD);
    insertScan(native, recentScanId, OWNER_ID, 'synced', RECENT);
    insertScan(native, pendingScanId, OWNER_ID, 'pending', OLD);
    insertScan(native, localScanId, OWNER_ID, 'local_only', OLD);
    insertScan(native, otherScanId, OTHER_OWNER_ID, 'synced', OLD);
    insertReport(native, `${otherScanId}-report`, otherScanId, OTHER_OWNER_ID, OLD);

    insertAssignment(native, '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed3', OWNER_ID, OLD);
    insertAssignment(native, 'c863a5af-e9ad-44fe-a0dc-73f9d3436ca0', OTHER_OWNER_ID, OLD);
    insertCompletion(native, '7ea3e6f0-b893-4fd3-b414-0b797e62ec81', OWNER_ID, OLD);
    insertCompletion(native, 'd4f6c5e6-9c02-4d4e-8e8b-42e0c85df0f1', OTHER_OWNER_ID, OLD);
    insertNotification(native, '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed4', OWNER_ID, OLD);
    insertNotification(native, 'c863a5af-e9ad-44fe-a0dc-73f9d3436ca1', OTHER_OWNER_ID, OLD);
    insertSurvey(native, 'survey-expired', OWNER_ID, 'synced', OLD);
    insertSurvey(native, 'survey-pending', OWNER_ID, 'pending', OLD);
    insertSurvey(native, 'survey-other', OTHER_OWNER_ID, 'synced', OLD);

    const result = await purgeExpiredLocalData(
      database,
      OWNER_ID,
      new Date(NOW),
    );

    expect(result.imageCleanupErrors).toEqual([]);
    expect(
      native
        .prepare('SELECT id FROM scan_records ORDER BY id')
        .all()
        .map((row) => row.id),
    ).toEqual([localScanId, otherScanId, pendingScanId, recentScanId].sort());
    expect(countRows(native, 'field_reports', OWNER_ID, 'submitter_identity')).toBe(0);
    expect(countRows(native, 'field_reports', OTHER_OWNER_ID, 'submitter_identity')).toBe(1);
    expect(countRows(native, 'field_validation_completions', OWNER_ID)).toBe(0);
    expect(countRows(native, 'field_validation_completions', OTHER_OWNER_ID)).toBe(1);
    expect(countRows(native, 'field_validation_assignments', OWNER_ID)).toBe(0);
    expect(countRows(native, 'field_validation_assignments', OTHER_OWNER_ID)).toBe(1);
    expect(countRows(native, 'notifications_cache', OWNER_ID)).toBe(0);
    expect(countRows(native, 'notifications_cache', OTHER_OWNER_ID)).toBe(1);
    expect(countRows(native, 'field_surveys', OWNER_ID)).toBe(1);
    expect(countRows(native, 'field_surveys', OTHER_OWNER_ID)).toBe(1);
    expect(native.prepare('SELECT client_uuid FROM field_surveys WHERE owner_identity = ?').get(OWNER_ID)).toEqual({ client_uuid: 'survey-pending' });
    expect(result.deletedRows).toBeGreaterThanOrEqual(6);
    native.close();
  });

  it('clears every local table and image reference only for the requested owner', async () => {
    const { database, native } = openTestDatabase();
    const ownerScanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
    const otherScanId = 'c863a5af-e9ad-44fe-a0dc-73f9d3436cac';

    insertScan(native, ownerScanId, OWNER_ID, 'pending', OLD);
    insertReport(native, `${ownerScanId}-report`, ownerScanId, OWNER_ID, OLD);
    insertAssignment(native, '51214146-7439-48e0-aef4-d0e003f194b4', OWNER_ID, OLD);
    insertCompletion(native, '7ea3e6f0-b893-4fd3-b414-0b797e62ec81', OWNER_ID, OLD);
    insertNotification(native, 'd4f6c5e6-9c02-4d4e-8e8b-42e0c85df0fb', OWNER_ID, OLD);

    insertScan(native, otherScanId, OTHER_OWNER_ID, 'pending', OLD);
    insertAssignment(native, '51214146-7439-48e0-aef4-d0e003f194b4', OTHER_OWNER_ID, OLD);
    insertCompletion(native, '7ea3e6f0-b893-4fd3-b414-0b797e62ec82', OTHER_OWNER_ID, OLD);
    insertNotification(native, 'd4f6c5e6-9c02-4d4e-8e8b-42e0c85df0fc', OTHER_OWNER_ID, OLD);
    insertSurvey(native, 'survey-owner', OWNER_ID, 'pending', OLD);
    insertSurvey(native, 'survey-other', OTHER_OWNER_ID, 'pending', OLD);

    const result = await clearLocalDataForOwner(database, OWNER_ID);

    expect(result.imageCleanupErrors).toEqual([]);
    expect(result.deletedRows).toBeGreaterThanOrEqual(5);
    expect(countRows(native, 'scan_records', OWNER_ID)).toBe(0);
    expect(countRows(native, 'field_reports', OWNER_ID, 'submitter_identity')).toBe(0);
    expect(countRows(native, 'field_validation_assignments', OWNER_ID)).toBe(0);
    expect(countRows(native, 'field_validation_completions', OWNER_ID)).toBe(0);
    expect(countRows(native, 'notifications_cache', OWNER_ID)).toBe(0);
    expect(countRows(native, 'scan_records', OTHER_OWNER_ID)).toBe(1);
    expect(countRows(native, 'field_validation_assignments', OTHER_OWNER_ID)).toBe(1);
    expect(countRows(native, 'field_validation_completions', OTHER_OWNER_ID)).toBe(1);
    expect(countRows(native, 'notifications_cache', OTHER_OWNER_ID)).toBe(1);
    expect(countRows(native, 'field_surveys', OWNER_ID)).toBe(0);
    expect(countRows(native, 'field_surveys', OTHER_OWNER_ID)).toBe(1);
    native.close();
  });

  it('routine cleanup removes only re-downloadable office data', async () => {
    const { database, native } = openTestDatabase();
    const scanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';

    insertScan(native, scanId, OWNER_ID, 'pending', OLD);
    insertReport(native, `${scanId}-report`, scanId, OWNER_ID, OLD);
    insertAssignment(native, '51214146-7439-48e0-aef4-d0e003f194b4', OWNER_ID, OLD);
    insertCompletion(native, '7ea3e6f0-b893-4fd3-b414-0b797e62ec81', OWNER_ID, OLD);
    insertNotification(native, 'd4f6c5e6-9c02-4d4e-8e8b-42e0c85df0fb', OWNER_ID, OLD);
    insertSurvey(native, 'survey-pending', OWNER_ID, 'pending', OLD);
    insertLocalDraft(native, OWNER_ID, 'field_report', `${scanId}-report`, OLD);
    insertLocalDraft(native, OWNER_ID, 'scan', 'current', OLD);
    insertLocalDraft(native, OWNER_ID, 'field_validation', 'visit-1', OLD);
    insertAssignment(native, 'c863a5af-e9ad-44fe-a0dc-73f9d3436ca0', OTHER_OWNER_ID, OLD);
    insertNotification(native, 'c863a5af-e9ad-44fe-a0dc-73f9d3436ca1', OTHER_OWNER_ID, OLD);

    const officeMedia = (owner: string) => `file:///documents/caneguard/office-media/${owner}`;
    for (const owner of [OWNER_ID, OTHER_OWNER_ID]) {
      mockFsDirectories.add(officeMedia(owner));
      mockFsFiles.set(`${officeMedia(owner)}/case.report.v1.jpg`, { size: 10 });
      native
        .prepare(
          `INSERT INTO sync_checkpoints (owner_identity, feed, version, total, truncated, page_count, sync_before, fetched_at)
           VALUES (?, 'assignments', 'v-1', 1, 0, 1, ?, ?)`,
        )
        .run(owner, OLD, OLD);
      native
        .prepare('INSERT INTO field_validation_assignment_snapshots (owner_identity, skipped_count) VALUES (?, 2)')
        .run(owner);
    }

    const result = await clearCachedOfficeDataForOwner(database, OWNER_ID);

    expect(result.deletedRows).toBe(2);
    // Downloaded case photos, the sync checkpoint and the skipped-count snapshot go with the rows.
    expect(mockFsFiles.has(`${officeMedia(OWNER_ID)}/case.report.v1.jpg`)).toBe(false);
    expect(countRows(native, 'sync_checkpoints', OWNER_ID)).toBe(0);
    expect(countRows(native, 'field_validation_assignment_snapshots', OWNER_ID)).toBe(0);
    expect(mockFsFiles.has(`${officeMedia(OTHER_OWNER_ID)}/case.report.v1.jpg`)).toBe(true);
    expect(countRows(native, 'sync_checkpoints', OTHER_OWNER_ID)).toBe(1);
    expect(countRows(native, 'field_validation_assignment_snapshots', OTHER_OWNER_ID)).toBe(1);
    // Everything unsent, drafted, or already captured stays exactly as it was.
    expect(countRows(native, 'scan_records', OWNER_ID)).toBe(1);
    expect(countRows(native, 'field_reports', OWNER_ID, 'submitter_identity')).toBe(1);
    expect(countRows(native, 'field_validation_completions', OWNER_ID)).toBe(1);
    expect(countRows(native, 'field_surveys', OWNER_ID)).toBe(1);
    expect(countRows(native, 'local_drafts', OWNER_ID)).toBe(3);
    // Only the re-downloadable caches were cleared.
    expect(countRows(native, 'field_validation_assignments', OWNER_ID)).toBe(0);
    expect(countRows(native, 'notifications_cache', OWNER_ID)).toBe(0);
    // Other owners are untouched.
    expect(countRows(native, 'field_validation_assignments', OTHER_OWNER_ID)).toBe(1);
    expect(countRows(native, 'notifications_cache', OTHER_OWNER_ID)).toBe(1);
    native.close();
  });

  it('previews every affected kind and reports an upload in flight', async () => {
    const { database, native } = openTestDatabase();
    const scanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';

    insertScan(native, scanId, OWNER_ID, 'syncing', OLD);
    insertReport(native, `${scanId}-report`, scanId, OWNER_ID, OLD);
    native
      .prepare('UPDATE field_reports SET sync_status = ? WHERE id = ?')
      .run('syncing', `${scanId}-report`);
    insertCompletion(native, '7ea3e6f0-b893-4fd3-b414-0b797e62ec81', OWNER_ID, OLD);
    insertSurvey(native, 'survey-pending', OWNER_ID, 'pending', OLD);
    insertAssignment(native, '51214146-7439-48e0-aef4-d0e003f194b4', OWNER_ID, OLD);
    insertLocalDraft(native, OWNER_ID, 'scan', 'current', OLD);

    const preview = getLocalDataRemovalPreview(database, OWNER_ID);

    expect(preview).toMatchObject({
      assignments: 1,
      boundaries: 1,
      draftCheckpoints: 1,
      reports: 1,
      scans: 1,
      uploadInFlight: true,
      unsentBoundaries: 1,
      visits: 1,
    });
    expect(preview.totalUnsent).toBeGreaterThan(0);
    expect(preview.totalRecords).toBe(6);
    native.close();
  });

  it('refuses permanent removal while an upload is in flight', async () => {
    const { database, native } = openTestDatabase();
    const scanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
    insertScan(native, scanId, OWNER_ID, 'pending', OLD);
    insertReport(native, `${scanId}-report`, scanId, OWNER_ID, OLD);
    native.prepare('UPDATE field_reports SET sync_status = ? WHERE id = ?').run('syncing', `${scanId}-report`);

    await expect(clearLocalDataForOwner(database, OWNER_ID)).rejects.toThrow(
      /Wait for it to finish/,
    );
    expect(countRows(native, 'field_reports', OWNER_ID, 'submitter_identity')).toBe(1);
    native.close();
  });

  // CAW-143 review: a pending response photo that cannot be invalidated could return, so removal must say so.
  it('reports incomplete removal when a pending response photo cannot be invalidated', async () => {
    const { database, native } = openTestDatabase();
    await AsyncStorage.setItem('@caneguard/pending-picker-launch', JSON.stringify({ flow: 'respond', owner: OWNER_ID, inquiryId: 'inquiry', roundId: 'round', token: 'dead-process' }));
    const original = jest.mocked(AsyncStorage.removeItem).getMockImplementation();
    jest.mocked(AsyncStorage.removeItem).mockImplementation(async (key: string) => { if (key === '@caneguard/pending-picker-launch') throw new Error('storage busy'); return original ? original(key) : undefined; });
    const result = await clearLocalDataForOwner(database, OWNER_ID).finally(() => { jest.mocked(AsyncStorage.removeItem).mockImplementation(original as never); });
    expect(result.imageCleanupErrors).toHaveLength(1);
    expect(result.imageCleanupErrors[0].message).toMatch(/pending response photo/);
    native.close();
  });

  it('refuses a confirmation whose counts changed and keeps the records', async () => {
    const { database, native } = openTestDatabase();
    const scanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
    insertScan(native, scanId, OWNER_ID, 'pending', OLD);
    insertReport(native, `${scanId}-report`, scanId, OWNER_ID, OLD);

    const stalePreview = getLocalDataRemovalPreview(database, OWNER_ID);
    insertLocalDraft(native, OWNER_ID, 'field_report', `${scanId}-report`, OLD);

    await expect(
      clearLocalDataForOwner(database, OWNER_ID, {
        expectedPreview: stalePreview,
      }),
    ).rejects.toThrow(/confirm again/);
    expect(countRows(native, 'scan_records', OWNER_ID)).toBe(1);
    expect(countRows(native, 'field_reports', OWNER_ID, 'submitter_identity')).toBe(1);
    expect(countRows(native, 'local_drafts', OWNER_ID)).toBe(1);
    native.close();
  });

  it('removes draft checkpoints with the confirmed owner records', async () => {
    const { database, native } = openTestDatabase();
    insertLocalDraft(native, OWNER_ID, 'field_report', 'report-1', OLD);
    insertLocalDraft(native, OTHER_OWNER_ID, 'field_report', 'report-2', OLD);

    const preview = getLocalDataRemovalPreview(database, OWNER_ID);
    expect(preview.draftCheckpoints).toBe(1);
    await clearLocalDataForOwner(database, OWNER_ID, {
      expectedPreview: preview,
    });

    expect(countRows(native, 'local_drafts', OWNER_ID)).toBe(0);
    expect(countRows(native, 'local_drafts', OTHER_OWNER_ID)).toBe(1);
    native.close();
  });
  it('counts saved draft checkpoints and unsent scans as unsent work', async () => {
    const { database, native } = openTestDatabase();
    const scanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
    insertScan(native, scanId, OWNER_ID, 'local_only', NOW);
    insertLocalDraft(native, OWNER_ID, 'scan', 'current', NOW);

    const preview = getLocalDataRemovalPreview(database, OWNER_ID);

    expect(preview.scans).toBe(1);
    expect(preview.unsentScans).toBe(1);
    expect(preview.draftCheckpoints).toBe(1);
    expect(preview.totalUnsent).toBe(2);
    native.close();
  });

  it('counts a saved scan from its linked report status instead of the scan row', async () => {
    const { database, native } = openTestDatabase();
    const sentScanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
    const unsentScanId = '11111111-1111-4111-8111-111111111111';
    insertScan(native, sentScanId, OWNER_ID, 'local_only', NOW);
    insertReport(native, `${sentScanId}-report`, sentScanId, OWNER_ID, NOW);
    insertScan(native, unsentScanId, OWNER_ID, 'local_only', NOW);
    insertReport(native, `${unsentScanId}-report`, unsentScanId, OWNER_ID, NOW);
    native
      .prepare('UPDATE field_reports SET sync_status = ? WHERE id = ?')
      .run('failed', `${unsentScanId}-report`);

    const preview = getLocalDataRemovalPreview(database, OWNER_ID);

    expect(preview.scans).toBe(2);
    expect(preview.unsentScans).toBe(1);
    expect(preview.finalizedUnsentReports).toBe(1);
    expect(preview.totalUnsent).toBe(2);
    native.close();
  });

  // Proves: an unremovable stored progress surfaces the storage error but the cleanup still finishes.
  it('surfaces an unremovable stored progress after finishing the image cleanup', async () => {
    const { database, native } = openTestDatabase();
    const scanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
    insertScan(native, scanId, OWNER_ID, 'local_only', NOW);
    const scanDirectory = getManagedScanImageDirectory(OWNER_ID);
    mockFsDirectories.add(scanDirectory.uri);
    mockFsFiles.set(`${scanDirectory.uri}/${scanId}.jpg`, { size: 10 });
    // `jest.spyOn` over the AsyncStorage jest mock returns that same mock, so a
    // `mockRestore()` here would wipe the base implementation for later tests.
    jest
      .mocked(AsyncStorage.getAllKeys)
      .mockRejectedValueOnce(new Error('storage unavailable'));

    await expect(clearLocalDataForOwner(database, OWNER_ID)).rejects.toMatchObject({
      code: 'DELETE_FAILED',
    });

    expect(mockFsFiles.has(`${scanDirectory.uri}/${scanId}.jpg`)).toBe(false);
    native.close();
  });

  // Proves: the cached clear still drops the downloaded rows and resets the in-memory cache.
  it('surfaces an unremovable stored progress from the cached clear after resetting the cache', async () => {
    const { database, native } = openTestDatabase();
    insertNotification(native, 'd4f6c5e6-9c02-4d4e-8e8b-42e0c85df0fb', OWNER_ID, OLD);
    const generationBefore = getOwnerMobileDataStore(database, OWNER_ID).generation;
    // `jest.spyOn` over the AsyncStorage jest mock returns that same mock, so a
    // `mockRestore()` here would wipe the base implementation for later tests.
    jest
      .mocked(AsyncStorage.getAllKeys)
      .mockRejectedValueOnce(new Error('storage unavailable'));

    await expect(clearCachedOfficeDataForOwner(database, OWNER_ID)).rejects.toMatchObject({
      code: 'DELETE_FAILED',
    });

    expect(countRows(native, 'notifications_cache', OWNER_ID)).toBe(0);
    expect(getOwnerMobileDataStore(database, OWNER_ID).generation).toBeGreaterThan(
      generationBefore,
    );
    native.close();
  });

  it('the routine purge sweeps an orphaned scan image but spares one the app still shows', async () => {
    const { database, native } = openTestDatabase();
    const scanDirectory = getManagedScanImageDirectory(OWNER_ID);
    mockFsDirectories.add(scanDirectory.uri);
    const orphan = `${scanDirectory.uri}/11111111-1111-4111-8111-111111111111.jpg`;
    const live = `${scanDirectory.uri}/22222222-2222-4222-8222-222222222222.jpg`;
    mockFsFiles.set(orphan, { size: 10 });
    mockFsFiles.set(live, { size: 10 });
    holdLiveScanImage(live);

    await purgeExpiredLocalData(database, OWNER_ID, new Date(NOW));
    expect(mockFsFiles.has(orphan)).toBe(false);
    expect(mockFsFiles.has(live)).toBe(true);

    releaseLiveScanImage(live);
    await purgeExpiredLocalData(database, OWNER_ID, new Date(NOW));
    expect(mockFsFiles.has(live)).toBe(false);
    native.close();
  });

  it('removes leftover owner images that no record or draft names any more', async () => {
    const { database, native } = openTestDatabase();
    const scanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
    insertScan(native, scanId, OWNER_ID, 'local_only', NOW);
    const scanDirectory = getManagedScanImageDirectory(OWNER_ID);
    const photoDirectory = getFieldValidationPhotoDirectory(OWNER_ID);
    mockFsDirectories.add(scanDirectory.uri);
    mockFsDirectories.add(photoDirectory.uri);
    mockFsFiles.set(`${scanDirectory.uri}/${scanId}.jpg`, { size: 10 });
    mockFsFiles.set(`${scanDirectory.uri}/11111111-1111-4111-8111-111111111111.jpg`, { size: 10 });
    mockFsFiles.set(`${photoDirectory.uri}/abandoned-visit.jpg`, { size: 10 });

    const result = await clearLocalDataForOwner(database, OWNER_ID);

    expect(result.imageCleanupErrors).toEqual([]);
    expect(mockFsFiles.has(`${scanDirectory.uri}/${scanId}.jpg`)).toBe(false);
    expect(mockFsFiles.has(`${scanDirectory.uri}/11111111-1111-4111-8111-111111111111.jpg`)).toBe(false);
    expect(mockFsFiles.has(`${photoDirectory.uri}/abandoned-visit.jpg`)).toBe(false);
    native.close();
  });

  it('purges an expired scan with its synced report and photo even though the scan is local_only', async () => {
    const { database, native } = openTestDatabase();
    const sentScanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
    const recentSentScanId = 'c863a5af-e9ad-44fe-a0dc-73f9d3436cac';
    const unsentScanId = '51214146-7439-48e0-aef4-d0e003f194b4';
    insertScan(native, sentScanId, OWNER_ID, 'local_only', OLD);
    insertReport(native, `${sentScanId}-report`, sentScanId, OWNER_ID, OLD);
    insertScan(native, recentSentScanId, OWNER_ID, 'local_only', RECENT);
    insertReport(native, `${recentSentScanId}-report`, recentSentScanId, OWNER_ID, RECENT);
    insertScan(native, unsentScanId, OWNER_ID, 'local_only', OLD);
    const scanDirectory = getManagedScanImageDirectory(OWNER_ID);
    mockFsDirectories.add(scanDirectory.uri);
    for (const id of [sentScanId, recentSentScanId, unsentScanId]) {
      mockFsFiles.set(`${scanDirectory.uri}/${id}.jpg`, { size: 10 });
    }

    const result = await purgeExpiredLocalData(database, OWNER_ID, new Date(NOW));

    expect(result.imageCleanupErrors).toEqual([]);
    expect(
      native.prepare('SELECT id FROM scan_records ORDER BY id').all().map((row) => row.id),
    ).toEqual([recentSentScanId, unsentScanId].sort());
    expect(
      native.prepare('SELECT scan_record_id FROM field_reports').all().map((row) => row.scan_record_id),
    ).toEqual([recentSentScanId]);
    expect(mockFsFiles.has(`${scanDirectory.uri}/${sentScanId}.jpg`)).toBe(false);
    expect(mockFsFiles.has(`${scanDirectory.uri}/${recentSentScanId}.jpg`)).toBe(true);
    expect(mockFsFiles.has(`${scanDirectory.uri}/${unsentScanId}.jpg`)).toBe(true);
    native.close();
  });

  it('never deletes an expired synced report while its scan survives', async () => {
    const { database, native } = openTestDatabase();
    const scanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
    insertScan(native, scanId, OWNER_ID, 'local_only', RECENT);
    insertReport(native, `${scanId}-report`, scanId, OWNER_ID, OLD);

    await purgeExpiredLocalData(database, OWNER_ID, new Date(NOW));

    expect(countRows(native, 'scan_records', OWNER_ID)).toBe(1);
    expect(countRows(native, 'field_reports', OWNER_ID, 'submitter_identity')).toBe(1);
    native.close();
  });

  it('keeps images that a surviving scan record still names during retention purging', async () => {
    const { database, native } = openTestDatabase();
    const scanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
    insertScan(native, scanId, OWNER_ID, 'synced', RECENT);
    const scanDirectory = getManagedScanImageDirectory(OWNER_ID);
    const photoDirectory = getFieldValidationPhotoDirectory(OWNER_ID);
    mockFsDirectories.add(scanDirectory.uri);
    mockFsDirectories.add(photoDirectory.uri);
    mockFsFiles.set(`${scanDirectory.uri}/${scanId}.jpg`, { size: 10 });
    mockFsFiles.set(`${scanDirectory.uri}/11111111-1111-4111-8111-111111111111.jpg`, { size: 10 });

    const result = await purgeExpiredLocalData(database, OWNER_ID, new Date(NOW));

    expect(result.imageCleanupErrors).toEqual([]);
    expect(mockFsFiles.has(`${scanDirectory.uri}/${scanId}.jpg`)).toBe(true);
    expect(mockFsFiles.has(`${scanDirectory.uri}/11111111-1111-4111-8111-111111111111.jpg`)).toBe(false);
    native.close();
  });

  it('tracks, preserves when unsent, and cleans up aerial outbox uploads and photos on clear', async () => {
    const { database, native } = openTestDatabase();
    const aerialDir = getAerialUploadPhotoDirectory(OWNER_ID);
    const pendingPhoto = `${aerialDir.uri}/3fbd7f77-7d6b-4eb0-a1c7-b673f5a2f39f-pending.jpg`;
    mockFsDirectories.add(aerialDir.uri);
    mockFsFiles.set(pendingPhoto, { size: 50_000 });

    native
      .prepare(
        `INSERT INTO aerial_analysis_outbox (
          id, owner_identity, assignment_id, report_uuid, image_uri, image_mime_type,
          image_size_bytes, sync_status, sync_attempt_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        '11111111-1111-4111-8111-111111111111',
        OWNER_ID,
        '3fbd7f77-7d6b-4eb0-a1c7-b673f5a2f39f',
        '7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f',
        pendingPhoto,
        'image/jpeg',
        50_000,
        'pending',
        0,
        OLD,
        OLD,
      );

    // Purge retains pending aerial uploads past retention window.
    await purgeExpiredLocalData(database, OWNER_ID, new Date(NOW));
    expect(mockFsFiles.has(pendingPhoto)).toBe(true);
    expect(getLocalDataRemovalPreview(database, OWNER_ID).totalUnsent).toBe(1);

    // Full local data clear removes the outbox row and managed drone photo.
    await clearLocalDataForOwner(database, OWNER_ID);
    expect(mockFsFiles.has(pendingPhoto)).toBe(false);
    expect(getLocalDataRemovalPreview(database, OWNER_ID).totalRecords).toBe(0);
    native.close();
  });

  it('counts, preserves when unsent, and removes a farmer\'s requests and downloaded guidance', async () => {
    const { database, native } = openTestDatabase();
    const insertRequest = native.prepare(
      `INSERT INTO farmer_inquiries (
        id, owner_identity, scan_record_id, scan_chain_id, barangay, sync_status, remote_status,
        sync_attempt_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertRequest.run('f1111111-1111-4111-8111-111111111111', OWNER_ID, 'scan-1', 'scan-1', 'Aga', 'pending', null, 0, OLD, OLD);
    insertRequest.run('f2222222-2222-4222-8222-222222222222', OWNER_ID, 'scan-2', 'scan-2', 'Aga', 'synced', 'replied', 0, OLD, OLD);
    native
      .prepare(
        `INSERT INTO farmer_advisories (
          id, owner_identity, remote_id, headline_tl, headline_en, body_tl, body_en,
          published_at, expires_at, downloaded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('g1', OWNER_ID, 'adv-1', 'T', 'E', 'T', 'E', OLD, '2099-01-01T00:00:00.000Z', OLD);

    const preview = getLocalDataRemovalPreview(database, OWNER_ID);
    expect(preview).toMatchObject({ farmerRequests: 2, unsentFarmerRequests: 1, farmerAdvisories: 1, totalRecords: 3, totalUnsent: 1 });

    // Purge removes the answered request past retention and keeps the waiting one and live guidance.
    await purgeExpiredLocalData(database, OWNER_ID, new Date(NOW));
    expect(getLocalDataRemovalPreview(database, OWNER_ID)).toMatchObject({ farmerRequests: 1, farmerAdvisories: 1 });

    // Routine cleanup clears only what can be downloaded again.
    await clearCachedOfficeDataForOwner(database, OWNER_ID);
    expect(getLocalDataRemovalPreview(database, OWNER_ID)).toMatchObject({ farmerRequests: 1, farmerAdvisories: 0 });

    await clearLocalDataForOwner(database, OWNER_ID);
    expect(getLocalDataRemovalPreview(database, OWNER_ID).totalRecords).toBe(0);
    native.close();
  });
  it('counts and removes a remembered photo refusal with the request, never as a record of its own', async () => {
    const { database, native } = openTestDatabase();
    native
      .prepare(
        `INSERT INTO farmer_inquiries (
          id, owner_identity, scan_record_id, scan_chain_id, barangay, sync_status, remote_status,
          photo_refusal_code, sync_attempt_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('f3333333-3333-4333-8333-333333333333', OWNER_ID, 'scan-3', 'scan-3', 'Aga', 'synced', 'reviewing', 'PHOTO_LIMIT', 0, OLD, OLD);

    expect(getLocalDataRemovalPreview(database, OWNER_ID)).toMatchObject({ farmerRequests: 1, totalRecords: 1, totalUnsent: 0 });
    // Routine cache cleanup keeps the request, so the refusal stays with it.
    await clearCachedOfficeDataForOwner(database, OWNER_ID);
    expect(native.prepare('SELECT photo_refusal_code AS c FROM farmer_inquiries').get()).toEqual({ c: 'PHOTO_LIMIT' });

    await clearLocalDataForOwner(database, OWNER_ID);
    expect(native.prepare('SELECT count(*) AS n FROM farmer_inquiries').get()).toEqual({ n: 0 });
    expect(getLocalDataRemovalPreview(database, OWNER_ID).totalRecords).toBe(0);
    native.close();
  });
  it('resets the guidance refresh clock on a cached clear and also the home barangay on a full removal', async () => {
    const { database, native } = openTestDatabase();
    const barangayKey = `caneguard.farmer.homeBarangay.${OWNER_ID}`;
    await AsyncStorage.setItem(barangayKey, JSON.stringify({ barangay: 'Aga', pushPending: false }));
    lastAdvisoryRefreshAt.set(OWNER_ID, Date.now());

    await clearCachedOfficeDataForOwner(database, OWNER_ID);
    expect(lastAdvisoryRefreshAt.size).toBe(0);
    expect(await AsyncStorage.getItem(barangayKey)).not.toBeNull();

    lastAdvisoryRefreshAt.set(OWNER_ID, Date.now());
    await clearLocalDataForOwner(database, OWNER_ID);
    expect(lastAdvisoryRefreshAt.size).toBe(0);
    expect(await AsyncStorage.getItem(barangayKey)).toBeNull();
    native.close();
  });
});
