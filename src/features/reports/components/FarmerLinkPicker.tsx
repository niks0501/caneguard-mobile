import { Feather } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { TextField } from '@/components/ui/TextField';
import { FARMER_LINK_COPY } from '@/constants/copy';
import { Radius, Spacing, Typography } from '@/constants/theme';
import type { lookupFarmers } from '@/features/reports/api/farmerLookupApi';
import type { LinkedFarmer } from '@/features/reports/domain/linkedFarmer';
import { useFarmerLookup } from '@/features/reports/hooks/useFarmerLookup';
import { useTheme } from '@/hooks/use-theme';

/**
 * Optional "Link a registered farmer" picker, beside the free-text farmer field (which it never
 * touches). Results show the farmer's name and barangay only. A chosen farmer is a removable
 * chip. Offline it does not block anything: it says the link can be added later, and a farmer
 * chosen while online stays in the draft.
 */
export function FarmerLinkPicker({
  barangay,
  chosen,
  debounceMs,
  disabled = false,
  isOnline,
  lookup,
  onChoose,
  onRemove,
  token,
}: {
  barangay: string;
  chosen: LinkedFarmer | null;
  debounceMs?: number;
  disabled?: boolean;
  isOnline: boolean | null;
  lookup?: typeof lookupFarmers;
  onChoose: (farmer: LinkedFarmer) => void;
  onRemove: () => void;
  token: string | null;
}) {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const state = useFarmerLookup({
    barangay,
    debounceMs,
    isOnline,
    lookup,
    query: chosen ? '' : query,
    token,
  });
  const hasBarangay = barangay.trim() !== '';
  const typedEnough = query.trim().length >= 3;

  const message = (() => {
    if (!hasBarangay) return FARMER_LINK_COPY.needBarangay;
    if (query.trim() === '') return null;
    if (!typedEnough) return FARMER_LINK_COPY.keepTyping;
    switch (state.status) {
      case 'offline':
        return FARMER_LINK_COPY.offline;
      case 'loading':
        return FARMER_LINK_COPY.searching;
      case 'empty':
        return FARMER_LINK_COPY.noResults;
      case 'error':
        return state.reason === 'throttled' ? FARMER_LINK_COPY.throttled : FARMER_LINK_COPY.unavailable;
      default:
        return null;
    }
  })();

  return (
    <View style={styles.root} testID="field-report.farmer-link">
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
        {FARMER_LINK_COPY.title}
      </Text>

      {chosen ? (
        <View
          accessible
          accessibilityLabel={FARMER_LINK_COPY.chipLabel(chosen.name, chosen.barangay)}
          style={[styles.chip, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
          testID="field-report.farmer-link.chip">
          <Feather name="user-check" size={18} color={theme.primary} />
          <View style={styles.chipCopy}>
            <Text style={[styles.chipName, { color: theme.text }]}>{chosen.name}</Text>
            {chosen.barangay ? (
              <Text style={[styles.chipBarangay, { color: theme.textSecondary }]}>{chosen.barangay}</Text>
            ) : null}
          </View>
          {disabled ? null : (
            <Pressable
              accessibilityLabel={FARMER_LINK_COPY.removeLabel(chosen.name)}
              accessibilityRole="button"
              onPress={onRemove}
              style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
              testID="field-report.farmer-link.remove">
              <Feather name="x" size={20} color={theme.primaryDark} />
            </Pressable>
          )}
        </View>
      ) : (
        <>
          <TextField
            autoCapitalize="words"
            editable={!disabled && hasBarangay}
            hint={FARMER_LINK_COPY.hint}
            label={FARMER_LINK_COPY.searchLabel}
            onChangeText={setQuery}
            placeholder={FARMER_LINK_COPY.searchPlaceholder}
            testID="field-report.farmer-link.search"
            value={query}
          />
          {message ? (
            <View style={styles.messageRow}>
              {state.status === 'loading' && typedEnough ? (
                <ActivityIndicator color={theme.primary} size="small" />
              ) : null}
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.message, { color: theme.textSecondary }]}
                testID="field-report.farmer-link.message">
                {message}
              </Text>
            </View>
          ) : null}
          {state.status === 'results' && typedEnough ? (
            <View style={styles.results} testID="field-report.farmer-link.results">
              {state.farmers.map((farmer) => (
                <Pressable
                  accessibilityLabel={FARMER_LINK_COPY.resultLabel(farmer.name, farmer.barangay)}
                  accessibilityRole="button"
                  key={farmer.uuid}
                  onPress={() => {
                    onChoose(farmer);
                    setQuery('');
                  }}
                  style={({ pressed }) => [
                    styles.result,
                    { borderColor: theme.border, backgroundColor: theme.surfaceElevated },
                    pressed && styles.pressed,
                  ]}
                  testID={`field-report.farmer-link.result.${farmer.uuid}`}>
                  <Text style={[styles.chipName, { color: theme.text }]}>{farmer.name}</Text>
                  <Text style={[styles.chipBarangay, { color: theme.textSecondary }]}>{farmer.barangay}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.sm },
  title: { ...Typography.bodySmall, fontWeight: '800' },
  chip: {
    alignItems: 'center',
    borderRadius: Radius.lg,
    borderWidth: 1,
    flexDirection: 'row',
    gap: Spacing.sm,
    minHeight: 48,
    paddingLeft: Spacing.md,
  },
  chipCopy: { flex: 1, paddingVertical: Spacing.sm },
  chipName: { ...Typography.bodySmall, fontWeight: '700' },
  chipBarangay: { ...Typography.caption },
  remove: { alignItems: 'center', height: 48, justifyContent: 'center', width: 48 },
  messageRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.sm },
  message: { ...Typography.caption, flex: 1 },
  results: { gap: Spacing.xs },
  result: {
    borderRadius: Radius.md,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  pressed: { opacity: 0.72 },
});
