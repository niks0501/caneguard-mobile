import { router } from 'expo-router';
import { useMemo } from 'react';
import { Image, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/AppButton';
import { ClampedText } from '@/components/ui/ClampedText';
import { DisclosureSection } from '@/components/ui/DisclosureSection';
import { Spacing } from '@/constants/theme';
import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { isFarmerFollowupInquiryClosed, listFarmerFollowups } from '@/features/farmer-care/data/farmerFollowupRepository';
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
  // The revision is a real dependency: React Compiler would otherwise cache these reads and keep Respond after Send.
  const { rows, closed } = useMemo(() => {
    void revision;
    return {
      rows: listFarmerFollowups(database, owner, inquiryId),
      closed: isFarmerFollowupInquiryClosed(database, owner, inquiryId),
    };
  }, [database, owner, inquiryId, revision]);
  return <View style={{ gap: Spacing.md }}>{rows.map((row) => {
    let round: FarmerInquiryFollowup;
    try { round = JSON.parse(row.roundJson) as FarmerInquiryFollowup; } catch { return null; }
    const content = <View style={{ gap: Spacing.sm, borderColor: theme.border, borderWidth: 1, padding: Spacing.md }}>
      <Text style={{ color: theme.textSecondary }}>{round.requested === 'both' ? copy.requestedBoth : round.requested === 'photo' ? copy.requestedPhoto : copy.requestedInformation}</Text>
      <ClampedText text={round.prompt} style={{ color: theme.text }} />
      {round.createdAt ? <Text style={{ color: theme.textSecondary }}>{formatDate(round.createdAt, '')}</Text> : null}
      {round.answer ? <ClampedText text={round.answer} style={{ color: theme.text }} /> : null}
      {round.hasPhoto ? <Text style={{ color: theme.textSecondary }}>{copy.photoLabel} · {round.round}</Text> : null}
      {round.answeredAt ? <Text style={{ color: theme.textSecondary }}>{formatDate(round.answeredAt, '')}</Text> : null}
      {round.missingInformation ? <Text style={{ color: theme.textSecondary }}>{copy.missingInfo}</Text> : null}
      {round.missingPhoto ? <Text style={{ color: theme.textSecondary }}>{copy.missingPhoto}</Text> : null}
      {round.state === 'withdrawn' ? <Text style={{ color: theme.textSecondary }}>{copy.withdrawn}</Text> : null}
      {row.sendState === 'pending' || row.sendState === 'sending' ? <Text style={{ color: theme.textSecondary }}>{copy.queued}</Text> : null}
      {row.sendState === 'sent' ? <Text style={{ color: theme.textSecondary }}>{copy.sent}</Text> : null}
      {row.sendState === 'failed' ? <Text style={{ color: theme.danger }}>{copy.failed}</Text> : null}
      {(closed || round.state !== 'waiting' || row.sendState === 'failed') && row.sendState !== 'sent' && (row.body.trim() || row.photoUri) ? <View style={{ gap: Spacing.sm }}>
        <Text style={{ color: theme.textSecondary }}>{copy.unsentResponse}</Text>
        {row.body.trim() ? <ClampedText text={row.body} style={{ color: theme.text }} /> : null}
        {row.photoUri ? <Image source={{ uri: row.photoUri }} style={{ width: '100%', height: 220 }} resizeMode="contain" /> : null}
      </View> : null}
      {row.sendState === 'draft' && (row.errorCode === '422' || row.errorCode === 'IMAGE_MISSING') ? <Text style={{ color: theme.danger }}>{copy.rejected}</Text> : null}
      {!closed && round.state === 'waiting' && row.sendState === 'draft' ? <AppButton onPress={() => router.push({ pathname: '/farmer-respond', params: { inquiryId, roundId: row.roundId } })}>{copy.respond}</AppButton> : null}
    </View>;
    return round.state === 'waiting' ? <View key={row.roundId}>{content}</View>
      : <DisclosureSection key={row.roundId} title={`${copy.roundLabel} ${round.round}`}>{content}</DisclosureSection>;
  })}</View>;
}
