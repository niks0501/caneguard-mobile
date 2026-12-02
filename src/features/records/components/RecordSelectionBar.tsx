import { StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/AppButton';
import type { RecordDeleteCopy } from '@/constants/copy';
import { Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  copy: RecordDeleteCopy;
  selectedCount: number;
  /** Deletable cards on screen; Select all ticks only these. */
  deletableCount: number;
  onSelectAll: () => void;
  onClear: () => void;
  onDelete: () => void;
  onCancel: () => void;
};

/** Header while ticking records: count, select all / clear, Delete and Cancel. */
export function RecordSelectionBar({
  copy,
  deletableCount,
  onCancel,
  onClear,
  onDelete,
  onSelectAll,
  selectedCount,
}: Props) {
  const theme = useTheme();
  const allSelected = deletableCount > 0 && selectedCount >= deletableCount;
  return (
    <View testID="records.selection-bar" style={styles.bar}>
      <Text accessibilityLiveRegion="polite" style={[styles.count, { color: theme.primaryDark }]}>
        {copy.selectedCount(selectedCount)}
      </Text>
      <Text style={[styles.hint, { color: theme.textSecondary }]}>{copy.hint}</Text>
      <View style={styles.actions}>
        <AppButton
          testID="records.select-all"
          variant="secondary"
          disabled={deletableCount === 0}
          onPress={allSelected ? onClear : onSelectAll}>
          {allSelected ? copy.clearAll : copy.selectAll}
        </AppButton>
        <AppButton
          testID="records.delete-selected"
          variant="danger"
          leadingIcon="trash-2"
          disabled={selectedCount === 0}
          onPress={onDelete}>
          {copy.deleteSelected(selectedCount)}
        </AppButton>
        <AppButton testID="records.cancel-select" variant="secondary" onPress={onCancel}>
          {copy.cancelSelect}
        </AppButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { gap: Spacing.sm },
  count: { ...Typography.bodySmall, fontWeight: '600' },
  hint: { ...Typography.caption },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
});
