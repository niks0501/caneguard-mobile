import { eq } from 'drizzle-orm';

import { aerialAnalysisOutbox, fieldReportDetailResponses, fieldReports, fieldSurveys, fieldValidationCompletions } from '@/database/schema';
import { hasCoolingRetryableAerialAnalysis } from '@/features/assignments/data/aerialAnalysisOutboxRepository';
import { hasCoolingRetryableFieldValidationCompletion } from '@/features/assignments/data/fieldValidationCompletionRepository';
import { createDetailResponseSyncRepository } from '@/features/reports/data/fieldReportDetailResponseRepository';
import { countCoolingRetryableFieldSurveys } from '@/features/surveys/data/fieldSurveySyncRepository';
import { syncFieldReport } from '@/features/sync/services/syncFieldReport';
import { syncPendingFieldReports } from '@/features/sync/services/syncPendingFieldReports';

import { hasCoolingRetryableFieldReport, resetStaleSyncingFieldReports } from '@/features/reports/data/fieldReportSyncRepository';
import { FARMER_A, FARMER_B, insertScan, openFarmerTestDatabase } from '../../../../../test/farmerCareTestDatabase';

jest.mock('@/features/sync/services/syncFieldReport', () => ({ syncFieldReport: jest.fn() }));

describe('abandoned sends (CAW-109)', () => {
  it('does not reclaim a live report send when a second batch starts after five minutes', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-26T01:00:00.000Z'));
    const { database, native } = openFarmerTestDatabase();
    let completeSend: (() => void) | undefined;
    const running: Promise<unknown>[] = [];
    try {
      insertScan(database, { id: 'scan-live', owner: FARMER_A });
      database.insert(fieldReports).values({
        id: 'report-live', scanRecordId: 'scan-live', authoringState: 'finalized',
        submitterIdentity: FARMER_A, observedAt: '2026-11-26T01:00:00.000Z',
        submittedAt: '2026-11-26T01:00:00.000Z', createdAt: '2026-11-26T01:00:00.000Z',
        updatedAt: '2026-11-26T01:00:00.000Z', syncStatus: 'pending',
      }).run();
      let signalStarted!: () => void;
      const started = new Promise<void>((resolve) => { signalStarted = resolve; });
      const finish = new Promise<void>((resolve) => { completeSend = resolve; });
      jest.mocked(syncFieldReport).mockImplementation(async ({ reportId, repository }) => {
        await repository.markSyncing(reportId, new Date().toISOString());
        signalStarted();
        await finish;
        await repository.markSynced(reportId, 'office-case-1', new Date().toISOString());
        return { reportId, remoteId: 'office-case-1', status: 'synced' };
      });
      const options = { database, districtCode: 'D-01', source: 'retry-timer' as const, submitterIdentity: FARMER_A, token: 'test-token' };
      const first = syncPendingFieldReports(options);
      running.push(first);
      await started;
      jest.setSystemTime(new Date('2026-11-26T01:06:00.000Z'));
      const second = syncPendingFieldReports(options);
      running.push(second);
      expect(second).toBe(first);
      expect(database.select().from(fieldReports).where(eq(fieldReports.id, 'report-live')).get()?.syncStatus).toBe('syncing');
      expect(syncFieldReport).toHaveBeenCalledTimes(1);
      completeSend?.();
      await expect(second).resolves.toMatchObject({ attempted: 1, synced: 1 });
    } finally {
      completeSend?.();
      await Promise.allSettled(running);
      jest.clearAllMocks();
      jest.useRealTimers();
      native.close();
    }
  });

  it('sends an interrupted report on a retry-timer run after the guard', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-26T01:01:00.000Z'));
    const { database, native } = openFarmerTestDatabase();
    try {
      insertScan(database, { id: 'scan-retry', owner: FARMER_A });
      database.insert(fieldReports).values({
        id: 'report-retry', scanRecordId: 'scan-retry', authoringState: 'finalized',
        submitterIdentity: FARMER_A, observedAt: '2026-11-26T01:00:00.000Z',
        submittedAt: '2026-11-26T01:00:00.000Z', createdAt: '2026-11-26T01:00:00.000Z',
        updatedAt: '2026-11-26T01:00:00.000Z', syncStatus: 'syncing',
        lastSyncAttemptAt: '2026-11-26T01:00:00.000Z',
      }).run();
      jest.mocked(syncFieldReport).mockImplementation(async ({ reportId, repository }) => {
        await repository.markSyncing(reportId, new Date().toISOString());
        await repository.markSynced(reportId, 'office-case-1', new Date().toISOString());
        return { reportId, remoteId: 'office-case-1', status: 'synced' };
      });
      const options = { database, districtCode: 'D-01', source: 'retry-timer' as const, submitterIdentity: FARMER_A, token: 'test-token' };
      expect(await syncPendingFieldReports(options)).toMatchObject({ attempted: 0, haltReason: 'transient-blocker' });
      expect(syncFieldReport).not.toHaveBeenCalled();
      jest.setSystemTime(new Date('2026-11-26T01:06:00.000Z'));
      expect(await syncPendingFieldReports(options)).toMatchObject({ attempted: 1, synced: 1 });
      expect(syncFieldReport).toHaveBeenCalledTimes(1);
      expect(database.select().from(fieldReports).where(eq(fieldReports.id, 'report-retry')).get()).toMatchObject({ syncStatus: 'synced', remoteId: 'office-case-1' });
    } finally {
      jest.clearAllMocks();
      jest.useRealTimers();
      native.close();
    }
  });
  it('keeps recent boundary, visit, aerial and detail answer claims scheduled for the owning account', async () => {
    const { database, native } = openFarmerTestDatabase();
    const at = '2026-11-26T01:00:00.000Z';
    const before = '2026-11-26T00:59:00.000Z';
    try {
      database.insert(fieldSurveys).values({ clientUuid: 'boundary-1', ownerIdentity: FARMER_A, districtCode: 'D-01', waypointsJson: '[]', capturedAt: at, createdAt: at, updatedAt: at, status: 'syncing' }).run();
      database.insert(fieldValidationCompletions).values({ id: 'visit-1', ownerIdentity: FARMER_A, assignmentId: 'assignment-1', reportUuid: 'case-1', fieldObservation: 'Rust on leaves', fieldFinding: 'Rust observed', actionTaken: 'Advised monitoring', visitedAt: at, gpsOutcome: 'unavailable', gpsAttemptedAt: at, createdAt: at, updatedAt: at, lastSyncAttemptAt: at, syncStatus: 'syncing' }).run();
      database.insert(aerialAnalysisOutbox).values({ id: 'aerial-1', ownerIdentity: FARMER_A, assignmentId: 'assignment-1', reportUuid: 'case-1', imageUri: 'file:///photos/aerial.jpg', imageMimeType: 'image/jpeg', imageSizeBytes: 4096, createdAt: at, updatedAt: at, lastSyncAttemptAt: at, syncStatus: 'syncing' }).run();
      database.insert(fieldReportDetailResponses).values({ id: 'answer-1', ownerIdentity: FARMER_A, requestUuid: 'request-1', reportRemoteId: 'case-1', answersJson: '{"notes":{"value":"Rust on leaves"}}', createdAt: at, updatedAt: at, lastSyncAttemptAt: at, syncStatus: 'syncing' }).run();
      expect([
        countCoolingRetryableFieldSurveys(database, FARMER_A, before),
        await hasCoolingRetryableFieldValidationCompletion(database, FARMER_A, before),
        await hasCoolingRetryableAerialAnalysis(database, FARMER_A, before),
        await createDetailResponseSyncRepository(database, FARMER_A).hasCoolingRetryable(before),
      ]).toEqual([1, true, true, true]);
      expect(countCoolingRetryableFieldSurveys(database, FARMER_B, before)).toBe(0);
      expect(await hasCoolingRetryableFieldValidationCompletion(database, FARMER_B, before)).toBe(false);
      expect(await hasCoolingRetryableAerialAnalysis(database, FARMER_B, before)).toBe(false);
      expect(await createDetailResponseSyncRepository(database, FARMER_B).hasCoolingRetryable(before)).toBe(false);
    } finally {
      native.close();
    }
  });
  it('keeps a recent sending claim scheduled for its owner and recovers it only after the stale guard', async () => {
    const { database, native } = openFarmerTestDatabase();
    try {
      insertScan(database, { id: 'scan-claim', owner: FARMER_A });
      database.insert(fieldReports).values({
        id: 'report-claim', scanRecordId: 'scan-claim', authoringState: 'finalized',
        submitterIdentity: FARMER_A, observedAt: '2026-11-26T01:00:00.000Z',
        submittedAt: '2026-11-26T01:00:00.000Z', createdAt: '2026-11-26T01:00:00.000Z',
        updatedAt: '2026-11-26T01:00:00.000Z', syncStatus: 'syncing',
        lastSyncAttemptAt: '2026-11-26T01:00:00.000Z',
      }).run();
      await resetStaleSyncingFieldReports(database, FARMER_A, '2026-11-26T00:59:00.000Z');
      expect(await hasCoolingRetryableFieldReport(database, FARMER_A, '2026-11-26T00:59:00.000Z')).toBe(true);
      expect(await hasCoolingRetryableFieldReport(database, FARMER_B, '2026-11-26T00:59:00.000Z')).toBe(false);
      expect(database.select().from(fieldReports).where(eq(fieldReports.id, 'report-claim')).get()?.syncStatus).toBe('syncing');
      await resetStaleSyncingFieldReports(database, FARMER_A, '2026-11-26T01:00:01.000Z');
      expect(database.select().from(fieldReports).where(eq(fieldReports.id, 'report-claim')).get()?.syncStatus).toBe('pending');
    } finally {
      native.close();
    }
  });
});
