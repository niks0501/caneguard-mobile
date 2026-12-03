import { SYNC_TRANSITIONS } from '@/features/sync/domain/outboxState';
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
import { LEGACY_UNASSIGNED_OWNER_IDENTITY } from '@/database/ownerIdentity';
import { StorageError } from '@/database/errors';
import * as schema from '@/database/schema';
import { getSubmissionImageUri } from '@/features/records/services/scanImageStorage';
import {
  clearLocationUnavailable,
  createOrGetFieldReportDraft,
  deleteFieldReportDraft,
  finalizeFieldReport,
  findFieldReportById,
  findFieldReportByScanRecordId,
  findScanRecordIdForCase,
  hasFieldReportOwnedByAnotherSubmitter,
  saveGpsCapture,
  saveFieldReportDraft,
  saveManualMapLocation,
  setLocationUnavailable,
} from '@/features/reports/data/fieldReportRepository';
import { ApiTransportError } from '@/features/shared/api/apiClient';
import { farmerLinkStateOf } from '@/features/reports/domain/linkedFarmer';
import { readFarmerLinkOutcome } from '@/features/sync/api/mobileReportsApi';
import { syncFieldReport } from '@/features/sync/services/syncFieldReport';
import {
  createFieldReportSyncRepository,
  countUnsyncedFieldReports,
  findFieldReportUploadRecord,
  findFieldReportSyncCandidates,
  markFieldReportFailed,
  markFieldReportPending,
  markFieldReportSynced,
  markFieldReportSyncing,
} from '@/features/reports/data/fieldReportSyncRepository';
import {
  findOwnedFieldSurvey,
  queueAttachedFieldSurvey,
  saveFieldSurveyDraft,
  updateFieldSurveySyncResult,
} from '@/features/surveys/data/fieldSurveyRepository';
import type { SurveyWaypoint } from '@/features/surveys/domain/fieldSurvey';

const SCAN_ID = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
const REPORT_ID = '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e';
const SECOND_REPORT_ID = '51214146-7439-48e0-aef4-d0e003f194b4';
const OBSERVED_AT = '2026-07-25T05:30:00.000Z';
const CREATED_AT = '2026-08-10T01:00:00.000Z';
const SUBMITTER_ID = 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17';
const OTHER_SUBMITTER_ID = '51214146-7439-48e0-aef4-d0e003f194b4';
const IMAGE_EXISTS = {
  imageExists: () => true,
  prepareSubmissionImage: async (input: { sourceUri: string }) => ({
    artifact: {
      mimeType: 'image/jpeg' as const,
      sizeBytes: 4096,
      uri: input.sourceUri,
    },
    created: false,
    requiresPersistence: true,
  }),
};

function createDraftInput(id = REPORT_ID) {
  return {
    id,
    scanRecordId: SCAN_ID,
    createdAt: CREATED_AT,
    submitterIdentity: SUBMITTER_ID,
    submitterRole: 'field_reporter' as const,
  };
}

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
  for (const migration of [
    '0000_complex_johnny_blaze.sql',
    '0001_loving_amazoness.sql',
    '0002_talented_kat_farrell.sql',
    '0003_careful_marauders.sql',
    '0004_sour_namora.sql',
    '0005_tricky_the_santerians.sql',
    '0006_curvy_piledriver.sql',
    '0007_familiar_old_lace.sql',
    '0012_dapper_sumo.sql',
    '0013_v1_local_scan_migration.sql',
    '0014_safe_songbird.sql',
    '0019_add_field_surveys.sql',
    '0021_field_survey_affected_areas.sql',
    '0022_peaceful_titania.sql',
    '0023_affected_area_waypoints.sql',
    '0024_active_affected_waypoints.sql',
    '0025_field_survey_author_role.sql',
    '0026_scan_follow_up_check.sql',
    '0028_field_report_survey_link.sql',
    '0029_scan_personal_place.sql',
    '0052_scan_saved_for_report.sql', '0053_scan_card_id.sql',
    '0034_authority_workflow_status.sql',
    '0036_net3_report_provenance.sql',
    '0037_net3_survey_provenance.sql',
    '0039_field_map_label_outline.sql',
    '0042_farmer_care_loop.sql',
    '0043_measured_zero_plot_area.sql',
    '0046_farmer_user_link.sql',
    '0047_farmer_link_receipt.sql',
    '0049_cane_truckload_cross_check.sql',
  ]) {
    native.exec(readMigration(migration));
  }
  native
    .prepare(`
      INSERT INTO scan_records (
        id, owner_identity, managed_image_uri, image_source_type, predicted_label, confidence,
        checklist_consistency, model_version, preprocess_ms, inference_ms,
        total_ms, source_width, source_height, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      SCAN_ID,
      SUBMITTER_ID,
      `file:///caneguard/scan-images/${SCAN_ID}.jpg`,
      'camera',
      'rust',
      0.8,
      'consistent',
      'v1.0-mobilenetv2',
      5,
      8,
      13,
      1200,
      900,
      OBSERVED_AT,
      OBSERVED_AT,
    );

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

