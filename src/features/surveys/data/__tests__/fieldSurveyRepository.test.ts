import { fieldSurveyMeasurementMigration } from '../../../../../test/fieldSurveyMeasurementMigration';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import type { SQLiteDatabase, SQLiteStatement } from 'expo-sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import * as schema from '@/database/schema';
import {
  countUnsyncedFieldSurveys,
  findFieldSurveySyncCandidates,
  resetStaleSyncingFieldSurveys,
} from '@/features/surveys/data/fieldSurveySyncRepository';
import {
  deleteOwnedFieldSurvey,
  findOwnedFieldSurvey,
  listOwnedFieldSurveys,
  markFieldSurveyPending,
  queueAttachedFieldSurvey,
  saveFieldSurveyDraft,
  updateFieldSurveySyncResult,
} from '@/features/surveys/data/fieldSurveyRepository';
import { ringArea, type SurveyWaypoint } from '@/features/surveys/domain/fieldSurvey';
import { subscribeSyncRecords } from '@/features/sync/services/syncEvents';

function openDatabase(): { database: CaneGuardDatabase; native: DatabaseSync } {
  const native = new DatabaseSync(':memory:');
  native.exec(readFileSync('drizzle/0019_add_field_surveys.sql', 'utf8').replaceAll('--> statement-breakpoint', ''));
  native.exec(readFileSync('drizzle/0021_field_survey_affected_areas.sql', 'utf8').replaceAll('--> statement-breakpoint', ''));
  native.exec(readFileSync('drizzle/0022_peaceful_titania.sql', 'utf8').replaceAll('--> statement-breakpoint', ''));
  native.exec(readFileSync('drizzle/0023_affected_area_waypoints.sql', 'utf8').replaceAll('--> statement-breakpoint', ''));
  native.exec(readFileSync('drizzle/0024_active_affected_waypoints.sql', 'utf8').replaceAll('--> statement-breakpoint', ''));
  native.exec(readFileSync('drizzle/0025_field_survey_author_role.sql', 'utf8').replaceAll('--> statement-breakpoint', ''));
  native.exec(readFileSync('drizzle/0037_net3_survey_provenance.sql', 'utf8').replaceAll('--> statement-breakpoint', ''));
  native.exec(readFileSync('drizzle/0039_field_map_label_outline.sql', 'utf8').replaceAll('--> statement-breakpoint', ''));
  native.exec(fieldSurveyMeasurementMigration());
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

const waypoint: SurveyWaypoint = {
  accuracyMeters: null,
  capturedAt: '2026-10-05T09:00:00.000Z',
  latitude: 14,
  longitude: 120,
  source: 'map',
};
const polygon = { type: 'Polygon' as const, coordinates: [[[120, 14], [120.001, 14], [120.001, 14.001], [120, 14.001], [120, 14]]] };
const plotAreaSqm = ringArea(polygon.coordinates[0]);
const plotWaypoints: SurveyWaypoint[] = [
  { ...waypoint, latitude: 14, longitude: 120 },
  { ...waypoint, latitude: 14, longitude: 120.001 },
  { ...waypoint, latitude: 14.001, longitude: 120.001 },
  { ...waypoint, latitude: 14.001, longitude: 120 },
];

describe('field survey local repository', () => {
  it('stores the farmer truckloads and reference version, keeps them across autosaves, and clears or rejects bad figures', async () => {
    const { database } = openDatabase();
    const base = { authorRole: 'field_reporter' as const, capturedAt: waypoint.capturedAt, clientUuid: 'survey-trucks', districtCode: 'D-01', ownerIdentity: 'owner-1', waypoints: plotWaypoints };
    expect(await saveFieldSurveyDraft(database, base)).toMatchObject({ farmerReportedTruckloads: null, caneReferenceVersion: null });
    expect(await saveFieldSurveyDraft(database, { ...base, farmerReportedTruckloads: 3, caneReferenceVersion: 2 })).toMatchObject({ farmerReportedTruckloads: 3, caneReferenceVersion: 2 });
    // An autosave that says nothing about them leaves them alone.
    expect(await saveFieldSurveyDraft(database, base)).toMatchObject({ farmerReportedTruckloads: 3, caneReferenceVersion: 2 });
    expect(await saveFieldSurveyDraft(database, { ...base, farmerReportedTruckloads: 0, caneReferenceVersion: 2 })).toMatchObject({ farmerReportedTruckloads: 0, caneReferenceVersion: 2 });
    expect(await saveFieldSurveyDraft(database, { ...base, farmerReportedTruckloads: null, caneReferenceVersion: 2 })).toMatchObject({ farmerReportedTruckloads: null, caneReferenceVersion: null });
    for (const bad of [501, -1, 2.5]) {
      expect(await saveFieldSurveyDraft(database, { ...base, farmerReportedTruckloads: bad, caneReferenceVersion: 2 })).toMatchObject({ farmerReportedTruckloads: null, caneReferenceVersion: null });
    }
  });

  it('persists owner-scoped offline drafts and retains one client UUID through sync retries', async () => {
    const { database, native } = openDatabase();
    const draft = await saveFieldSurveyDraft(database, {
      authorRole: 'field_reporter',
      capturedAt: waypoint.capturedAt,
      clientUuid: 'survey-client-1',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: [waypoint],
    });
    expect(draft.status).toBe('draft');
    expect(findOwnedFieldSurvey(database, 'survey-client-1', 'owner-2')).toBeNull();
    expect(listOwnedFieldSurveys(database, 'owner-1')).toHaveLength(1);

    const provenance = { method: 'wgs84-ellipsoid-geodesic', plotAreaSqm, affectedAreaSqm: plotAreaSqm, sourcePolygonCount: 1, overlapRemoved: false, containmentToleranceMeters: 5 };
    const affectedWaypointsForPlot = [
      { latitude: 14, longitude: 120, source: 'map' as const, accuracyMeters: null, capturedAt: '2026-10-05T09:00:00.000Z' },
      { latitude: 14, longitude: 120.001, source: 'gps' as const, accuracyMeters: 3.4, capturedAt: '2026-10-05T09:00:01.000Z' },
      { latitude: 14.001, longitude: 120.001, source: 'gps' as const, accuracyMeters: 3.1, capturedAt: '2026-10-05T09:00:02.000Z' },
      { latitude: 14.001, longitude: 120, source: 'map' as const, accuracyMeters: null, capturedAt: '2026-10-05T09:00:03.000Z' },
    ];
    markFieldSurveyPending(database, draft.clientUuid, 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt, [polygon], plotAreaSqm, [affectedWaypointsForPlot]);
    expect(findOwnedFieldSurvey(database, draft.clientUuid, 'owner-1')).toMatchObject({ status: 'pending', areaSqm: plotAreaSqm, affectedAreaSqm: plotAreaSqm, capturedAt: waypoint.capturedAt });
    expect(JSON.parse(findOwnedFieldSurvey(database, draft.clientUuid, 'owner-1')!.measurementProvenanceJson!)).toEqual(provenance);
    updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', {
      status: 'failed',
      fieldErrors: { polygon: ['Move the boundary inside the assigned plot.'] },
      lastSyncErrorCode: 'API_VALIDATION_FAILED',
    });
    expect(JSON.parse(findOwnedFieldSurvey(database, draft.clientUuid, 'owner-1')!.fieldErrorsJson!)).toEqual({
      polygon: ['Move the boundary inside the assigned plot.'],
    });
    updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'syncing' });
    updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'failed', lastSyncErrorCode: 'UPLOAD_FAILED' });
    updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'syncing' });
    updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'synced', remoteId: 'remote-1' });
    expect(findOwnedFieldSurvey(database, draft.clientUuid, 'owner-1')).toMatchObject({ status: 'synced', remoteId: 'remote-1', syncAttemptCount: 2 });
    expect(native.prepare('SELECT client_uuid FROM field_surveys').get()).toEqual({ client_uuid: 'survey-client-1' });
    native.close();
  });

  // Intent: every draft save recomputes the derived area columns from the saved shape, so an edit never leaves old figures.
  it('recomputes plot and affected measurement columns on every draft save', async () => {
    const { database, native } = openDatabase();
    const base = {
      authorRole: 'field_reporter' as const,
      capturedAt: waypoint.capturedAt,
      clientUuid: 'recompute-1',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
    };
    const quarter = { type: 'Polygon' as const, coordinates: [[[120, 14], [120.0005, 14], [120.0005, 14.0005], [120, 14.0005], [120, 14]]] };
    const quarterWaypoints: SurveyWaypoint[] = [
      { ...waypoint, latitude: 14, longitude: 120 },
      { ...waypoint, latitude: 14, longitude: 120.0005 },
      { ...waypoint, latitude: 14.0005, longitude: 120.0005 },
      { ...waypoint, latitude: 14.0005, longitude: 120 },
    ];

    // Plot only: the plot is measured, the affected ground is not (null, never 0).
    expect(await saveFieldSurveyDraft(database, { ...base, waypoints: plotWaypoints })).toMatchObject({
      status: 'draft', areaSqm: plotAreaSqm, affectedAreaSqm: null, affectedAreaMeasurement: 'not_measured',
    });
    // Drawing an area measures it.
    const withArea = await saveFieldSurveyDraft(database, {
      ...base, waypoints: plotWaypoints, affectedAreaPolygons: [quarter], affectedAreaWaypoints: [quarterWaypoints],
    });
    expect(withArea.affectedAreaMeasurement).toBe('measured');
    expect(withArea.affectedAreaSqm).toBeCloseTo(plotAreaSqm / 4, -1);
    // Deleting every area returns to not measured, not to the old figure and not to 0.
    expect(await saveFieldSurveyDraft(database, { ...base, waypoints: plotWaypoints })).toMatchObject({
      affectedAreaSqm: null, affectedAreaMeasurement: 'not_measured',
    });
    // An explicit "no affected area found" is the only way to a measured 0.
    expect(await saveFieldSurveyDraft(database, { ...base, waypoints: plotWaypoints, affectedZeroConfirmed: true })).toMatchObject({
      affectedAreaSqm: 0, affectedAreaMeasurement: 'measured',
    });
    // Drawing an area supersedes a stale confirmation.
    const superseded = await saveFieldSurveyDraft(database, {
      ...base, waypoints: plotWaypoints, affectedAreaPolygons: [quarter], affectedAreaWaypoints: [quarterWaypoints], affectedZeroConfirmed: true,
    });
    expect(superseded.affectedAreaSqm).toBeGreaterThan(0);
    // A shape that is no longer a valid plot clears every derived column.
    expect(await saveFieldSurveyDraft(database, { ...base, waypoints: plotWaypoints.slice(0, 2) })).toMatchObject({
      areaSqm: null, polygonJson: null, affectedAreaSqm: null, affectedAreaMeasurement: 'not_measured', measurementProvenanceJson: null,
    });
    native.close();
  });

  // Intent: submitting a plot-only boundary stores an unmeasured affected area; zero needs the explicit value.
  it('queues a plot-only boundary as not measured and a confirmed zero as measured', () => {
    const { database, native } = openDatabase();
    void saveFieldSurveyDraft(database, { authorRole: 'field_reporter', capturedAt: waypoint.capturedAt, clientUuid: 'queue-1', districtCode: 'D-01', ownerIdentity: 'owner-1', waypoints: plotWaypoints });
    markFieldSurveyPending(database, 'queue-1', 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt);
    expect(findOwnedFieldSurvey(database, 'queue-1', 'owner-1')).toMatchObject({ status: 'pending', affectedAreaSqm: null, affectedAreaMeasurement: 'not_measured' });

    void saveFieldSurveyDraft(database, { authorRole: 'field_reporter', capturedAt: waypoint.capturedAt, clientUuid: 'queue-2', districtCode: 'D-01', ownerIdentity: 'owner-1', waypoints: plotWaypoints, affectedZeroConfirmed: true });
    markFieldSurveyPending(database, 'queue-2', 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt, [], 0, []);
    expect(findOwnedFieldSurvey(database, 'queue-2', 'owner-1')).toMatchObject({ status: 'pending', affectedAreaSqm: 0, affectedAreaMeasurement: 'measured' });
    native.close();
  });

  // Intent: a figure that does not match its polygons is refused, including a 0 that was not drawn or a null that was.
  it('refuses an affected figure that disagrees with the drawn polygons', async () => {
    const { database, native } = openDatabase();
    await saveFieldSurveyDraft(database, { authorRole: 'field_reporter', capturedAt: waypoint.capturedAt, clientUuid: 'mismatch-1', districtCode: 'D-01', ownerIdentity: 'owner-1', waypoints: plotWaypoints });
    expect(() => markFieldSurveyPending(database, 'mismatch-1', 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt, [polygon], null, [])).toThrow();
    expect(() => markFieldSurveyPending(database, 'mismatch-1', 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt, [], 25, [])).toThrow();
    native.close();
  });

  // Intent: the field name is kept trimmed and capped, a blank one is no name, and editing the draft can change or clear it.
  it('keeps the typed field name trimmed and lets a draft change or clear it', async () => {
    const { database, native } = openDatabase();
    const base = {
      authorRole: 'field_reporter' as const,
      capturedAt: '2026-10-05T09:00:00.000Z',
      clientUuid: 'named-1',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: [waypoint],
    };
    expect((await saveFieldSurveyDraft(database, { ...base, label: '  North lot  ' })).label).toBe('North lot');
    expect((await saveFieldSurveyDraft(database, { ...base, label: 'x'.repeat(80) })).label).toBe('x'.repeat(60));
    expect((await saveFieldSurveyDraft(database, { ...base, label: '   ' })).label).toBeNull();
    expect((await saveFieldSurveyDraft(database, { ...base, clientUuid: 'named-2' })).label).toBeNull();
    native.close();
  });

  // Intent: the map an outline came from is kept once; later edits that do not mention it never erase it.
  it('keeps the earlier map id through edits that do not mention it', async () => {
    const { database, native } = openDatabase();
    const base = {
      authorRole: 'field_reporter' as const,
      capturedAt: '2026-10-05T09:00:00.000Z',
      clientUuid: 'reused-1',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: [waypoint],
    };
    expect((await saveFieldSurveyDraft(database, { ...base, outlineFromRemoteId: '41' })).outlineFromRemoteId).toBe('41');
    expect((await saveFieldSurveyDraft(database, { ...base, label: 'North lot' })).outlineFromRemoteId).toBe('41');
    expect((await saveFieldSurveyDraft(database, { ...base, outlineFromRemoteId: null })).outlineFromRemoteId).toBeNull();
    native.close();
  });

  // Intent: My boundaries reaches older drafts, while callers that only want a short list stay bounded.
  it('returns every stored boundary unless a limit is asked for', async () => {
    const { database, native } = openDatabase();
    for (const [index, id] of ['s-1', 's-2', 's-3'].entries()) {
      await saveFieldSurveyDraft(database, {
        authorRole: 'field_reporter',
        capturedAt: `2026-10-05T09:00:0${index}.000Z`,
        clientUuid: id,
        districtCode: 'D-01',
        ownerIdentity: 'owner-1',
        waypoints: [waypoint],
      });
    }
    expect(listOwnedFieldSurveys(database, 'owner-1').map((row) => row.clientUuid)).toEqual(['s-3', 's-2', 's-1']);
    expect(listOwnedFieldSurveys(database, 'owner-1', 2).map((row) => row.clientUuid)).toEqual(['s-3', 's-2']);
    native.close();
  });

  it('retains affected-area waypoint provenance through draft and pending', async () => {
    const { database, native } = openDatabase();
    const affectedWaypoints = [
      { latitude: 14, longitude: 120, source: 'map' as const, accuracyMeters: null, capturedAt: '2026-10-05T09:00:00.000Z' },
      { latitude: 14, longitude: 120.001, source: 'gps' as const, accuracyMeters: 3.4, capturedAt: '2026-10-05T09:00:01.000Z' },
      { latitude: 14.001, longitude: 120.001, source: 'gps' as const, accuracyMeters: 3.1, capturedAt: '2026-10-05T09:00:02.000Z' },
      { latitude: 14.001, longitude: 120, source: 'map' as const, accuracyMeters: null, capturedAt: '2026-10-05T09:00:03.000Z' },
    ];
    const draft = await saveFieldSurveyDraft(database, {
      authorRole: 'field_reporter',
      capturedAt: waypoint.capturedAt,
      clientUuid: 'survey-provenance',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: [waypoint],
      affectedAreaPolygons: [polygon],
      affectedAreaWaypoints: [affectedWaypoints],
    });
    expect(JSON.parse(draft.affectedAreaWaypointsJson!)).toEqual([affectedWaypoints]);
    markFieldSurveyPending(database, draft.clientUuid, 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt, [polygon], plotAreaSqm, [affectedWaypoints]);
    const pending = findOwnedFieldSurvey(database, draft.clientUuid, 'owner-1')!;
    expect(JSON.parse(pending.affectedAreaWaypointsJson!)).toEqual([affectedWaypoints]);
    expect(JSON.parse(pending.affectedAreaWaypointsJson!)[0][1]).toMatchObject({ source: 'gps', accuracyMeters: 3.4 });
    native.close();
  });

  it('retains unfinished affected waypoints in the draft and clears them on pending', async () => {
    const { database, native } = openDatabase();
    const active = [
      { latitude: 14, longitude: 120, source: 'map' as const, accuracyMeters: null, capturedAt: '2026-10-05T09:00:00.000Z' },
      { latitude: 14, longitude: 120.001, source: 'gps' as const, accuracyMeters: 3.4, capturedAt: '2026-10-05T09:00:01.000Z' },
    ];
    const draft = await saveFieldSurveyDraft(database, {
      authorRole: 'field_reporter',
      capturedAt: waypoint.capturedAt,
      clientUuid: 'survey-unfinished',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: [waypoint],
      activeAffectedWaypoints: active,
    });
    expect(JSON.parse(draft.activeAffectedWaypointsJson!)).toEqual(active);
    expect(findOwnedFieldSurvey(database, draft.clientUuid, 'owner-1')).toMatchObject({ status: 'draft' });
    markFieldSurveyPending(database, draft.clientUuid, 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt);
    const pending = findOwnedFieldSurvey(database, draft.clientUuid, 'owner-1')!;
    expect(pending.status).toBe('pending');
    expect(JSON.parse(pending.activeAffectedWaypointsJson!)).toEqual([]);
    native.close();
  });

  it('rejects affected-area provenance that does not match its polygon', async () => {
    const { database, native } = openDatabase();
    const draft = await saveFieldSurveyDraft(database, {
      authorRole: 'field_reporter',
      capturedAt: waypoint.capturedAt,
      clientUuid: 'survey-provenance-mismatch',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: [waypoint],
    });
    const mismatched = [
      { latitude: 14.002, longitude: 120.002, source: 'gps' as const, accuracyMeters: 2.5, capturedAt: '2026-10-05T09:00:00.000Z' },
      { latitude: 14.002, longitude: 120.003, source: 'gps' as const, accuracyMeters: 2.5, capturedAt: '2026-10-05T09:00:01.000Z' },
      { latitude: 14.003, longitude: 120.003, source: 'gps' as const, accuracyMeters: 2.5, capturedAt: '2026-10-05T09:00:02.000Z' },
    ];
    expect(() => markFieldSurveyPending(database, draft.clientUuid, 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt, [polygon], plotAreaSqm, [mismatched])).toThrow(/provenance/i);
    native.close();
  });

  it('rejects a pending measurement that does not match its polygon geometry', async () => {
    const { database, native } = openDatabase();
    const draft = await saveFieldSurveyDraft(database, {
      authorRole: 'field_reporter',
      capturedAt: waypoint.capturedAt,
      clientUuid: 'survey-invalid-measurement',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: [waypoint],
    });
    expect(() => markFieldSurveyPending(database, draft.clientUuid, 'owner-1', 'D-01', polygon, plotAreaSqm + 100, waypoint.capturedAt)).toThrow(/measured area/i);
    expect(findOwnedFieldSurvey(database, draft.clientUuid, 'owner-1')?.status).toBe('draft');
    native.close();
  });

  it('selects only owner-scoped due retryable surveys and recovers stale uploads', async () => {
    const { database, native } = openDatabase();
    const draft = await saveFieldSurveyDraft(database, {
      authorRole: 'field_reporter',
      capturedAt: waypoint.capturedAt,
      clientUuid: 'survey-client-2',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: [waypoint],
    });
    markFieldSurveyPending(database, draft.clientUuid, 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt);
    expect(findFieldSurveySyncCandidates(database, 'owner-1', 10, { includeRetryableFailed: true })).toHaveLength(1);
    updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'failed', lastSyncErrorCode: 'NETWORK_REQUEST_FAILED' });
    expect(findFieldSurveySyncCandidates(database, 'owner-1', 10, { failedBefore: '9999-01-01T00:00:00.000Z', includeRetryableFailed: true })).toHaveLength(1);
    expect(findFieldSurveySyncCandidates(database, 'owner-2', 10, { includeRetryableFailed: true })).toHaveLength(0);
    expect(countUnsyncedFieldSurveys(database, 'owner-1')).toBe(1);
    updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'syncing' });
    resetStaleSyncingFieldSurveys(database, 'owner-1', '9999-01-01T00:00:00.000Z');
    expect(findOwnedFieldSurvey(database, draft.clientUuid, 'owner-1')).toMatchObject({ status: 'pending', lastSyncErrorCode: 'STALE_SYNC_RECOVERED' });
    native.close();
  });

  it('requires a new client identity after the server rejects a survey UUID', async () => {
    const { database, native } = openDatabase();
    const draft = await saveFieldSurveyDraft(database, {
      authorRole: 'field_reporter',
      capturedAt: waypoint.capturedAt,
      clientUuid: 'survey-client-3',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: [waypoint],
    });
    markFieldSurveyPending(database, draft.clientUuid, 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt);
    updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'failed', lastSyncErrorCode: 'CLIENT_UUID_CONFLICT' });
    expect(() => markFieldSurveyPending(database, draft.clientUuid, 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt)).toThrow(/fresh identity/i);
    await expect(saveFieldSurveyDraft(database, { authorRole: 'field_reporter', capturedAt: waypoint.capturedAt, clientUuid: draft.clientUuid, districtCode: 'D-01', ownerIdentity: 'owner-1', waypoints: [waypoint] })).rejects.toThrow(/cannot be edited/i);
    native.close();
  });
  // Intent: boundaries refuse illegal status moves the way reports do.
  it('refuses illegal sync moves and reports whether the row changed', async () => {
    const { database, native } = openDatabase();
    const draft = await saveFieldSurveyDraft(database, { authorRole: 'field_reporter', capturedAt: waypoint.capturedAt, clientUuid: 'survey-moves', districtCode: 'D-01', ownerIdentity: 'owner-1', waypoints: [waypoint] });
    expect(updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'synced', remoteId: 'x' })).toBe(0);
    expect(findOwnedFieldSurvey(database, draft.clientUuid, 'owner-1')).toMatchObject({ status: 'draft', remoteId: null });
    native.exec("UPDATE field_surveys SET status = 'syncing'");
    expect(updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'synced', remoteId: 'x' })).toBe(1);
    expect(updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'failed', lastSyncErrorCode: 'SERVER_ERROR' })).toBe(0);
    expect(findOwnedFieldSurvey(database, draft.clientUuid, 'owner-1')).toMatchObject({ status: 'synced' });
    native.close();
  });

  // Intent: only drafts are throwaway; queued work stays until the office has it, and the waiting count reflects that.
  it('deletes drafts only and counts only work still owed', async () => {
    const { database, native } = openDatabase();
    for (const id of ['a-draft', 'b-rejected', 'c-retry', 'd-sent']) {
      await saveFieldSurveyDraft(database, { authorRole: 'field_reporter', capturedAt: waypoint.capturedAt, clientUuid: id, districtCode: 'D-01', ownerIdentity: 'owner-1', waypoints: [waypoint] });
    }
    native.exec("UPDATE field_surveys SET status='failed', last_sync_error_code='CLIENT_UUID_CONFLICT' WHERE client_uuid='b-rejected'");
    native.exec("UPDATE field_surveys SET status='failed', last_sync_error_code='SERVER_ERROR' WHERE client_uuid='c-retry'");
    native.exec("UPDATE field_surveys SET status='synced', remote_id='r1' WHERE client_uuid='d-sent'");
    expect(countUnsyncedFieldSurveys(database, 'owner-1')).toBe(1);
    expect(deleteOwnedFieldSurvey(database, 'd-sent', 'owner-1')).toBe(false);
    expect(deleteOwnedFieldSurvey(database, 'c-retry', 'owner-1')).toBe(false);
    expect(deleteOwnedFieldSurvey(database, 'b-rejected', 'owner-1')).toBe(false);
    expect(deleteOwnedFieldSurvey(database, 'a-draft', 'owner-2')).toBe(false);
    expect(deleteOwnedFieldSurvey(database, 'a-draft', 'owner-1')).toBe(true);
    expect(findOwnedFieldSurvey(database, 'a-draft', 'owner-1')).toBeNull();
    expect(findOwnedFieldSurvey(database, 'd-sent', 'owner-1')).not.toBeNull();
    native.close();
  });

  // Intent: the list and home count re-read after every stored state change, so labels and Delete never go stale.
  it('notifies subscribers after each stored state change', async () => {
    const { database, native } = openDatabase();
    const seen: string[] = [];
    const unsubscribe = subscribeSyncRecords(() => {
      seen.push(findOwnedFieldSurvey(database, 'survey-notify', 'owner-1')?.status ?? 'missing');
    });
    const draft = await saveFieldSurveyDraft(database, { authorRole: 'field_reporter', capturedAt: waypoint.capturedAt, clientUuid: 'survey-notify', districtCode: 'D-01', ownerIdentity: 'owner-1', waypoints: [waypoint] });
    markFieldSurveyPending(database, draft.clientUuid, 'owner-1', 'D-01', polygon, plotAreaSqm, waypoint.capturedAt);
    updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'syncing' });
    updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'synced', remoteId: 'remote-1' });
    expect(updateFieldSurveySyncResult(database, draft.clientUuid, 'owner-1', { status: 'failed' })).toBe(0);
    unsubscribe();
    expect(seen).toEqual(['draft', 'pending', 'syncing', 'synced']);
    native.close();
  });

  // Intent: a report's attached boundary is queued to send with it, and a boundary the
  // office cannot receive keeps the report waiting instead of being silently skipped.
  it('queues an attachable attached boundary and refuses the ones that cannot be sent', async () => {
    const { database, native } = openDatabase();
    const base = { authorRole: 'field_reporter' as const, capturedAt: waypoint.capturedAt, ownerIdentity: 'owner-1' };
    await saveFieldSurveyDraft(database, { ...base, clientUuid: 'ok', districtCode: 'D-01', waypoints: plotWaypoints });
    await saveFieldSurveyDraft(database, { ...base, clientUuid: 'two-points', districtCode: 'D-01', waypoints: plotWaypoints.slice(0, 2) });
    await saveFieldSurveyDraft(database, { ...base, clientUuid: 'no-district', districtCode: 'UNSPECIFIED', waypoints: plotWaypoints });

    expect(queueAttachedFieldSurvey(database, 'ok', 'owner-1', 'D-01')).toBe(true);
    expect(findOwnedFieldSurvey(database, 'ok', 'owner-1')?.status).toBe('pending');
    expect(queueAttachedFieldSurvey(database, 'ok', 'owner-1', 'D-01')).toBe(true);
    expect(queueAttachedFieldSurvey(database, 'two-points', 'owner-1', 'D-01')).toBe(false);
    expect(queueAttachedFieldSurvey(database, 'no-district', 'owner-1', '')).toBe(false);
    expect(queueAttachedFieldSurvey(database, 'deleted-on-this-phone', 'owner-1', 'D-01')).toBe(false);
    expect(findOwnedFieldSurvey(database, 'ok', 'owner-1')?.status).toBe('pending');
    expect(findOwnedFieldSurvey(database, 'two-points', 'owner-1')?.status).toBe('draft');
    expect(findOwnedFieldSurvey(database, 'no-district', 'owner-1')?.status).toBe('draft');
    native.close();
  });

  // Intent (item 8): the district comes from the account, so a boundary saved without one
  // is queued with the district the account has now, on both the submit and attach paths.
  it('queues with the account district instead of the district stored on the draft', async () => {
    const { database, native } = openDatabase();
    const base = { authorRole: 'field_reporter' as const, capturedAt: waypoint.capturedAt, ownerIdentity: 'owner-1', waypoints: plotWaypoints };
    await saveFieldSurveyDraft(database, { ...base, clientUuid: 'submitted-stale', districtCode: 'UNSPECIFIED' });
    await saveFieldSurveyDraft(database, { ...base, clientUuid: 'attached-stale', districtCode: 'UNSPECIFIED' });

    markFieldSurveyPending(database, 'submitted-stale', 'owner-1', 'D-07', polygon, plotAreaSqm, waypoint.capturedAt);
    expect(queueAttachedFieldSurvey(database, 'attached-stale', 'owner-1', 'D-07')).toBe(true);
    expect(findOwnedFieldSurvey(database, 'submitted-stale', 'owner-1')).toMatchObject({ status: 'pending', districtCode: 'D-07' });
    expect(findOwnedFieldSurvey(database, 'attached-stale', 'owner-1')).toMatchObject({ status: 'pending', districtCode: 'D-07' });
    native.close();
  });

  // Intent (send-together): damaged saved affected-area data must not be queued and then
  // replaced with nothing, because the office would receive a boundary missing it.
  it('refuses a boundary whose saved affected-area data is damaged', async () => {
    const { database, native } = openDatabase();
    await saveFieldSurveyDraft(database, {
      authorRole: 'field_reporter',
      capturedAt: waypoint.capturedAt,
      clientUuid: 'damaged-areas',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: plotWaypoints,
    });
    native
      .prepare('UPDATE field_surveys SET affected_area_polygons_json = ? WHERE client_uuid = ?')
      .run('{"areas":[]}', 'damaged-areas');

    expect(queueAttachedFieldSurvey(database, 'damaged-areas', 'owner-1', 'D-01')).toBe(false);
    expect(findOwnedFieldSurvey(database, 'damaged-areas', 'owner-1')).toMatchObject({
      status: 'draft',
      affectedAreaPolygonsJson: '{"areas":[]}',
    });
    native.close();
  });

  // Intent: when replacing a completed map for a Field Report, the new survey and the
  // report's field_survey_client_uuid + measurements are persisted together so an OS kill
  // before returning to Field Report never leaves the report linked to the old map.
  it('atomically relinks the draft field report and refreshes measurements when saving a replacement survey', async () => {
    const { database, native } = openDatabase();
    native.exec(`
      CREATE TABLE IF NOT EXISTS field_reports (
        id TEXT PRIMARY KEY,
        scan_record_id TEXT NOT NULL,
        authoring_state TEXT NOT NULL DEFAULT 'draft',
        submitter_identity TEXT,
        field_survey_client_uuid TEXT,
        plot_area_hectares REAL,
        plot_area_measurement TEXT,
        affected_area_hectares REAL,
        affected_area_measurement TEXT,
        affected_portion_percent REAL,
        affected_portion_measurement TEXT,
        observed_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO field_reports (
        id, scan_record_id, authoring_state, submitter_identity, field_survey_client_uuid,
        plot_area_hectares, plot_area_measurement, affected_area_hectares, affected_area_measurement,
        affected_portion_percent, affected_portion_measurement, observed_at, created_at, updated_at
      ) VALUES (
        'report-1', 'scan-1', 'draft', 'owner-1', 'sent-plot-uuid',
        1.2, 'measured', NULL, 'not_measured', NULL, 'not_measured',
        '2026-10-05T08:05:00.000Z', '2026-10-05T08:05:00.000Z', '2026-10-05T08:05:00.000Z'
      );
    `);

    const quarterPolygon = {
      type: 'Polygon' as const,
      coordinates: [[[120, 14], [120.0005, 14], [120.0005, 14.0005], [120, 14.0005], [120, 14]]],
    };
    const quarterWaypoints = [
      { latitude: 14, longitude: 120, source: 'map' as const, accuracyMeters: null, capturedAt: '2026-10-05T09:00:00.000Z' },
      { latitude: 14, longitude: 120.0005, source: 'map' as const, accuracyMeters: null, capturedAt: '2026-10-05T09:00:01.000Z' },
      { latitude: 14.0005, longitude: 120.0005, source: 'map' as const, accuracyMeters: null, capturedAt: '2026-10-05T09:00:02.000Z' },
      { latitude: 14.0005, longitude: 120, source: 'map' as const, accuracyMeters: null, capturedAt: '2026-10-05T09:00:03.000Z' },
    ];

    // Step 1: initial replacement save (plot copied, no affected area yet) relinks the draft report immediately.
    await saveFieldSurveyDraft(database, {
      authorRole: 'field_reporter',
      capturedAt: waypoint.capturedAt,
      clientUuid: 'replacement-draft-uuid',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: plotWaypoints,
      relinkReport: { reportId: 'report-1', replacedSurveyUuid: 'sent-plot-uuid' },
    });

    let reportRow = native
      .prepare('SELECT field_survey_client_uuid, affected_area_hectares, affected_area_measurement, affected_portion_percent FROM field_reports WHERE id = ?')
      .get('report-1') as Record<string, unknown>;
    expect(reportRow.field_survey_client_uuid).toBe('replacement-draft-uuid');
    expect(reportRow.affected_area_hectares).toBeNull();
    expect(reportRow.affected_area_measurement).toBe('not_measured');

    // Step 2: inspector draws affected area and autosave runs; if the OS kills the app now,
    // the draft report already has both the replacement survey link and the measured figures.
    await saveFieldSurveyDraft(database, {
      authorRole: 'field_reporter',
      capturedAt: waypoint.capturedAt,
      clientUuid: 'replacement-draft-uuid',
      districtCode: 'D-01',
      ownerIdentity: 'owner-1',
      waypoints: plotWaypoints,
      affectedAreaPolygons: [quarterPolygon],
      affectedAreaWaypoints: [quarterWaypoints],
      relinkReport: { reportId: 'report-1', replacedSurveyUuid: 'sent-plot-uuid' },
    });

    reportRow = native
      .prepare('SELECT field_survey_client_uuid, plot_area_hectares, affected_area_hectares, affected_area_measurement, affected_portion_percent, affected_portion_measurement FROM field_reports WHERE id = ?')
      .get('report-1') as Record<string, unknown>;
    expect(reportRow.field_survey_client_uuid).toBe('replacement-draft-uuid');
    expect(reportRow.plot_area_hectares).toBeGreaterThan(1.1);
    expect(reportRow.affected_area_hectares).toBeGreaterThan(0.29);
    expect(reportRow.affected_area_measurement).toBe('measured');
    expect(reportRow.affected_portion_percent).toBeCloseTo(25, 0);
    expect(reportRow.affected_portion_measurement).toBe('measured');
    native.close();
  });
});
