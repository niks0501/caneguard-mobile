import { Image as ExpoImage } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Radius, Spacing, Typography } from '@/constants/theme';
import { SCAN_PICTURE_NAMES } from '@/constants/copy';
import type { ChecklistObservationId } from '@/features/detection/checklist/checklistConsistency';
import { findFieldGuideEntry } from '@/features/field-guide/constants/fieldGuideEntries';
import type { FieldGuideEntryId } from '@/features/field-guide/domain/fieldGuideTypes';
import { useTheme } from '@/hooks/use-theme';

type GridOption = { id: keyof typeof SCAN_PICTURE_NAMES; label: string };

const PHOTO_ENTRY: Partial<Record<GridOption['id'], FieldGuideEntryId>> = {
  none: 'healthy',
  mosaic: 'mosaic',
  rust: 'rust',
  smut: 'smut',
  rssi: 'rssi',
};

function referencePhoto(id: GridOption['id']): string | number | undefined {
  const entryId = PHOTO_ENTRY[id];
  return entryId ? findFieldGuideEntry(entryId)?.images[0]?.source : undefined;
}

type Props = {
  options: readonly GridOption[];
  selected: ChecklistObservationId | null;
  onSelect: (id: ChecklistObservationId) => void;
  /** Short names under the pictures in the reader's language; English when omitted. */
  names?: Readonly<Record<GridOption['id'], string>>;
  /** Shows the tiles but ignores taps, e.g. while the photo is still being checked. */
  disabled?: boolean;
};

export function ObservationPictureGrid({
  options,
  selected,
  onSelect,
  names = SCAN_PICTURE_NAMES,
  disabled = false,
}: Props) {
  const theme = useTheme();

  return (
    <View style={styles.grid} accessibilityRole="radiogroup" accessibilityState={{ disabled }}>
      {options.map((option) => {
        const isSelected = selected === option.id;
        const photo = referencePhoto(option.id);
        return (
          <Pressable
            key={option.id}
            testID={`scan.symptom-${option.id}`}
            accessibilityRole="radio"
            accessibilityState={{ selected: isSelected, disabled }}
            disabled={disabled}
            accessibilityLabel={option.label}
            onPress={() => onSelect(option.id)}
            style={({ pressed }) => [
              styles.tile,
              {
                backgroundColor: isSelected ? theme.backgroundSelected : theme.surfaceElevated,
                borderColor: isSelected ? theme.primary : theme.border,
              },
              disabled && { opacity: 0.5 },
              pressed && !disabled && { opacity: 0.78 },
            ]}>
            <View style={[styles.photoFrame, { backgroundColor: theme.surfaceMuted }]}>
              {photo ? (
                <ExpoImage
                  testID={`scan.symptom-${option.id}.photo`}
                  source={photo}
                  contentFit="cover"
                  accessible={false}
                  style={styles.photo}
                />
              ) : null}
            </View>
            <Text style={[styles.name, { color: theme.text }]}>
              {names[option.id]}
            </Text>
            {option.id === 'rssi' ? (
              <Text style={[styles.description, { color: theme.textSecondary }]}>
                {option.label}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
  tile: {
    width: '47.5%',
    flexGrow: 1,
    borderWidth: 1.5,
    borderRadius: Radius.lg,
    padding: Spacing.sm,
    gap: Spacing.sm,
  },
  photoFrame: {
    aspectRatio: 4 / 3,
    borderRadius: Radius.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photo: { width: '100%', height: '100%' },
  name: { ...Typography.bodySmall, fontWeight: '700', textAlign: 'center' },
  description: { ...Typography.caption, textAlign: 'center' },
});
