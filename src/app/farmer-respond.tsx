import { router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import { Image, Text, TextInput, View } from 'react-native';

import { AppButton } from '@/components/ui/AppButton';
import { SheetScreen } from '@/components/ui/SheetScreen';
import { Spacing } from '@/constants/theme';
import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { listFarmerFollowups, queueFarmerFollowupResponse, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { useFarmerCare } from '@/features/farmer-care/hooks/useFarmerCare';
import { deleteFarmerFollowupPhoto, saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { useTheme } from '@/hooks/use-theme';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

export default function FarmerRespondScreen() {
  const { ownerIdentity } = useFarmerCare();
  return <FarmerRespondForm key={ownerIdentity ?? 'signed-out'} ownerIdentity={ownerIdentity} />;
}

function FarmerRespondForm({ ownerIdentity }: { ownerIdentity: string | null }) {
  const { inquiryId, roundId } = useLocalSearchParams<{ inquiryId: string; roundId: string }>();
  const database = useCaneGuardDatabase();
  const { syncNow } = useFarmerCare();
  const copy = useFarmerCopy().care.followup;
  const theme = useTheme();
  const row = ownerIdentity && inquiryId && roundId
    ? listFarmerFollowups(database, ownerIdentity, inquiryId).find((item) => item.roundId === roundId) : null;
  const [body, setBody] = useState(row?.body ?? '');
  const [photo, setPhoto] = useState<string | null>(row?.photoUri ?? null);
  const bodyRef = useRef(body);
  const photoRef = useRef(photo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const save = (nextBody: string, nextPhoto: string | null): boolean => {
    if (!ownerIdentity || !inquiryId || !roundId) return false;
    try {
      return saveFarmerFollowupDraft(database, ownerIdentity, inquiryId, roundId, { body: nextBody, photoUri: nextPhoto });
    } catch { return false; }
  };
  const pick = async (camera: boolean) => {
    if (!ownerIdentity) return;
    setBusy(true);
    try {
      const result = camera ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
      if (result.canceled || !result.assets[0]) return;
      const uri = await saveFarmerFollowupPhoto(ownerIdentity, result.assets[0].uri);
      if (!save(bodyRef.current, uri)) { deleteFarmerFollowupPhoto(ownerIdentity, uri); setError(true); return; }
      deleteFarmerFollowupPhoto(ownerIdentity, photoRef.current);
      photoRef.current = uri;
      setPhoto(uri);
      setError(false);
    } catch { setError(true); } finally { setBusy(false); }
  };
  const remove = () => {
    if (!ownerIdentity || !save(bodyRef.current, null)) { setError(true); return; }
    deleteFarmerFollowupPhoto(ownerIdentity, photoRef.current);
    photoRef.current = null;
    setPhoto(null);
  };
  const send = () => {
    if (!ownerIdentity || !queueFarmerFollowupResponse(database, ownerIdentity, inquiryId, roundId)) { setError(true); return; }
    router.back();
    void syncNow();
  };
  const editable = row?.sendState === 'draft';
  let prompt = '';
  try { prompt = row ? (JSON.parse(row.roundJson) as { prompt?: string }).prompt ?? '' : ''; } catch { /* Ignore corrupt cached text. */ }
  return <SheetScreen title={copy.respond} cancelLabel={copy.cancel} onCancel={() => router.back()} onSubmit={send}
    submitLabel={copy.send} submitLoadingLabel={copy.send} submitLoading={busy} submitDisabled={!editable || busy || (!body.trim() && !photo)} errorMessage={error ? copy.saveFailed : null}>
    <View style={{ gap: Spacing.md }}>
      {prompt ? <Text style={{ color: theme.text }}>{prompt}</Text> : null}
      <Text style={{ color: theme.text }}>{copy.answer}</Text>
      <TextInput accessibilityLabel={copy.answer} multiline maxLength={500} value={body} editable={editable && !busy}
        onChangeText={(value) => { if (save(value, photoRef.current)) { bodyRef.current = value; setBody(value); setError(false); } else setError(true); }}
        style={{ color: theme.text, borderColor: theme.border, borderWidth: 1, minHeight: 100, padding: Spacing.sm }} />
      {photo ? <><Image source={{ uri: photo }} style={{ width: '100%', height: 220 }} resizeMode="contain" />
        <AppButton variant="secondary" disabled={!editable || busy} onPress={remove}>{copy.remove}</AppButton></> : null}
      <AppButton variant="secondary" disabled={!editable} busy={busy} onPress={() => void pick(true)}>{copy.camera}</AppButton>
      <AppButton variant="secondary" disabled={!editable} busy={busy} onPress={() => void pick(false)}>{copy.gallery}</AppButton>
    </View>
  </SheetScreen>;
}
