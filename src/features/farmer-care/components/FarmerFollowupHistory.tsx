import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { AppButton } from '@/components/ui/AppButton';
import { Spacing } from '@/constants/theme';
import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { listFarmerFollowups } from '@/features/farmer-care/data/farmerFollowupRepository';
import type { FarmerInquiryFollowup } from '@/features/farmer-care/domain/farmerCareTypes';
import { useSyncRecordsRevision } from '@/features/sync/hooks/useSyncRecordsRevision';
import { useTheme } from '@/hooks/use-theme';
import { formatDate } from '@/lib/formatters';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

export function FarmerFollowupHistory({ owner, inquiryId }: { owner: string; inquiryId: string }) {
  const database = useCaneGuardDatabase();
  const revision = useSyncRecordsRevision();
  const copy = useFarmerCopy().care.followup;
  const theme = useTheme();
  void revision;
  const rows = listFarmerFollowups(database, owner, inquiryId);
  return <View style={{ gap: Spacing.md }}>{rows.map((row) => {
    let round: FarmerInquiryFollowup;
    try { round = JSON.parse(row.roundJson) as FarmerInquiryFollowup; } catch { return null; }
    return <View key={row.roundId} style={{ gap: Spacing.sm, borderColor: theme.border, borderWidth: 1, padding: Spacing.md }}>
      <Text style={{ color: theme.textSecondary }}>{round.requested === 'both' ? copy.requestedBoth : round.requested === 'photo' ? copy.requestedPhoto : copy.requestedInformation}</Text>
      <Text style={{ color: theme.text }}>{round.prompt}</Text>
      {round.createdAt ? <Text style={{ color: theme.textSecondary }}>{formatDate(round.createdAt, '')}</Text> : null}
      {round.answer ? <Text style={{ color: theme.text }}>{round.answer}</Text> : null}
      {round.hasPhoto ? <Text style={{ color: theme.textSecondary }}>{copy.photoLabel} · {round.round}</Text> : null}
      {round.answeredAt ? <Text style={{ color: theme.textSecondary }}>{formatDate(round.answeredAt, '')}</Text> : null}
      {round.missingInformation ? <Text style={{ color: theme.textSecondary }}>{copy.missingInfo}</Text> : null}
      {round.missingPhoto ? <Text style={{ color: theme.textSecondary }}>{copy.missingPhoto}</Text> : null}
      {round.state === 'withdrawn' ? <Text style={{ color: theme.textSecondary }}>{copy.withdrawn}</Text> : null}
      {row.sendState === 'pending' || row.sendState === 'sending' ? <Text style={{ color: theme.textSecondary }}>{copy.queued}</Text> : null}
      {row.sendState === 'sent' ? <Text style={{ color: theme.textSecondary }}>{copy.sent}</Text> : null}
      {row.sendState === 'failed' ? <Text style={{ color: theme.danger }}>{copy.failed}</Text> : null}
      {round.state === 'waiting' && row.sendState === 'draft' ? <AppButton onPress={() => router.push({ pathname: '/farmer-respond', params: { inquiryId, roundId: row.roundId } })}>{copy.respond}</AppButton> : null}
    </View>;
  })}</View>;
}
