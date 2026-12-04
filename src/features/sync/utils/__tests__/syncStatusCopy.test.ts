import { SyncError } from '@/features/sync/errors/syncErrors';
import {
  formatPendingSummary,
  formatRetryCountdown,
  retryHoldSecondsLeft,
  getBatchSendOutcome,
  getConnectionLabel,
  getHomeSyncNote,
  getReportSyncAttemptOutcome,
  getSyncBadgeLabel,
  getSyncRowSummary,
  INSPECTOR_WORK_WAITING_COPY,
  isServerUnavailable,
} from '@/features/sync/utils/syncStatusCopy';

describe('syncStatusCopy', () => {
  it('summarizes pending reports and visits with one vocabulary', () => {
    expect(formatPendingSummary(0)).toBe('Nothing waiting to send');
    expect(formatPendingSummary(1)).toBe('1 report waiting to send');
    expect(formatPendingSummary(2)).toBe('2 reports waiting to send');
    expect(formatPendingSummary(3, 2, 1)).toBe('2 reports, 1 visit waiting to send');
    expect(formatPendingSummary(7, 1, 2, 1, 1, 2)).toBe('1 plot map, 1 report, 2 visits, 1 aerial photo, 2 answers waiting to send');
    expect(formatRetryCountdown(42)).toBe('42s');
    expect(formatRetryCountdown(125)).toBe('2m 05s');
    expect(retryHoldSecondsLeft(10_500, 10_000)).toBe(1);
    expect(retryHoldSecondsLeft(10_000, 10_000)).toBeNull();
    expect(retryHoldSecondsLeft(null, 10_000)).toBeNull();
    expect(formatPendingSummary(3, 2, 1, 1)).toBe('1 plot map, 2 reports, 1 visit waiting to send');
    expect(formatPendingSummary(1, 0, 1)).toBe('1 visit waiting to send');
    // Proposal: proves M-F9 — an unattributed count must not be named "reports".
    expect(formatPendingSummary(2, 0, 0, 0)).toBe('2 saved items waiting to send');
    expect(formatPendingSummary(1, 0, 0, 0)).toBe('1 saved item waiting to send');
  });

  it('detects server unavailability the same way for every surface', () => {
    expect(isServerUnavailable('available', 'verified', true)).toBe(false);
    expect(isServerUnavailable('unavailable', 'verified', true)).toBe(true);
    // A current successful API observation clears the stale offline wording.
    expect(isServerUnavailable('available', 'unavailable', true)).toBe(false);
    expect(isServerUnavailable('unknown', 'unavailable', true)).toBe(true);
    expect(isServerUnavailable('unavailable', 'verified', false)).toBe(false);
  });

  it('chooses one connection label for the panel', () => {
    expect(getConnectionLabel(null, 'unknown')).toBe('Checking connection');
    expect(getConnectionLabel(false, 'unknown')).toBe('Offline');
    expect(getConnectionLabel(true, 'unavailable')).toBe(
      'Network available · Cannot reach the office',
    );
    expect(getConnectionLabel(true, 'unknown')).toBe(
      'Network available · Office status not checked',
    );
    expect(getConnectionLabel(true, 'available')).toBe('Network and office available');
  });

  it('chooses one row summary across connection states', () => {
    const base = {
      apiReachability: 'available' as const,
      isOnline: true as const,
      pendingCount: 0,
    };
    expect(getSyncRowSummary({ ...base, isSyncing: true })).toBe('Sending saved work…');
    expect(getSyncRowSummary({ ...base, isOnline: null })).toBe('Checking connection');
    expect(getSyncRowSummary({ ...base, isOnline: false })).toBe(
      'Offline · saved work stays on this device',
    );
    expect(getSyncRowSummary({ ...base, pendingCount: 2 })).toBe('2 reports waiting to send');
    expect(
      getSyncRowSummary({ ...base, apiReachability: 'unavailable', pendingCount: 2 }),
    ).toBe('2 reports waiting to send · Cannot reach the office');
    expect(getSyncRowSummary(base)).toBe('Office connected · All saved work is sent');
  });

  it('chooses one short badge label for the Home status', () => {
    expect(getSyncBadgeLabel({ apiReachability: 'available', isOnline: false })).toBe('Offline');
    expect(
      getSyncBadgeLabel({ apiReachability: 'available', isOnline: true, sessionVerification: 'unavailable' }),
    ).toBe('Online');
    expect(getSyncBadgeLabel({ apiReachability: 'unknown', isOnline: true })).toBe(
      'Network available',
    );
    expect(getSyncBadgeLabel({ apiReachability: 'available', isOnline: true })).toBe('Online');
    expect(getSyncBadgeLabel({ apiReachability: 'unknown', isOnline: null })).toBe(
      'Checking connection',
    );
  });

  describe('per-report send confirmation (M02)', () => {
    const target = 'report-target';

    it('confirms success only for the target report', () => {
      expect(
        getReportSyncAttemptOutcome({
          isOnline: true,
          lastSyncErrorCode: null,
          reportSyncStatus: 'synced',
          targetResult: {
            reportId: target,
            remoteId: 'remote-1',
            status: 'synced',
          },
        }),
      ).toEqual({ kind: 'sent', message: 'Sent to office' });
    });

    it('never reports another report’s success as this report’s success', () => {
      expect(
        getReportSyncAttemptOutcome({
          isOnline: true,
          lastSyncErrorCode: 'API_VALIDATION_FAILED',
          reportSyncStatus: 'failed',
          targetResult: {
            error: new SyncError('API_VALIDATION_FAILED', 'rejected'),
            reportId: target,
            status: 'failed',
          },
        }).kind,
      ).toBe('needs-attention');
    });

    it('treats a null attempt as unconfirmed instead of sent', () => {
      const outcome = getReportSyncAttemptOutcome({
        isOnline: false,
        lastSyncErrorCode: null,
        reportSyncStatus: 'pending',
        targetResult: null,
      });
      expect(outcome.kind).toBe('still-waiting');
      expect(outcome.message).toContain('offline');
    });

    it('distinguishes auth, permanent and transient failures', () => {
      expect(
        getReportSyncAttemptOutcome({
          isOnline: true,
          lastSyncErrorCode: 'AUTH_REQUIRED',
          reportSyncStatus: 'failed',
          targetResult: null,
        }).kind,
      ).toBe('sign-in');
      expect(
        getReportSyncAttemptOutcome({
          isOnline: true,
          lastSyncErrorCode: 'IMAGE_MISSING',
          reportSyncStatus: 'failed',
          targetResult: null,
        }).kind,
      ).toBe('needs-attention');
      expect(
        getReportSyncAttemptOutcome({
          isOnline: true,
          lastSyncErrorCode: 'NETWORK_REQUEST_FAILED',
          reportSyncStatus: 'failed',
          targetResult: null,
        }).kind,
      ).toBe('still-waiting');
    });

    it('does not claim success while the target is still pending after a batch', () => {
      const outcome = getReportSyncAttemptOutcome({
        isOnline: true,
        lastSyncErrorCode: null,
        reportSyncStatus: 'pending',
        targetResult: null,
      });
      expect(outcome.kind).toBe('still-waiting');
      expect(outcome.message).not.toContain('Sent to office');
    });
  });
});

