import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import type { SQLiteDatabase, SQLiteStatement } from 'expo-sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import * as schema from '@/database/schema';
import {
  findCachedFieldValidationAssignmentForCase,
  listCachedFieldValidationAssignments,
  readCachedFieldValidationSkippedCount,
  replaceCachedFieldValidationAssignments,
} from '@/features/assignments/data/assignmentCacheRepository';
import type { FieldValidationAssignmentUpdate } from '@/features/assignments/domain/assignmentTypes';

function readMigration(filename: string): string {
  return readFileSync(join(process.cwd(), 'drizzle', filename), 'utf8').replaceAll('--> statement-breakpoint', '');
}

function openTestDatabase(): { database: CaneGuardDatabase; native: DatabaseSync } {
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
    '0008_field_validation_assignments.sql',
    '0009_scope_field_validation_assignment_cache_by_owner.sql',
    '0010_numerous_princess_powerful.sql',
    '0011_tidy_meteorite.sql',
    '0012_dapper_sumo.sql',
    '0013_v1_local_scan_migration.sql',
    '0014_safe_songbird.sql',
    '0015_sour_riptide.sql',
    '0016_nervous_gateway.sql',
    '0030_field_validation_snapshot_skipped.sql',
    '0031_gorgeous_ben_grimm.sql',
    '0032_office_case_projection.sql',
    '0034_authority_workflow_status.sql',
    '0035_authority_status_redownload.sql',
    '0040_aerial_check_brief.sql',
    '0051_follow_up_case_rounds.sql',
  ]) native.exec(readMigration(migration));

  const client = {
    prepareSync(sql: string) {
      return createStatementAdapter(native.prepare(sql));
    },
  } as unknown as SQLiteDatabase;
  return { database: drizzle(client, { schema }) as CaneGuardDatabase, native };
}

function createStatementAdapter(statement: StatementSync): SQLiteStatement {
  function execute(params: unknown[]) {
    const result = statement.run(...(params as SQLInputValue[]));
    return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid), getAllSync: () => [], getFirstSync: () => null };
  }
  return {
    executeSync: (params: unknown[] = []) => execute(params),
    executeForRawResultSync: (params: unknown[] = []) => {
      const rows = statement.all(...(params as SQLInputValue[])) as Record<string, unknown>[];
      const columns = statement.columns();
      return { getAllSync: () => rows.map((row) => columns.map((column) => row[column.name])) };
    },
  } as unknown as SQLiteStatement;
}

const ASSIGNMENT: FieldValidationAssignmentUpdate = {
  id: '3fbd7f77-7d6b-4eb0-a1c7-b673f5a2f39f',
  reportUuid: '7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f',
  reportClientUuid: 'cf9023da-e23c-43cb-a3ae-08ec6e0f302e',
  referenceCode: 'CG-2026-0001',
  submitter: { uuid: '1ca4cd6e-ab57-4744-a8be-47a91271fd02', name: 'Ana Reporter' },
  assignee: { uuid: 'd4f4c3b8-4f27-49c7-9ec7-3ab7ea6fc91d', name: 'Mara Field Reporter' },
  submitterIsAssignee: false,
  targetVisitDate: '2026-08-20',
  fieldValidationState: 'assigned',
  assignedAt: '2026-08-13T12:00:00.000Z',
  updatedAt: '2026-08-13T12:00:00.000Z',
  case: {
    barangay: 'Mabini',
    province: 'Negros Occidental',
    municipality: 'Bago',
    farmerOrFarmOwnerName: 'Juan Dela Cruz',
    affectedAreaHectares: 12.5,
    affectedPortionPercent: 42.75,
    capturedAt: '2026-07-20T09:55:00.000Z',
    observedAt: '2026-07-20T09:58:00.000Z',
    submittedAt: '2026-07-20T10:00:00.000Z',
    predictedLabel: 'rust',
    confidence: 0.93,
  },
  previousVisit: null,
};

const OFFICE_ASSIGNMENT: FieldValidationAssignmentUpdate = {
  ...ASSIGNMENT,
  officeCase: {
    version: 3,
    status: {
      workflowStatus: 'assigned',
      caseState: 'open',
      reviewStatus: 'pending',
      updatedAt: '2026-08-13T12:00:00.000Z',
    },
    reporterConcern: { suspectedCondition: 'Rust', observationText: 'Orange spots on leaves' },
    photo: null,
  },
};

