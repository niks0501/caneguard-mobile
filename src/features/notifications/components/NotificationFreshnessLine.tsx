import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Spacing, Typography } from '@/constants/theme';
import { describeFreshness } from '@/features/notifications/domain/notificationFreshness';
import { useIsOnline } from '@/features/notifications/hooks/useIsOnline';
import { useNow } from '@/features/notifications/hooks/useNow';
import { useTheme } from '@/hooks/use-theme';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

/** The clock behind the line ticks this often, so "5m ago" stays honest while the screen is open. */
export const FRESHNESS_TICK_MS = 30_000;

/**
 * "Updated 5m ago", or why the saved updates are stale, with Retry beside it.
 * It owns its own clock, so the tick re-renders this line and not the list rows.
 */
export function NotificationFreshnessLine({
  failed,
  lastSuccessfulAt,
  onRetry,
  refreshing,
}: {
  failed: boolean;
  lastSuccessfulAt: string | null;
  onRetry: () => void;
  refreshing: boolean;
}) {
  const theme = useTheme();
  const copy = useFarmerCopy().officeUpdates;
  const now = useNow(FRESHNESS_TICK_MS);
  const online = useIsOnline();
  const freshness = describeFreshness({ failed, lastSuccessfulAt, now, online }, copy.freshness);
  const stale = freshness.kind === 'offline' || freshness.kind === 'failed';
  const text = refreshing ? copy.freshness.refreshing : freshness.text;

  return (
    <View style={styles.row} testID="notifications.freshness">
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.text, { color: stale && !refreshing ? theme.warning : theme.textSecondary }]}
        testID="notifications.freshness.text">
        {text}
      </Text>
      {stale || freshness.kind === 'never' ? (
        <Pressable
          accessibilityLabel={copy.freshness.retryLabel}
          accessibilityRole="button"
          accessibilityState={{ busy: refreshing, disabled: refreshing }}
          disabled={refreshing}
          onPress={onRetry}
          style={({ pressed }) => [styles.retry, { borderColor: theme.border }, pressed && styles.pressed]}
          testID="notifications.freshness.retry">
          <Text style={[styles.retryText, { color: theme.primaryDark }]}>{copy.freshness.retry}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  text: { ...Typography.caption, flexShrink: 1 },
  retry: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: Spacing.md,
  },
  retryText: { ...Typography.caption, fontWeight: '800' },
  pressed: { opacity: 0.72 },
});