function insertCompleteClassScores(native: DatabaseSync): void {
  const insert = native.prepare(
    'INSERT INTO scan_class_scores (scan_record_id, label, score) VALUES (?, ?, ?)',
  );
  insert.run(SCAN_ID, 'healthy', 0.1);
  insert.run(SCAN_ID, 'mosaic', 0.1);
  insert.run(SCAN_ID, 'rust', 0.8);
  insert.run(SCAN_ID, 'smut', 0);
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

describe('Field Report draft repository', () => {
  it('creates an incomplete, local-only Draft from a completed Scan Record', async () => {
    const { database, native } = openTestDatabase();

    await expect(
      createOrGetFieldReportDraft(database, createDraftInput()),
    ).resolves.toMatchObject({
      id: REPORT_ID,
      scanRecordId: SCAN_ID,
      authoringState: 'draft',
      farmerOrFarmOwnerName: null,
      barangay: null,
      province: 'Batangas',
      municipality: 'Nasugbu',
      observedAt: OBSERVED_AT,
      submittedAt: null,
      syncStatus: 'local_only',
      submitterIdentity: SUBMITTER_ID,
      submitterRole: 'field_reporter',
    });
    expect(
      native.prepare('SELECT count(*) AS count FROM scan_records').get(),
    ).toEqual({ count: 1 });
    native.close();
  });

  it('persists partial edits without changing identity or observation time', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());

    const saved = await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      farmerOrFarmOwnerName: '  Maria Santos  ',
      barangay: '  Lumbangan  ',
      updatedAt: '2026-08-10T01:05:00.000Z',
    });
    const reopened = await findFieldReportById(database, REPORT_ID, SUBMITTER_ID);

    expect(saved).toMatchObject({
      id: REPORT_ID,
      farmerOrFarmOwnerName: 'Maria Santos',
      barangay: 'Lumbangan',
      observedAt: OBSERVED_AT,
      syncStatus: 'local_only',
    });
    expect(reopened).toEqual(saved);
    expect(
      native.prepare('SELECT created_at, updated_at FROM scan_records').get(),
    ).toEqual({ created_at: OBSERVED_AT, updated_at: OBSERVED_AT });
    native.close();
  });

  it('reuses the same Draft when creation is requested again for one scan', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());

    await expect(
      createOrGetFieldReportDraft(database, {
        ...createDraftInput(SECOND_REPORT_ID),
        createdAt: '2026-08-10T02:00:00.000Z',
      }),
    ).resolves.toMatchObject({ id: REPORT_ID, createdAt: CREATED_AT });
    await expect(
      findFieldReportByScanRecordId(database, SCAN_ID, SUBMITTER_ID),
    ).resolves.toMatchObject({ id: REPORT_ID });
    expect(
      native.prepare('SELECT count(*) AS count FROM field_reports').get(),
    ).toEqual({ count: 1 });
    native.close();
  });

  it('keeps an existing Draft owned by its authenticated submitter', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());

    await expect(
      findFieldReportByScanRecordId(database, SCAN_ID, OTHER_SUBMITTER_ID),
    ).resolves.toBeNull();
    await expect(
      hasFieldReportOwnedByAnotherSubmitter(database, SCAN_ID, SUBMITTER_ID),
    ).resolves.toBe(false);
    await expect(
      hasFieldReportOwnedByAnotherSubmitter(
        database,
        SCAN_ID,
        OTHER_SUBMITTER_ID,
      ),
    ).resolves.toBe(false);
    await expect(
      createOrGetFieldReportDraft(database, {
        ...createDraftInput(SECOND_REPORT_ID),
        submitterIdentity: OTHER_SUBMITTER_ID,
      }),
    ).rejects.toMatchObject<Partial<StorageError>>({
      code: 'RECORD_NOT_FOUND',
    });
    await expect(
      saveFieldReportDraft(database, REPORT_ID, OTHER_SUBMITTER_ID, {
        barangay: 'Lumbangan',
        updatedAt: '2026-08-10T01:05:00.000Z',
      }),
    ).rejects.toMatchObject<Partial<StorageError>>({
      code: 'FIELD_REPORT_NOT_FOUND',
    });
    native.close();
  });

  it('rejects a report for a nonexistent Scan Record', async () => {
    const { database, native } = openTestDatabase();

    await expect(
      createOrGetFieldReportDraft(database, {
        ...createDraftInput(),
        scanRecordId: SECOND_REPORT_ID,
      }),
    ).rejects.toMatchObject<Partial<StorageError>>({ code: 'RECORD_NOT_FOUND' });
    native.close();
  });

  it('upgrades an older unsent scan under its original client identity', async () => {
    const { database, native } = openTestDatabase();
    native
      .prepare("UPDATE scan_records SET sync_status = 'failed' WHERE id = ?")
      .run(SCAN_ID);

    await expect(
      createOrGetFieldReportDraft(database, createDraftInput()),
    ).resolves.toMatchObject({
      id: SCAN_ID,
      scanRecordId: SCAN_ID,
      authoringState: 'draft',
      syncStatus: 'local_only',
    });
    native.close();
  });

  it('prevents resubmitting a scan synchronized by an older app version', async () => {
    const { database, native } = openTestDatabase();
    native
      .prepare(
        "UPDATE scan_records SET sync_status = 'synced', remote_id = 'legacy-remote-id' WHERE id = ?",
      )
      .run(SCAN_ID);

    await expect(
      createOrGetFieldReportDraft(database, createDraftInput()),
    ).rejects.toMatchObject<Partial<StorageError>>({ code: 'UPDATE_FAILED' });
    expect(
      native.prepare('SELECT count(*) AS count FROM field_reports').get(),
    ).toEqual({ count: 0 });
    native.close();
  });

  it('persists resolved GPS provenance without changing Draft fields or scan evidence', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      farmerOrFarmOwnerName: 'Maria Santos',
      barangay: 'Lumbangan',
      updatedAt: '2026-08-10T01:03:00.000Z',
    });

    const saved = await saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
      accuracy: 4.2,
      capturedAt: '2026-08-10T01:04:00.000Z',
      latitude: 14.0667,
      longitude: 120.6319,
      outcome: 'resolved',
      updatedAt: '2026-08-10T01:04:01.000Z',
    });

    expect(saved).toMatchObject({
      farmerOrFarmOwnerName: 'Maria Santos',
      barangay: 'Lumbangan',
      locationSource: 'gps',
      finalLatitude: 14.0667,
      finalLongitude: 120.6319,
      gpsAccuracy: 4.2,
      gpsAttemptAccuracy: 4.2,
      gpsCaptureOutcome: 'resolved',
      authoringState: 'draft',
      syncStatus: 'local_only',
    });
    expect(native.prepare('SELECT predicted_label, confidence FROM scan_records').get()).toEqual({
      predicted_label: 'rust',
      confidence: 0.8,
    });
    native.close();
  });

  it('sets final coordinates while retaining poor GPS attempt evidence and outcome', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());

    await expect(
      saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
        accuracy: 38,
        capturedAt: '2026-08-10T01:04:00.000Z',
        latitude: 14.0667,
        longitude: 120.6319,
        outcome: 'low_accuracy',
        updatedAt: '2026-08-10T01:04:01.000Z',
      }),
    ).resolves.toMatchObject({
      finalLatitude: 14.0667,
      finalLongitude: 120.6319,
      gpsAccuracy: 38,
      locationSource: 'gps',
      gpsAttemptAccuracy: 38,
      gpsCaptureOutcome: 'low_accuracy',
    });
    native.close();
  });

  it('retries a poor reading into resolved GPS on the same Draft identity', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      barangay: 'Lumbangan',
      updatedAt: '2026-08-10T01:03:00.000Z',
    });
    await saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
      accuracy: 38,
      capturedAt: '2026-08-10T01:04:00.000Z',
      latitude: 14.066,
      longitude: 120.631,
      outcome: 'low_accuracy',
      updatedAt: '2026-08-10T01:04:01.000Z',
    });

    await expect(
      saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
        accuracy: 4,
        capturedAt: '2026-08-10T01:05:00.000Z',
        latitude: 14.0667,
        longitude: 120.6319,
        outcome: 'resolved',
        updatedAt: '2026-08-10T01:05:01.000Z',
      }),
    ).resolves.toMatchObject({
      id: REPORT_ID,
      barangay: 'Lumbangan',
      gpsCaptureOutcome: 'resolved',
      gpsAttemptAccuracy: 4,
      gpsAccuracy: 4,
      locationSource: 'gps',
    });
    native.close();
  });

  it('keeps a saved GPS fix when a retry reports a less accurate reading', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
      accuracy: 8,
      capturedAt: '2026-08-10T01:04:00.000Z',
      latitude: 14.066,
      longitude: 120.631,
      outcome: 'low_accuracy',
      updatedAt: '2026-08-10T01:04:01.000Z',
    });

    await expect(
      saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
        accuracy: 12,
        capturedAt: '2026-08-10T01:05:00.000Z',
        latitude: 14.0667,
        longitude: 120.6319,
        outcome: 'low_accuracy',
        updatedAt: '2026-08-10T01:05:01.000Z',
      }),
    ).resolves.toMatchObject({
      finalLatitude: 14.066,
      finalLongitude: 120.631,
      gpsAccuracy: 8,
      locationSource: 'gps',
      gpsAttemptLatitude: 14.0667,
      gpsAttemptLongitude: 120.6319,
      gpsAttemptAccuracy: 12,
      gpsAttemptedAt: '2026-08-10T01:05:00.000Z',
      gpsCaptureOutcome: 'low_accuracy',
    });
    native.close();
  });

  it.each(['permission_denied', 'unavailable', 'error'] as const)(
    'records %s without deleting existing Draft content',
    async (outcome) => {
      const { database, native } = openTestDatabase();
      await createOrGetFieldReportDraft(database, createDraftInput());
      await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
        farmerOrFarmOwnerName: 'Maria Santos',
        updatedAt: '2026-08-10T01:03:00.000Z',
      });

      await expect(
        saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
          capturedAt: '2026-08-10T01:04:00.000Z',
          outcome,
          updatedAt: '2026-08-10T01:04:01.000Z',
        }),
      ).resolves.toMatchObject({
        farmerOrFarmOwnerName: 'Maria Santos',
        gpsCaptureOutcome: outcome,
        finalLatitude: null,
        locationSource: null,
      });
      native.close();
    },
  );

  it('stores a manual pin on the same Draft without rewriting prior GPS evidence', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
      accuracy: 38,
      capturedAt: '2026-08-10T01:04:00.000Z',
      latitude: 14.0667,
      longitude: 120.6319,
      outcome: 'low_accuracy',
      updatedAt: '2026-08-10T01:04:01.000Z',
    });

    const saved = await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });
    const reopened = await findFieldReportById(database, REPORT_ID, SUBMITTER_ID);

    expect(saved).toMatchObject({
      id: REPORT_ID,
      authoringState: 'draft',
      finalLatitude: 14.071,
      finalLongitude: 120.635,
      gpsAccuracy: null,
      locationSource: 'manual_map',
      manualLocationSelectedAt: '2026-08-10T02:00:00.000Z',
      gpsAttemptLatitude: 14.0667,
      gpsAttemptLongitude: 120.6319,
      gpsAttemptAccuracy: 38,
      gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
      gpsCaptureOutcome: 'low_accuracy',
    });
    expect(reopened).toEqual(saved);
    native.close();
  });

  it('drops a late GPS reading that started before a manual location was chosen', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });

    const saved = await saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
      accuracy: 4.2,
      capturedAt: '2026-08-10T03:00:00.000Z',
      startedAt: '2026-08-10T01:59:00.000Z',
      latitude: 14.0667,
      longitude: 120.6319,
      outcome: 'resolved',
      updatedAt: '2026-08-10T03:00:05.000Z',
    });

    // The newer manual choice wins; the stale reading is never applied.
    expect(saved).toMatchObject({
      finalLatitude: 14.071,
      finalLongitude: 120.635,
      locationSource: 'manual_map',
      gpsAccuracy: null,
      manualLocationSelectedAt: '2026-08-10T02:00:00.000Z',
    });
    native.close();
  });

  it('applies a GPS reading when the Draft has not changed since the attempt started', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());

    await expect(
      saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
        accuracy: 4.2,
        capturedAt: '2026-08-10T03:00:00.000Z',
        startedAt: '2026-08-10T02:59:00.000Z',
        latitude: 14.0667,
        longitude: 120.6319,
        outcome: 'resolved',
        updatedAt: '2026-08-10T03:00:05.000Z',
      }),
    ).resolves.toMatchObject({
      finalLatitude: 14.0667,
      locationSource: 'gps',
      gpsAccuracy: 4.2,
    });
    native.close();
  });

  it('applies a GPS reading that returns after a form-only draft save', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());

    await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      barangay: 'Lumbangan',
      farmerOrFarmOwnerName: 'Maria Santos',
      updatedAt: '2026-08-10T02:10:00.000Z',
    });

    await expect(
      saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
        accuracy: 4.2,
        capturedAt: '2026-08-10T03:00:00.000Z',
        startedAt: '2026-08-10T02:00:00.000Z',
        latitude: 14.0667,
        longitude: 120.6319,
        outcome: 'resolved',
        updatedAt: '2026-08-10T03:00:05.000Z',
      }),
    ).resolves.toMatchObject({
      farmerOrFarmOwnerName: 'Maria Santos',
      finalLatitude: 14.0667,
      locationSource: 'gps',
    });
    native.close();
  });

  it('clears manual provenance when a resolved GPS capture replaces the final location', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });

    await expect(
      saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
        accuracy: 4.2,
        capturedAt: '2026-08-10T03:00:00.000Z',
        latitude: 14.0667,
        longitude: 120.6319,
        outcome: 'resolved',
        updatedAt: '2026-08-10T03:00:01.000Z',
      }),
    ).resolves.toMatchObject({
      finalLatitude: 14.0667,
      finalLongitude: 120.6319,
      locationSource: 'gps',
      manualLocationSelectedAt: null,
    });
    native.close();
  });

  it('keeps latest fields on the same Draft when strict finalization fails', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());

    const result = await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: '',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      IMAGE_EXISTS,
    );

    expect(result).toMatchObject({
      status: 'invalid',
      missingRequirements: ['barangay', 'final_coordinates', 'location_source'],
      report: {
        id: REPORT_ID,
        authoringState: 'draft',
        farmerOrFarmOwnerName: 'Maria Santos',
        submittedAt: null,
        syncStatus: 'local_only',
      },
    });
    await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
      farmerOrFarmOwnerName: 'Maria Santos',
      observedAt: OBSERVED_AT,
      submittedAt: null,
    });
    native.close();
  });

  it('keeps latest province and municipality on the Draft when finalization is invalid, and keeps stored ones when omitted or blank', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    const base = {
      farmerOrFarmOwnerName: 'Maria Santos',
      affectedAreaHectares: 0.5,
      affectedPortionPercent: 30,
      barangay: '',
      submittedAt: '2026-08-10T03:00:00.000Z',
      updatedAt: '2026-08-10T03:00:00.000Z',
    };

    await finalizeFieldReport(
      database, REPORT_ID, SUBMITTER_ID,
      { ...base, province: ' Laguna ', municipality: 'Calamba' },
      IMAGE_EXISTS,
    );
    await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
      province: 'Laguna',
      municipality: 'Calamba',
    });

    await finalizeFieldReport(database, REPORT_ID, SUBMITTER_ID, { ...base, province: '  ', municipality: '' }, IMAGE_EXISTS);
    await finalizeFieldReport(database, REPORT_ID, SUBMITTER_ID, base, IMAGE_EXISTS);
    await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
      province: 'Laguna',
      municipality: 'Calamba',
    });
    native.close();
  });

  it('keeps entered Draft data when submission-image preparation fails', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });

    const result = await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: 'Lumbangan',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      {
        imageExists: () => true,
        prepareSubmissionImage: async () => {
          throw new StorageError(
            'IMAGE_PREPARATION_FAILED',
            'compression failed',
          );
        },
      },
    );

    expect(result).toMatchObject({
      status: 'invalid',
      missingRequirements: ['submission_image'],
      report: {
        authoringState: 'draft',
        farmerOrFarmOwnerName: 'Maria Santos',
        barangay: 'Lumbangan',
        submittedAt: null,
        syncStatus: 'local_only',
      },
    });
    expect(
      native
        .prepare(
          'SELECT authoring_state, farmer_or_farm_owner_name, barangay, submitted_at FROM field_reports',
        )
        .get(),
    ).toEqual({
      authoring_state: 'draft',
      farmer_or_farm_owner_name: 'Maria Santos',
      barangay: 'Lumbangan',
      submitted_at: null,
    });
    expect(
      native
        .prepare(
          `SELECT managed_image_uri, submission_image_uri,
                  submission_image_mime_type, submission_image_size_bytes
             FROM scan_records`,
        )
        .get(),
    ).toEqual({
      managed_image_uri: `file:///caneguard/scan-images/${SCAN_ID}.jpg`,
      submission_image_uri: null,
      submission_image_mime_type: null,
      submission_image_size_bytes: null,
    });
    native.close();
  });

  it('persists an oversized-image derivative before finalization', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });
    const prepareSubmissionImage = jest.fn(async (input: { sourceUri: string }) => ({
      artifact: {
        mimeType: 'image/jpeg' as const,
        sizeBytes: 2 * 1024 * 1024,
        uri: getSubmissionImageUri(SCAN_ID, SUBMITTER_ID),
      },
      created: true,
      requiresPersistence: true,
    }));

    const result = await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: 'Lumbangan',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      {
        imageExists: () => true,
        prepareSubmissionImage,
      },
    );

    expect(result).toMatchObject({
      status: 'finalized',
      report: { authoringState: 'finalized', syncStatus: 'pending' },
    });
    expect(prepareSubmissionImage).toHaveBeenCalledWith(
      expect.objectContaining({
        recordId: SCAN_ID,
        sourceUri: `file:///caneguard/scan-images/${SCAN_ID}.jpg`,
      }),
    );
    expect(
      native
        .prepare(
          'SELECT submission_image_uri, submission_image_mime_type, submission_image_size_bytes FROM scan_records',
        )
        .get(),
    ).toEqual({
      submission_image_uri: getSubmissionImageUri(SCAN_ID, SUBMITTER_ID),
      submission_image_mime_type: 'image/jpeg',
      submission_image_size_bytes: 2 * 1024 * 1024,
    });
    native.close();
  });

  it('finalizes a GPS-complete report locally with pending status for offline sync', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
      accuracy: 4.2,
      capturedAt: '2026-08-10T01:04:00.000Z',
      latitude: 14.0667,
      longitude: 120.6319,
      outcome: 'resolved',
      updatedAt: '2026-08-10T01:04:01.000Z',
    });

    await expect(
      finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        {
          farmerOrFarmOwnerName: 'Maria Santos',
          affectedAreaHectares: 0.5,
          affectedPortionPercent: 30,
          barangay: 'Lumbangan',
          submittedAt: '2026-08-10T03:00:00.000Z',
          updatedAt: '2026-08-10T03:00:00.000Z',
        },
        IMAGE_EXISTS,
      ),
    ).resolves.toMatchObject({
      status: 'finalized',
      report: {
        id: REPORT_ID,
        authoringState: 'finalized',
        locationSource: 'gps',
        gpsAccuracy: 4.2,
        observedAt: OBSERVED_AT,
        submittedAt: '2026-08-10T03:00:00.000Z',
        syncStatus: 'pending',
      },
    });
    await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
      id: REPORT_ID,
      authoringState: 'finalized',
      syncStatus: 'pending',
    });
    expect(native.prepare('SELECT count(*) AS count FROM field_reports').get()).toEqual({ count: 1 });
    expect(
      native
        .prepare(
          'SELECT submission_image_uri, submission_image_mime_type, submission_image_size_bytes FROM scan_records',
        )
        .get(),
    ).toEqual({
      submission_image_uri: `file:///caneguard/scan-images/${SCAN_ID}.jpg`,
      submission_image_mime_type: 'image/jpeg',
      submission_image_size_bytes: 4096,
    });
    native.close();
  });

  it('direct finalization replaces stale measurement values and reloads explicit provenance', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      affectedAreaHectares: 1.5,
      affectedAreaMeasurement: 'measured',
      affectedPortionPercent: 45,
      affectedPortionMeasurement: 'measured',
      barangay: 'Wawa',
      farmerOrFarmOwnerName: 'Maria Santos',
      updatedAt: '2026-08-10T01:05:00.000Z',
    });
    await saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
      accuracy: 4.2,
      capturedAt: '2026-08-10T01:04:00.000Z',
      latitude: 14.0667,
      longitude: 120.6319,
      outcome: 'resolved',
      updatedAt: '2026-08-10T01:04:01.000Z',
    });

    const result = await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
        barangay: 'Wawa',
        farmerOrFarmOwnerName: 'Maria Santos',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      IMAGE_EXISTS,
    );

    expect(result).toMatchObject({
      status: 'finalized',
      report: {
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedAreaMeasurementExplicit: true,
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
        affectedPortionMeasurementExplicit: true,
      },
    });
    expect(
      native.prepare(
        'SELECT affected_area_hectares, affected_area_measurement, affected_portion_percent, affected_portion_measurement FROM field_reports',
      ).get(),
    ).toEqual({
      affected_area_hectares: null,
      affected_area_measurement: 'not_measured',
      affected_portion_percent: null,
      affected_portion_measurement: 'not_measured',
    });
    await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
      affectedAreaHectares: null,
      affectedAreaMeasurement: 'not_measured',
      affectedAreaMeasurementExplicit: true,
      affectedPortionPercent: null,
      affectedPortionMeasurement: 'not_measured',
      affectedPortionMeasurementExplicit: true,
    });
    native.close();
  });

  it('direct finalization replaces explicit not-measured values with measured values', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      affectedAreaHectares: null,
      affectedAreaMeasurement: 'not_measured',
      affectedPortionPercent: null,
      affectedPortionMeasurement: 'not_measured',
      barangay: 'Wawa',
      farmerOrFarmOwnerName: 'Maria Santos',
      updatedAt: '2026-08-10T01:05:00.000Z',
    });
    await saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
      accuracy: 4.2,
      capturedAt: '2026-08-10T01:04:00.000Z',
      latitude: 14.0667,
      longitude: 120.6319,
      outcome: 'resolved',
      updatedAt: '2026-08-10T01:04:01.000Z',
    });

    await expect(
      finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        {
          affectedAreaHectares: 2.5,
          affectedAreaMeasurement: 'measured',
          affectedPortionPercent: 60,
          affectedPortionMeasurement: 'measured',
          barangay: 'Wawa',
          farmerOrFarmOwnerName: 'Maria Santos',
          submittedAt: '2026-08-10T03:00:00.000Z',
          updatedAt: '2026-08-10T03:00:00.000Z',
        },
        IMAGE_EXISTS,
      ),
    ).resolves.toMatchObject({
      status: 'finalized',
      report: {
        affectedAreaHectares: 2.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 60,
        affectedPortionMeasurement: 'measured',
      },
    });
    native.close();
  });

  it('finalizes an explicit not-measured report without a prior draft save', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
      accuracy: 4.2,
      capturedAt: '2026-08-10T01:04:00.000Z',
      latitude: 14.0667,
      longitude: 120.6319,
      outcome: 'resolved',
      updatedAt: '2026-08-10T01:04:01.000Z',
    });

    await expect(
      finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        {
          affectedAreaHectares: null,
          affectedAreaMeasurement: 'not_measured',
          affectedPortionPercent: null,
          affectedPortionMeasurement: 'not_measured',
          barangay: 'Wawa',
          farmerOrFarmOwnerName: 'Maria Santos',
          submittedAt: '2026-08-10T03:00:00.000Z',
          updatedAt: '2026-08-10T03:00:00.000Z',
        },
        IMAGE_EXISTS,
      ),
    ).resolves.toMatchObject({
      status: 'finalized',
      report: {
        affectedAreaMeasurement: 'not_measured',
        affectedPortionMeasurement: 'not_measured',
      },
    });
    native.close();
  });

  it('finalizes a manual-map-complete report with null GPS accuracy', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });

    const result = await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: 'Lumbangan',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      IMAGE_EXISTS,
    );

    expect(result).toMatchObject({
      status: 'finalized',
      report: {
        id: REPORT_ID,
        locationSource: 'manual_map',
        gpsAccuracy: null,
        manualLocationSelectedAt: '2026-08-10T02:00:00.000Z',
        observedAt: OBSERVED_AT,
        syncStatus: 'pending',
      },
    });
    native.close();
  });

  it('excludes Drafts from the upload queue', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());

    await expect(
      findFieldReportSyncCandidates(database, SUBMITTER_ID, 10, {
        districtCode: 'D-01',
        includeRetryableFailed: true,
      }),
    ).resolves.toEqual([]);
    await expect(countUnsyncedFieldReports(database, SUBMITTER_ID)).resolves.toBe(0);
    expect(native.prepare('SELECT sync_status FROM field_reports').get()).toEqual({
      sync_status: 'local_only',
    });
    native.close();
  });

  it('does not queue a report whose scan was quarantined during owner migration', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });
    await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: 'Lumbangan',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      IMAGE_EXISTS,
    );
    native
      .prepare('UPDATE scan_records SET owner_identity = ? WHERE id = ?')
      .run(LEGACY_UNASSIGNED_OWNER_IDENTITY, SCAN_ID);

    await expect(
      findFieldReportSyncCandidates(database, SUBMITTER_ID, 10, { districtCode: 'D-01' }),
    ).resolves.toEqual([]);
    native.close();
  });

  it('selects only due retryable failed reports for automatic synchronization', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });
    await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: 'Lumbangan',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      IMAGE_EXISTS,
    );

    await markFieldReportFailed(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      'NETWORK_REQUEST_FAILED',
      '2026-08-10T04:00:00.000Z',
    );
    await expect(
      findFieldReportSyncCandidates(database, SUBMITTER_ID, 10, {
        districtCode: 'D-01',
        failedBefore: '2026-08-10T05:00:00.000Z',
        includeRetryableFailed: true,
      }),
    ).resolves.toMatchObject([{ id: REPORT_ID, syncStatus: 'failed' }]);

    await markFieldReportFailed(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      'NETWORK_REQUEST_FAILED',
      '2026-08-10T05:30:00.000Z',
    );
    await expect(
      findFieldReportSyncCandidates(database, SUBMITTER_ID, 10, {
        districtCode: 'D-01',
        failedBefore: '2026-08-10T05:00:00.000Z',
        includeRetryableFailed: true,
      }),
    ).resolves.toEqual([]);

    await markFieldReportFailed(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      'API_VALIDATION_FAILED',
      '2026-08-10T03:00:00.000Z',
    );
    await expect(
      findFieldReportSyncCandidates(database, SUBMITTER_ID, 10, {
        districtCode: 'D-01',
        failedBefore: '2026-08-10T05:00:00.000Z',
        includeRetryableFailed: true,
      }),
    ).resolves.toEqual([]);
    native.close();
  });

  it('returns how many rows each guarded sync update changed', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });
    await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: 'Lumbangan',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      IMAGE_EXISTS,
    );

    // finalized + pending: a synced mark is refused, a syncing mark changes one row.
    await expect(
      markFieldReportSynced(database, REPORT_ID, SUBMITTER_ID, 'remote', '2026-08-10T04:00:00.000Z'),
    ).resolves.toBe(0);
    await expect(
      markFieldReportSyncing(database, REPORT_ID, SUBMITTER_ID, '2026-08-10T04:00:01.000Z'),
    ).resolves.toBe(1);
    await expect(
      markFieldReportSyncing(database, REPORT_ID, SUBMITTER_ID, '2026-08-10T04:00:02.000Z'),
    ).resolves.toBe(0);
    await expect(markFieldReportPending(database, REPORT_ID, SUBMITTER_ID)).resolves.toBe(0);
    await expect(
      markFieldReportFailed(database, REPORT_ID, OTHER_SUBMITTER_ID, 'X', '2026-08-10T04:00:03.000Z'),
    ).resolves.toBe(0);
    await expect(
      markFieldReportFailed(database, REPORT_ID, SUBMITTER_ID, 'NETWORK_UNAVAILABLE', '2026-08-10T04:00:04.000Z'),
    ).resolves.toBe(1);
    native.close();
  });

  it('declares the statuses each guarded sync update may start from', () => {
    expect(SYNC_TRANSITIONS).toEqual({
      pending: ['pending', 'failed'],
      syncing: ['pending', 'failed'],
      synced: ['syncing'],
      failed: ['pending', 'syncing', 'failed'],
    });
  });

  it('persists failure, retries the same finalized report, and retains scan evidence after success', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });
    await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: 'Lumbangan',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      IMAGE_EXISTS,
    );

    await expect(
      findFieldReportSyncCandidates(database, OTHER_SUBMITTER_ID, 10, { districtCode: 'D-01' }),
    ).resolves.toEqual([]);
    await expect(
      findFieldReportUploadRecord(database, REPORT_ID, OTHER_SUBMITTER_ID),
    ).rejects.toMatchObject<Partial<StorageError>>({
      code: 'FIELD_REPORT_NOT_FOUND',
    });
    await expect(
      findFieldReportSyncCandidates(database, SUBMITTER_ID, 10, { districtCode: 'D-01' }),
    ).resolves.toMatchObject([
      { id: REPORT_ID, scanRecordId: SCAN_ID, syncStatus: 'pending' },
    ]);
    await markFieldReportSyncing(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      '2026-08-10T04:00:00.000Z',
    );
    await markFieldReportFailed(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      'NETWORK_UNAVAILABLE',
      '2026-08-10T04:00:01.000Z',
    );
    await markFieldReportPending(database, REPORT_ID, SUBMITTER_ID);
    await markFieldReportSyncing(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      '2026-08-10T04:01:00.000Z',
    );
    await markFieldReportSynced(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      'server-report-uuid',
      '2026-08-10T04:01:01.000Z',
    );

    await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
      id: REPORT_ID,
      remoteId: 'server-report-uuid',
      syncAttemptCount: 2,
      syncStatus: 'synced',
      lastSyncedAt: '2026-08-10T04:01:01.000Z',
    });
    expect(native.prepare('SELECT id, managed_image_uri FROM scan_records').get()).toEqual({
      id: SCAN_ID,
      managed_image_uri: `file:///caneguard/scan-images/${SCAN_ID}.jpg`,
    });
    expect(native.prepare('SELECT count(*) AS count FROM scan_class_scores').get()).toEqual({
      count: 4,
    });
    await expect(
      findFieldReportSyncCandidates(database, SUBMITTER_ID, 10, {
        districtCode: 'D-01',
        includeRetryableFailed: true,
      }),
    ).resolves.toEqual([]);
    await expect(countUnsyncedFieldReports(database, SUBMITTER_ID)).resolves.toBe(0);

    await markFieldReportSyncing(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      '2026-08-10T04:02:00.000Z',
    );
    await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
      remoteId: 'server-report-uuid',
      syncAttemptCount: 2,
      syncStatus: 'synced',
      lastSyncedAt: '2026-08-10T04:01:01.000Z',
    });
    native.close();
  });

  it('keeps reports editable when upload image evidence is unavailable', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });

    const result = await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: 'Lumbangan',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      { imageExists: () => false },
    );

    expect(result).toMatchObject({
      status: 'invalid',
      missingRequirements: ['original_scan_image'],
      report: { authoringState: 'draft', syncStatus: 'local_only' },
    });
    native.close();
  });

  it('keeps reports editable when source image dimensions are unavailable', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    native.prepare('UPDATE scan_records SET source_width = NULL').run();
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });

    const result = await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: 'Lumbangan',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      IMAGE_EXISTS,
    );

    expect(result).toMatchObject({
      status: 'invalid',
      missingRequirements: ['source_image_dimensions'],
      report: { authoringState: 'draft', syncStatus: 'local_only' },
    });
    native.close();
  });
});

