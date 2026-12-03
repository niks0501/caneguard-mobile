import type { ApiReachability } from '@/features/sync/providers/SyncProvider';
import { type FarmerLanguage } from '@/constants/copy';
import { isAutoRetryableSyncErrorCode } from '@/features/sync/errors/syncErrors';
import type { OutboxState, OutboxWaitReason } from '@/features/sync/domain/outboxState';
import type { SyncResult } from '@/features/sync/services/syncFieldReport';
import type { SyncBatchResult } from '@/features/sync/services/syncPendingFieldReports';

/** Single-sourced sync status copy for offline field-survey submissions. */
export const FIELD_SURVEY_SYNC_COPY = {
  savedOffline: 'Saved on this device.',
  signInRequired: 'Sign in again before syncing. Your field map remains saved on this device.',
  offline: 'You are offline. Your field map and measured area remain saved on this device; sync when online.',
  synced: 'Field map measurement synced.',
  submit: 'Save and sync measurement',
  submitting: 'Syncing measurement…',
} as const;

/**
 * Farmer-session notice that inspector work is saved on this shared phone. It
 * is a plain yes/no sentence: never a count, a record name or report content,
 * and deliberately worded apart from the future "Ask an inspector to look"
 * queue so farmers do not mix up the two.
 */
export const INSPECTOR_WORK_WAITING_COPY: Record<FarmerLanguage, string> = {
  en: 'Some saved inspector work is waiting for an inspector to sign in on this phone.',
  tl: 'May naka-save na gawain ng inspektor na naghihintay na mag-sign in ang isang inspektor sa teleponong ito.',
};

/**
 * Voice map: how loud a sync state may be. Whisper is plain ink for normal
 * field conditions, Note (amber) is worth a look, Stop (red) is only for what
 * the inspector must fix. Colour never means "all fine".
 */
export type SyncTone = 'whisper' | 'note' | 'stop';

export const SYNC_TONE_COLOR = {
  whisper: 'textSecondary',
  note: 'warning',
  stop: 'danger',
} as const satisfies Record<SyncTone, 'textSecondary' | 'warning' | 'danger'>;

export type SyncToneColorKey = (typeof SYNC_TONE_COLOR)[SyncTone];

/** One plain sentence per named reason a saved item is waiting. */
export const OUTBOX_WAIT_COPY: Record<OutboxWaitReason, string> = {
  offline: 'Waiting for a connection. This stays saved on this phone.',
  'office-down': 'Waiting for the office to be reachable again.',
  'cool-down': 'Waiting about a minute before trying again.',
  'account-check': 'Waiting for your account check to finish.',
  'boundary-first': 'Waiting for the field map to upload first.',
};

/** The one sentence for an outbox state, or null when the state needs no explanation. */
export function getOutboxStateSentence(state: OutboxState): string | null {
  switch (state.kind) {
    case 'waiting':
      return OUTBOX_WAIT_COPY[state.reason];
    case 'queued':
      return 'Saved. It will send as soon as it can.';
    case 'sending':
      return 'Sending to the office now.';
    case 'left-sending':
      return 'The last send did not finish. It will be tried again.';
    case 'sent':
    case 'needs-you':
      return null;
  }
}

/** The send word for an answer to an office detail request: Waiting to send, then Sent. */
export function getDetailResponseStateLabel(state: OutboxState): string {
  switch (state.kind) {
    case 'sent':
      return 'Sent';
    case 'needs-you':
      return UPLOAD_FAILED_META;
    case 'sending':
      return 'Sending';
    default:
      return 'Waiting to send';
  }
}

/** State label for a visit completed on this phone but not yet sent to the office. */
export const VISIT_DONE_WAITING_LABEL = 'Done · waiting to send';

/**
 * Named end states for a visit the office refused, each with the one next step.
 * The saved visit stays on the phone as evidence in every case.
 */
export const VISIT_END_STATE_COPY = {
  moved: {
    label: 'Moved',
    nextStep: 'Moved to another inspector. Your saved visit stays here. Ask the office if it still needs it.',
  },
  'case-closed': {
    label: 'Case closed',
    nextStep: 'The office closed this case. Your saved visit stays here. No further action is needed.',
  },
  'done-by-someone': {
    label: 'Done by someone',
    nextStep: 'Someone else already finished this visit. Your saved visit stays here. No further action is needed.',
  },
  'visit-cancelled': {
    label: 'Visit cancelled',
    nextStep: 'The office cancelled this visit. Your saved visit stays here. No further action is needed.',
  },
  // The one end state the inspector can fix: pick the outcome, then send again.
  'needs-outcome': {
    label: 'Pick the outcome',
    nextStep: 'The office needs the follow-up outcome. Open this visit, pick it and send again. Your saved visit and photos stay here.',
  },
} as const;

