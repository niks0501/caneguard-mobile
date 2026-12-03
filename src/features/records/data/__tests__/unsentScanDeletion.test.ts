import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { drizzle } from 'drizzle-orm/expo-sqlite';
import type { SQLiteDatabase, SQLiteStatement } from 'expo-sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import * as schema from '@/database/schema';
import { listScanRecords } from '@/features/records/data/scanRecordRepository';
import { deleteUnsentScans } from '@/features/records/data/unsentScanDeletion';
import { createOrGetFieldReportDraft } from '@/features/reports/data/fieldReportRepository';
import { saveFieldSurveyDraft } from '@/features/surveys/data/fieldSurveyRepository';

const OWNER = 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17';
const OTHER_OWNER = '51214146-7439-48e0-aef4-d0e003f194b4';
const SCAN_ID = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
const FINAL_SCAN_ID = '9c1f6a7e-0c0c-4d0e-9a55-0d4f5f5f1111';
const SENT_SCAN_ID = '3d1f6a7e-0c0c-4d0e-9a55-0d4f5f5f2222';
const ONLY_SCAN_ID = '5e1f6a7e-0c0c-4d0e-9a55-0d4f5f5f3333';
const NOW = '2026-08-10T01:00:00.000Z';

function openDatabase(): { database: CaneGuardDatabase; native: DatabaseSync } {
  const native = new DatabaseSync(':memory:');
  native.exec('PRAGMA foreign_keys = ON');
  for (const migration of [
    '0000_complex_johnny_blaze.sql', '0001_loving_amazoness.sql', '0002_talented_kat_farrell.sql',
    '0003_careful_marauders.sql', '0004_sour_namora.sql', '0005_tricky_the_santerians.sql',
    '0006_curvy_piledriver.sql', '0007_familiar_old_lace.sql', '0012_dapper_sumo.sql',
    '0013_v1_local_scan_migration.sql', '0014_safe_songbird.sql', '0019_add_field_surveys.sql',
    '0020_nasty_captain_midlands.sql', '0021_field_survey_affected_areas.sql',
    '0022_peaceful_titania.sql', '0023_affected_area_waypoints.sql',
    '0024_active_affected_waypoints.sql', '0025_field_survey_author_role.sql',
    '0028_field_report_survey_link.sql', '0029_scan_personal_place.sql', '0052_scan_saved_for_report.sql', '0053_scan_card_id.sql', '0034_authority_workflow_status.sql',
    '0036_net3_report_provenance.sql', '0037_net3_survey_provenance.sql', '0039_field_map_label_outline.sql',
    '0026_scan_follow_up_check.sql',
    '0042_farmer_care_loop.sql',
    '0043_measured_zero_plot_area.sql',
    '0046_farmer_user_link.sql',
    '0047_farmer_link_receipt.sql',
    '0049_cane_truckload_cross_check.sql',
  ]) {
    native.exec(readFileSync(join(process.cwd(), 'drizzle', migration), 'utf8').replaceAll('--> statement-breakpoint', ''));
  }
  for (const id of [SCAN_ID, FINAL_SCAN_ID, SENT_SCAN_ID, ONLY_SCAN_ID]) {
    native.prepare(`INSERT INTO scan_records (
      id, owner_identity, managed_image_uri, image_source_type, predicted_label, confidence,
      checklist_consistency, model_version, preprocess_ms, inference_ms, total_ms,
      source_width, source_height, created_at, updated_at
    ) VALUES (?, ?, ?, 'camera', 'rust', 0.8, 'consistent', 'v1', 5, 8, 13, 1200, 900, ?, ?)`)
      .run(id, OWNER, `file:///scan/${id}.jpg`, NOW, NOW);
  }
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


const draftInput = (id: string, scanRecordId: string) => ({
  id,
  scanRecordId,
  createdAt: NOW,
  submitterIdentity: OWNER,
  submitterRole: 'field_reporter' as const,
});
const REPORT_DRAFT = '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e';
const REPORT_FINAL = '6e1b2c3d-4a5f-4b6c-8d7e-9f0a1b2c3d4e';

async function seed() {
  const opened = openDatabase();
  await createOrGetFieldReportDraft(opened.database, draftInput(REPORT_DRAFT, SCAN_ID));
  await createOrGetFieldReportDraft(opened.database, draftInput(REPORT_FINAL, FINAL_SCAN_ID));
  opened.native.exec(`UPDATE field_reports SET authoring_state = 'finalized', submitted_at = '${NOW}', sync_status = 'pending' WHERE id = '${REPORT_FINAL}'`);
  opened.native.exec(`UPDATE scan_records SET remote_id = 'remote-1', sync_status = 'synced' WHERE id = '${SENT_SCAN_ID}'`);
  return opened;
}
const exists = (native: DatabaseSync, id: string) =>
  native.prepare('SELECT COUNT(*) AS n FROM scan_records WHERE id = ?').get(id) as { n: number };

describe('deleteUnsentScans', () => {
  it('deletes scan-only records and draft reports, and refuses sent work', async () => {
    const { database, native } = await seed();
    const deleteImage = jest.fn();

    const result = deleteUnsentScans(
      database,
      OWNER,
      [ONLY_SCAN_ID, SCAN_ID, FINAL_SCAN_ID, SENT_SCAN_ID],
      { deleteImage },
    );

    expect(result.deletedIds.sort()).toEqual([ONLY_SCAN_ID, SCAN_ID].sort());
    expect(result.refusedIds.sort()).toEqual([FINAL_SCAN_ID, SENT_SCAN_ID].sort());
    expect(exists(native, ONLY_SCAN_ID).n).toBe(0);
    expect(exists(native, SCAN_ID).n).toBe(0);
    expect(exists(native, FINAL_SCAN_ID).n).toBe(1);
    expect(exists(native, SENT_SCAN_ID).n).toBe(1);
    expect(native.prepare('SELECT COUNT(*) AS n FROM field_reports WHERE id = ?').get(REPORT_FINAL)).toEqual({ n: 1 });
    expect(deleteImage).toHaveBeenCalledWith(`file:///scan/${ONLY_SCAN_ID}.jpg`, OWNER);
    expect(deleteImage).not.toHaveBeenCalledWith(`file:///scan/${FINAL_SCAN_ID}.jpg`, OWNER);
  });

  it.each(['pending', 'failed', 'synced'])('never deletes a %s report', async (status) => {
    const { database, native } = await seed();
    native.exec(`UPDATE field_reports SET sync_status = '${status}' WHERE id = '${REPORT_FINAL}'`);

    const result = deleteUnsentScans(database, OWNER, [FINAL_SCAN_ID], { deleteImage: jest.fn() });

    expect(result).toEqual({ deletedIds: [], refusedIds: [FINAL_SCAN_ID] });
    expect(exists(native, FINAL_SCAN_ID).n).toBe(1);
  });

  it("refuses another account's records", async () => {
    const { database, native } = await seed();

    const result = deleteUnsentScans(database, OTHER_OWNER, [ONLY_SCAN_ID, SCAN_ID], { deleteImage: jest.fn() });

    expect(result).toEqual({ deletedIds: [], refusedIds: [ONLY_SCAN_ID, SCAN_ID] });
    expect(exists(native, ONLY_SCAN_ID).n).toBe(1);
    expect(exists(native, SCAN_ID).n).toBe(1);
  });

  it('removes the draft plot map with a draft report but leaves one waiting to send', async () => {
    const { database, native } = await seed();
    for (const [uuid, report] of [['plot-draft', REPORT_DRAFT]] as const) {
      await saveFieldSurveyDraft(database, {
        authorRole: 'field_reporter', capturedAt: NOW, clientUuid: uuid, districtCode: 'D1', ownerIdentity: OWNER, waypoints: [],
      });
      native.exec(`UPDATE field_reports SET field_survey_client_uuid = '${uuid}' WHERE id = '${report}'`);
    }

    deleteUnsentScans(database, OWNER, [SCAN_ID], { deleteImage: jest.fn() });

    expect(native.prepare("SELECT COUNT(*) AS n FROM field_surveys WHERE client_uuid = 'plot-draft'").get()).toEqual({ n: 0 });
  });

  it('keeps a plot map that is already queued to send', async () => {
    const { database, native } = await seed();
    await saveFieldSurveyDraft(database, {
      authorRole: 'field_reporter', capturedAt: NOW, clientUuid: 'plot-queued', districtCode: 'D1', ownerIdentity: OWNER, waypoints: [],
    });
    native.exec("UPDATE field_surveys SET status = 'pending' WHERE client_uuid = 'plot-queued'");
    native.exec(`UPDATE field_reports SET field_survey_client_uuid = 'plot-queued' WHERE id = '${REPORT_DRAFT}'`);

    deleteUnsentScans(database, OWNER, [SCAN_ID], { deleteImage: jest.fn() });

    expect(native.prepare("SELECT COUNT(*) AS n FROM field_surveys WHERE client_uuid = 'plot-queued'").get()).toEqual({ n: 1 });
  });
});

describe('Check Again chains and farmer questions', () => {
  const followsUp = (native: DatabaseSync, id: string) =>
    (native.prepare('SELECT follows_up_scan_id AS f FROM scan_records WHERE id = ?').get(id) as { f: string | null }).f;
  const addInquiry = (native: DatabaseSync, id: string, scan: string, chain: string, extra = '') =>
    native.exec(`INSERT INTO farmer_inquiries (id, owner_identity, scan_record_id, scan_chain_id, barangay, created_at, updated_at${extra ? ', remote_id, sync_status' : ''})
      VALUES ('${id}', '${OWNER}', '${scan}', '${chain}', 'Brgy', '${NOW}', '${NOW}'${extra ? `, 'remote-q', 'synced'` : ''})`);

  it('re-parents later checks when the first check is deleted', async () => {
    const { database, native } = await seed();
    native.exec(`UPDATE scan_records SET follows_up_scan_id = '${ONLY_SCAN_ID}', created_at = '2026-08-10T02:00:00.000Z' WHERE id = '${SCAN_ID}'`);
    native.exec(`UPDATE scan_records SET follows_up_scan_id = '${ONLY_SCAN_ID}', created_at = '2026-08-10T03:00:00.000Z' WHERE id = '${FINAL_SCAN_ID}'`);
    addInquiry(native, 'inq-wait', ONLY_SCAN_ID, ONLY_SCAN_ID);
    addInquiry(native, 'inq-later', SCAN_ID, ONLY_SCAN_ID);

    const result = deleteUnsentScans(database, OWNER, [ONLY_SCAN_ID], { deleteImage: jest.fn() });

    expect(result.deletedIds).toEqual([ONLY_SCAN_ID]);
    expect(followsUp(native, SCAN_ID)).toBeNull();
    expect(followsUp(native, FINAL_SCAN_ID)).toBe(SCAN_ID);
    expect(native.prepare("SELECT COUNT(*) AS n FROM farmer_inquiries WHERE id = 'inq-wait'").get()).toEqual({ n: 0 });
    expect(native.prepare("SELECT scan_chain_id AS c FROM farmer_inquiries WHERE id = 'inq-later'").get()).toEqual({ c: SCAN_ID });
  });

  it('links a deleted middle check\'s follow-up to its parent', async () => {
    const { database, native } = await seed();
    native.exec(`UPDATE scan_records SET follows_up_scan_id = '${ONLY_SCAN_ID}' WHERE id = '${SCAN_ID}'`);
    native.exec(`UPDATE scan_records SET follows_up_scan_id = '${SCAN_ID}' WHERE id = '${FINAL_SCAN_ID}'`);

    deleteUnsentScans(database, OWNER, [SCAN_ID], { deleteImage: jest.fn() });

    expect(followsUp(native, FINAL_SCAN_ID)).toBe(ONLY_SCAN_ID);
  });

  it('refuses to delete a scan whose question the office already holds', async () => {
    const { database, native } = await seed();
    addInquiry(native, 'inq-sent', ONLY_SCAN_ID, ONLY_SCAN_ID, 'sent');

    const result = deleteUnsentScans(database, OWNER, [ONLY_SCAN_ID], { deleteImage: jest.fn() });

    expect(result).toEqual({ deletedIds: [], refusedIds: [ONLY_SCAN_ID] });
    expect(exists(native, ONLY_SCAN_ID).n).toBe(1);
    expect(native.prepare("SELECT COUNT(*) AS n FROM farmer_inquiries WHERE id = 'inq-sent'").get()).toEqual({ n: 1 });
  });
});

describe('list items carry the delete rule', () => {
  it('marks scan-only and draft-report scans deletable, and sent or finalized ones not', async () => {
    const { database } = await seed();

    const rows = await listScanRecords(database, {}, OWNER, false);
    const deletable = Object.fromEntries(rows.map((row) => [row.id, row.deletable]));

    expect(deletable).toEqual({
      [ONLY_SCAN_ID]: true,
      [SCAN_ID]: true,
      [FINAL_SCAN_ID]: false,
      [SENT_SCAN_ID]: false,
    });
  });
});