describe('P2-01 smart field report fields', () => {
  it('persists and reloads draft fields, region selection, and RSSI reporter observation', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());

    const saved = await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      farmerOrFarmOwnerName: 'Maria Santos',
      province: 'Cavite',
      municipality: 'Tagaytay',
      barangay: 'Kaybagal',
      affectedAreaHectares: 1.25,
      affectedPortionPercent: 40,
      sugarcaneVariety: 'Phil 2000',
      cropAge: '~3 months',
      caneClass: 'Plant cane',
      fieldNotes: 'Near the river',
      mismatchReported: true,
      reporterSuspectedCondition: 'RSSI',
      reporterObservationText: 'Radio signal concern noted in the field.',
      updatedAt: '2026-08-10T01:05:00.000Z',
    });
    const reopened = await findFieldReportById(database, REPORT_ID, SUBMITTER_ID);

    expect(saved).toMatchObject({
      province: 'Cavite',
      municipality: 'Tagaytay',
      barangay: 'Kaybagal',
      affectedAreaHectares: 1.25,
      affectedPortionPercent: 40,
      sugarcaneVariety: 'Phil 2000',
      cropAge: '~3 months',
      caneClass: 'Plant cane',
      fieldNotes: 'Near the river',
      mismatchReported: true,
      reporterSuspectedCondition: 'RSSI',
      reporterObservationText: 'Radio signal concern noted in the field.',
    });
    expect(reopened).toEqual(saved);
    native.close();
  });

  it('seeds province and municipality from the create input', async () => {
    const { database, native } = openTestDatabase();
    const created = await createOrGetFieldReportDraft(database, {
      ...createDraftInput(),
      province: 'Cavite',
      municipality: 'Tagaytay',
    });

    expect(created).toMatchObject({
      province: 'Cavite',
      municipality: 'Tagaytay',
    });
    native.close();
  });

  it('rejects an out-of-range affected area on Draft save', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());

    await expect(
      saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
        affectedAreaHectares: -1,
        updatedAt: '2026-08-10T01:05:00.000Z',
      }),
    ).rejects.toMatchObject<Partial<StorageError>>({
      code: 'INVALID_FIELD_REPORT',
    });
    native.close();
  });

  it('clears stored affected numbers when the Draft is saved with nulls', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      affectedAreaHectares: 1.25,
      affectedPortionPercent: 40,
      updatedAt: '2026-08-10T01:05:00.000Z',
    });

    const cleared = await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      affectedAreaHectares: null,
      affectedPortionPercent: null,
      updatedAt: '2026-08-10T01:06:00.000Z',
    });

    expect(cleared.affectedAreaHectares).toBeNull();
    expect(cleared.affectedPortionPercent).toBeNull();
    native.close();
  });

  it('rejects missing or invalid affected numbers at finalization', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());

    await expect(
      finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        {
          farmerOrFarmOwnerName: 'Maria Santos',
          barangay: 'Wawa',
          affectedAreaHectares: Number.NaN,
          affectedPortionPercent: Number.NaN,
          submittedAt: '2026-08-10T03:00:00.000Z',
          updatedAt: '2026-08-10T03:00:00.000Z',
        },
        IMAGE_EXISTS,
      ),
    ).rejects.toMatchObject<Partial<StorageError>>({ code: 'INVALID_FIELD_REPORT' });

    await expect(
      finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        {
          farmerOrFarmOwnerName: 'Maria Santos',
          barangay: 'Wawa',
          affectedAreaHectares: 0.5,
          affectedPortionPercent: 150,
          submittedAt: '2026-08-10T03:00:00.000Z',
          updatedAt: '2026-08-10T03:00:00.000Z',
        },
        IMAGE_EXISTS,
      ),
    ).rejects.toMatchObject<Partial<StorageError>>({ code: 'INVALID_FIELD_REPORT' });
    native.close();
  });

  it('finalizes with the new fields persisted and mapped', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveGpsCapture(database, REPORT_ID, SUBMITTER_ID, {
      accuracy: 4.2,
      capturedAt: '2026-08-10T01:04:00.000Z',
      latitude: 14.0667,
      longitude: 120.6319,
      outcome: 'resolved',
      updatedAt: '2026-08-10T01:04:01.000Z',
    });

    const result = await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        barangay: 'Wawa',
        affectedAreaHectares: 0.75,
        affectedPortionPercent: 25,
        sugarcaneVariety: 'Phil 2000',
        cropAge: '~3 months',
        caneClass: 'Plant cane',
        fieldNotes: 'Dry patches',
        mismatchReported: true,
        reporterObservationText: 'Visible symptoms differ from the possible result.',
        reporterSuspectedCondition: 'Local condition',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      IMAGE_EXISTS,
    );

    expect(result.status).toBe('finalized');
    if (result.status === 'finalized') {
      expect(result.report).toMatchObject({
        authoringState: 'finalized',
        affectedAreaHectares: 0.75,
        affectedPortionPercent: 25,
        sugarcaneVariety: 'Phil 2000',
        cropAge: '~3 months',
        caneClass: 'Plant cane',
        fieldNotes: 'Dry patches',
        mismatchReported: true,
        reporterObservationText: 'Visible symptoms differ from the possible result.',
        reporterSuspectedCondition: 'Local condition',
      });
      expect(native.prepare('SELECT predicted_label, confidence, checklist_consistency FROM scan_records').get()).toEqual({
        predicted_label: 'rust',
        confidence: 0.8,
        checklist_consistency: 'consistent',
      });
    }
    native.close();
  });
