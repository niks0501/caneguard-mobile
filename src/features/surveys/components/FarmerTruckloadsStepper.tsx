import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/AppButton';
import { Radius, Spacing, Typography } from '@/constants/theme';
import { FIELD_SURVEY_COPY } from '@/constants/copy';
import { useTheme } from '@/hooks/use-theme';
import { clampTruckloads, farmerFigureLooksOff, MAX_FARMER_TRUCKLOADS, type CaneEstimate } from '@/features/surveys/domain/caneCrossCheck';

type Props = {
  /** Null while the planter was not asked or the inspector skipped. */
  value: number | null;
  estimate: CaneEstimate;
  /** False when the count was captured under a reference version this phone no longer holds: no outline hint, never a guess. */
  compareWithEstimate?: boolean;
  disabled?: boolean;
  onChange: (value: number | null) => void;
};

/**
 * "Planter says this plot usually fills __ truckloads". Optional, with Skip. A figure under half or over double the
 * estimate shows a hint to check the plot outline; it never blocks saving. Touch targets are 48 dp.
 */
export function FarmerTruckloadsStepper({ value, estimate, compareWithEstimate = true, disabled = false, onChange }: Props) {
  const theme = useTheme();
  const start = clampTruckloads(Math.max(1, estimate.truckloads));
  const looksOff = value !== null && compareWithEstimate && farmerFigureLooksOff(value, estimate);

  return (
    <View testID="field-survey.farmer-truckloads" style={styles.wrap}>
      <Text style={[styles.label, { color: theme.text }]}>{FIELD_SURVEY_COPY.farmerTruckloadsLabel}</Text>
      <Text style={[styles.help, { color: theme.textSecondary }]}>{FIELD_SURVEY_COPY.farmerTruckloadsHelp}</Text>
      <View style={styles.row}>
        <Pressable
          testID="field-survey.farmer-truckloads.less"
          accessibilityRole="button"
          accessibilityLabel={FIELD_SURVEY_COPY.farmerTruckloadsLess}
          accessibilityState={{ disabled: disabled || value === null || value <= 0 }}
          disabled={disabled || value === null || value <= 0}
          onPress={() => onChange(clampTruckloads((value ?? 0) - 1))}
          style={[styles.step, { borderColor: theme.border, backgroundColor: theme.surfaceElevated }]}>
          <Text style={[styles.stepText, { color: theme.primaryDark }]}>−</Text>
        </Pressable>
        <Text
          testID="field-survey.farmer-truckloads.value"
          accessibilityLiveRegion="polite"
          accessibilityLabel={value === null ? FIELD_SURVEY_COPY.farmerTruckloadsEmpty : FIELD_SURVEY_COPY.farmerTruckloadsValue(value)}
          style={[styles.value, { color: theme.text }]}>
          {value === null ? '—' : String(value)}
        </Text>
        <Pressable
          testID="field-survey.farmer-truckloads.more"
          accessibilityRole="button"
          accessibilityLabel={FIELD_SURVEY_COPY.farmerTruckloadsMore}
          accessibilityState={{ disabled: disabled || (value !== null && value >= MAX_FARMER_TRUCKLOADS) }}
          disabled={disabled || (value !== null && value >= MAX_FARMER_TRUCKLOADS)}
          onPress={() => onChange(value === null ? start : clampTruckloads(value + 1))}
          style={[styles.step, { borderColor: theme.border, backgroundColor: theme.surfaceElevated }]}>
          <Text style={[styles.stepText, { color: theme.primaryDark }]}>+</Text>
        </Pressable>
        <Text style={[styles.unit, { color: theme.textSecondary }]}>{FIELD_SURVEY_COPY.farmerTruckloadsUnit}</Text>
        <AppButton testID="field-survey.farmer-truckloads.skip" variant="secondary" disabled={disabled || value === null} style={styles.skip} onPress={() => onChange(null)}>
          {FIELD_SURVEY_COPY.farmerTruckloadsSkip}
        </AppButton>
      </View>
      {looksOff ? (
        <Text testID="field-survey.farmer-truckloads.check" accessibilityLiveRegion="polite" style={[styles.help, { color: theme.warning }]}>
          {FIELD_SURVEY_COPY.farmerTruckloadsCheck}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.xs },
  label: { ...Typography.label },
  help: { ...Typography.caption },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.sm },
  step: { minWidth: 48, minHeight: 48, borderWidth: 1, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  stepText: { ...Typography.title, lineHeight: 28 },
  value: { ...Typography.title, minWidth: 48, textAlign: 'center' },
  unit: { ...Typography.body },
  skip: { minHeight: 48 },
});
