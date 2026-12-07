import type { PropsWithChildren } from 'react';
import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { withCleanup, withFailureHandler } from '@/lib/withCleanup';
import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { purgeExpiredLocalData } from '@/database/localDataLifecycle';
import { canAuthorInspectorWork, canCompleteFieldValidation } from '@/features/auth/capabilities';
import { useAuth } from '@/features/auth/hooks/useAuth';
import {
  countUnsyncedAerialAnalyses,
  findLastSuccessfulAerialAnalysisSyncAt,
  markAerialAnalysisPending,
  resetStaleSyncingAerialAnalyses,
} from '@/features/assignments/data/aerialAnalysisOutboxRepository';
import {
  countUnsyncedFieldValidationCompletions,
  findLastSuccessfulFieldValidationCompletionSyncAt,
  markFieldValidationCompletionPending,
  resetStaleSyncingFieldValidationCompletions,
} from '@/features/assignments/data/fieldValidationCompletionRepository';
import {
  countUnsyncedDetailResponses,
  findLastSuccessfulDetailResponseSyncAt,
  resetStaleSyncingDetailResponses,
} from '@/features/reports/data/fieldReportDetailResponseRepository';
import { syncPendingDetailResponses } from '@/features/reports/services/syncPendingDetailResponses';
import { syncPendingAerialAnalyses } from '@/features/assignments/services/syncPendingAerialAnalyses';
import { syncPendingFieldValidationCompletions } from '@/features/assignments/services/syncPendingFieldValidationCompletions';
import type { MobileSession, SessionVerificationStatus } from '@/features/auth/types';
import {
  countUnsyncedFieldReports,
  findFieldReportUploadRecord,
  findLastSuccessfulFieldReportSyncAt,
  markFieldReportPending,
  resetStaleSyncingFieldReports,
} from '@/features/reports/data/fieldReportSyncRepository';
import { nextAutoRetryDelayMs } from '@/features/sync/domain/retryBackoff';
import { hasUnsentInspectorWork } from '@/features/sync/data/inspectorWorkWaiting';
import { isAutoRetryableSyncErrorCode } from '@/features/sync/errors/syncErrors';
import {
  checkAccountStep,
  net,
  type StepOutcome,
} from '@/features/net/reconnectCoordinator';
import { requeueFailedSends } from '@/features/sync/services/requeueFailedSends';
import { subscribeSyncRecords } from '@/features/sync/services/syncEvents';
import type { SyncResult } from '@/features/sync/services/syncFieldReport';
import {
  syncPendingFieldReports,
  type SyncBatchResult,
  type SyncTriggerSource,
} from '@/features/sync/services/syncPendingFieldReports';
import { countUnsyncedFieldSurveys, findLastSuccessfulFieldSurveySyncAt, resetStaleSyncingFieldSurveys } from '@/features/surveys/data/fieldSurveySyncRepository';
import { syncPendingFieldSurveys } from '@/features/surveys/services/syncPendingFieldSurveys';

export type ApiReachability = 'unknown' | 'available' | 'unavailable';

const MAX_TIMER_DELAY_MS = 2_147_483_647;

interface SyncContextValue {
  apiReachability: ApiReachability;
  errorMessage: string | null;
  isOnline: boolean | null;
  /** Yes/no only, and true only for a farmer session: no count, no details. */
  inspectorWorkWaiting: boolean;
  isSyncing: boolean;
  lastSuccessfulSyncAt: string | null;
  pendingCount: number;
  pendingReportsCount: number;
  pendingSurveysCount: number;
  pendingCompletionsCount: number;
  /** Saved aerial photos waiting to send. */
  pendingAerialsCount?: number;
  /** Saved answers to office detail requests waiting to send. */
  pendingAnswersCount?: number;
  /** Wall-clock time (ms) until which the office asked the phone to wait, or null when sends are not held. */
  retryHoldUntilMs?: number | null;
  retryReport: (reportId: string) => Promise<SyncBatchResult | null>;
  /** Re-queues every failed send that sending again could fix, then sends. */
  sendAllAgain: () => Promise<SyncBatchResult | null>;
  retryAerialAnalysis?: (uploadId: string) => Promise<SyncBatchResult | null>;
  retryFieldValidationCompletion: (completionId: string) => Promise<SyncBatchResult | null>;
  syncNow: (source?: SyncTriggerSource) => Promise<SyncBatchResult | null>;
}