describe('getHomeSyncNote', () => {
  const base = { apiReachability: 'available' as const, isOnline: true, pendingCount: 0 };

  it('is silent when everything is sent', () => {
    expect(getHomeSyncNote(base)).toBeNull();
    expect(getHomeSyncNote({ ...base, apiReachability: 'unknown' })).toBeNull();
    expect(getHomeSyncNote({ ...base, isOnline: null })).toBeNull();
  });

  it('keeps unsent counts visible in every state that has any', () => {
    expect(getHomeSyncNote({ ...base, pendingCount: 1 })).toBe('1 report waiting to send.');
    expect(getHomeSyncNote({ ...base, pendingCount: 2, pendingReportsCount: 1, pendingSurveysCount: 1 })).toBe(
      '1 plot map, 1 report waiting to send.',
    );
    expect(getHomeSyncNote({ ...base, isOnline: false })).toBe('Working offline.');
    expect(getHomeSyncNote({ ...base, isOnline: false, pendingCount: 2 })).toBe(
      'Working offline. 2 reports waiting to send.',
    );
    expect(getHomeSyncNote({ ...base, apiReachability: 'unavailable', pendingCount: 1 })).toBe(
      'Cannot reach the office. 1 report waiting to send.',
    );
  });

  it('keeps the unsent count visible while sending', () => {
    expect(getHomeSyncNote({ ...base, isSyncing: true, pendingCount: 2 })).toBe(
      'Sending 2 reports…',
    );
    expect(
      getHomeSyncNote({
        ...base,
        isSyncing: true,
        pendingCount: 2,
        pendingReportsCount: 1,
        pendingSurveysCount: 1,
      }),
    ).toBe('Sending 1 plot map, 1 report…');
    expect(getHomeSyncNote({ ...base, isSyncing: true })).toBe('Sending saved work…');
  });

  it('keeps connection states ahead of sending in progress', () => {
    expect(getHomeSyncNote({ ...base, isOnline: false, isSyncing: true, pendingCount: 2 })).toBe(
      'Working offline. 2 reports waiting to send.',
    );
    expect(
      getHomeSyncNote({
        ...base,
        apiReachability: 'unavailable',
        isSyncing: true,
        pendingCount: 2,
      }),
    ).toBe('Cannot reach the office. 2 reports waiting to send.');
  });
});