describe('findScanRecordIdForCase', () => {
  const CASE_UUID = '7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f';
  const REFERENCE = 'CG-2026-0001';

  async function seed(database: CaneGuardDatabase, native: DatabaseSync) {
    await createOrGetFieldReportDraft(database, createDraftInput());
    native
      .prepare(
        'UPDATE field_reports SET remote_id = ?, authority_reference_code = ? WHERE id = ?',
      )
      .run(CASE_UUID, REFERENCE, REPORT_ID);
  }

  it('resolves an owner-scoped local report by case UUID', async () => {
    const { database, native } = openTestDatabase();
    await seed(database, native);

    await expect(
      findScanRecordIdForCase(database, SUBMITTER_ID, {
        caseUuid: CASE_UUID,
        referenceCode: null,
      }),
    ).resolves.toBe(SCAN_ID);
    native.close();
  });

  it('falls back to the authority reference code when the case UUID is unknown', async () => {
    const { database, native } = openTestDatabase();
    await seed(database, native);

    await expect(
      findScanRecordIdForCase(database, SUBMITTER_ID, {
        caseUuid: '1f0dc1a4-09a0-4d2a-a11a-7f4b19c5f001',
        referenceCode: REFERENCE,
      }),
    ).resolves.toBe(SCAN_ID);
    native.close();
  });

  it('still resolves by reference when the stored case UUID changed', async () => {
    const { database, native } = openTestDatabase();
    await seed(database, native);
    native
      .prepare('UPDATE field_reports SET remote_id = ? WHERE id = ?')
      .run('1f0dc1a4-09a0-4d2a-a11a-7f4b19c5f001', REPORT_ID);

    await expect(
      findScanRecordIdForCase(database, SUBMITTER_ID, {
        caseUuid: CASE_UUID,
        referenceCode: REFERENCE,
      }),
    ).resolves.toBe(SCAN_ID);
    native.close();
  });

  it('never resolves another owner\u2019s report', async () => {
    const { database, native } = openTestDatabase();
    await seed(database, native);

    await expect(
      findScanRecordIdForCase(database, OTHER_SUBMITTER_ID, {
        caseUuid: CASE_UUID,
        referenceCode: REFERENCE,
      }),
    ).resolves.toBeNull();
    native.close();
  });

  it('returns null when the notification carries no case identity', async () => {
    const { database, native } = openTestDatabase();

    await expect(
      findScanRecordIdForCase(database, SUBMITTER_ID, {
        caseUuid: null,
        referenceCode: '   ',
      }),
    ).resolves.toBeNull();
    native.close();
  });
});

  it('records an unavailable location with a bounded reason and no coordinates', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());

    const saved = await setLocationUnavailable(database, REPORT_ID, SUBMITTER_ID, {
      reason: 'offline_no_map',
      updatedAt: '2026-08-10T01:10:00.000Z',
    });

    expect(saved).toMatchObject({
      id: REPORT_ID,
      locationSource: 'unavailable',
      locationUnavailableReason: 'offline_no_map',
      gpsCaptureOutcome: 'unavailable',
      finalLatitude: null,
      finalLongitude: null,
      gpsAccuracy: null,
    });
    native.close();
  });

  it('clears unavailable provenance so a draft can recover with GPS or a manual map', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());
    await setLocationUnavailable(database, REPORT_ID, SUBMITTER_ID, {
      reason: 'offline_no_map',
      updatedAt: '2026-08-10T01:10:00.000Z',
    });

    await expect(
      clearLocationUnavailable(database, REPORT_ID, SUBMITTER_ID, {
        updatedAt: '2026-08-10T01:11:00.000Z',
      }),
    ).resolves.toMatchObject({
      authoringState: 'draft',
      finalLatitude: null,
      finalLongitude: null,
      locationSource: null,
      locationUnavailableReason: null,
      gpsCaptureOutcome: 'unavailable',
    });
    native.close();
  });

  it('rejects an unavailable location for another owner or a finalized report', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());

    await expect(
      setLocationUnavailable(database, REPORT_ID, OTHER_SUBMITTER_ID, {
        reason: 'other',
        updatedAt: '2026-08-10T01:10:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'FIELD_REPORT_NOT_FOUND' });

    await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      affectedAreaHectares: 1,
      affectedPortionPercent: 20,
      barangay: 'Wawa',
      farmerOrFarmOwnerName: 'Maria Santos',
      updatedAt: '2026-08-10T01:05:00.000Z',
    });
    await setLocationUnavailable(database, REPORT_ID, SUBMITTER_ID, {
      reason: 'permission_denied',
      updatedAt: '2026-08-10T01:06:00.000Z',
    });
    insertCompleteClassScores(native);
    await expect(
      finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        {
          affectedAreaHectares: 1,
          affectedPortionPercent: 20,
          barangay: 'Wawa',
          farmerOrFarmOwnerName: 'Maria Santos',
          submittedAt: '2026-08-10T02:00:00.000Z',
          updatedAt: '2026-08-10T02:00:00.000Z',
        },
        IMAGE_EXISTS,
      ),
    ).resolves.toMatchObject({ status: 'finalized' });

    await expect(
      setLocationUnavailable(database, REPORT_ID, SUBMITTER_ID, {
        reason: 'other',
        updatedAt: '2026-08-10T02:10:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'UPDATE_FAILED' });
    native.close();
  });

  it('finalizes and uploads a deliberately unlocated report with barangay provenance', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      affectedAreaHectares: null,
      affectedAreaMeasurement: 'not_measured',
      affectedPortionPercent: null,
      affectedPortionMeasurement: 'not_measured',
      barangay: 'Wawa',
      updatedAt: '2026-08-10T01:05:00.000Z',
    });
    await setLocationUnavailable(database, REPORT_ID, SUBMITTER_ID, {
      reason: 'low_accuracy',
      updatedAt: '2026-08-10T01:06:00.000Z',
    });
    insertCompleteClassScores(native);

    const result = await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
        barangay: 'Wawa',
        farmerOrFarmOwnerName: 'Maria Santos',
        submittedAt: '2026-08-10T02:00:00.000Z',
        updatedAt: '2026-08-10T02:00:00.000Z',
      },
      IMAGE_EXISTS,
    );

    expect(result.status).toBe('finalized');
    expect(result.report).toMatchObject({
      authoringState: 'finalized',
      locationSource: 'unavailable',
      locationUnavailableReason: 'low_accuracy',
      affectedAreaMeasurement: 'not_measured',
      affectedPortionMeasurement: 'not_measured',
      finalLatitude: null,
      finalLongitude: null,
    });
    expect(result.report.submittedAt).toBe('2026-08-10T02:00:00.000Z');
    native.close();
  });

  describe('field survey link', () => {
    const SURVEY_UUID = '0f6d5a38-3a4f-4a6f-a5b0-9f6c2f0f9a11';
    const surveyWaypoints: SurveyWaypoint[] = [
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14, longitude: 120, source: 'map' },
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14, longitude: 120.001, source: 'map' },
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14.001, longitude: 120.001, source: 'map' },
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14.001, longitude: 120, source: 'map' },
    ];

    function finalizeValues() {
      return {
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured' as const,
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured' as const,
        barangay: 'Wawa',
        districtCode: 'D-01',
        farmerOrFarmOwnerName: 'Maria Santos',
        submittedAt: '2026-08-10T02:00:00.000Z',
        updatedAt: '2026-08-10T02:00:00.000Z',
      };
    }

    async function saveAttachedBoundary(database: CaneGuardDatabase, districtCode: string) {
      await saveFieldSurveyDraft(database, {
        authorRole: 'field_reporter',
        capturedAt: OBSERVED_AT,
        clientUuid: SURVEY_UUID,
        districtCode,
        ownerIdentity: SUBMITTER_ID,
        waypoints: surveyWaypoints,
      });
    }

    async function prepareFinalizableReport(database: CaneGuardDatabase, native: DatabaseSync) {
      await createOrGetFieldReportDraft(database, createDraftInput());
      await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
        barangay: 'Wawa',
        farmerOrFarmOwnerName: 'Maria Santos',
        fieldSurveyClientUuid: SURVEY_UUID,
        updatedAt: '2026-08-10T01:05:00.000Z',
      });
      await setLocationUnavailable(database, REPORT_ID, SUBMITTER_ID, {
        reason: 'low_accuracy',
        updatedAt: '2026-08-10T01:06:00.000Z',
      });
      insertCompleteClassScores(native);
    }

    it('detaches the attached boundary on finalize when the form sends null', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);

      const result = await finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        {
          affectedAreaHectares: null,
          affectedAreaMeasurement: 'not_measured',
          affectedPortionPercent: null,
          affectedPortionMeasurement: 'not_measured',
          barangay: 'Wawa',
          farmerOrFarmOwnerName: 'Maria Santos',
          fieldSurveyClientUuid: null,
          submittedAt: '2026-08-10T02:00:00.000Z',
          updatedAt: '2026-08-10T02:00:00.000Z',
        },
        IMAGE_EXISTS,
      );

      expect(result.status).toBe('finalized');
      expect(result.report.fieldSurveyClientUuid).toBeNull();
      await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
        authoringState: 'finalized',
        fieldSurveyClientUuid: null,
      });
      native.close();
    });

    it('keeps the attached boundary when the finalize input omits it', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveAttachedBoundary(database, 'D-01');

      const result = await finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        {
          affectedAreaHectares: null,
          affectedAreaMeasurement: 'not_measured',
          affectedPortionPercent: null,
          affectedPortionMeasurement: 'not_measured',
          barangay: 'Wawa',
          districtCode: 'D-01',
          farmerOrFarmOwnerName: 'Maria Santos',
          submittedAt: '2026-08-10T02:00:00.000Z',
          updatedAt: '2026-08-10T02:00:00.000Z',
        },
        IMAGE_EXISTS,
      );

      expect(result.status).toBe('finalized');
      expect(result.report.fieldSurveyClientUuid).toBe(SURVEY_UUID);
      native.close();
    });

    it('keeps the attached map editable if the report finalization write fails', async () => {
      const { database, native } = openTestDatabase();
      try {
        await prepareFinalizableReport(database, native);
        await saveAttachedBoundary(database, 'D-01');
        native.exec(`
          CREATE TRIGGER audit_fail_finalization BEFORE UPDATE OF authoring_state ON field_reports
          WHEN NEW.authoring_state = 'finalized'
          BEGIN SELECT RAISE(ABORT, 'audit: finalization write failed'); END;
        `);
        await expect(finalizeFieldReport(database, REPORT_ID, SUBMITTER_ID, finalizeValues(), IMAGE_EXISTS))
          .rejects.toMatchObject({ code: 'UPDATE_FAILED' });
        const row = native.prepare('SELECT authoring_state FROM field_reports WHERE id = ?').get(REPORT_ID);
        expect(row?.authoring_state).toBe('draft');
        expect(findOwnedFieldSurvey(database, SURVEY_UUID, SUBMITTER_ID)?.status).toBe('draft');
      } finally {
        native.close();
      }
    });

    it('queues the attached boundary so it uploads with the report', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveAttachedBoundary(database, 'D-01');

      const result = await finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        finalizeValues(),
        IMAGE_EXISTS,
      );

      expect(result.status).toBe('finalized');
      const queuedBoundary = findOwnedFieldSurvey(database, SURVEY_UUID, SUBMITTER_ID);
      expect(queuedBoundary).toMatchObject({ status: 'pending' });
      // Independent oracle: 0.001° of latitude (111.13 m) by 0.001° of longitude
      // at latitude 14 (108.01 m) is ~12 003 m².
      expect(queuedBoundary?.areaSqm).toBeGreaterThan(11_900);
      expect(queuedBoundary?.areaSqm).toBeLessThan(12_100);
      native.close();
    });

    // ---- Measurements the attached boundary decides ------------------------------------------------
    const quarterWaypoints: SurveyWaypoint[] = [
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14, longitude: 120, source: 'map' },
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14, longitude: 120.0005, source: 'map' },
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14.0005, longitude: 120.0005, source: 'map' },
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14.0005, longitude: 120, source: 'map' },
    ];
    const quarterPolygon = {
      type: 'Polygon' as const,
      coordinates: [[[120, 14], [120.0005, 14], [120.0005, 14.0005], [120, 14.0005], [120, 14]]],
    };
    const halfWaypoints: SurveyWaypoint[] = [
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14, longitude: 120, source: 'map' },
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14, longitude: 120.001, source: 'map' },
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14.0005, longitude: 120.001, source: 'map' },
      { accuracyMeters: null, capturedAt: OBSERVED_AT, latitude: 14.0005, longitude: 120, source: 'map' },
    ];
    const halfPolygon = {
      type: 'Polygon' as const,
      coordinates: [[[120, 14], [120.001, 14], [120.001, 14.0005], [120, 14.0005], [120, 14]]],
    };

    async function saveBoundaryWith(
      database: CaneGuardDatabase,
      extra: { affected?: 'quarter' | 'half'; zeroConfirmed?: boolean; active?: SurveyWaypoint[] },
    ) {
      await saveFieldSurveyDraft(database, {
        authorRole: 'field_reporter',
        capturedAt: OBSERVED_AT,
        clientUuid: SURVEY_UUID,
        districtCode: 'D-01',
        ownerIdentity: SUBMITTER_ID,
        waypoints: surveyWaypoints,
        ...(extra.affected === 'quarter' ? { affectedAreaPolygons: [quarterPolygon], affectedAreaWaypoints: [quarterWaypoints] } : {}),
        ...(extra.affected === 'half' ? { affectedAreaPolygons: [halfPolygon], affectedAreaWaypoints: [halfWaypoints] } : {}),
        ...(extra.zeroConfirmed ? { affectedZeroConfirmed: true } : {}),
        ...(extra.active ? { activeAffectedWaypoints: extra.active } : {}),
      });
    }

    // AC-1: a 1.20 ha plot with a 0.30 ha affected polygon persists as three separate figures, not the plot as affected.
    it('finalizes plot, affected ground and share from the attached boundary', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveBoundaryWith(database, { affected: 'quarter' });

      // The form still holds an old typed number; the boundary decides.
      const result = await finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        { ...finalizeValues(), affectedAreaHectares: 9.99, affectedAreaMeasurement: 'measured', affectedPortionPercent: 77, affectedPortionMeasurement: 'measured' },
        IMAGE_EXISTS,
      );

      expect(result.status).toBe('finalized');
      expect(result.report.plotAreaHectares).toBeCloseTo(1.2, 1);
      expect(result.report.plotAreaMeasurement).toBe('measured');
      expect(result.report.affectedAreaHectares).toBeCloseTo(0.3, 1);
      expect(result.report.affectedAreaMeasurement).toBe('measured');
      expect(result.report.affectedPortionPercent).toBe(25);
      expect(native.prepare('SELECT plot_area_hectares, plot_area_measurement, affected_area_hectares, affected_portion_percent FROM field_reports WHERE id = ?').get(REPORT_ID)).toMatchObject({
        plot_area_measurement: 'measured',
        affected_portion_percent: 25,
      });

      native.close();
    });

    // AC-2: a plot-only boundary never becomes affected ground.
    it('keeps a plot-only boundary as plot area with the affected figures not measured', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveBoundaryWith(database, {});

      const result = await finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        { ...finalizeValues(), affectedAreaHectares: 1.2, affectedAreaMeasurement: 'measured' },
        IMAGE_EXISTS,
      );

      expect(result.status).toBe('finalized');
      expect(result.report.plotAreaHectares).toBeCloseTo(1.2, 1);
      expect(result.report).toMatchObject({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
      });
      native.close();
    });

    // AC-4(b): an explicit confirmed zero passes the relaxed CHECK and finalizes as 0 ha / 0%.
    it('finalizes a confirmed no-affected-area boundary as a measured zero', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveBoundaryWith(database, { zeroConfirmed: true });

      const result = await finalizeFieldReport(database, REPORT_ID, SUBMITTER_ID, finalizeValues(), IMAGE_EXISTS);

      expect(result.status).toBe('finalized');
      expect(result.report).toMatchObject({
        affectedAreaHectares: 0,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 0,
        affectedPortionMeasurement: 'measured',
      });
      expect(native.prepare('SELECT affected_area_hectares FROM field_reports WHERE id = ?').get(REPORT_ID)).toEqual({ affected_area_hectares: 0 });
      // The queued boundary carries the same confirmed zero.
      expect(findOwnedFieldSurvey(database, SURVEY_UUID, SUBMITTER_ID)).toMatchObject({ affectedAreaSqm: 0, affectedAreaMeasurement: 'measured', status: 'pending' });
      native.close();
    });

    // Intent (7): a report finalized from the form while the boundary changed since it was saved
    // carries what the boundary measures at finalize, in the same transaction.
    it('reconciles from the boundary at finalize even when the form saved older numbers', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveBoundaryWith(database, { affected: 'quarter' });
      await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
        affectedAreaHectares: 0.3, affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 25, affectedPortionMeasurement: 'measured',
        updatedAt: '2026-08-10T01:10:00.000Z',
      });
      // Edited from My Boundaries afterwards.
      await saveBoundaryWith(database, { affected: 'half' });

      const result = await finalizeFieldReport(
        database, REPORT_ID, SUBMITTER_ID,
        { ...finalizeValues(), affectedAreaHectares: 0.3, affectedAreaMeasurement: 'measured', affectedPortionPercent: 25, affectedPortionMeasurement: 'measured' },
        IMAGE_EXISTS,
      );

      expect(result.status).toBe('finalized');
      expect(result.report.affectedAreaHectares).toBeCloseTo(0.6, 1);
      expect(result.report.affectedPortionPercent).toBe(50);
      native.close();
    });

    // Intent (3): a boundary edited into an unfinished shape clears the figures and blocks finalize.
    it('clears the survey-derived figures and blocks finalize when the boundary is unfinished', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveBoundaryWith(database, { affected: 'quarter', active: [quarterWaypoints[0]] });

      const result = await finalizeFieldReport(
        database, REPORT_ID, SUBMITTER_ID,
        { ...finalizeValues(), affectedAreaHectares: 0.3, affectedAreaMeasurement: 'measured', affectedPortionPercent: 25, affectedPortionMeasurement: 'measured' },
        IMAGE_EXISTS,
      );

      expect(result).toMatchObject({ status: 'invalid', missingRequirements: ['attached_boundary'] });
      expect(result.report).toMatchObject({
        authoringState: 'draft',
        plotAreaHectares: null,
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
      });
      native.close();
    });

    // Intent (4) and (5): attaching fills the three figures; detaching removes what the boundary supplied.
    it('fills the figures when a boundary is attached and clears them when it is detached', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, { fieldSurveyClientUuid: null, updatedAt: '2026-08-10T01:06:00.000Z' });
      await saveBoundaryWith(database, { affected: 'quarter' });

      const attached = await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
        fieldSurveyClientUuid: SURVEY_UUID,
        updatedAt: '2026-08-10T01:07:00.000Z',
      });
      expect(attached.plotAreaHectares).toBeCloseTo(1.2, 1);
      expect(attached.affectedAreaHectares).toBeCloseTo(0.3, 1);
      expect(attached.affectedPortionPercent).toBe(25);

      const detached = await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
        fieldSurveyClientUuid: null,
        updatedAt: '2026-08-10T01:08:00.000Z',
      });
      expect(detached).toMatchObject({
        plotAreaHectares: null,
        plotAreaMeasurement: 'not_measured',
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
      });
      native.close();
    });

    // Intent: numbers typed by hand with no boundary are untouched by detaching one that never measured anything.
    it('keeps typed numbers when a boundary that measured nothing is detached', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
        affectedAreaHectares: 0.8, affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 40, affectedPortionMeasurement: 'measured',
        fieldSurveyClientUuid: SURVEY_UUID,
        updatedAt: '2026-08-10T01:06:00.000Z',
      });

      const detached = await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
        fieldSurveyClientUuid: null,
        updatedAt: '2026-08-10T01:08:00.000Z',
      });
      expect(detached).toMatchObject({ affectedAreaHectares: 0.8, affectedPortionPercent: 40 });
      native.close();
    });

    // Without a boundary, typed values keep working, including an explicit 0 (D2-A).
    it('finalizes typed values without a boundary, including a typed zero', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, { fieldSurveyClientUuid: null, updatedAt: '2026-08-10T01:06:00.000Z' });

      const result = await finalizeFieldReport(
        database, REPORT_ID, SUBMITTER_ID,
        { ...finalizeValues(), affectedAreaHectares: 0, affectedAreaMeasurement: 'measured', affectedPortionPercent: 0, affectedPortionMeasurement: 'measured', fieldSurveyClientUuid: null },
        IMAGE_EXISTS,
      );
      expect(result.status).toBe('finalized');
      expect(result.report).toMatchObject({ affectedAreaHectares: 0, affectedAreaMeasurement: 'measured', affectedPortionPercent: 0, plotAreaHectares: null, plotAreaMeasurement: 'not_measured' });
      native.close();
    });

    // AC-4(c): a 40 m² patch is stored as 0.004 ha, not 0.
    it('stores a 40 m² affected patch as 0.004 ha', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, { fieldSurveyClientUuid: null, updatedAt: '2026-08-10T01:06:00.000Z' });
      const result = await finalizeFieldReport(
        database, REPORT_ID, SUBMITTER_ID,
        { ...finalizeValues(), affectedAreaHectares: 0.004, affectedAreaMeasurement: 'measured', affectedPortionPercent: 0.3, affectedPortionMeasurement: 'measured', fieldSurveyClientUuid: null },
        IMAGE_EXISTS,
      );
      expect(result.report.affectedAreaHectares).toBe(0.004);
      native.close();
    });

    // The SQLite CHECK itself: 0 is allowed, a negative area is still refused.
    it('lets the database store a measured zero and refuses a negative affected area', async () => {
      const { database, native } = openTestDatabase();
      await createOrGetFieldReportDraft(database, createDraftInput());
      const update = native.prepare('UPDATE field_reports SET affected_area_hectares = ?, affected_area_measurement = ? WHERE id = ?');
      expect(() => update.run(0, 'measured', REPORT_ID)).not.toThrow();
      expect(() => update.run(-0.1, 'measured', REPORT_ID)).toThrow(/CHECK constraint failed/);
      expect(() => native.prepare('UPDATE field_reports SET plot_area_hectares = 0, plot_area_measurement = ? WHERE id = ?').run('measured', REPORT_ID)).toThrow(/CHECK constraint failed/);
      expect(() => native.prepare('UPDATE field_reports SET plot_area_hectares = NULL, plot_area_measurement = ? WHERE id = ?').run('measured', REPORT_ID)).toThrow(/CHECK constraint failed/);
      native.close();
    });

    // Intent (item 8): the district comes from the account, so a boundary saved before the
    // account had one still travels with the report, queued under the account's district.
    it('queues an attached boundary with the account district instead of the stored one', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveAttachedBoundary(database, 'UNSPECIFIED');

      const result = await finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        finalizeValues(),
        IMAGE_EXISTS,
      );

      expect(result.status).toBe('finalized');
      expect(findOwnedFieldSurvey(database, SURVEY_UUID, SUBMITTER_ID)).toMatchObject({
        districtCode: 'D-01',
        status: 'pending',
      });
      native.close();
    });

    it('keeps the report a Draft when the account has no district for the attached boundary', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveAttachedBoundary(database, 'D-01');

      const result = await finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        { ...finalizeValues(), districtCode: '' },
        IMAGE_EXISTS,
      );

      expect(result).toMatchObject({
        missingRequirements: ['attached_boundary'],
        status: 'invalid',
      });
      await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
        authoringState: 'draft',
        fieldSurveyClientUuid: SURVEY_UUID,
      });
      // Still a draft that was never queued; its measurement columns simply track the saved geometry.
      expect(findOwnedFieldSurvey(database, SURVEY_UUID, SUBMITTER_ID)).toMatchObject({
        status: 'draft',
        remoteId: null,
        affectedAreaSqm: null,
        affectedAreaMeasurement: 'not_measured',
      });
      native.close();
    });

    // Intent (item 8): a report must not leave while its queued boundary cannot be sent for
    // want of an account district, and the boundary stays queued for when one is assigned.
    it('keeps the report a Draft when its queued boundary has no account district', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveAttachedBoundary(database, 'D-01');
      expect(queueAttachedFieldSurvey(database, SURVEY_UUID, SUBMITTER_ID, 'D-01')).toBe(true);

      const result = await finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        { ...finalizeValues(), districtCode: '' },
        IMAGE_EXISTS,
      );

      expect(result).toMatchObject({
        missingRequirements: ['attached_boundary'],
        status: 'invalid',
      });
      await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
        authoringState: 'draft',
        fieldSurveyClientUuid: SURVEY_UUID,
      });
      expect(findOwnedFieldSurvey(database, SURVEY_UUID, SUBMITTER_ID)).toMatchObject({ status: 'pending' });
      native.close();
    });

    it('keeps the report a Draft when the attached boundary is gone from this phone', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);

      const result = await finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        finalizeValues(),
        IMAGE_EXISTS,
      );

      expect(result).toMatchObject({
        missingRequirements: ['attached_boundary'],
        status: 'invalid',
      });
      await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
        authoringState: 'draft',
        fieldSurveyClientUuid: SURVEY_UUID,
      });
      native.close();
    });

    // Intent (item 8): a queued report cannot leave while its attached boundary cannot be sent
    // for want of an account district, while an unattached or completed boundary never holds it back.
    it('keeps a queued report off the upload queue while its boundary has no account district', async () => {
      const { database, native } = openTestDatabase();
      await prepareFinalizableReport(database, native);
      await saveAttachedBoundary(database, 'D-01');
      await finalizeFieldReport(database, REPORT_ID, SUBMITTER_ID, finalizeValues(), IMAGE_EXISTS);

      await expect(
        findFieldReportSyncCandidates(database, SUBMITTER_ID, 10, { districtCode: '' }),
      ).resolves.toEqual([]);
      await expect(
        findFieldReportSyncCandidates(database, SUBMITTER_ID, 10, { districtCode: 'D-01' }),
      ).resolves.toMatchObject([{ id: REPORT_ID }]);

      updateFieldSurveySyncResult(database, SURVEY_UUID, SUBMITTER_ID, { status: 'syncing' });
      updateFieldSurveySyncResult(database, SURVEY_UUID, SUBMITTER_ID, { status: 'synced', remoteId: 'remote-1' });
      await expect(
        findFieldReportSyncCandidates(database, SUBMITTER_ID, 10, { districtCode: '' }),
      ).resolves.toMatchObject([{ id: REPORT_ID }]);
      native.close();
    });
  });

  describe('deleteFieldReportDraft', () => {
    it('by default removes only the draft report and keeps the saved scan and photo', async () => {
      const { database, native } = openTestDatabase();
      await createOrGetFieldReportDraft(database, createDraftInput());
      const deleteImage = jest.fn();

      await deleteFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, { deleteImage });

      expect(await findFieldReportByScanRecordId(database, SCAN_ID, SUBMITTER_ID)).toBeNull();
      expect(native.prepare('SELECT id FROM scan_records WHERE id = ?').get(SCAN_ID)).toBeDefined();
      expect(deleteImage).not.toHaveBeenCalled();
      native.close();
    });

    it('with the opt-in deletes an existing draft field report together with its unsent scan', async () => {
      const { database, native } = openTestDatabase();
      await createOrGetFieldReportDraft(database, createDraftInput());
      expect(await findFieldReportByScanRecordId(database, SCAN_ID, SUBMITTER_ID)).not.toBeNull();

      await deleteFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, { alsoDeleteScan: true, deleteImage: jest.fn() });

      expect(await findFieldReportByScanRecordId(database, SCAN_ID, SUBMITTER_ID)).toBeNull();
      expect(native.prepare('SELECT id FROM scan_records WHERE id = ?').get(SCAN_ID)).toBeUndefined();
      native.close();
    });

    describe('what a discard removes and what it never touches', () => {
      const SURVEY_UUID = '0d3c0a62-7a0b-4c8e-8d5e-6a1a3f6a9b11';
      const scanCount = (native: DatabaseSync) =>
        (native.prepare('SELECT COUNT(*) AS n FROM scan_records WHERE id = ?').get(SCAN_ID) as { n: number }).n;
      const surveyCount = (native: DatabaseSync) =>
        (native.prepare('SELECT COUNT(*) AS n FROM field_surveys WHERE client_uuid = ?').get(SURVEY_UUID) as { n: number }).n;

      async function draftWithPlot(database: CaneGuardDatabase) {
        await createOrGetFieldReportDraft(database, createDraftInput());
        await saveFieldSurveyDraft(database, {
          authorRole: 'field_reporter',
          capturedAt: OBSERVED_AT,
          clientUuid: SURVEY_UUID,
          districtCode: 'D-01',
          ownerIdentity: SUBMITTER_ID,
          waypoints: [],
        });
        await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
          fieldSurveyClientUuid: SURVEY_UUID,
          updatedAt: '2026-08-10T01:05:00.000Z',
        });
      }

      it('by default removes the report and its draft plot map but keeps the scan and its image files', async () => {
        const { database, native } = openTestDatabase();
        await draftWithPlot(database);
        const deleteImage = jest.fn();

        await deleteFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, { deleteImage });

        expect(native.prepare('SELECT id FROM field_reports WHERE id = ?').get(REPORT_ID)).toBeUndefined();
        expect(scanCount(native)).toBe(1);
        expect(surveyCount(native)).toBe(0);
        expect(deleteImage).not.toHaveBeenCalled();
        native.close();
      });

      it('with the opt-in removes the scan, its image files and the draft plot map', async () => {
        const { database, native } = openTestDatabase();
        await draftWithPlot(database);
        const deleteImage = jest.fn();

        await deleteFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, { alsoDeleteScan: true, deleteImage });

        expect(scanCount(native)).toBe(0);
        expect(surveyCount(native)).toBe(0);
        expect(deleteImage).toHaveBeenCalledWith(
          `file:///caneguard/scan-images/${SCAN_ID}.jpg`,
          SUBMITTER_ID,
        );
        native.close();
      });

      it('refuses when the scan is already with the office, and removes nothing', async () => {
        const { database, native } = openTestDatabase();
        await draftWithPlot(database);
        native.prepare("UPDATE scan_records SET remote_id = 'remote-1' WHERE id = ?").run(SCAN_ID);

        await expect(
          deleteFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, { alsoDeleteScan: true, deleteImage: jest.fn() }),
        ).rejects.toMatchObject({ code: 'DELETE_FAILED' });

        expect(scanCount(native)).toBe(1);
        expect(surveyCount(native)).toBe(1);
        expect(await findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).not.toBeNull();
        native.close();
      });

      it('keeps a plot map that is already waiting to send', async () => {
        const { database, native } = openTestDatabase();
        await draftWithPlot(database);
        native.prepare("UPDATE field_surveys SET status = 'pending' WHERE client_uuid = ?").run(SURVEY_UUID);

        await deleteFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, { alsoDeleteScan: true, deleteImage: jest.fn() });

        expect(surveyCount(native)).toBe(1);
        expect(scanCount(native)).toBe(0);
        native.close();
      });

      it("never touches another submitter's draft or scan", async () => {
        const { database, native } = openTestDatabase();
        await draftWithPlot(database);

        await deleteFieldReportDraft(database, REPORT_ID, OTHER_SUBMITTER_ID, { deleteImage: jest.fn() });

        expect(scanCount(native)).toBe(1);
        expect(await findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).not.toBeNull();
        native.close();
      });
    });

    it('safely handles deleting a non-existent report without error', async () => {
      const { database, native } = openTestDatabase();
      await expect(
        deleteFieldReportDraft(database, '00000000-0000-0000-0000-000000000000', SUBMITTER_ID),
      ).resolves.toBeUndefined();
      native.close();
    });

    it('rejects deleting a finalized report', async () => {
      const { database, native } = openTestDatabase();
      await createOrGetFieldReportDraft(database, createDraftInput());
      await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
        affectedAreaHectares: 1,
        affectedPortionPercent: 20,
        barangay: 'Wawa',
        farmerOrFarmOwnerName: 'Maria Santos',
        updatedAt: '2026-08-10T01:05:00.000Z',
      });
      await setLocationUnavailable(database, REPORT_ID, SUBMITTER_ID, {
        reason: 'permission_denied',
        updatedAt: '2026-08-10T01:06:00.000Z',
      });
      insertCompleteClassScores(native);
      await finalizeFieldReport(
        database,
        REPORT_ID,
        SUBMITTER_ID,
        {
          affectedAreaHectares: 1,
          affectedPortionPercent: 20,
          barangay: 'Wawa',
          farmerOrFarmOwnerName: 'Maria Santos',
          submittedAt: '2026-08-10T02:00:00.000Z',
          updatedAt: '2026-08-10T02:00:00.000Z',
        },
        IMAGE_EXISTS,
      );

      await expect(
        deleteFieldReportDraft(database, REPORT_ID, SUBMITTER_ID),
      ).rejects.toMatchObject({ code: 'DELETE_FAILED' });
      native.close();
    });
  });