export const SyncContext = createContext<SyncContextValue | null>(null);


export function SyncProvider({ children }: PropsWithChildren) {
  const database = useCaneGuardDatabase();
  const {
    markSessionExpired,
    retrySessionVerification,
    session,
    reportCapabilityRevoked,
    sessionVerification,
    status: authStatus,
  } = useAuth();
  const [isOnline, setIsOnline] = useState<boolean | null>(null);
  const [syncState, setSyncState] = useState<{
    apiReachability: ApiReachability;
    errorMessage: string | null;
    isSyncing: boolean;
    sessionKey: string | null;
  }>({
    apiReachability: 'unknown',
    errorMessage: null,
    isSyncing: false,
    sessionKey: null,
  });
  const [inspectorWorkWaiting, setInspectorWorkWaiting] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingReportsCount, setPendingReportsCount] = useState(0);
  const [pendingCompletionsCount, setPendingCompletionsCount] = useState(0);
  const [pendingSurveysCount, setPendingSurveysCount] = useState(0);
  const [pendingAerialsCount, setPendingAerialsCount] = useState(0);
  const [pendingAnswersCount, setPendingAnswersCount] = useState(0);
  const [retryHoldUntilMs, setRetryHoldUntilMs] = useState<number | null>(null);
  const [lastSuccessfulSyncAt, setLastSuccessfulSyncAt] = useState<string | null>(
    null,
  );
  const onlineRef = useRef<boolean | null>(null);
  const appStateRef = useRef(net.getSnapshot().appState);
  const mounted = useRef(true);
  const sessionToken = session?.token;
  const submitterIdentity = session?.user.uuid;
  const canSyncOfficialRecords = session?.user.role === 'field_reporter';
  const isFarmerSession = session?.user.role === 'farmer';
  const sessionKey = session ? `${session.token}:${session.user.uuid}` : null;
  const sessionRef = useRef<MobileSession | null>(session);
  const sessionVerificationRef = useRef(sessionVerification);
  const retrySessionVerificationRef = useRef(retrySessionVerification);
  const previousVerificationRef = useRef(sessionVerification);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerSessionKey = useRef<string | null>(null);
  const retryNotBefore = useRef(0);
  const latestReachabilityRef = useRef<ApiReachability>('unknown');
  const syncNowRef = useRef<
    ((source?: SyncTriggerSource) => Promise<SyncBatchResult | null>) | null
  >(null);

  const clearRetryTimer = useCallback(() => {
    if (retryTimer.current !== null) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    retryTimerSessionKey.current = null;
  }, []);

  // The screen counts this down; it never gates a send, so a stale value only changes wording.
  const noteRetryHold = useCallback((delayMs: number) => {
    if (mounted.current && delayMs > 0) {
      setRetryHoldUntilMs(Date.now() + delayMs);
    }
  }, []);

  const armRetryTimer = useCallback((delayMs: number) => {
    clearRetryTimer();
    if (
      onlineRef.current !== true ||
      appStateRef.current !== 'active' ||
      !sessionKey
    ) {
      return;
    }
    retryTimerSessionKey.current = sessionKey;
    retryTimer.current = setTimeout(() => {
      const scheduledSessionKey = retryTimerSessionKey.current;
      retryTimer.current = null;
      retryTimerSessionKey.current = null;
      const canRetry = () =>
        mounted.current &&
        onlineRef.current === true &&
        appStateRef.current === 'active' &&
        scheduledSessionKey === getSessionKey(sessionRef.current);
      if (!canRetry()) {
        return;
      }
      // An unverified account holds reports and boundaries; the coordinator
      // reattempts /me first (Check account), then Send saved resumes the queues.
      void net.run('retry-timer', {
        check: () =>
          checkAccountStep(
            sessionVerificationRef.current,
            retrySessionVerificationRef.current,
          ),
      });
    }, Math.min(Math.max(delayMs, 0), MAX_TIMER_DELAY_MS));
  }, [clearRetryTimer, sessionKey]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    sessionVerificationRef.current = sessionVerification;
  }, [sessionVerification]);

  useEffect(() => {
    retrySessionVerificationRef.current = retrySessionVerification;
  }, [retrySessionVerification]);

  useEffect(
    () => () => {
      clearRetryTimer();
      retryNotBefore.current = 0;
      latestReachabilityRef.current = 'unknown';
      setRetryHoldUntilMs(null);
    },
    [clearRetryTimer, sessionKey],
  );

  const refreshPendingCount = useCallback(async (): Promise<number> => {
    const requestedToken = sessionToken;
    const requestedSubmitterIdentity = submitterIdentity;
    if (!requestedSubmitterIdentity) {
      if (
        mounted.current &&
        isSameSession(
          sessionRef.current,
          requestedToken,
          requestedSubmitterIdentity,
        )
      ) {
        setPendingCount(0);
        setPendingReportsCount(0);
        setPendingSurveysCount(0);
        setPendingCompletionsCount(0);
        setPendingAerialsCount(0);
        setPendingAnswersCount(0);
        setLastSuccessfulSyncAt(null);
      }
      return 0;
    }
    if (!canSyncOfficialRecords) {
      if (
        mounted.current &&
        isSameSession(
          sessionRef.current,
          requestedToken,
          requestedSubmitterIdentity,
        )
      ) {
        setPendingCount(0);
        setPendingReportsCount(0);
        setPendingSurveysCount(0);
        setPendingCompletionsCount(0);
        setPendingAerialsCount(0);
        setPendingAnswersCount(0);
        setLastSuccessfulSyncAt(null);
      }
      if (isFarmerSession) {
        const waiting = await hasUnsentInspectorWork(database).catch(() => false);
        if (
          mounted.current &&
          isSameSession(sessionRef.current, requestedToken, requestedSubmitterIdentity)
        ) {
          setInspectorWorkWaiting(waiting);
        }
      }
      return 0;
    }

    const [
      reportCount,
      surveyCount,
      completionCount,
      aerialCount,
      detailCount,
      reportLastSyncedAt,
      surveyLastSyncedAt,
      completionLastSyncedAt,
      aerialLastSyncedAt,
      detailLastSyncedAt,
    ] =
      await Promise.all([
        countUnsyncedFieldReports(database, requestedSubmitterIdentity),
        countUnsyncedFieldSurveys(database, requestedSubmitterIdentity),
        countUnsyncedFieldValidationCompletions(database, requestedSubmitterIdentity),
        countUnsyncedAerialAnalyses(database, requestedSubmitterIdentity),
        countUnsyncedDetailResponses(database, requestedSubmitterIdentity),
        findLastSuccessfulFieldReportSyncAt(database, requestedSubmitterIdentity),
        findLastSuccessfulFieldSurveySyncAt(database, requestedSubmitterIdentity),
        findLastSuccessfulFieldValidationCompletionSyncAt(database, requestedSubmitterIdentity),
        findLastSuccessfulAerialAnalysisSyncAt(database, requestedSubmitterIdentity),
        findLastSuccessfulDetailResponseSyncAt(database, requestedSubmitterIdentity),
      ]);
    const nextPendingCount = reportCount + surveyCount + completionCount + aerialCount + detailCount;
    const lastSyncedAt = latestTimestamp(
      latestTimestamp(reportLastSyncedAt, surveyLastSyncedAt),
      latestTimestamp(
        latestTimestamp(completionLastSyncedAt, aerialLastSyncedAt),
        detailLastSyncedAt,
      ),
    );
    if (
      mounted.current &&
      isSameSession(
        sessionRef.current,
        requestedToken,
        requestedSubmitterIdentity,
      )
    ) {
      setPendingCount(nextPendingCount);
      setPendingReportsCount(reportCount);
      setPendingSurveysCount(surveyCount);
      setPendingCompletionsCount(completionCount);
      setPendingAerialsCount(aerialCount);
      setPendingAnswersCount(detailCount);
      setLastSuccessfulSyncAt(lastSyncedAt);
    }
    return nextPendingCount;
  }, [canSyncOfficialRecords, database, isFarmerSession, sessionToken, submitterIdentity]);

  const syncNow = useCallback(
    async (
      source: SyncTriggerSource = 'manual',
    ): Promise<SyncBatchResult | null> => {
      const sendHeld = () => retryNotBefore.current > performance.now();
      if (sendHeld()) {
        armRetryTimer(retryNotBefore.current - performance.now());
        return null;
      }
      if (source !== 'retry-timer') {
        clearRetryTimer();
      }
      if (
        authStatus !== 'authenticated' ||
        !sessionToken ||
        onlineRef.current !== true
      ) {
        await refreshPendingCount();
        return null;
      }

      const initiatingSession = session;
      if (!initiatingSession) {
        await refreshPendingCount();
        return null;
      }
      if (!canSyncOfficialRecords) {
        await refreshPendingCount();
        return null;
      }

      setSyncState((current) => ({
        ...current,
        errorMessage: null,
        isSyncing: true,
        sessionKey,
      }));
      const isInitiatingSessionCurrent = () =>
        sessionRef.current?.token === initiatingSession.token &&
        sessionRef.current?.user.uuid === initiatingSession.user.uuid;
      const canContinueOfficialRecordSync = () =>
        isInitiatingSessionCurrent() &&
        sessionRef.current?.user.role === 'field_reporter';
      const publishSendOutcome = (result: SyncResult) => {
        if (!canContinueOfficialRecordSync()) {
          return;
        }
        const observedApiReachability = inferApiReachability([result]);
        if (observedApiReachability) {
          latestReachabilityRef.current = observedApiReachability;
          setSyncState((current) => ({
            ...current,
            apiReachability: observedApiReachability,
          }));
        }
        if (
          result.status === 'failed' &&
          result.error.itemScoped &&
          isAutoRetryableSyncErrorCode(result.error.code)
        ) {
          // One locked case waits on its own record cooldown; it must not freeze the other
          // outboxes or manual sends, so no send-wide hold is set. Only a retry is scheduled.
          armRetryTimer(nextAutoRetryDelayMs(result.error.retryAfterMs));
          if (result.error.retryAfterMs !== null) {
            noteRetryHold(nextAutoRetryDelayMs(result.error.retryAfterMs));
          }
        } else if (
          result.status === 'failed' &&
          result.error.retryAfterMs !== null &&
          isAutoRetryableSyncErrorCode(result.error.code)
        ) {
          retryNotBefore.current = Math.max(retryNotBefore.current, performance.now() + nextAutoRetryDelayMs(result.error.retryAfterMs));
          armRetryTimer(retryNotBefore.current - performance.now());
          noteRetryHold(retryNotBefore.current - performance.now());
        }
      };
      return withCleanup(() => withFailureHandler(async () => {
        if (!canContinueOfficialRecordSync()) {
          await refreshPendingCount();
          return null;
        }
        const district = accountDistrict(sessionVerificationRef.current, sessionRef.current);
        // Boundaries go before the reports that refer to them, so the office
        // never holds a report without its boundary. Speed only: the server
        // accepts either order (reports refer to boundaries by client key).
        const surveyResult = await syncPendingFieldSurveys({
          database,
          districtCode: district.code,
          districtVerified: district.verified,
          isSendHeld: sendHeld,
          onOutcome: publishSendOutcome,
          source,
          ownerIdentity: initiatingSession.user.uuid,
          token: initiatingSession.token,
        });
        if (!canContinueOfficialRecordSync()) {
          await refreshPendingCount();
          return null;
        }
        const reportResult = await syncPendingFieldReports({
          database,
          districtCode: district.code,
          isSendHeld: sendHeld,
          onOutcome: publishSendOutcome,
          source,
          submitterIdentity: initiatingSession.user.uuid,
          token: initiatingSession.token,
        });
        if (!canContinueOfficialRecordSync()) {
          await refreshPendingCount();
          return null;
        }
        const completionResult = await syncPendingFieldValidationCompletions({
          database,
          isSendHeld: sendHeld,
          onOutcome: publishSendOutcome,
          source,
          ownerIdentity: initiatingSession.user.uuid,
          token: initiatingSession.token,
        });
        if (!canContinueOfficialRecordSync()) {
          await refreshPendingCount();
          return null;
        }
        const aerialResult = await syncPendingAerialAnalyses({
          database,
          isSendHeld: sendHeld,
          onOutcome: publishSendOutcome,
          source,
          ownerIdentity: initiatingSession.user.uuid,
          token: initiatingSession.token,
        });
        if (!canContinueOfficialRecordSync()) {
          await refreshPendingCount();
          return null;
        }
        // Answers to office detail requests go after the reports they belong to.
        const detailResult = await syncPendingDetailResponses({
          database,
          isSendHeld: sendHeld,
          onOutcome: publishSendOutcome,
          source,
          ownerIdentity: initiatingSession.user.uuid,
          token: initiatingSession.token,
        });
        const result = mergeSyncBatchResults(surveyResult, reportResult, completionResult, aerialResult, detailResult);
        if (!isInitiatingSessionCurrent()) {
          return result;
        }
        if (
          result.results.some(
            (item) => item.status === 'failed' && item.error.code === 'CAPABILITY_REVOKED',
          )
        ) {
          // The office took access away: carried capabilities drop now, the
          // unsent evidence stays, and /me is asked again. Not awaited: the run is over.
          void reportCapabilityRevoked?.();
        }
        if (result.authRequired) {
          clearRetryTimer();
          await markSessionExpired();
          return result;
        }
        const pendingCount = await refreshPendingCount();
        if (!canContinueOfficialRecordSync()) {
          return { ...result, pendingCount };
        }
        if (retryNotBefore.current > performance.now()) {
          armRetryTimer(retryNotBefore.current - performance.now());
        } else if (result.haltReason === 'transient-blocker') {
          armRetryTimer(nextAutoRetryDelayMs(null));
        } else if (result.haltReason === 'run-limit' && (pendingCount ?? 0) > 0) {
          // Yield between bounded passes while there is work left for this session.
          armRetryTimer(1000);
        } else {
          clearRetryTimer();
        }
        if (result.synced > 0) {
          setLastSuccessfulSyncAt(new Date().toISOString());
        }
        if (result.failed > 0 && !result.authRequired) {
          setSyncState((current) => ({
            ...current,
            errorMessage:
              result.haltReason === 'transient-blocker'
                ? 'Waiting to send. Will try again automatically.'
                : `${result.failed} report${result.failed === 1 ? '' : 's'} still need attention.`,
            isSyncing: true,
            sessionKey,
          }));
        }
        return { ...result, pendingCount };
      }, async () => {
        if (isInitiatingSessionCurrent()) {
          setSyncState((current) => ({
            ...current,
            errorMessage: 'CaneGuard could not send the saved reports.',
            isSyncing: true,
            sessionKey,
          }));
          await refreshPendingCount();
        }
        return null;
      }), () => {
        if (mounted.current && isInitiatingSessionCurrent()) {
          setSyncState((current) => ({ ...current, isSyncing: false }));
        }
      });
    },
    [
      authStatus,
      canSyncOfficialRecords,
      armRetryTimer,
      clearRetryTimer,
      database,
      markSessionExpired,
      noteRetryHold,
      refreshPendingCount,
      reportCapabilityRevoked,
      session,
      sessionKey,
      sessionToken,
    ],
  );

  useEffect(() => {
    syncNowRef.current = syncNow;
  }, [syncNow]);

  // Held reports and boundaries wait on the verified account district, so verification
  // completing is itself the trigger to reconsider them, cooldowns included.
  useEffect(() => {
    const wasVerified = previousVerificationRef.current === 'verified';
    previousVerificationRef.current = sessionVerification;
    if (
      sessionVerification === 'verified' &&
      !wasVerified &&
      authStatus === 'authenticated' &&
      onlineRef.current === true &&
      appStateRef.current === 'active'
    ) {
      void net.run('retry-timer', { startAt: 'send-saved' });
    }
  }, [authStatus, sessionVerification]);

  const retryReport = useCallback(
    async (reportId: string) => {
      if (
        authStatus !== 'authenticated' ||
        !submitterIdentity ||
        !canSyncOfficialRecords
      ) {
        return null;
      }
      await findFieldReportUploadRecord(database, reportId, submitterIdentity);
      await markFieldReportPending(database, reportId, submitterIdentity);
      return syncNow('manual');
    },
    [authStatus, canSyncOfficialRecords, database, submitterIdentity, syncNow],
  );

  const retryFieldValidationCompletion = useCallback(
    async (completionId: string) => {
      if (
        authStatus !== 'authenticated' ||
        !submitterIdentity ||
        !canSyncOfficialRecords
      ) {
        return null;
      }
      await markFieldValidationCompletionPending(
        database,
        completionId,
        submitterIdentity,
      );
      return syncNow('manual');
    },
    [authStatus, canSyncOfficialRecords, database, submitterIdentity, syncNow],
  );

  const retryAerialAnalysis = useCallback(
    async (uploadId: string) => {
      if (
        authStatus !== 'authenticated' ||
        !submitterIdentity ||
        !canSyncOfficialRecords
      ) {
        return null;
      }
      await markAerialAnalysisPending(database, uploadId, submitterIdentity);
      return syncNow('manual');
    },
    [authStatus, canSyncOfficialRecords, database, submitterIdentity, syncNow],
  );

  const sendAllAgain = useCallback(async () => {
    if (
      authStatus !== 'authenticated' ||
      !submitterIdentity ||
      !canSyncOfficialRecords
    ) {
      return null;
    }
    await requeueFailedSends(database, submitterIdentity, 'all');
    return syncNow('manual');
  }, [authStatus, canSyncOfficialRecords, database, submitterIdentity, syncNow]);

  // Access failures go back in the queue once per verified sign-in (a session
  // token), for the record types the account can send. A capability re-verified
  // under the same token never re-queues: a denied upload would otherwise loop.
  const canAuthorReports = canAuthorInspectorWork(session?.user);
  const canCompleteValidations = canCompleteFieldValidation(session?.user);
  const requeuedSessionKey = useRef<string | null>(null);
  useEffect(() => {
    if (
      authStatus !== 'authenticated' ||
      sessionVerification !== 'verified' ||
      !submitterIdentity ||
      !canSyncOfficialRecords ||
      requeuedSessionKey.current === sessionKey
    ) {
      return;
    }
    requeuedSessionKey.current = sessionKey;
    void requeueFailedSends(database, submitterIdentity, {
      access: {
        authorReports: canAuthorReports,
        completeValidations: canCompleteValidations,
      },
    })
      .then(async (moved) => {
        if (moved === 0) return;
        await refreshPendingCount();
        if (onlineRef.current === true && appStateRef.current === 'active') {
          void net.run('retry-timer', { startAt: 'send-saved' });
        }
      })
      .catch(() => {
        if (requeuedSessionKey.current === sessionKey) {
          requeuedSessionKey.current = null;
        }
      });
  }, [
    authStatus,
    canAuthorReports,
    canCompleteValidations,
    canSyncOfficialRecords,
    database,
    refreshPendingCount,
    sessionKey,
    sessionVerification,
    submitterIdentity,
  ]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        setSyncState({
          apiReachability: 'unknown',
          errorMessage: null,
          isSyncing: false,
          sessionKey,
        });
      }
    });
    return () => {
      active = false;
    };
  }, [sessionKey]);

  useEffect(() => {
    if (authStatus === 'authenticated') {
      net.rearm();
    }
  }, [authStatus]);

  useEffect(() => {
    mounted.current = true;
    if (!submitterIdentity) {
      const cancelDeferredCount = scheduleAfterFirstPaint(() => {
        if (mounted.current) {
          void refreshPendingCount();
        }
      });
      return () => {
        mounted.current = false;
        cancelDeferredCount();
      };
    }

    const requestedToken = sessionToken;
    const requestedSubmitterIdentity = submitterIdentity;
    // Housekeeping, not first-paint data: the purge and the stale-sync resets
    // only have to finish before the first sync attempt. Running them here kept
    // four database jobs on the cold-start critical path beside the database
    // migration, the auth restore and the first Home queries.
    const cancelDeferredWork = scheduleAfterFirstPaint(() => {
      const staleBefore = new Date(Date.now() - 5 * 60_000).toISOString();
      void purgeExpiredLocalData(
        database,
        requestedSubmitterIdentity,
      ).catch(() => undefined);
      void Promise.all([
        resetStaleSyncingFieldReports(
          database,
          requestedSubmitterIdentity,
          staleBefore,
        ),
        resetStaleSyncingFieldValidationCompletions(
          database,
          requestedSubmitterIdentity,
          staleBefore,
        ),
        resetStaleSyncingAerialAnalyses(
          database,
          requestedSubmitterIdentity,
          staleBefore,
        ),
        resetStaleSyncingDetailResponses(
          database,
          requestedSubmitterIdentity,
          staleBefore,
        ),
        Promise.resolve().then(() => resetStaleSyncingFieldSurveys(database, requestedSubmitterIdentity, staleBefore)),
      ])
        .then(() => {
          if (
            mounted.current &&
            isSameSession(
              sessionRef.current,
              requestedToken,
              requestedSubmitterIdentity,
            )
          ) {
            return refreshPendingCount();
          }
          return undefined;
        })
        .catch(() => {
          if (
            mounted.current &&
            isSameSession(
              sessionRef.current,
              requestedToken,
              requestedSubmitterIdentity,
            )
          ) {
            setSyncState((current) => ({
              ...current,
              errorMessage: 'Interrupted uploads could not be recovered yet.',
              isSyncing: false,
              sessionKey,
            }));
          }
        });
    });

    const unsubscribeRecords = subscribeSyncRecords(() => {
      void refreshPendingCount();
    });
    return () => {
      mounted.current = false;
      cancelDeferredWork();
      unsubscribeRecords();
    };
  }, [
    database,
    refreshPendingCount,
    sessionKey,
    sessionToken,
    submitterIdentity,
  ]);

  // The coordinator owns the one NetInfo and one AppState subscription. Phone
  // network state still lands in isOnline; apiReachability stays derived from
  // upload results above and is never merged with it.
  useEffect(() => {
    const release = net.acquire();
    const apply = (snapshot: ReturnType<typeof net.getSnapshot>) => {
      onlineRef.current = snapshot.online;
      appStateRef.current = snapshot.appState;
      if (snapshot.online !== null) {
        setIsOnline(snapshot.online);
      }
      if (snapshot.online === false || snapshot.appState !== 'active') {
        clearRetryTimer();
      }
    };
    const unsubscribe = net.subscribe(apply);
    // The auth provider may have started the subscription before this mount.
    const initial = net.getSnapshot();
    onlineRef.current = initial.online;
    appStateRef.current = initial.appState;
    let active = true;
    void Promise.resolve().then(() => {
      if (active && initial.online !== null) {
        setIsOnline(net.isOnline ?? initial.online);
      }
    });
    const unregisterSend = net.registerSendSaved(
      async (source): Promise<StepOutcome> => {
        const result = await syncNowRef.current?.(source);
        if (result?.authRequired) return 'sign-in-again';
        const reachability = retryNotBefore.current > performance.now()
          ? latestReachabilityRef.current
          : result ? inferApiReachability(result.results) : null;
        return reachability === 'unavailable' ? 'office-unreachable' : 'ok';
      },
    );
    return () => {
      active = false;
      unregisterSend();
      unsubscribe();
      release();
    };
  }, [clearRetryTimer]);

  const value = useMemo<SyncContextValue>(
    () => ({
      apiReachability:
        syncState.sessionKey === sessionKey
          ? syncState.apiReachability
          : 'unknown',
      errorMessage:
        syncState.sessionKey === sessionKey ? syncState.errorMessage : null,
      inspectorWorkWaiting: isFarmerSession ? inspectorWorkWaiting : false,
      isOnline,
      isSyncing:
        syncState.sessionKey === sessionKey ? syncState.isSyncing : false,
      lastSuccessfulSyncAt: canSyncOfficialRecords
        ? lastSuccessfulSyncAt
        : null,
      pendingCount: canSyncOfficialRecords ? pendingCount : 0,
      pendingReportsCount: canSyncOfficialRecords ? pendingReportsCount : 0,
      pendingSurveysCount: canSyncOfficialRecords ? pendingSurveysCount : 0,
      pendingCompletionsCount: canSyncOfficialRecords
        ? pendingCompletionsCount
        : 0,
      pendingAerialsCount: canSyncOfficialRecords ? pendingAerialsCount : 0,
      pendingAnswersCount: canSyncOfficialRecords ? pendingAnswersCount : 0,
      retryHoldUntilMs: canSyncOfficialRecords ? retryHoldUntilMs : null,
      retryAerialAnalysis,
      retryFieldValidationCompletion,
      retryReport,
      sendAllAgain,
      syncNow,
    }),
    [
      canSyncOfficialRecords,
      inspectorWorkWaiting,
      isFarmerSession,
      isOnline,
      lastSuccessfulSyncAt,
      pendingCount,
      pendingReportsCount,
      pendingSurveysCount,
      pendingCompletionsCount,
      pendingAerialsCount,
      pendingAnswersCount,
      retryHoldUntilMs,
      retryAerialAnalysis,
      retryFieldValidationCompletion,
      retryReport,
      sendAllAgain,
      sessionKey,
      syncNow,
      syncState.apiReachability,
      syncState.errorMessage,
      syncState.isSyncing,
      syncState.sessionKey,
    ],
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

function mergeSyncBatchResults(...batches: SyncBatchResult[]): SyncBatchResult {
  const haltReason = batches.some((batch) => batch.haltReason === 'auth-required')
    ? 'auth-required'
    : batches.some((batch) => batch.haltReason === 'transient-blocker')
      ? 'transient-blocker'
      : batches.some((batch) => batch.haltReason === 'run-limit')
        ? 'run-limit'
        : batches.find((batch) => batch.haltReason)?.haltReason ?? null;
  return {
    attempted: batches.reduce((total, batch) => total + batch.attempted, 0),
    authRequired: batches.some((batch) => batch.authRequired),
    failed: batches.reduce((total, batch) => total + batch.failed, 0),
    haltReason,
    results: batches.flatMap((batch) => batch.results),
    source: batches[0]?.source ?? 'manual',
    synced: batches.reduce((total, batch) => total + batch.synced, 0),
  };
}

function latestTimestamp(first: string | null, second: string | null): string | null {
  if (!first) return second;
  if (!second) return first;
  return Date.parse(first) >= Date.parse(second) ? first : second;
}

/**
 * Infers service availability from the last sync attempt without replacing the
 * separate phone-network signal used for offline gating.
 */
function inferApiReachability(
  results: readonly SyncResult[],
): ApiReachability | null {
  let observation: ApiReachability | null = null;

  for (const syncResult of results) {
    if (syncResult.status === 'synced') {
      observation = 'available';
      continue;
    }
    if (syncResult.status !== 'failed') {
      continue;
    }

    switch (syncResult.error.code) {
      case 'NETWORK_UNAVAILABLE':
      case 'NETWORK_REQUEST_FAILED':
      case 'SERVER_ERROR':
        observation = 'unavailable';
        break;
      case 'AUTH_REQUIRED':
      case 'API_VALIDATION_FAILED':
      case 'CAPABILITY_REVOKED':
      case 'AERIAL_DISABLED':
      case 'VISIT_CASE_CLOSED':
      case 'API_FORBIDDEN':
      case 'API_RATE_LIMITED':
      case 'OFFICE_NOT_READY':
      case 'UPLOAD_TIMED_OUT':
      case 'UPLOAD_TOO_LARGE':
        observation = 'available';
        break;
      default:
        break;
    }
  }

  return observation;
}

function getSessionKey(session: MobileSession | null): string | null {
  return session ? `${session.token}:${session.user.uuid}` : null;
}

function accountDistrict(
  verification: SessionVerificationStatus,
  session: MobileSession | null,
): { code: string; verified: boolean } {
  return verification === 'verified'
    ? { code: session?.user.districtCode?.trim() ?? '', verified: true }
    : { code: '', verified: false };
}

/**
 * Runs `work` once the first frame is out. `requestIdleCallback` is the
 * scheduler React Native points at instead of `InteractionManager`, and the
 * timer fallback keeps the behaviour defined in environments without it (the
 * Jest test runner, for one). Returns a cancel function for effect cleanup.
 */
function scheduleAfterFirstPaint(work: () => void): () => void {
  const requestIdle = (
    globalThis as {
      requestIdleCallback?: (callback: () => void) => number;
      cancelIdleCallback?: (handle: number) => void;
    }
  );

  if (typeof requestIdle.requestIdleCallback === 'function') {
    const handle = requestIdle.requestIdleCallback(work);
    return () => {
      if (typeof requestIdle.cancelIdleCallback === 'function') {
        requestIdle.cancelIdleCallback(handle);
      }
    };
  }

  const timer = setTimeout(work, 0);
  return () => clearTimeout(timer);
}

function isSameSession(
  session: MobileSession | null,
  token: string | undefined,
  submitterIdentity: string | undefined,
): boolean {
  if (!token || !submitterIdentity) {
    return session === null;
  }
  return (
    session?.token === token && session?.user.uuid === submitterIdentity
  );
}
