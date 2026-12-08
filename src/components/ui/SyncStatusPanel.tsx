import { Feather } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/AppButton';
import { useToast } from '@/components/ui/Toast';
import { Radius, Spacing, Typography } from '@/constants/theme';
import { useSync } from '@/features/sync/hooks/useSync';
import type { SyncBatchResult } from '@/features/sync/services/syncPendingFieldReports';
import {
  getBatchSendOutcome,
  getConnectionLabel,
  getConnectionTone,
  formatPendingSummary,
  formatRetryCountdown,
  isServerUnavailable,
  retryHoldSecondsLeft,
  SYNC_TONE_COLOR,
} from '@/features/sync/utils/syncStatusCopy';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime } from '@/lib/formatters';
import { withFailureHandler } from '@/lib/withCleanup';

export function SyncStatusPanel({ showAction = true }: { showAction?: boolean } = {}) {
  const theme = useTheme();
  const { showToast } = useToast();
  const sync = useSync();
  // While the office asks the phone to wait, count down live instead of showing a vague retry note.
  const holdUntilMs = sync.retryHoldUntilMs ?? null;
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!holdUntilMs || holdUntilMs <= Date.now()) return undefined;
    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      if (now >= holdUntilMs) clearInterval(timer);
    };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [holdUntilMs]);
  const holdSeconds = sync.pendingCount > 0 ? retryHoldSecondsLeft(holdUntilMs, nowMs) : null;
  const savedWork = formatPendingSummary(
    sync.pendingCount,
    sync.pendingReportsCount,
    sync.pendingCompletionsCount,
    sync.pendingSurveysCount,
    sync.pendingAerialsCount,
    sync.pendingAnswersCount,
  );

  const runSend = (send: () => Promise<SyncBatchResult | null>) =>
    withFailureHandler(async () => {
      const result = await send();
      const outcome = getBatchSendOutcome(
        result,
        sync.errorMessage,
        result?.pendingCount ?? null,
      );
      showToast(
        outcome.message,
        outcome.kind === 'sent'
          ? 'success'
          : outcome.kind === 'still-waiting'
            ? 'info'
            : 'error',
      );
    }, () => {
      showToast('Could not send — will try again', 'error');
    });
  const handleManualSync = () => runSend(() => sync.syncNow('manual'));
  const handleSendAllAgain = () => runSend(() => sync.sendAllAgain());
  const apiUnavailable = isServerUnavailable(sync.apiReachability, undefined, sync.isOnline);
  const connectionLabel = getConnectionLabel(sync.isOnline, sync.apiReachability);
  const icon = apiUnavailable
    ? 'alert-triangle'
    : sync.isOnline === true
      ? 'wifi'
      : sync.isOnline === null
        ? 'wifi'
        : 'wifi-off';
  // Offline, checking and online are ordinary: ink. Unreachable office is a Note.
  const iconColor =
    theme[
      SYNC_TONE_COLOR[
        getConnectionTone({
          apiReachability: sync.apiReachability,
          isOnline: sync.isOnline,
        })
      ]
    ];

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.panel,
        { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
      ]}>
      <View style={styles.heading}>
        <Feather name={icon} size={20} color={iconColor} />
        <View style={styles.copy}>
          <Text style={[styles.title, { color: theme.primaryDark }]}>
            Saved work
          </Text>
          <Text style={[styles.summary, { color: theme.textSecondary }]}>
            {connectionLabel} · {savedWork}
            {sync.isSyncing ? ' · Sending' : ''}
          </Text>
          {holdSeconds !== null && !sync.isSyncing ? (
            <Text
              testID="sync.retry-countdown"
              style={[styles.summary, { color: theme.textSecondary }]}>
              {`Retrying in ${formatRetryCountdown(holdSeconds)}. Your saved work stays on this phone.`}
            </Text>
          ) : null}
        </View>
      </View>
      {sync.lastSuccessfulSyncAt ? (
        <Text style={[styles.detail, { color: theme.textSecondary }]}>
          Last sent: {formatDate(sync.lastSuccessfulSyncAt)}
        </Text>
      ) : null}
      {sync.errorMessage ? (
        <Text style={[styles.error, { color: theme.warning }]}>
          {sync.errorMessage}
        </Text>
      ) : null}
      {showAction ? (
        <AppButton
          variant="secondary"
          onPress={() => void handleManualSync()}
          busy={sync.isSyncing}
          disabled={
            sync.isSyncing || sync.isOnline !== true || sync.pendingCount === 0
          }
          leadingIcon="refresh-cw"
          accessibilityLabel={
            sync.isSyncing ? 'Sending saved work' : 'Send saved work now'
          }>
          {sync.isSyncing ? 'Sending...' : 'Send Now'}
        </AppButton>
      ) : null}
      <AppButton
        variant="secondary"
        onPress={() => void handleSendAllAgain()}
        disabled={sync.isSyncing || sync.isOnline !== true}
        leadingIcon="send"
        accessibilityLabel="Send all saved work again">
        Send all again
      </AppButton>
    </View>
  );
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : formatDateTime(date);
}

const styles = StyleSheet.create({
  panel: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  copy: { flex: 1, gap: Spacing.xs },
  title: { ...Typography.bodySmall, fontWeight: '500' },
  summary: { ...Typography.caption },
  detail: { ...Typography.caption },
  error: { ...Typography.caption, fontWeight: '500' },
});
