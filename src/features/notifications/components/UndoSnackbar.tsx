import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Radius, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

/** Confirmation with Undo, announced politely to screen readers. */
export function UndoSnackbar({
  message,
  onUndo,
  undoLabel,
}: {
  message: string;
  onUndo: () => void;
  /** What Undo undoes, for screen readers; defaults to the mark-all wording. */
  undoLabel?: string;
}) {
  const theme = useTheme();
  const copy = useFarmerCopy().officeUpdates;

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.bar, { backgroundColor: theme.primaryDark }]}
      testID="notifications.undo-snackbar">
      <Text style={[styles.message, { color: theme.background }]}>{message}</Text>
      <Pressable
        accessibilityLabel={undoLabel ?? copy.undoLabel}
        accessibilityRole="button"
        onPress={onUndo}
        style={styles.action}
        testID="notifications.undo">
        <Text style={[styles.actionText, { color: theme.accent }]}>{copy.undo}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignItems: 'center',
    borderRadius: Radius.md,
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingLeft: Spacing.md,
  },
  message: { ...Typography.caption, flex: 1, fontWeight: '700' },
  action: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: Spacing.md,
  },
  actionText: { ...Typography.caption, fontWeight: '800' },
});
