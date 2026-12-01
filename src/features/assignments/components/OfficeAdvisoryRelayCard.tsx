import { Feather } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { ClampedText } from '@/components/ui/ClampedText';
import { FOLLOW_UP_ROUND_COPY } from '@/constants/copy';
import { Radius, Spacing, Typography } from '@/constants/theme';
import type { FieldValidationAssignment } from '@/features/assignments/domain/assignmentTypes';
import { hasAdvisoryToRelay } from '@/features/assignments/domain/followUpRound';
import { useTheme } from '@/hooks/use-theme';
import { formatDate, formatDateKey } from '@/lib/formatters';

/**
 * Step 1: relay the office advice to the farm owner. Step 2: check whether it
 * worked. Reads only the cached assignment, so it works with no signal. Sits
 * directly above the follow-up outcome control on the visit screen.
 */
export function OfficeAdvisoryRelayCard({ assignment }: { assignment: FieldValidationAssignment }) {
  const theme = useTheme();
  if (!hasAdvisoryToRelay(assignment)) return null;

  const context = assignment.advisoryContext ?? null;
  const isAssistance = context?.actionTaken === 'technical_assistance_provided';
  const title = isAssistance ? FOLLOW_UP_ROUND_COPY.relayTitleAssistance : FOLLOW_UP_ROUND_COPY.relayTitle;
  const checkDate = assignment.targetVisitDate ? formatDateKey(assignment.targetVisitDate) : null;

  return (
    <View
      testID="field-validation.advisory-relay"
      style={[styles.card, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}>
      <View style={styles.heading}>
        <Feather name="send" size={20} color={theme.primary} />
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
      </View>
      {context?.title ? (
        <Text testID="field-validation.advisory-title" style={[styles.advisoryTitle, { color: theme.text }]}>{context.title}</Text>
      ) : null}
      <View style={styles.step}>
        <Text style={[styles.stepLabel, { color: theme.primary }]}>{FOLLOW_UP_ROUND_COPY.step1Label}</Text>
        {context?.content ? (
          <ClampedText
            testID="field-validation.advisory-content"
            text={context.content}
            style={[styles.body, { color: theme.text }]}
          />
        ) : (
          <Text style={[styles.body, { color: theme.text }]}>
            {isAssistance ? FOLLOW_UP_ROUND_COPY.assistanceSent : FOLLOW_UP_ROUND_COPY.step1Body}
          </Text>
        )}
        {context?.content ? (
          <Text style={[styles.caption, { color: theme.textSecondary }]}>{FOLLOW_UP_ROUND_COPY.step1Body}</Text>
        ) : isAssistance ? (
          <Text style={[styles.caption, { color: theme.textSecondary }]}>{FOLLOW_UP_ROUND_COPY.step1BodyAssistance}</Text>
        ) : null}
      </View>
      <View style={styles.step}>
        <Text style={[styles.stepLabel, { color: theme.primary }]}>{FOLLOW_UP_ROUND_COPY.step2Label(checkDate)}</Text>
        <Text style={[styles.body, { color: theme.text }]}>{FOLLOW_UP_ROUND_COPY.step2Body}</Text>
      </View>
      {context?.reviewerNotes ? (
        <View style={styles.step}>
          <Text style={[styles.caption, { color: theme.textSecondary }]}>{FOLLOW_UP_ROUND_COPY.reviewerNote}</Text>
          <ClampedText
            testID="field-validation.advisory-notes"
            text={context.reviewerNotes}
            style={[styles.body, { color: theme.text }]}
          />
        </View>
      ) : null}
      <Text style={[styles.caption, { color: theme.textSecondary }]}>
        {context?.sentAt ? `${FOLLOW_UP_ROUND_COPY.sentOn(formatDate(context.sentAt, context.sentAt))} · ` : ''}
        {FOLLOW_UP_ROUND_COPY.offlineNote}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.md },
  heading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  title: { ...Typography.subheading, fontWeight: '800', flexShrink: 1 },
  advisoryTitle: { ...Typography.body, fontWeight: '700' },
  step: { gap: Spacing.xs },
  stepLabel: { ...Typography.caption, fontWeight: '800' },
  body: { ...Typography.bodySmall },
  caption: { ...Typography.caption },
});