describe('field validation assignment cache', () => {
  it('caches several rounds of one case and round-trips the follow-up fields', async () => {
    const { database, native } = openTestDatabase();
    const round2: FieldValidationAssignmentUpdate = {
      ...OFFICE_ASSIGNMENT,
      id: '9cc6a6a0-b20f-4ca8-bb7e-1a34cd191e0f',
      roundNumber: 2,
      purpose: 'advisory_follow_up',
      targetVisitDate: '2026-12-11',
      advisoryContext: {
        actionTaken: 'advisory_provided', title: 'Buffer isolation', content: 'Clear the border rows.',
        reviewerNotes: null, sentAt: '2026-12-01T02:00:00.000Z',
      },
      priorRounds: [{
        uuid: ASSIGNMENT.id, roundNumber: 1, purpose: 'initial_validation', inspectorName: 'L. Bautista',
        visitedAt: '2026-11-27T02:00:00.000Z', followUpOutcome: null, fieldObservation: 'whips',
        fieldFinding: 'smut', freshPhotoAvailable: false,
      }],
    };
    await replaceCachedFieldValidationAssignments(
      database, 'owner-1', [{ ...OFFICE_ASSIGNMENT, fieldValidationState: 'completed' }, round2], '2026-12-02T00:00:00.000Z',
    );
    const rows = await listCachedFieldValidationAssignments(database, 'owner-1');
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.id === round2.id)).toMatchObject({
      roundNumber: 2, purpose: 'advisory_follow_up', advisoryContext: { title: 'Buffer isolation' },
      priorRounds: [{ inspectorName: 'L. Bautista' }],
    });
    // A case lookup prefers the newest round.
    await expect(
      findCachedFieldValidationAssignmentForCase(database, 'owner-1', { caseUuid: ASSIGNMENT.reportUuid, referenceCode: null }),
    ).resolves.toMatchObject({ id: round2.id });
    // A row without the additive fields reads as a first round.
    expect(rows.find((row) => row.id === ASSIGNMENT.id)).toMatchObject({
      roundNumber: 1, purpose: 'initial_validation', advisoryContext: null, priorRounds: [],
    });
    native.close();
  });

  it('stores a complete owner snapshot and removes assignments no longer owned', async () => {
    const { database, native } = openTestDatabase();

    await replaceCachedFieldValidationAssignments(database, 'owner-1', [ASSIGNMENT], '2026-08-13T12:05:00.000Z');
    await expect(listCachedFieldValidationAssignments(database, 'owner-1')).resolves.toEqual([
      expect.objectContaining({
        id: ASSIGNMENT.id,
        ownerIdentity: 'owner-1',
        referenceCode: 'CG-2026-0001',
        case: expect.objectContaining({ predictedLabel: 'rust' }),
        cachedAt: '2026-08-13T12:05:00.000Z',
      }),
    ]);

    await replaceCachedFieldValidationAssignments(database, 'owner-1', [], '2026-08-13T12:06:00.000Z');
    await expect(listCachedFieldValidationAssignments(database, 'owner-1')).resolves.toEqual([]);
    native.close();
  });

  it('keeps owner boundaries when another account receives the same server assignment', async () => {
    const { database, native } = openTestDatabase();
    await replaceCachedFieldValidationAssignments(database, 'owner-1', [ASSIGNMENT], '2026-08-13T12:05:00.000Z');
    await replaceCachedFieldValidationAssignments(database, 'owner-2', [{ ...ASSIGNMENT, assignee: { uuid: 'owner-2', name: 'Other Reporter' } }], '2026-08-13T12:06:00.000Z');

    await expect(listCachedFieldValidationAssignments(database, 'owner-1')).resolves.toEqual([
      expect.objectContaining({ ownerIdentity: 'owner-1', assignee: { uuid: ASSIGNMENT.assignee.uuid, name: ASSIGNMENT.assignee.name } }),
    ]);
    await expect(listCachedFieldValidationAssignments(database, 'owner-2')).resolves.toEqual([
      expect.objectContaining({ ownerIdentity: 'owner-2', assignee: { uuid: 'owner-2', name: 'Other Reporter' } }),
    ]);
    native.close();
  });

  // Proves L1 (review-3 ruling): a cold start followed by a failed refresh still shows the true skipped count.
  it('persists the skipped count with the snapshot and reads it back for a new session', async () => {
    const { database, native } = openTestDatabase();
    await expect(readCachedFieldValidationSkippedCount(database, 'owner-1')).resolves.toBe(0);

    await replaceCachedFieldValidationAssignments(database, 'owner-1', [ASSIGNMENT], '2026-08-13T12:05:00.000Z', undefined, 2);
    await expect(readCachedFieldValidationSkippedCount(database, 'owner-1')).resolves.toBe(2);
    await expect(readCachedFieldValidationSkippedCount(database, 'owner-2')).resolves.toBe(0);

    // An unchanged snapshot still refreshes the count.
    await replaceCachedFieldValidationAssignments(database, 'owner-1', [ASSIGNMENT], '2026-08-13T12:06:00.000Z', undefined, 1);
    await expect(readCachedFieldValidationSkippedCount(database, 'owner-1')).resolves.toBe(1);
    native.close();
  });
  // Proves the case-only lookup resolves the notification's case to the owner's own office-case assignment, never another owner's.
  it('finds the owner office-case assignment by case UUID or reference code', async () => {
    const { database, native } = openTestDatabase();
    await replaceCachedFieldValidationAssignments(database, 'owner-1', [OFFICE_ASSIGNMENT], '2026-08-13T12:05:00.000Z');

    await expect(
      findCachedFieldValidationAssignmentForCase(database, 'owner-1', {
        caseUuid: OFFICE_ASSIGNMENT.reportUuid,
        referenceCode: null,
      }),
    ).resolves.toEqual(expect.objectContaining({ id: OFFICE_ASSIGNMENT.id, ownerIdentity: 'owner-1' }));
    await expect(
      findCachedFieldValidationAssignmentForCase(database, 'owner-1', {
        caseUuid: '00000000-0000-4000-8000-000000000000',
        referenceCode: OFFICE_ASSIGNMENT.referenceCode,
      }),
    ).resolves.toEqual(expect.objectContaining({ id: OFFICE_ASSIGNMENT.id, ownerIdentity: 'owner-1' }));
    await expect(
      findCachedFieldValidationAssignmentForCase(database, 'owner-1', {
        caseUuid: null,
        referenceCode: null,
      }),
    ).resolves.toBeNull();
    native.close();
  });

  // Proves a field-born case keeps its local report destination instead of being captured by the office-case lookup.
  it('ignores a field-born cached assignment without an office-case projection', async () => {
    const { database, native } = openTestDatabase();
    await replaceCachedFieldValidationAssignments(
      database,
      'owner-1',
      [ASSIGNMENT, {
        ...OFFICE_ASSIGNMENT,
        id: '44444444-4444-4444-8444-444444444444',
        reportUuid: '33333333-3333-4333-8333-333333333333',
      }],
      '2026-08-13T12:05:00.000Z',
    );

    await expect(
      findCachedFieldValidationAssignmentForCase(database, 'owner-1', {
        caseUuid: ASSIGNMENT.reportUuid,
        referenceCode: null,
      }),
    ).resolves.toBeNull();
    await expect(
      findCachedFieldValidationAssignmentForCase(database, 'owner-1', {
        caseUuid: null,
        referenceCode: ASSIGNMENT.referenceCode,
      }),
    ).resolves.toEqual(
      expect.objectContaining({ id: '44444444-4444-4444-8444-444444444444' }),
    );
    native.close();
  });

  it('never resolves a case-only lookup to another owner cache', async () => {
    const { database, native } = openTestDatabase();
    await replaceCachedFieldValidationAssignments(database, 'owner-1', [OFFICE_ASSIGNMENT], '2026-08-13T12:05:00.000Z');
    await replaceCachedFieldValidationAssignments(
      database,
      'owner-2',
      [{ ...OFFICE_ASSIGNMENT, id: 'c1f6fd86-3fd0-4b6e-9a9b-1bb5f1c2ac55', assignee: { uuid: 'owner-2', name: 'Other Reporter' } }],
      '2026-08-13T12:06:00.000Z',
    );

    const match = { caseUuid: OFFICE_ASSIGNMENT.reportUuid, referenceCode: OFFICE_ASSIGNMENT.referenceCode };
    await expect(
      findCachedFieldValidationAssignmentForCase(database, 'owner-1', match),
    ).resolves.toEqual(expect.objectContaining({ ownerIdentity: 'owner-1' }));
    await expect(
      findCachedFieldValidationAssignmentForCase(database, 'owner-2', match),
    ).resolves.toEqual(expect.objectContaining({ ownerIdentity: 'owner-2' }));
    await expect(
      findCachedFieldValidationAssignmentForCase(database, 'owner-3', match),
    ).resolves.toBeNull();
    native.close();
  });
  // Proves L4: an office-born case's concern, status and photo survive the cache and are read back offline; a field row reads back with no office case.
  it('round-trips the office case projection and leaves field rows without one', async () => {
    const { database, native } = openTestDatabase();
    const officeCase = {
      version: 3,
      status: { workflowStatus: 'assigned', caseState: 'open', reviewStatus: 'pending', updatedAt: '2026-08-13T12:00:00.000Z' },
      reporterConcern: { suspectedCondition: 'Rust', observationText: 'Orange spots on leaves' },
      photo: { contentType: 'image/jpeg', bytes: 1024 },
    };
    const office = { ...ASSIGNMENT, id: '11111111-1111-4111-8111-111111111111', reportUuid: '22222222-2222-4222-8222-222222222222', officeCase };
    await replaceCachedFieldValidationAssignments(database, 'owner-1', [{ ...ASSIGNMENT, officeCase: null }, office], '2026-08-13T12:05:00.000Z');

    const cached = await listCachedFieldValidationAssignments(database, 'owner-1');
    expect(cached.find((row) => row.id === ASSIGNMENT.id)?.officeCase).toBeNull();
    expect(cached.find((row) => row.id === office.id)?.officeCase).toEqual(officeCase);
    native.close();
  });

  // Proves L10: a scanless office row keeps its missing AI prediction across the
  // cache, so the offline display never sees a placeholder label or a fake score.
  it('round-trips a scanless office row with no AI prediction', async () => {
    const { database, native } = openTestDatabase();
    const officeCase = {
      version: 2,
      status: { workflowStatus: 'assigned', caseState: 'open', reviewStatus: 'pending', updatedAt: '2026-08-13T12:00:00.000Z' },
      reporterConcern: { suspectedCondition: 'Rust', observationText: 'Orange spots on leaves' },
      photo: null,
    };
    const scanless = {
      ...ASSIGNMENT,
      id: '33333333-3333-4333-8333-333333333333',
      reportUuid: '44444444-4444-4444-8444-444444444444',
      case: { ...ASSIGNMENT.case, predictedLabel: null, confidence: null },
      officeCase,
    };

    await replaceCachedFieldValidationAssignments(database, 'owner-1', [scanless], '2026-08-13T12:05:00.000Z');

    const [cached] = await listCachedFieldValidationAssignments(database, 'owner-1');
    expect(cached.case.predictedLabel).toBeNull();
    expect(cached.case.confidence).toBeNull();
    expect(cached.officeCase).toEqual(officeCase);
    native.close();
  });
  it('round-trips unmeasured, measured zero and a four-decimal positive portion through SQLite', async () => {
    const { database, native } = openTestDatabase();
    const withPortion = (suffix: string, value: number | null): FieldValidationAssignmentUpdate => ({
      ...ASSIGNMENT,
      id: `3fbd7f77-7d6b-4eb0-a1c7-b673f5a2f3${suffix}`,
      reportUuid: `7e8c2e48-a2d4-4aca-9a50-9ca460fd7a${suffix}`,
      case: { ...ASSIGNMENT.case, affectedAreaHectares: value === null ? null : 0.0001, affectedPortionPercent: value },
    });

    await replaceCachedFieldValidationAssignments(
      database,
      'owner-1',
      [withPortion('a1', null), withPortion('a2', 0), withPortion('a3', 0.001)],
      '2026-08-13T12:05:00.000Z',
    );

    const cached = await listCachedFieldValidationAssignments(database, 'owner-1');
    const byId = new Map(cached.map((row) => [row.id.slice(-2), row.case.affectedPortionPercent]));
    expect(byId.get('a1')).toBeNull();
    expect(byId.get('a2')).toBe(0);
    expect(byId.get('a3')).toBe(0.001);
    native.close();
  });
});
