import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandedScreenHeader } from '@/components/ui/BrandedScreenHeader';
import { Card } from '@/components/ui/Card';
import { DisclosureSection } from '@/components/ui/DisclosureSection';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pill } from '@/components/ui/Pill';
import { ComponentTokens, Layout, Radius, Spacing, Typography } from '@/constants/theme';
import { FIELD_GUIDE_UI } from '@/constants/copy';
import { FieldGuidePhotoCredits } from '@/features/field-guide/components/FieldGuidePhotoCredits';
import { FieldGuideSources } from '@/features/field-guide/components/FieldGuideSources';
import { findFieldGuideEntry } from '@/features/field-guide/constants/fieldGuideEntries';
import { FIELD_GUIDE_PILL_VARIANTS } from '@/features/field-guide/constants/fieldGuidePillVariants';
import type { FieldGuideGuideSection } from '@/features/field-guide/domain/fieldGuideTypes';
import { useTheme } from '@/hooks/use-theme';
import { useOptionalLanguage } from '@/providers/LanguagePreferenceProvider';

/**
 * The full offline guide for one entry.
 *
 * Everything on this page — chapters, citations and credits — is bundled, so
 * "Read the full guide" works in a field with no signal. Original documents
 * are optional online reading; their absence never blocks the page.
 */
export default function FieldGuideGuideScreen() {
  const theme = useTheme();
  const language = useOptionalLanguage();
  const ui = FIELD_GUIDE_UI[language];
  const { entryId } = useLocalSearchParams<{ entryId?: string }>();
  const entry = findFieldGuideEntry(entryId, language);

  if (!entry) {
    return (
      <SafeAreaView
        edges={['top']}
        style={[styles.safe, { backgroundColor: theme.background }]}
        testID="field-guide.guide.screen">
        <BrandedScreenHeader title={ui.title} variant="plain" />
        <View style={styles.notFoundWrap}>
          <EmptyState
            icon="search"
            message={ui.notFoundMessage}
            title={ui.notFoundTitle}
            action={{
              label: ui.notFoundAction,
              onPress: () => router.replace('/field-guide'),
              icon: 'book-open',
              testID: 'field-guide.guide.not-found.action',
            }}
            testID="field-guide.guide.not-found"
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.safe, { backgroundColor: theme.background }]}
      testID="field-guide.guide.screen">
      <View style={styles.root}>
        <BrandedScreenHeader
          subtitle={ui.guideTitle}
          title={entry.displayName}
          variant="plain"
        />

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}>
          <View style={styles.content}>
            <View style={styles.titleRow}>
              <Pill label={entry.shortName} variant={FIELD_GUIDE_PILL_VARIANTS[entry.id]} />
              <Text style={[styles.conditionLabel, { color: theme.textSecondary }]}>
                {entry.conditionLabel}
              </Text>
            </View>

            <View
              style={[
                styles.callout,
                { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
              ]}>
              <Feather name="info" size={16} color={theme.primary} />
              <View style={styles.calloutBody}>
                <Text
                  style={[styles.calloutText, { color: theme.textSecondary }]}
                  testID="field-guide.guide.disclaimer">
                  {ui.disclaimer}
                </Text>
              </View>
            </View>

            <Text style={[styles.intro, { color: theme.text }]} testID="field-guide.guide.intro">
              {entry.guide.intro}
            </Text>

            {entry.guide.sections.map((section, index) => (
              <GuideSection
                key={section.id}
                entryId={entry.id}
                index={index + 1}
                section={section}
              />
            ))}

            <DisclosureSection
              summary={ui.sectionSourcesAndCreditsSummary}
              testID={`field-guide.guide.${entry.id}.sources`}
              title={ui.sectionSourcesAndCredits}>
              <Text style={[styles.sourceHeading, { color: theme.primaryDark }]}>
                {ui.guideSourcesTitle}
              </Text>
              <FieldGuideSources
                sourceIds={entry.sourceIds}
                testID={`field-guide.guide.${entry.id}.sources.list`}
              />
              <FieldGuidePhotoCredits
                images={entry.images}
                testID={`field-guide.guide.${entry.id}.credits`}
              />
            </DisclosureSection>
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

function GuideSection({
  entryId,
  index,
  section,
}: {
  entryId: string;
  index: number;
  section: FieldGuideGuideSection;
}) {
  const theme = useTheme();

  return (
    <Card
      testID={`field-guide.guide.${entryId}.section.${section.id}`}>
      <Text style={[styles.sectionHeading, { color: theme.primaryDark }]}>
        {`${index}. ${section.heading}`}
      </Text>
      {section.paragraphs.map((paragraph) => (
        <Text key={paragraph} style={[styles.paragraph, { color: theme.text }]}>
          {paragraph}
        </Text>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  root: { flex: 1 },
  notFoundWrap: {
    width: '100%',
    maxWidth: Layout.mobileMaxWidth,
    alignSelf: 'center',
    paddingHorizontal: ComponentTokens.screen.horizontalPadding,
    paddingVertical: Spacing.xl,
  },
  scrollContent: { alignItems: 'center' },
  content: {
    width: '100%',
    maxWidth: Layout.mobileMaxWidth,
    paddingHorizontal: ComponentTokens.screen.horizontalPadding,
    paddingVertical: Spacing.xl,
    gap: Spacing.lg,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  conditionLabel: { ...Typography.caption, flexShrink: 1, textAlign: 'right' },
  callout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    borderRadius: Radius.sm,
    borderWidth: 1,
    padding: Spacing.md,
  },
  calloutText: { ...Typography.caption },
  calloutBody: { flex: 1 },
  intro: { ...Typography.body },
  sectionHeading: { ...Typography.subheading, marginBottom: Spacing.sm },
  paragraph: { ...Typography.bodySmall, marginBottom: Spacing.sm },
  sourceHeading: { ...Typography.label, textTransform: 'uppercase' },
});
