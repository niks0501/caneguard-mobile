import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/ui/AppButton';
import { BrandedScreenHeader } from '@/components/ui/BrandedScreenHeader';
import { ComponentTokens, Layout, Radius, Spacing, Typography } from '@/constants/theme';
import { useOfficeUpdatesInbox } from '@/features/notifications/providers/OfficeUpdatesProvider';
import { notificationText } from '@/features/notifications/domain/notificationText';
import { useTheme } from '@/hooks/use-theme';
import { formatDate } from '@/lib/formatters';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

/**
 * A farmer's read-only advice page: the advice title and text, and the case
 * reference code. Farmers have no case screen, so nothing here links onward. An
 * update without advice text (an office review result) shows its message instead.
 */
export default function FarmerAdviceScreen() {
  const theme = useTheme();
  const farmerCopy = useFarmerCopy();
  const copy = farmerCopy.farmerAdvice;
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id ?? null);
  const inbox = useOfficeUpdatesInbox();
  const notification = inbox.notifications.find((item) => item.id === id) ?? null;

  const advisory = notification?.advisory ?? null;
  const wording = notification
    ? notificationText(notification, farmerCopy.officeUpdates)
    : null;
  const title = advisory?.title ?? wording?.title ?? null;
  const body = advisory?.content ?? notification?.content ?? wording?.message ?? null;
  const label = advisory ? copy.adviceLabel : copy.updateLabel;

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: theme.background }]}
      testID="farmer-advice.screen">
      <BrandedScreenHeader title={copy.headerTitle} subtitle={copy.headerSubtitle} />
      {notification ? (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <View style={styles.content}>
            <View
              style={[
                styles.card,
                { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
              ]}>
              <Text style={[styles.label, { color: theme.primary }]}>{label}</Text>
              <Text
                accessibilityRole="header"
                style={[styles.title, { color: theme.primaryDark }]}
                testID="farmer-advice.title">
                {title}
              </Text>
              <Text style={[styles.body, { color: theme.text }]} testID="farmer-advice.body">
                {body}
              </Text>
              <View style={[styles.reference, { borderTopColor: theme.divider }]}>
                <Text style={[styles.referenceLabel, { color: theme.textSecondary }]}>
                  {copy.referenceLabel}
                </Text>
                <Text
                  selectable
                  style={[styles.referenceCode, { color: theme.primaryDark }]}
                  testID="farmer-advice.reference">
                  {notification.referenceCode ?? '—'}
                </Text>
                {notification.createdAt ? (
                  <Text style={[styles.meta, { color: theme.textSecondary }]}>
                    {formatDate(notification.createdAt, farmerCopy.officeUpdates.recently)}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>
        </ScrollView>
      ) : (
        <View style={styles.state} testID="farmer-advice.unavailable">
          {inbox.refreshing ? (
            <ActivityIndicator accessibilityLabel={copy.loading} color={theme.primary} size="large" />
          ) : null}
          <Text accessibilityRole="header" style={[styles.stateTitle, { color: theme.primaryDark }]}>
            {copy.unavailableTitle}
          </Text>
          <Text style={[styles.stateMessage, { color: theme.textSecondary }]}>
            {copy.unavailableMessage}
          </Text>
          <AppButton leadingIcon="refresh-cw" onPress={() => void inbox.refresh()}>
            {copy.retry}
          </AppButton>
          <AppButton
            onPress={() => router.replace('/notifications' as never)}
            testID="farmer-advice.back-to-updates"
            variant="secondary">
            {copy.backToUpdates}
          </AppButton>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: Spacing.xl, paddingVertical: Spacing.xl },
  content: { alignSelf: 'center', gap: Spacing.lg, maxWidth: Layout.maxContentWidth, width: '100%' },
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.md,
    padding: ComponentTokens.card.padding,
  },
  label: { ...Typography.label, textTransform: 'uppercase' },
  title: { ...Typography.title },
  body: { ...Typography.body },
  reference: { borderTopWidth: 1, gap: Spacing.xs, paddingTop: Spacing.md },
  referenceLabel: { ...Typography.label },
  referenceCode: { ...Typography.bodySmall, fontWeight: '800' },
  meta: { ...Typography.caption },
  state: { alignItems: 'center', flex: 1, gap: Spacing.md, justifyContent: 'center', padding: Spacing.xl },
  stateTitle: { ...Typography.heading, textAlign: 'center' },
  stateMessage: { ...Typography.body, textAlign: 'center' },
});
