import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/AppButton';
import { Radius, Spacing, Typography } from '@/constants/theme';
import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import {
  INQUIRY_CLOSED_CODE,
  PHOTO_LIMIT_CODE,
  enqueueFarmerInquiryPhoto,
  isInquiryOpen,
  type FarmerInquiryItem,
} from '@/features/farmer-care/data/farmerCareRepository';
import { useFarmerCare, useInquiryPhoto } from '@/features/farmer-care/hooks/useFarmerCare';
import { useTheme } from '@/hooks/use-theme';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

/**
 * Farmer-only, on a later Check Again scan of a plant the office is already looking at: add this
 * new photo to that request. Saving it never needs signal; it is sent with the rest of the
 * farmer's care sync. The office keeping only a couple of photos, or having closed the request, is
 * told plainly and is never an error screen.
 */
export function FarmerInquiryPhotoAttach({
  inquiry,
  scanId,
}: {
  inquiry: FarmerInquiryItem;
  scanId: string;
}) {
  const theme = useTheme();
  const database = useCaneGuardDatabase();
  const copy = useFarmerCopy().care.photo;
  const { ownerIdentity, syncNow } = useFarmerCare();
  const photo = useInquiryPhoto(inquiry.id, scanId);
  const [busy, setBusy] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  // The request's own scan travelled with the request; only a later check can be added.
  if (!ownerIdentity || scanId === inquiry.scanRecordId) return null;

  if (!photo) {
    if (!isInquiryOpen(inquiry)) return null;
    const add = async () => {
      setBusy(true);
      setSaveFailed(false);
      try {
        enqueueFarmerInquiryPhoto(database, {
          id: randomUUID(),
          ownerIdentity,
          inquiryId: inquiry.id,
          scanRecordId: scanId,
          createdAt: new Date().toISOString(),
        });
        void syncNow();
      } catch {
        setSaveFailed(true);
      } finally {
        setBusy(false);
      }
    };
    return (
      <View style={styles.block} testID="farmer-care.photo">
        <Text style={[styles.hint, { color: theme.textSecondary }]}>{copy.hint}</Text>
        <AppButton
          testID="farmer-care.photo.add"
          busy={busy}
          onPress={() => void add()}
          leadingIcon="image"
          variant="secondary">
          {copy.action}
        </AppButton>
        {saveFailed ? (
          <Text accessibilityLiveRegion="polite" style={[styles.hint, { color: theme.danger }]} testID="farmer-care.photo.save-failed">
            {copy.addFailed}
          </Text>
        ) : null}
      </View>
    );
  }

  const message =
    photo.syncStatus === 'synced'
      ? copy.sent
      : photo.syncStatus === 'failed'
        ? photo.lastSyncErrorCode === PHOTO_LIMIT_CODE
          ? copy.limit
          : photo.lastSyncErrorCode === INQUIRY_CLOSED_CODE
            ? copy.closed
            : copy.failed
        : copy.pending;

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.status, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}
      testID="farmer-care.photo.status">
      <Text style={[styles.hint, { color: theme.text }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.sm },
  hint: { ...Typography.caption },
  status: { borderWidth: 1, borderRadius: Radius.lg, padding: Spacing.md },
});
