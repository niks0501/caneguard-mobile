import { Feather } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/ui/AppButton';
import { BrandedScreenHeader } from '@/components/ui/BrandedScreenHeader';
import { PUSH_COPY, type PushCategoryId } from '@/constants/copy';
import { ComponentTokens, Spacing, Typography } from '@/constants/theme';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { PUSH_CATEGORY_IDS } from '@/features/push/api/mobilePushApi';
import { formatQuietTime, shiftQuietTime } from '@/features/push/domain/quietTime';
import { useNotificationPreferences } from '@/features/push/hooks/useNotificationPreferences';
import { usePush } from '@/features/push/providers/PushProvider';
import { permissionAllowsPush } from '@/features/push/services/pushPermission';
import { useTheme } from '@/hooks/use-theme';
import { useOptionalLanguage } from '@/providers/LanguagePreferenceProvider';

/** Settings → Notifications: which categories push, and quiet hours. In-app updates are always on. */
export default function NotificationSettingsScreen() {
  const theme = useTheme();
  const pushCopy = PUSH_COPY[useOptionalLanguage()];
  const copy = pushCopy.settings;
  const { user } = useAuth();
  // A farmer sees only the categories that reach them, in farmer words.
  const isFarmer = user?.role === 'farmer';
  const visibleCategories = isFarmer
    ? PUSH_CATEGORY_IDS.filter((id) => pushCopy.farmer.categories[id])
    : PUSH_CATEGORY_IDS;
  const { change, preferences, reload, status } = useNotificationPreferences();
  const { permission, refreshPermission } = usePush();

  useEffect(() => {
    void refreshPermission();
  }, [refreshPermission]);

  const osOff = permission !== null && !permissionAllowsPush(permission.status);
  const readOnly = status !== 'ready';
  const pushDisabled = readOnly || osOff;

  const card = [styles.card, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }];
  const divider = { borderBottomColor: theme.divider };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: theme.background }]} testID="notification-settings.screen">
      <BrandedScreenHeader title={copy.screenTitle} variant="plain" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {osOff ? (
          <View style={[...card, styles.notice]} testID="notification-settings.os-off">
            <Text accessibilityRole="header" style={[styles.rowTitle, { color: theme.text }]}>
              {copy.osOffTitle}
            </Text>
            <Text style={[styles.caption, { color: theme.textSecondary }]}>{copy.osOffBody}</Text>
            <AppButton
              accessibilityLabel={copy.openSettingsLabel}
              onPress={() => void Linking.openSettings()}
              style={styles.minTarget}
              testID="notification-settings.open-settings"
              variant="secondary">
              {copy.openSettings}
            </AppButton>
          </View>
        ) : null}

        {status === 'offline' ? (
          <Text accessibilityLiveRegion="polite" style={[styles.caption, { color: theme.warning }]} testID="notification-settings.offline">
            {copy.offlineNote}
          </Text>
        ) : null}
        {status === 'unavailable' ? (
          <Text style={[styles.caption, { color: theme.textSecondary }]} testID="notification-settings.unavailable">
            {copy.unavailableAccount}
          </Text>
        ) : null}
        {status === 'loading' ? (
          <Text accessibilityLiveRegion="polite" style={[styles.caption, { color: theme.textSecondary }]}>
            {copy.loading}
          </Text>
        ) : null}
        {status === 'error' ? (
          <View style={styles.notice}>
            <Text accessibilityLiveRegion="assertive" style={[styles.caption, { color: theme.danger }]}>
              {copy.loadFailed}
            </Text>
            <AppButton onPress={() => void reload()} style={styles.minTarget} testID="notification-settings.retry" variant="secondary">
              {copy.retry}
            </AppButton>
          </View>
        ) : null}

        {preferences && status !== 'unavailable' ? (
          <>
            <Text style={[styles.section, { color: theme.textSecondary }]}>{copy.categoriesSection}</Text>
            <View style={card}>
              {visibleCategories.map((id: PushCategoryId) => {
                const words = (isFarmer ? pushCopy.farmer.categories[id] : undefined) ?? copy.categories[id];
                const title = words.title;
                const pushOn = preferences.categories[id].push;
                return (
                  <View key={id} style={[styles.categoryBlock, divider]} testID={`notification-settings.category.${id}`}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{title}</Text>
                    <Text style={[styles.caption, { color: theme.textSecondary }]}>
                      {words.description}
                    </Text>
                    <View style={styles.switchRow}>
                      <Text style={[styles.switchLabel, { color: theme.textSecondary }]}>{copy.inAppAlwaysOn}</Text>
                      <Switch
                        accessibilityLabel={copy.inAppLabel(title)}
                        accessibilityRole="switch"
                        accessibilityState={{ checked: true, disabled: true }}
                        disabled
                        value
                      />
                    </View>
                    <View style={styles.switchRow}>
                      <Text style={[styles.switchLabel, { color: theme.text }]}>{copy.pushSwitch}</Text>
                      <Switch
                        accessibilityLabel={copy.pushLabel(title)}
                        accessibilityRole="switch"
                        accessibilityState={{ checked: pushOn, disabled: pushDisabled }}
                        disabled={pushDisabled}
                        ios_backgroundColor={theme.textSecondary}
                        onValueChange={(next) => void change({ categories: { [id]: { push: next } } })}
                        testID={`notification-settings.push.${id}`}
                        thumbColor={theme.surfaceElevated}
                        trackColor={{ false: theme.textSecondary, true: theme.primary }}
                        value={pushOn}
                      />
                    </View>
                  </View>
                );
              })}
            </View>

            <Text style={[styles.section, { color: theme.textSecondary }]}>{copy.quietSection}</Text>
            <View style={card}>
              <View style={[styles.categoryBlock, divider]}>
                <View style={styles.switchRow}>
                  <View style={styles.flex}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>{copy.quietEnabled}</Text>
                    <Text style={[styles.caption, { color: theme.textSecondary }]}>{copy.quietEnabledDescription}</Text>
                  </View>
                  <Switch
                    accessibilityLabel={copy.quietEnabled}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: preferences.quietHours.enabled, disabled: readOnly }}
                    disabled={readOnly}
                    ios_backgroundColor={theme.textSecondary}
                    onValueChange={(next) => void change({ quietHours: { enabled: next } })}
                    testID="notification-settings.quiet-enabled"
                    thumbColor={theme.surfaceElevated}
                    trackColor={{ false: theme.textSecondary, true: theme.primary }}
                    value={preferences.quietHours.enabled}
                  />
                </View>
                {osOff ? (
                  <Text style={[styles.caption, { color: theme.textSecondary }]}>{copy.osOnlyQuietNote}</Text>
                ) : null}
              </View>
              {preferences.quietHours.enabled ? (
                <>
                  <TimeStepper
                    disabled={readOnly}
                    label={copy.quietStart}
                    onChange={(start) => void change({ quietHours: { start } })}
                    testID="notification-settings.quiet-start"
                    value={preferences.quietHours.start}
                  />
                  <TimeStepper
                    disabled={readOnly}
                    label={copy.quietEnd}
                    onChange={(end) => void change({ quietHours: { end } })}
                    testID="notification-settings.quiet-end"
                    value={preferences.quietHours.end}
                  />
                  <Text style={[styles.caption, styles.timezone, { color: theme.textSecondary }]}>
                    {copy.quietTimezone(preferences.quietHours.timezone)}
                  </Text>
                </>
              ) : null}
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function TimeStepper({
  disabled,
  label,
  onChange,
  testID,
  value,
}: {
  disabled: boolean;
  label: string;
  onChange: (next: string) => void;
  testID: string;
  value: string;
}) {
  const theme = useTheme();
  const copy = PUSH_COPY[useOptionalLanguage()].settings;
  const stepButton = (direction: 1 | -1, icon: 'minus' | 'plus', accessibilityLabel: string) => (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onChange(shiftQuietTime(value, direction))}
      style={({ pressed }) => [
        styles.step,
        { backgroundColor: theme.surfaceMuted, borderColor: theme.border, opacity: disabled ? 0.5 : pressed ? 0.72 : 1 },
      ]}
      testID={`${testID}.${direction === 1 ? 'later' : 'earlier'}`}>
      <Feather color={theme.primaryDark} name={icon} size={18} />
    </Pressable>
  );
  return (
    <View style={[styles.stepperRow, { borderBottomColor: theme.divider }]} testID={testID}>
      <Text style={[styles.rowTitle, styles.flex, { color: theme.text }]}>{label}</Text>
      {stepButton(-1, 'minus', copy.quietEarlier(label))}
      <Text
        accessibilityLabel={`${label}: ${formatQuietTime(value)}`}
        accessibilityLiveRegion="polite"
        style={[styles.time, { color: theme.text }]}>
        {formatQuietTime(value)}
      </Text>
      {stepButton(1, 'plus', copy.quietLater(label))}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { gap: Spacing.md, padding: ComponentTokens.screen.horizontalPadding, paddingBottom: Spacing['3xl'] },
  section: { ...Typography.label, letterSpacing: 1, marginTop: Spacing.sm },
  card: { borderRadius: ComponentTokens.card.borderRadius, borderWidth: 1, paddingHorizontal: Spacing.lg },
  notice: { gap: Spacing.sm, padding: Spacing.lg },
  categoryBlock: { borderBottomWidth: 1, gap: Spacing.xs, paddingVertical: Spacing.md },
  rowTitle: { ...Typography.bodySmall, fontWeight: '700' },
  caption: { ...Typography.caption },
  switchRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.md, justifyContent: 'space-between', minHeight: 44 },
  switchLabel: { ...Typography.bodySmall, flex: 1 },
  flex: { flex: 1 },
  minTarget: { minHeight: 44 },
  stepperRow: { alignItems: 'center', borderBottomWidth: 1, flexDirection: 'row', gap: Spacing.sm, minHeight: 56 },
  step: { alignItems: 'center', borderRadius: ComponentTokens.card.borderRadius, borderWidth: 1, height: 44, justifyContent: 'center', width: 44 },
  time: { ...Typography.bodySmall, fontWeight: '700', minWidth: 76, textAlign: 'center' },
  timezone: { paddingVertical: Spacing.md },
});