/** Delete warning for a scan whose finalized field report has not reached the office. */
export const UNSYNCED_REPORT_DELETE_WARNING = {
  title: 'Delete unsent report?',
  message:
    'This scan has a finished Field Report that has not reached the office yet. Deleting removes the scan, its image, and the report from this device, so the office will never receive it. This cannot be undone.',
  confirmLabel: 'Delete anyway',
} as const;

/** Meta line for a saved upload that could not be sent yet. */
export const UPLOAD_FAILED_META = 'Could not send';

/**
 * Tone for the phone's connection. Offline, checking and unsent work are
 * ordinary in the field. An unreachable office or a sync error message earns a
 * Note; Stop is reserved for what the inspector must fix.
 */
export function getConnectionTone(input: {
  apiReachability: ApiReachability;
  hasError?: boolean;
  isOnline: boolean | null;
  sessionVerification?: string;
}): SyncTone {
  if (
    input.hasError ||
    isServerUnavailable(input.apiReachability, input.sessionVerification, input.isOnline)
  ) {
    return 'note';
  }
  return 'whisper';
}

export type SyncWordingInput = {
  apiReachability: ApiReachability;
  isOnline: boolean | null;
  isSyncing?: boolean;
  pendingCompletionsCount?: number;
  pendingSurveysCount?: number;
  pendingAerialsCount?: number;
  pendingAnswersCount?: number;
  pendingCount: number;
  pendingReportsCount?: number;
  sessionVerification?: string;
};

/** Saved work waiting on this phone, by kind. Zero kinds are left out. */
export interface SavedWorkCounts {
  reports: number;
  visits: number;
  plotMaps: number;
  aerials: number;
  answers: number;
}

const SAVED_WORK_NOUNS: Record<keyof SavedWorkCounts, [string, string]> = {
  plotMaps: ['plot map', 'plot maps'],
  reports: ['report', 'reports'],
  visits: ['visit', 'visits'],
  aerials: ['aerial photo', 'aerial photos'],
  answers: ['answer', 'answers'],
};

/** "1 plot map, 2 reports, 1 visit": the itemized list, or null when nothing is waiting by kind. */
export function formatSavedWorkItems(counts: Partial<SavedWorkCounts>): string | null {
  const parts = (['plotMaps', 'reports', 'visits', 'aerials', 'answers'] as const)
    .map((kind) => {
      const count = counts[kind] ?? 0;
      return count > 0 ? `${count} ${SAVED_WORK_NOUNS[kind][count === 1 ? 0 : 1]}` : null;
    })
    .filter((part): part is string => part !== null);
  return parts.length ? parts.join(', ') : null;
}

export function formatPendingSummary(
  pendingCount: number,
  reportsCount: number = pendingCount,
  completionsCount: number = 0,
  surveysCount: number = 0,
  aerialsCount: number = 0,
  answersCount: number = 0,
): string {
  const items = formatSavedWorkItems({
    reports: reportsCount,
    visits: completionsCount,
    plotMaps: surveysCount,
    aerials: aerialsCount,
    answers: answersCount,
  });
  if (items) {
    return `${items} waiting to send`;
  }
  if (pendingCount <= 0) {
    return 'Nothing waiting to send';
  }
  // No per-kind count to name: say "saved items" rather than guessing "reports".
  return `${pendingCount} ${pendingCount === 1 ? 'saved item' : 'saved items'} waiting to send`;
}

/** Whole seconds left until `holdUntilMs`, or null when sends are not held. */
export function retryHoldSecondsLeft(holdUntilMs: number | null | undefined, nowMs: number): number | null {
  if (!holdUntilMs) return null;
  const seconds = Math.ceil((holdUntilMs - nowMs) / 1000);
  return seconds > 0 ? seconds : null;
}

