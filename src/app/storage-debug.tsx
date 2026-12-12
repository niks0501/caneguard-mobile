import { Feather } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/AppButton';
import { AppCard } from '@/components/ui/AppCard';
import { ScreenContainer } from '@/components/ui/ScreenContainer';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { ANDROID_VALIDATION_SEED_COPY } from '@/constants/copy';
import { Spacing, Typography } from '@/constants/theme';
import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { useStorageDiagnostics } from '@/database/useStorageDiagnostics';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useTheme } from '@/hooks/use-theme';
import { cleanAndroidValidationReports, isAndroidValidationRuntime, prepareAndroidValidationImage, seedAndroidValidationReports } from '../../validation/android-validation/seedReports';

export default function StorageDebugScreen() {
  if (!__DEV__) {
    return null;
  }

  return <DevelopmentStorageDebugScreen />;
}

function DevelopmentStorageDebugScreen() {
  const theme = useTheme();
  const { diagnostics, error, refresh, status } = useStorageDiagnostics();
  const database = useCaneGuardDatabase();
  const { user } = useAuth();
  const [seedState, setSeedState] = useState<'idle' | 'working' | 'prepared' | 'complete' | 'cleaned' | 'failed'>('idle');
  const changeFixtures = async (action: 'prepare' | 'seed' | 'clean') => {
    if (!user || !isAndroidValidationRuntime(user)) return;
    setSeedState('working');
    try {
      if (action === 'prepare') await prepareAndroidValidationImage(user);
      else if (action === 'seed') await seedAndroidValidationReports(database, user);
      else await cleanAndroidValidationReports(database, user);
      setSeedState(action === 'prepare' ? 'prepared' : action === 'seed' ? 'complete' : 'cleaned');
      refresh();
    } catch (seedError: unknown) {
      console.warn('[android:validation] Seed failed.', seedError instanceof Error ? seedError.message : String(seedError));
      setSeedState('failed');
    }
  };

  return (
    <ScreenContainer contentStyle={styles.screen}>
      <ScreenHeader title="Storage diagnostics" />
      <AppCard style={styles.card}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.primaryDark }]}>
          Database foundation
        </Text>
        <DiagnosticRow label="Initialization" value={status} />
        <DiagnosticRow
          label="Database"
          value={diagnostics?.databaseFilename ?? 'Loading'}
        />
        <DiagnosticRow
          label="Foreign keys"
          value={
            diagnostics
              ? diagnostics.foreignKeysEnabled
                ? 'enabled'
                : 'disabled'
              : 'Loading'
          }
        />
        {diagnostics ? (
          <>
            <DiagnosticRow label="Scan records" value={diagnostics.rowCounts.records} />
            <DiagnosticRow label="Class scores" value={diagnostics.rowCounts.classScores} />
            <DiagnosticRow label="Symptoms" value={diagnostics.rowCounts.symptoms} />
            <DiagnosticRow
              label="Quality warnings"
              value={diagnostics.rowCounts.qualityWarnings}
            />
            <DiagnosticRow label="Orphan images" value={diagnostics.orphanImages} />
          </>
        ) : error ? (
          <View accessibilityRole="alert" style={styles.state}>
            <Feather name="alert-triangle" size={20} color={theme.danger} />
            <Text style={[styles.stateText, { color: theme.danger }]}>
              Diagnostics failed: {error}
            </Text>
          </View>
        ) : (
          <View accessibilityLiveRegion="polite" style={styles.state}>
            <ActivityIndicator accessibilityLabel="Loading storage diagnostics" color={theme.primary} />
            <Text style={[styles.stateText, { color: theme.textSecondary }]}>
              Reading database state
            </Text>
          </View>
        )}
        <AppButton onPress={refresh} variant="secondary" leadingIcon="refresh-cw">
          Refresh Diagnostics
        </AppButton>
      </AppCard>
      {isAndroidValidationRuntime(user) ? (
        <AppCard style={styles.card}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.primaryDark }]}>
            {ANDROID_VALIDATION_SEED_COPY.title}
          </Text>
          <Text style={[styles.stateText, { color: theme.textSecondary }]}>{ANDROID_VALIDATION_SEED_COPY.description}</Text>
          <AppButton testID="validation.prepare-image" variant="secondary" disabled={seedState === 'working'} onPress={() => { void changeFixtures('prepare'); }}>
            {ANDROID_VALIDATION_SEED_COPY.prepare}
          </AppButton>
          <AppButton testID="validation.seed-reports" busy={seedState === 'working'} onPress={() => { void changeFixtures('seed'); }}>
            {ANDROID_VALIDATION_SEED_COPY.action}
          </AppButton>
          <AppButton testID="validation.clean-reports" variant="secondary" disabled={seedState === 'working'} onPress={() => { void changeFixtures('clean'); }}>
            {ANDROID_VALIDATION_SEED_COPY.clean}
          </AppButton>
          {seedState === 'prepared' || seedState === 'complete' || seedState === 'cleaned' || seedState === 'failed' ? (
            <Text accessibilityLiveRegion="polite" testID="validation.seed-result" style={[styles.stateText, { color: theme.textSecondary }]}>
              {seedState === 'prepared' ? ANDROID_VALIDATION_SEED_COPY.prepared : seedState === 'complete' ? ANDROID_VALIDATION_SEED_COPY.complete : seedState === 'cleaned' ? ANDROID_VALIDATION_SEED_COPY.cleaned : ANDROID_VALIDATION_SEED_COPY.failed}
            </Text>
          ) : null}
        </AppCard>
      ) : null}
      <Text style={[styles.note, { color: theme.textSecondary }]}>
        Developer-only route. Database reset is intentionally not available.
      </Text>
    </ScreenContainer>
  );
}

function DiagnosticRow({ label, value }: { label: string; value: number | string }) {
  const theme = useTheme();

  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: theme.textSecondary }]}>{label}</Text>
      <Text style={[styles.value, { color: theme.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    gap: Spacing.xl,
  },
  card: {
    gap: Spacing.md,
  },
  title: {
    ...Typography.heading,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  label: {
    ...Typography.bodySmall,
  },
  value: {
    ...Typography.bodySmall,
    fontWeight: '800',
  },
  state: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  stateText: {
    ...Typography.bodySmall,
    flex: 1,
  },
  note: {
    ...Typography.caption,
    textAlign: 'center',
  },
});
