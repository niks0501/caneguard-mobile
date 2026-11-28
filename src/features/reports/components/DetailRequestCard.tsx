import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/AppButton';
import { ClampedText } from '@/components/ui/ClampedText';
import { DETAIL_REQUEST_COPY } from '@/constants/copy';
import { Spacing, Typography } from '@/constants/theme';
import { describeRequestedFields } from '@/features/reports/domain/detailRequestAttention';
import { useDetailRequests } from '@/features/reports/hooks/useDetailRequests';
import { useTheme } from '@/hooks/use-theme';

/**
 * "The office asked for details" on a sent report. It shows only while the
 * request is open and unanswered here: answered, withdrawn and closed
 * requests leave it.
 */
export function DetailRequestCard({
  reportClientId,
  reportRemoteId,
}: {
  reportClientId: string;
  reportRemoteId: string | null;
}) {
  const theme = useTheme();
  const { unanswered } = useDetailRequests();
  const request = unanswered.find(
    (candidate) =>
      candidate.reportClientId === reportClientId ||
      (reportRemoteId !== null && candidate.reportRemoteId === reportRemoteId),
  );
  if (!request) return null;

  return (
    <View
      testID="field-report.detail-request-card"
      style={[styles.card, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}>
      <View style={styles.heading}>
        <Feather name="help-circle" size={20} color={theme.info} />
        <Text style={[styles.title, { color: theme.text }]}>{DETAIL_REQUEST_COPY.cardTitle}</Text>
      </View>
      <Text testID="field-report.detail-request-fields" style={[styles.body, { color: theme.text }]}>
        {request.fields.map((field) => DETAIL_REQUEST_COPY.fieldLabels[field]).join(' · ')}
      </Text>
      {request.message ? (
        <ClampedText
          testID="field-report.detail-request-message"
          text={`“${request.message}”`}
          style={[styles.body, { color: theme.textSecondary }]}
        />
      ) : null}
      <AppButton
        testID="field-report.detail-request-add"
        accessibilityLabel={`${DETAIL_REQUEST_COPY.cardAction}: ${describeRequestedFields(request)}`}
        onPress={() =>
          router.push({
            pathname: '/field-report-detail-request',
            params: { requestUuid: request.uuid },
          })
        }>
        {DETAIL_REQUEST_COPY.cardAction}
      </AppButton>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { ...Typography.body },
  card: { borderRadius: 12, borderWidth: 1, gap: Spacing.md, padding: Spacing.lg },
  heading: { alignItems: 'center', flexDirection: 'row', gap: Spacing.sm },
  title: { ...Typography.body, fontWeight: '700' },
});