describe('registered farmer link on a Field Report', () => {
  const FARMER = {
    farmerUserUuid: '0b6f5a3e-4d6a-4a83-9f1e-3f6d2c1a9b10',
    farmerUserName: '  Ana Reyes ',
    farmerUserBarangay: 'Lumbangan',
  };

  async function draftWithFarmer() {
    const opened = openTestDatabase();
    await createOrGetFieldReportDraft(opened.database, createDraftInput());
    await saveFieldReportDraft(opened.database, REPORT_ID, SUBMITTER_ID, {
      farmerOrFarmOwnerName: 'Maria Santos',
      ...FARMER,
      updatedAt: '2026-08-10T01:05:00.000Z',
    });
    return opened;
  }

  it('persists the chosen farmer in the draft beside the untouched free-text name', async () => {
    const { database, native } = await draftWithFarmer();
    const reopened = await findFieldReportById(database, REPORT_ID, SUBMITTER_ID);
    expect(reopened).toMatchObject({
      farmerOrFarmOwnerName: 'Maria Santos',
      farmerUserUuid: FARMER.farmerUserUuid,
      farmerUserName: 'Ana Reyes',
      farmerUserBarangay: 'Lumbangan',
      farmerLinkRejectedAt: null,
    });
    native.close();
  });

  it('keeps the link when a later save does not mention it, and removes it with null', async () => {
    const { database, native } = await draftWithFarmer();
    await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      fieldNotes: 'Near the river',
      updatedAt: '2026-08-10T01:06:00.000Z',
    });
    await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
      farmerUserUuid: FARMER.farmerUserUuid,
    });

    await saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
      farmerUserUuid: null,
      updatedAt: '2026-08-10T01:07:00.000Z',
    });
    await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
      farmerOrFarmOwnerName: 'Maria Santos',
      farmerUserUuid: null,
      farmerUserName: null,
      farmerUserBarangay: null,
    });
    native.close();
  });

  it('rejects a malformed farmer uuid', async () => {
    const { database, native } = openTestDatabase();
    await createOrGetFieldReportDraft(database, createDraftInput());
    await expect(
      saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
        farmerUserUuid: 'not-a-uuid',
        farmerUserName: 'Ana Reyes',
        updatedAt: '2026-08-10T01:05:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_FIELD_REPORT' });
    await expect(
      saveFieldReportDraft(database, REPORT_ID, SUBMITTER_ID, {
        farmerUserUuid: FARMER.farmerUserUuid,
        farmerUserName: '',
        updatedAt: '2026-08-10T01:05:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_FIELD_REPORT' });
    native.close();
  });

  it('carries the link through finalize and records a rejected link on the synced report', async () => {
    const { database, native } = openTestDatabase();
    insertCompleteClassScores(native);
    await createOrGetFieldReportDraft(database, createDraftInput());
    await saveManualMapLocation(database, REPORT_ID, SUBMITTER_ID, {
      latitude: 14.071,
      longitude: 120.635,
      selectedAt: '2026-08-10T02:00:00.000Z',
      updatedAt: '2026-08-10T02:00:01.000Z',
    });
    const result = await finalizeFieldReport(
      database,
      REPORT_ID,
      SUBMITTER_ID,
      {
        farmerOrFarmOwnerName: 'Maria Santos',
        ...FARMER,
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: 'Lumbangan',
        submittedAt: '2026-08-10T03:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
      IMAGE_EXISTS,
    );
    expect(result).toMatchObject({
      status: 'finalized',
      report: { farmerUserUuid: FARMER.farmerUserUuid, farmerUserName: 'Ana Reyes' },
    });

    await markFieldReportSyncing(database, REPORT_ID, SUBMITTER_ID, '2026-08-10T04:00:01.000Z');
    await markFieldReportSynced(database, REPORT_ID, SUBMITTER_ID, 'remote', '2026-08-10T04:00:02.000Z', {
      farmerLink: { status: 'rejected', reasonCode: 'FARMER_UNVERIFIED' },
    });
    await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
      syncStatus: 'synced',
      farmerUserUuid: FARMER.farmerUserUuid,
      farmerLinkRejectedAt: '2026-08-10T04:00:02.000Z',
      farmerLinkStatus: 'rejected',
      farmerLinkReasonCode: 'FARMER_UNVERIFIED',
    });
    native.close();
  });

  describe('farmer-link receipt after a lost first response', () => {
    async function finalizedWithFarmer() {
      const opened = openTestDatabase();
      insertCompleteClassScores(opened.native);
      await createOrGetFieldReportDraft(opened.database, createDraftInput());
      await saveManualMapLocation(opened.database, REPORT_ID, SUBMITTER_ID, {
        latitude: 14.071,
        longitude: 120.635,
        selectedAt: '2026-08-10T02:00:00.000Z',
        updatedAt: '2026-08-10T02:00:01.000Z',
      });
      await finalizeFieldReport(
        opened.database,
        REPORT_ID,
        SUBMITTER_ID,
        {
          farmerOrFarmOwnerName: 'Maria Santos',
          ...FARMER,
          affectedAreaHectares: 0.5,
          affectedPortionPercent: 30,
          barangay: 'Lumbangan',
          submittedAt: '2026-08-10T03:00:00.000Z',
          updatedAt: '2026-08-10T03:00:00.000Z',
        },
        IMAGE_EXISTS,
      );
      return opened;
    }

    /** The phone sends twice: the server committed the first time but the 201 never arrived. */
    async function sendWithLostFirstResponse(replayBody: unknown) {
      const opened = await finalizedWithFarmer();
      // The in-memory schema here omits tables the full upload read joins, so read the report directly.
      const repository = {
        ...createFieldReportSyncRepository(opened.database, SUBMITTER_ID),
        findById: async () => ({
          report: await findFieldReportById(opened.database, REPORT_ID, SUBMITTER_ID),
          scanRecord: {} as never,
        }),
      };
      const upload = jest
        .fn()
        .mockRejectedValueOnce(new ApiTransportError('Network request failed'))
        .mockImplementationOnce(async () => {
          const farmerLink = readFarmerLinkOutcome(replayBody);
          return { remoteId: 'remote-1', ...(farmerLink ? { farmerLink } : {}) };
        });
      const run = (at: string) =>
        syncFieldReport({
          reportId: REPORT_ID,
          repository,
          token: 'secure-token',
          allowImmediateRetries: false,
          now: () => new Date(at),
          mapMultipart: () => new FormData(),
          upload,
        });
      await expect(run('2026-08-10T04:00:00.000Z')).resolves.toMatchObject({ status: 'failed' });
      await expect(run('2026-08-10T04:05:00.000Z')).resolves.toMatchObject({ status: 'synced', remoteId: 'remote-1' });
      expect(upload).toHaveBeenCalledTimes(2);
      const reports = opened.native.prepare('SELECT COUNT(*) AS n FROM field_reports').get() as { n: number };
      expect(reports.n).toBe(1);
      return opened;
    }

    it('records a rejected receipt from the 200 replay, with no warning-only signal needed', async () => {
      const { database, native } = await sendWithLostFirstResponse({
        data: { identity: { uuid: 'remote-1' }, farmer_link: { status: 'rejected', reason_code: 'FARMER_DISABLED' } },
      });
      await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
        syncStatus: 'synced',
        farmerUserUuid: FARMER.farmerUserUuid,
        farmerLinkStatus: 'rejected',
        farmerLinkReasonCode: 'FARMER_DISABLED',
        farmerLinkRejectedAt: '2026-08-10T04:05:00.000Z',
      });
      native.close();
    });

    it('records a linked receipt', async () => {
      const { database, native } = await sendWithLostFirstResponse({
        data: { identity: { uuid: 'remote-1' }, farmer_link: { status: 'linked', reason_code: null } },
      });
      await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
        farmerLinkStatus: 'linked',
        farmerLinkRejectedAt: null,
      });
      native.close();
    });

    it('records not_requested', async () => {
      const { database, native } = await sendWithLostFirstResponse({
        data: { identity: { uuid: 'remote-1' }, farmer_link: { status: 'not_requested', reason_code: null } },
      });
      await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
        farmerLinkStatus: 'not_requested',
        farmerLinkRejectedAt: null,
      });
      native.close();
    });

    it('marks a replay with no receipt and no warning as a missing receipt, never as legacy', async () => {
      const { database, native } = await sendWithLostFirstResponse({ data: { identity: { uuid: 'remote-1' } } });
      await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
        syncStatus: 'synced',
        farmerLinkStatus: null,
        farmerLinkReasonCode: 'receipt_missing',
        farmerLinkRejectedAt: null,
      });
      const sent = await findFieldReportById(database, REPORT_ID, SUBMITTER_ID);
      expect(farmerLinkStateOf(sent)).toBe('unconfirmed');
      native.close();
    });

    it('falls back to the warning when an older API sends no receipt', async () => {
      const { database, native } = await sendWithLostFirstResponse({
        data: { identity: { uuid: 'remote-1' } },
        meta: { warnings: [{ code: 'FARMER_LINK_REJECTED', message: 'x' }] },
      });
      await expect(findFieldReportById(database, REPORT_ID, SUBMITTER_ID)).resolves.toMatchObject({
        farmerLinkStatus: 'rejected',
        farmerLinkRejectedAt: '2026-08-10T04:05:00.000Z',
      });
      native.close();
    });
  });

  it('adds only nullable columns, so reports saved before the migration keep working', async () => {
    const { native } = openTestDatabase();
    const columns = native.prepare("SELECT name, \"notnull\" AS required FROM pragma_table_info('field_reports') WHERE name LIKE 'farmer_%'").all() as { name: string; required: number }[];
    expect(columns.map((column) => column.name).sort()).toEqual([
      'farmer_link_reason_code',
      'farmer_link_rejected_at',
      'farmer_link_status',
      'farmer_or_farm_owner_name',
      'farmer_user_barangay',
      'farmer_user_name',
      'farmer_user_uuid',
    ]);
    expect(columns.every((column) => column.required === 0)).toBe(true);
    native.close();
  });
});
});