describe('getBatchSendOutcome', () => {
  const run = {
    attempted: 0,
    authRequired: false,
    failed: 0,
    haltReason: null,
    results: [],
    synced: 0,
  } as const;

  it('says "Sent to office" only when something was accepted and nothing failed', () => {
    expect(getBatchSendOutcome({ ...run, attempted: 2, synced: 2 }, null)).toEqual({
      kind: 'sent',
      message: 'Sent to office',
    });
  });

  it('keeps a capped run in the waiting state when more records remain', () => {
    expect(
      getBatchSendOutcome(
        { ...run, attempted: 50, haltReason: 'run-limit', synced: 50 },
        null,
        10,
      ),
    ).toEqual({
      kind: 'still-waiting',
      message: '50 records were sent to office — 10 records still waiting to send',
    });
  });

  it('never says "Sent to office" for a run that sent nothing', () => {
    const outcome = getBatchSendOutcome(run, null);
    expect(outcome.kind).toBe('still-waiting');
    expect(outcome.message).toBe('Nothing to send on this device');
  });

  it('reports failures, sign-in and a missing result honestly', () => {
    expect(
      getBatchSendOutcome(
        {
          ...run,
          attempted: 2,
          synced: 1,
          failed: 1,
          results: [
            { reportId: 'r1', status: 'synced', remoteId: 'remote-1' },
            { reportId: 'r2', status: 'failed', error: { code: 'INVALID_LOCAL_RECORD' } },
          ],
        } as never,
        null,
        59,
      ),
    ).toEqual({
      kind: 'failed',
      message:
        '1 record was sent to office — 1 record was not sent; some records need attention; check each record’s status',
    });
    expect(getBatchSendOutcome({ ...run, authRequired: true }, null).kind).toBe('sign-in');
    expect(getBatchSendOutcome(null, 'Office is busy').message).toBe('Office is busy');
    expect(getBatchSendOutcome(null, null).kind).toBe('failed');
  });

  it('acknowledges accepted records when the remaining failures will retry', () => {
    expect(
      getBatchSendOutcome(
        {
          ...run,
          attempted: 2,
          failed: 1,
          results: [
            { reportId: 'r1', status: 'synced', remoteId: 'remote-1' },
            { reportId: 'r2', status: 'failed', error: { code: 'NETWORK_UNAVAILABLE' } },
          ],
          synced: 1,
        } as never,
        null,
        59,
      ),
    ).toEqual({
      kind: 'still-waiting',
      message: '1 record was sent to office — 1 record was not sent; will try again',
    });
  });

  it('promises a retry only when every failure is auto-retryable', () => {
    const retryable = { reportId: 'r1', status: 'failed', error: { code: 'NETWORK_UNAVAILABLE' } };
    const terminal = { reportId: 'r2', status: 'failed', error: { code: 'INVALID_LOCAL_RECORD' } };
    expect(getBatchSendOutcome({ ...run, attempted: 1, failed: 1, results: [retryable] } as never, null).message)
      .toBe('Could not send — will try again');
    expect(getBatchSendOutcome({ ...run, attempted: 2, failed: 2, results: [retryable, terminal] } as never, null).message)
      .toBe('Not sent — some records need attention; check each record’s status');
  });

  it('does not claim the device is ready when a halted run sent nothing', () => {
    expect(
      getBatchSendOutcome(
        { ...run, haltReason: 'transient-blocker' } as never,
        null,
        3,
      ).message,
    ).toBe('Nothing is ready to send — 3 records still waiting to send');
  });

  it('uses pending work when a transient halt masks a capped batch', () => {
    expect(
      getBatchSendOutcome(
        { ...run, attempted: 50, haltReason: 'transient-blocker', synced: 50 },
        null,
        10,
      ),
    ).toEqual({
      kind: 'still-waiting',
      message: '50 records were sent to office — 10 records still waiting to send',
    });
  });

  it('names pending records when no send candidate was ready', () => {
    expect(
      getBatchSendOutcome({ ...run, haltReason: 'empty' }, null, 1),
    ).toEqual({
      kind: 'still-waiting',
      message: 'Nothing is ready to send — 1 record still waiting to send',
    });
  });
});

describe('INSPECTOR_WORK_WAITING_COPY', () => {
  it('is a plain sentence with no number in either language', () => {
    for (const text of Object.values(INSPECTOR_WORK_WAITING_COPY)) {
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toMatch(/\d/);
    }
    expect(INSPECTOR_WORK_WAITING_COPY.en).toBe(
      'Some saved inspector work is waiting for an inspector to sign in on this phone.',
    );
  });
});