/** "42s" under a minute, "2m 05s" after: the live countdown shown while the office asks the phone to wait. */
export function formatRetryCountdown(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

export function isServerUnavailable(
  apiReachability: ApiReachability,
  sessionVerification?: string,
  isOnline?: boolean | null,
): boolean {
  if (isOnline === false) {
    // Offline has its own label; it is not evidence the office is unreachable.
    return false;
  }
  // A current, successful API observation outranks an older verification
  // attempt that failed while the phone was offline.
  if (apiReachability === 'available') {
    return false;
  }
  if (sessionVerification === 'unavailable') {
    return true;
  }
  return apiReachability === 'unavailable';
}

export function getConnectionLabel(
  isOnline: boolean | null,
  apiReachability: ApiReachability,
  sessionVerification?: string,
): string {
  if (isOnline === null) {
    return 'Checking connection';
  }
  if (isOnline === false) {
    return 'Offline';
  }
  if (isServerUnavailable(apiReachability, sessionVerification, isOnline)) {
    return 'Network available · Cannot reach the office';
  }
  if (apiReachability === 'unknown') {
    return 'Network available · Office status not checked';
  }
  return 'Network and office available';
}

export function getSyncBadgeLabel(input: {
  apiReachability: ApiReachability;
  isOnline: boolean | null;
  sessionVerification?: string;
}): 'Offline' | 'Office unreachable' | 'Network available' | 'Online' | 'Checking connection' {
  const { apiReachability, isOnline, sessionVerification } = input;
  if (isOnline === false) {
    return 'Offline';
  }
  if (isServerUnavailable(apiReachability, sessionVerification, isOnline)) {
    return 'Office unreachable';
  }
  if (isOnline === true) {
    return apiReachability === 'unknown' ? 'Network available' : 'Online';
  }
  return 'Checking connection';
}

export function getSyncRowSummary(input: SyncWordingInput): string {
  const {
    apiReachability,
    isOnline,
    isSyncing = false,
    pendingCompletionsCount = 0,
    pendingCount,
    pendingReportsCount = pendingCount,
    pendingSurveysCount = 0,
    pendingAerialsCount = 0,
    pendingAnswersCount = 0,
    sessionVerification,
  } = input;

  const serverUnavail = isServerUnavailable(apiReachability, sessionVerification, isOnline);
  const hasPending = pendingCount > 0;
  const pendingSummary = formatPendingSummary(
    pendingCount,
    pendingReportsCount,
    pendingCompletionsCount,
    pendingSurveysCount,
    pendingAerialsCount,
    pendingAnswersCount,
  );

  if (isSyncing) {
    return 'Sending saved work…';
  }
  if (isOnline === null) {
    return 'Checking connection';
  }
  if (isOnline === false) {
    return 'Offline · saved work stays on this device';
  }
  if (serverUnavail) {
    return hasPending
      ? `${pendingSummary} · Cannot reach the office`
      : 'Network available · Cannot reach the office';
  }
  if (hasPending) {
    return pendingSummary;
  }
  if (apiReachability === 'unknown') {
    return 'Network available · Office status not checked';
  }
  return 'Office connected · All saved work is sent';
}

export type ReportSyncAttemptKind =
  | 'sent'
  | 'sign-in'
  | 'needs-attention'
  | 'still-waiting';

export interface ReportSyncAttemptOutcome {
  kind: ReportSyncAttemptKind;
  message: string;
}

/**
 * Chooses the confirmation for one report after a manual send attempt. Success
 * for a different report in the same batch is never success for this target,
 * and a null/failed attempt never produces "Sent to office".
 */
export function getReportSyncAttemptOutcome(input: {
  isOnline: boolean | null;
  lastSyncErrorCode: string | null | undefined;
  reportSyncStatus: string | null | undefined;
  targetResult: SyncResult | null;
}): ReportSyncAttemptOutcome {
  const { isOnline, lastSyncErrorCode, reportSyncStatus, targetResult } = input;

  if (
    reportSyncStatus === 'synced' ||
    targetResult?.status === 'synced' ||
    targetResult?.status === 'already-synced'
  ) {
    return { kind: 'sent', message: 'Sent to office' };
  }

  const failedCode =
    reportSyncStatus === 'failed'
      ? lastSyncErrorCode ??
        (targetResult?.status === 'failed' ? targetResult.error.code : null)
      : targetResult?.status === 'failed'
        ? targetResult.error.code
        : null;

  if (failedCode === 'AUTH_REQUIRED') {
    return {
      kind: 'sign-in',
      message: 'Not sent — sign in again to send this report',
    };
  }
  if (failedCode && !isAutoRetryableSyncErrorCode(failedCode)) {
    return {
      kind: 'needs-attention',
      message: 'Not sent — this report needs attention before it can be sent',
    };
  }
  if (failedCode) {
    return {
      kind: 'still-waiting',
      message: 'Still waiting to send — CaneGuard will retry automatically',
    };
  }

  return {
    kind: 'still-waiting',
    message:
      isOnline === false
        ? 'Still waiting to send — you are offline. This report stays on this device'
        : 'Not confirmed as sent — check the status above before trying again',
  };
}

export interface BatchSendOutcome {
  kind: 'sent' | 'sign-in' | 'failed' | 'still-waiting';
  message: string;
}

/**
 * Chooses the confirmation after a manual "send everything" attempt. "Sent to
 * office" needs at least one report actually accepted and none left failed; a
 * run that sent nothing is never a success.
 */
export function getBatchSendOutcome(
  result:
    | (Pick<
        SyncBatchResult,
        'attempted' | 'authRequired' | 'failed' | 'haltReason' | 'synced'
      > & { results: readonly SyncResult[] })
    | null,
  errorMessage: string | null,
  pendingCount: number | null = null,
): BatchSendOutcome {
  const waitingSummary =
    pendingCount !== null && pendingCount > 0
      ? `${pendingCount} ${pendingCount === 1 ? 'record' : 'records'} still waiting to send`
      : null;
  if (result?.authRequired) {
    return { kind: 'sign-in', message: 'Session expired — please sign in again' };
  }
  if (result && result.failed > 0) {
    const needsAttention = result.results.some(
      (item) => item.status === 'failed' && !isAutoRetryableSyncErrorCode(item.error.code),
    );
    if (result.synced > 0) {
      const sentSummary = `${result.synced} ${result.synced === 1 ? 'record was' : 'records were'} sent to office`;
      const failedSummary = `${result.failed} ${result.failed === 1 ? 'record was' : 'records were'} not sent`;
      return needsAttention
        ? {
            kind: 'failed',
            message: `${sentSummary} — ${failedSummary}; some records need attention; check each record’s status`,
          }
        : {
            kind: 'still-waiting',
            message: `${sentSummary} — ${failedSummary}; will try again`,
          };
    }
    return {
      kind: 'failed',
      message: needsAttention
        ? 'Not sent — some records need attention; check each record’s status'
        : 'Could not send — will try again',
    };
  }
  if (result && result.synced > 0) {
    if (waitingSummary) {
      const sentSummary = `${result.synced} ${result.synced === 1 ? 'record was' : 'records were'} sent to office`;
      return {
        kind: 'still-waiting',
        message: `${sentSummary} — ${waitingSummary}`,
      };
    }
    return { kind: 'sent', message: 'Sent to office' };
  }
  if (result) {
    return {
      kind: 'still-waiting',
      message:
        waitingSummary
          ? `Nothing is ready to send — ${waitingSummary}`
          : result.attempted === 0
            ? 'Nothing to send on this device'
            : result.haltReason === 'transient-blocker'
              ? 'Nothing was sent yet — sending is paused on this device; check each record’s status'
              : 'Nothing was sent yet — check each record’s status',
    };
  }
  return {
    kind: 'failed',
    message: errorMessage ?? 'Could not send — will try again',
  };
}

function formatPendingCounts(input: SyncWordingInput): string {
  const {
    pendingCompletionsCount = 0,
    pendingCount,
    pendingReportsCount = pendingCount,
    pendingSurveysCount = 0,
    pendingAerialsCount = 0,
    pendingAnswersCount = 0,
  } = input;
  return formatPendingSummary(
    pendingCount,
    pendingReportsCount,
    pendingCompletionsCount,
    pendingSurveysCount,
    pendingAerialsCount,
    pendingAnswersCount,
  ).replace(/ waiting to send$/, '');
}

/**
 * The one-sentence send state for the Home Morning Note, or null when nothing
 * is worth saying. Unsent counts always stay visible so silence is never read
 * as doubt. These sentences are proposals awaiting owner review.
 */
export function getHomeSyncNote(input: SyncWordingInput): string | null {
  const { apiReachability, isOnline, isSyncing = false, pendingCount, sessionVerification } = input;
  const counts = pendingCount > 0 ? formatPendingCounts(input) : null;

  if (isOnline === false) {
    return counts ? `Working offline. ${capitalize(counts)} waiting to send.` : 'Working offline.';
  }
  if (isServerUnavailable(apiReachability, sessionVerification, isOnline)) {
    return counts
      ? `Cannot reach the office. ${capitalize(counts)} waiting to send.`
      : 'Cannot reach the office.';
  }
  if (isSyncing) {
    return counts ? `Sending ${counts}…` : 'Sending saved work…';
  }
  if (counts) {
    return `${capitalize(counts)} waiting to send.`;
  }
  return null;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
