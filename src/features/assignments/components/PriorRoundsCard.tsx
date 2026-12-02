import { StyleSheet, Text, View } from 'react-native';

import { ClampedText } from '@/components/ui/ClampedText';
import { DisclosureSection } from '@/components/ui/DisclosureSection';
import { FOLLOW_UP_ROUND_COPY } from '@/constants/copy';
import { Radius, Spacing, Typography } from '@/constants/theme';
import { OUTCOME_LABELS } from '@/features/assignments/components/FollowUpOutcomeControl';
import type { PriorRound } from '@/features/assignments/domain/followUpRound';
import { useTheme } from '@/hooks/use-theme';
import { formatDate } from '@/lib/formatters';

/**
 * Completed earlier rounds of this case, whichever inspector made them. The
 * newest round is open; older ones sit behind a disclosure so a long case
 * stays scannable. Cached with the assignment, so it reads offline.
 */
export function PriorRoundsCard({ priorRounds }: { priorRounds: PriorRound[] | undefined }) {
  const theme = useTheme();
  const rounds = [...(priorRounds ?? [])].sort((first, second) => second.roundNumber - first.roundNumber);
  if (rounds.length === 0) return null;
  const [latest, ...older] = rounds;

  return (
    <View testID="field-validation.prior-rounds" style={styles.container}>
      <Text style={[styles.heading, { color: theme.text }]} accessibilityRole="header">{FOLLOW_UP_ROUND_COPY.priorRoundsTitle}</Text>
      <PriorRoundRow round={latest} />
      {older.length > 0 ? (
        <DisclosureSection
          testID="field-validation.prior-rounds-older"
          title={FOLLOW_UP_ROUND_COPY.priorRoundsSummary(older.length)}>
          {older.map((round) => (
            <PriorRoundRow key={round.uuid} round={round} />
          ))}
        </DisclosureSection>
      ) : null}
    </View>
  );
}

function PriorRoundRow({ round }: { round: PriorRound }) {
  const theme = useTheme();
  const evidence = [round.fieldObservation, round.fieldFinding].filter(Boolean).join(' · ');
  return (
    <View
      testID={`field-validation.prior-round.${round.roundNumber}`}
      style={[styles.row, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
      <Text style={[styles.rowTitle, { color: theme.text }]}>
        {FOLLOW_UP_ROUND_COPY.priorRoundLine(round.roundNumber, round.inspectorName, formatDate(round.visitedAt, round.visitedAt))}
      </Text>
      {round.followUpOutcome ? (
        <Text style={[styles.caption, { color: theme.text }]}>
          {FOLLOW_UP_ROUND_COPY.priorOutcome}: {OUTCOME_LABELS[round.followUpOutcome]}
        </Text>
      ) : null}
      {evidence ? (
        <ClampedText text={`${FOLLOW_UP_ROUND_COPY.priorFinding}: ${evidence}`} style={[styles.caption, { color: theme.textSecondary }]} />
      ) : null}
      {round.freshPhotoAvailable ? (
        <Text style={[styles.caption, { color: theme.textSecondary }]}>{FOLLOW_UP_ROUND_COPY.priorPhotoNote}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.sm },
  heading: { ...Typography.caption, fontWeight: '800' },
  row: { borderWidth: 1, borderRadius: Radius.md, padding: Spacing.md, gap: Spacing.xs },
  rowTitle: { ...Typography.bodySmall, fontWeight: '700' },
  caption: { ...Typography.caption },
});
