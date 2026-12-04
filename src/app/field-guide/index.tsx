import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandedScreenHeader } from '@/components/ui/BrandedScreenHeader';
import { Card } from '@/components/ui/Card';
import { Pill } from '@/components/ui/Pill';
import { ReferenceMedia } from '@/components/ui/ReferenceMedia';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { ComponentTokens, Layout, Radius, Spacing, Typography } from '@/constants/theme';
import { FIELD_GUIDE_UI, type FieldGuideUiCopy } from '@/constants/copy';
import { fieldGuideEntriesForCategory } from '@/features/field-guide/constants/fieldGuideEntries';
import { FIELD_GUIDE_PILL_VARIANTS } from '@/features/field-guide/constants/fieldGuidePillVariants';
import {
  FIELD_GUIDE_CATEGORY_ORDER,
  type FieldGuideEntry,
} from '@/features/field-guide/domain/fieldGuideTypes';
import { useTheme } from '@/hooks/use-theme';
import { useOptionalLanguage } from '@/providers/LanguagePreferenceProvider';

function appCheckLine(entry: FieldGuideEntry, ui: FieldGuideUiCopy): string {
  return entry.detectableByApp && entry.modelLabel !== null
    ? ui.appCanCheck
    : ui.appCannotCheck;
}

/**
 * Phase 1 renders bundled seed photos only. `FieldGuideImage.source` also
 * allows a downloaded local-file URI, which arrives in Phase 2 together with
 * the media component's URI branch; until then an entry whose source is not a
 * bundled asset module renders the description-only frame, never a broken
 * image.
 */
function entryPhoto(entry: FieldGuideEntry): number | undefined {
  const source = entry.images[0]?.source;
  if (source === undefined || typeof source === 'string') {
    return undefined;
  }
  return source;
}

/**
 * Field guide index.
 *
 * Deliberately readable with no session: it is declared outside both
 * `Stack.Protected` groups in `src/app/_layout.tsx`, so it must never read
 * from auth or an owner-scoped store.
 */
export default function FieldGuideIndexScreen() {
  const theme = useTheme();
  const language = useOptionalLanguage();
  const ui = FIELD_GUIDE_UI[language];

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: theme.background }]}
      testID="field-guide.screen">
      <View style={styles.root}>
        <BrandedScreenHeader title={ui.title} variant="plain" />

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.content}>
            <Card style={styles.introCard}>
              <View style={styles.introHeading}>
                <Feather name="book-open" size={20} color={theme.primary} />
                <Text style={[styles.eyebrow, { color: theme.textSecondary }]}>
                  {ui.eyebrow}
                </Text>
              </View>
              <Text style={[styles.introText, { color: theme.text }]}>{ui.intro}</Text>
              <View
                style={[
                  styles.disclaimerBox,
                  { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
                ]}>
                <Text style={[styles.disclaimerText, { color: theme.textSecondary }]}>
                  {ui.disclaimer}
                </Text>
              </View>
            </Card>

            {FIELD_GUIDE_CATEGORY_ORDER.map((category) => {
              const entries = fieldGuideEntriesForCategory(category, language);
              if (entries.length === 0) {
                return null;
              }

              return (
                <View key={category} style={styles.section}>
                  <SectionHeading
                    testID={`field-guide.section.${category}`}
                    title={ui.categoryHeadings[category]}
                  />
                  <View style={styles.list}>
                    {entries.map((entry) => (
                      <Card
                        key={entry.id}
                        accessibilityLabel={ui.openEntryLabel(entry.displayName)}
                        onPress={() => router.push(`/field-guide/${entry.id}`)}
                        style={styles.card}
                        testID={`field-guide.entry.${entry.id}`}>
                        <View style={styles.cardHeader}>
                          <Pill
                            label={entry.shortName}
                            variant={FIELD_GUIDE_PILL_VARIANTS[entry.id]}
                          />
                          <Text style={[styles.cardCheck, { color: theme.textSecondary }]}>
                            {appCheckLine(entry, ui)}
                          </Text>
                        </View>

                        <ReferenceMedia
                          label={entry.displayName}
                          patternDescription={entry.signs[0]}
                          photo={entryPhoto(entry)}
                          testID={`field-guide.entry.${entry.id}.media`}
                        />

                        <Text style={[styles.cardSummary, { color: theme.text }]}>
                          {entry.summary}
                        </Text>
                      </Card>
                    ))}
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  root: { flex: 1 },
  scrollContent: { alignItems: 'center' },
  content: {
    width: '100%',
    maxWidth: Layout.mobileMaxWidth,
    paddingHorizontal: ComponentTokens.screen.horizontalPadding,
    paddingVertical: Spacing.xl,
    gap: Spacing.xl,
  },
  introCard: { gap: Spacing.sm },
  introHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  eyebrow: {
    ...Typography.label,
    textTransform: 'uppercase',
  },
  introText: { ...Typography.body },
  disclaimerBox: {
    borderRadius: Radius.sm,
    borderWidth: 1,
    padding: Spacing.md,
  },
  disclaimerText: { ...Typography.caption },
  section: { gap: Spacing.sm },
  list: { gap: Spacing.md },
  card: { gap: Spacing.md },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  cardCheck: {
    ...Typography.caption,
    flexShrink: 1,
    textAlign: 'right',
  },
  cardSummary: { ...Typography.bodySmall },
});
