import { Feather } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/AppButton';
import { PUSH_COPY } from '@/constants/copy';
import { ComponentTokens, Spacing, Typography } from '@/constants/theme';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { usePush } from '@/features/push/providers/PushProvider';
import { useTheme } from '@/hooks/use-theme';
import { useOptionalLanguage } from '@/providers/LanguagePreferenceProvider';

async function requestWithBusyState(
  requestPermission: () => Promise<unknown>,
  setBusy: (busy: boolean) => void,
) {
  setBusy(true);
  try {
    await requestPermission();
  } finally {
    setBusy(false);
  }
}

/**
 * Asks, in context, before the OS prompt. It shows only while the OS has not
 * been asked yet; "Not now" hides it for a week and the OS is never prompted
 * unless the person taps "Turn on".
 */
export function PushPrimerCard() {
  const theme = useTheme();
  const pushCopy = PUSH_COPY[useOptionalLanguage()];
  const { user } = useAuth();
  // A farmer never gets field visits or follow-ups, so the card talks about advice and replies.
  const isFarmer = user?.role === 'farmer';
  const copy = isFarmer
    ? { ...pushCopy.primer, title: pushCopy.farmer.primerTitle, body: pushCopy.farmer.primerBody }
    : pushCopy.primer;
  const { primerVisible, requestPermission, snoozePrimer } = usePush();
  const [busy, setBusy] = useState(false);

  if (!primerVisible) return null;

  const turnOn = () => requestWithBusyState(requestPermission, setBusy);

  return (
    <View
      accessibilityRole="summary"
      style={[styles.card, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}
      testID="push.primer">
      <View style={styles.titleRow}>
        <Feather name="bell" size={20} color={theme.primaryDark} />
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
          {copy.title}
        </Text>
      </View>
      <Text style={[styles.body, { color: theme.textSecondary }]}>{copy.body}</Text>
      <View style={styles.actions}>
        <AppButton
          accessibilityLabel={copy.turnOnLabel}
          busy={busy}
          onPress={() => void turnOn()}
          style={styles.button}
          testID="push.primer.turn-on">
          {copy.turnOn}
        </AppButton>
        <AppButton
          accessibilityLabel={copy.notNowLabel}
          disabled={busy}
          onPress={() => void snoozePrimer()}
          style={styles.button}
          testID="push.primer.not-now"
          variant="text">
          {copy.notNow}
        </AppButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: ComponentTokens.card.borderRadius,
    borderWidth: 1,
    gap: Spacing.sm,
    padding: Spacing.lg,
  },
  titleRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.sm },
  title: { ...Typography.body, flex: 1, fontWeight: '700' },
  body: { ...Typography.bodySmall },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  button: { minHeight: 44 },
});
