import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/ui/AppButton';
import { BrandedScreenHeader } from '@/components/ui/BrandedScreenHeader';
import { Layout, Radius, Spacing, Typography } from '@/constants/theme';
import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { FarmerGraceSignInButton } from '@/features/auth/components/FarmerGraceSignInButton';
import { fetchFarmerInquiries, fetchFarmerInquiry } from '@/features/farmer-care/api/farmerCareApi';
import { inquiryReadIsCurrent } from '@/features/farmer-care/services/inquiryReadGeneration';
import { FarmerInquiryTracker } from '@/features/farmer-care/components/FarmerInquiryTracker';
import { FarmerFollowupHistory } from '@/features/farmer-care/components/FarmerFollowupHistory';
import { cacheRemoteFarmerInquiry } from '@/features/farmer-care/data/farmerCareRepository';
import { useFarmerCare } from '@/features/farmer-care/hooks/useFarmerCare';
import { inquiryStage, isFarmerConcern } from '@/features/farmer-care/domain/farmerCareTypes';
import { useTheme } from '@/hooks/use-theme';
import { formatDate } from '@/lib/formatters';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

/** Owner-scoped requests also work when the original scan is no longer on this phone. */
export default function FarmerRequestsScreen() {
  const theme = useTheme();
  const copy = useFarmerCopy();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const database = useCaneGuardDatabase();
  const { session, farmerOfflineGrace } = useAuth();
  const { inquiries, isFarmer, ownerIdentity } = useFarmerCare();
  const inquiry = inquiries.find((item) => item.remoteId === id || item.id === id);
  const remoteId = inquiry ? inquiry.remoteId : id;
  const [attempt, setAttempt] = useState(0);
  const [completed, setCompleted] = useState<{ key: string; ok: boolean } | null>(null);
  const requestKey = !farmerOfflineGrace && isFarmer && ownerIdentity && session?.token
    ? `${ownerIdentity}:${remoteId ?? 'list'}:${attempt}` : null;
  const loading = requestKey !== null && completed?.key !== requestKey;
  const failed = requestKey !== null && completed?.key === requestKey && !completed.ok;

  useEffect(() => {
    if (!requestKey || !ownerIdentity || !session?.token) return;
    let cancelled = false;
    const isCurrent = inquiryReadIsCurrent(database, ownerIdentity);
    const read = remoteId ? fetchFarmerInquiry(remoteId, session.token).then((item) => [item])
      : fetchFarmerInquiries(session.token);
    void read.then((items) => {
      if (cancelled || !isCurrent()) return;
      for (const item of items) cacheRemoteFarmerInquiry(database, ownerIdentity, item, new Date().toISOString());
      setCompleted({ key: requestKey, ok: true });
    }).catch(() => { if (!cancelled && isCurrent()) setCompleted({ key: requestKey, ok: false }); });
    return () => { cancelled = true; };
  }, [database, remoteId, ownerIdentity, requestKey, session?.token]);

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: theme.background }]}>
      <BrandedScreenHeader title={copy.care.requests.title} />
      <ScrollView contentContainerStyle={styles.content}>
        {farmerOfflineGrace ? (
          <View style={styles.state}>
            <Text style={{ color: theme.text }}>{copy.offlineStatus.needsSignIn}</Text>
            <FarmerGraceSignInButton copy={copy.offlineStatus} />
          </View>
        ) : id ? (
          <>
            {inquiry ? <FarmerInquiryTracker inquiry={inquiry} /> : (
              <View style={styles.state}>
                {loading ? <ActivityIndicator accessibilityLabel={copy.care.requests.loading} /> : null}
                <Text style={{ color: theme.text }}>{loading ? copy.care.requests.loading : copy.care.requests.unavailable}</Text>
                {!loading ? <AppButton onPress={() => setAttempt((value) => value + 1)}>{copy.care.requests.retry}</AppButton> : null}
              </View>
            )}
            {inquiry?.remoteId && ownerIdentity ? <FarmerFollowupHistory owner={ownerIdentity} inquiryId={inquiry.remoteId} /> : null}
            {inquiry && failed ? <View style={styles.state}><Text style={{ color: theme.text }}>{copy.care.requests.unavailable}</Text><AppButton onPress={() => setAttempt((value) => value + 1)}>{copy.care.requests.retry}</AppButton></View> : null}
            <AppButton variant="secondary" onPress={() => router.setParams({ id: undefined })}>{copy.care.requests.back}</AppButton>
          </>
        ) : (
          <>
            {loading ? <Text style={{ color: theme.text }}>{copy.care.requests.loading}</Text> : null}
            {failed ? <Text style={{ color: theme.text }}>{copy.care.requests.unavailable}</Text> : null}
            {!loading && !failed && inquiries.length === 0 ? <Text style={{ color: theme.text }}>{copy.care.requests.empty}</Text> : null}
            {inquiries.map((item) => (
              <Pressable key={item.id} accessibilityRole="button" onPress={() => router.setParams({ id: item.remoteId ?? item.id })}
                style={[styles.row, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}>
                <Text style={[styles.label, { color: theme.text }]}>{item.barangay || copy.care.track.heading}</Text>
                {item.createdAt ? <Text style={{ color: theme.textSecondary }}>{formatDate(item.createdAt, '')}</Text> : null}
                {isFarmerConcern(item.concern) ? <Text style={{ color: theme.text }}>{copy.care.ask.concerns[item.concern]}</Text> : null}
                <Text style={{ color: theme.textSecondary }}>{copy.care.track[inquiryStage(item)]}</Text>
                <Text style={{ color: theme.primary }}>{copy.care.requests.open}</Text>
              </Pressable>
            ))}
            <AppButton variant="secondary" onPress={() => setAttempt((value) => value + 1)}>{copy.care.requests.retry}</AppButton>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { alignSelf: 'center', gap: Spacing.md, maxWidth: Layout.maxContentWidth, padding: Spacing.xl, width: '100%' },
  row: { borderRadius: Radius.md, borderWidth: 1, gap: Spacing.xs, padding: Spacing.md },
  label: { ...Typography.label },
  state: { gap: Spacing.md },
});
