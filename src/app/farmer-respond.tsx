import { router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image, Platform, Text, TextInput, View } from 'react-native';

import { AppButton } from '@/components/ui/AppButton';
import { SheetScreen } from '@/components/ui/SheetScreen';
import { Spacing } from '@/constants/theme';
import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { ClampedText } from '@/components/ui/ClampedText';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { isFarmerFollowupInquiryClosed, listFarmerFollowups, queueFarmerFollowupResponse, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { useFarmerCare } from '@/features/farmer-care/hooks/useFarmerCare';
import { deleteFarmerFollowupPhoto, saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { launchFollowupPicker, recoverFollowupPicker, spendFollowupRescues } from '@/features/farmer-care/services/followupPickerRecovery';
import { useTheme } from '@/hooks/use-theme';
import { releaseLiveScanImage } from '@/features/records/services/liveScanImages';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

export default function FarmerRespondScreen() {
  const { ownerIdentity, isFarmer } = useFarmerCare();
  const { farmerOfflineGrace, session } = useAuth();
  const copy = useFarmerCopy();
  const theme = useTheme();
  const allowed = Boolean(isFarmer && ownerIdentity && session?.token && !farmerOfflineGrace);
  if (!allowed) return <SheetScreen title={copy.care.followup.respond} onCancel={() => router.back()}><Text style={{ color: theme.text }}>{copy.offlineStatus.needsSignIn}</Text></SheetScreen>;
  return <FarmerRespondForm key={ownerIdentity ?? 'signed-out'} ownerIdentity={ownerIdentity} />;
}

function FarmerRespondForm({ ownerIdentity }: { ownerIdentity: string | null }) {
  const access = useRef(true);
  useLayoutEffect(() => {
    access.current = true;
    return () => { access.current = false; };
  }, []);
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
  // One photo edit at a time, read synchronously so Send and the other buttons cannot slip in mid-edit.
  const editing = useRef(false);
  const [error, setError] = useState(false);
  // Android can commit an interrupted camera photo at startup; edits and Send wait for it.
  const [recovered, setRecovered] = useState(Platform.OS !== 'android' || !ownerIdentity || !inquiryId || !roundId);
  useEffect(() => {
    if (recovered || !ownerIdentity || !inquiryId || !roundId) return;
    let live = true;
    void recoverFollowupPicker(database, ownerIdentity, () => access.current).catch(() => undefined).then(() => {
      if (!live) return;
      const saved = listFarmerFollowups(database, ownerIdentity, inquiryId).find((item) => item.roundId === roundId);
      if (saved) {
        bodyRef.current = saved.body;
        photoRef.current = saved.photoUri ?? null;
        setBody(saved.body);
        setPhoto(saved.photoUri ?? null);
      }
      setRecovered(true);
    });
    return () => { live = false; };
  }, [database, inquiryId, ownerIdentity, recovered, roundId]);
  const save = (nextBody: string, nextPhoto: string | null): boolean => {
    if (!ownerIdentity || !inquiryId || !roundId || !access.current) return false;
    try {
      return saveFarmerFollowupDraft(database, ownerIdentity, inquiryId, roundId, { body: nextBody, photoUri: nextPhoto });
    } catch { return false; }
  };
  const pick = async (camera: boolean) => {
    if (!ownerIdentity || !access.current || editing.current) return;
    editing.current = true;
    setBusy(true);
    try {
      if (!inquiryId || !roundId) return;
      const result = await launchFollowupPicker({ owner: ownerIdentity, inquiryId, roundId }, () => (camera ? ImagePicker.launchCameraAsync({ mediaTypes: ['images'] })
        : ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] })));
      if (!access.current || result.canceled || !result.assets[0]) return;
      const uri = await saveFarmerFollowupPhoto(ownerIdentity, result.assets[0].uri);
      try {
        if (!access.current) { deleteFarmerFollowupPhoto(ownerIdentity, uri); return; }
        // The farmer's choice invalidates any photo still waiting for this draft before it is saved, so
        // an interruption between the two can never let a replay put the older photo back.
        try { await spendFollowupRescues(database, ownerIdentity, inquiryId, roundId); } catch { deleteFarmerFollowupPhoto(ownerIdentity, uri); setError(true); return; }
        if (!access.current) { deleteFarmerFollowupPhoto(ownerIdentity, uri); return; }
        if (!save(bodyRef.current, uri)) { deleteFarmerFollowupPhoto(ownerIdentity, uri); setError(true); return; }
        const previous = photoRef.current;
        photoRef.current = uri;
        setPhoto(uri);
        setError(false);
        if (previous !== uri) {
          try { deleteFarmerFollowupPhoto(ownerIdentity, previous); } catch { /* Orphan cleanup retries later. */ }
        }
      } finally { releaseLiveScanImage(uri); }
    } catch { if (access.current) setError(true); } finally {
      editing.current = false;
      if (access.current) setBusy(false);
    }
  };
  const remove = async () => {
    if (editing.current) return;
    if (!ownerIdentity || !inquiryId || !roundId) { setError(true); return; }
    editing.current = true;
    setBusy(true);
    try {
      try { await spendFollowupRescues(database, ownerIdentity, inquiryId, roundId); } catch { setError(true); return; }
      if (!access.current || !save(bodyRef.current, null)) { setError(true); return; }
      const previous = photoRef.current;
      photoRef.current = null;
      setPhoto(null);
      try { deleteFarmerFollowupPhoto(ownerIdentity, previous); } catch { /* Orphan cleanup retries later. */ }
    } finally {
      editing.current = false;
      if (access.current) setBusy(false);
    }
  };
  const send = () => {
    if (editing.current || !access.current || !ownerIdentity || !queueFarmerFollowupResponse(database, ownerIdentity, inquiryId, roundId)) { setError(true); return; }
    router.back();
    void syncNow();
  };
  let prompt = '';
  let waiting = false;
  try {
    const round = row ? JSON.parse(row.roundJson) as { prompt?: string; state?: string } : null;
    prompt = round?.prompt ?? '';
    waiting = round?.state === 'waiting';
  } catch { /* Ignore corrupt cached text. */ }
  const editable = recovered && row?.sendState === 'draft' && waiting && Boolean(ownerIdentity && !isFarmerFollowupInquiryClosed(database, ownerIdentity, inquiryId));
  return <SheetScreen title={copy.respond} cancelLabel={copy.cancel} onCancel={() => router.back()} onSubmit={send}
    submitLabel={copy.send} submitLoadingLabel={copy.send} submitLoading={busy} submitDisabled={!editable || busy || (!body.trim() && !photo)} errorMessage={error ? copy.saveFailed : null}>
    <View style={{ gap: Spacing.md }}>
      {prompt ? <ClampedText text={prompt} style={{ color: theme.text }} /> : null}
      {row?.errorCode === '422' || row?.errorCode === 'IMAGE_MISSING' ? <Text style={{ color: theme.danger }}>{copy.rejected}</Text> : null}
      <Text style={{ color: theme.text }}>{copy.answer}</Text>
      <TextInput accessibilityLabel={copy.answer} multiline maxLength={500} value={body} editable={editable && !busy}
        onChangeText={(value) => { if (save(value, photoRef.current)) { bodyRef.current = value; setBody(value); setError(false); } else setError(true); }}
        style={{ color: theme.text, borderColor: theme.border, borderWidth: 1, minHeight: 100, padding: Spacing.sm }} />
      {photo ? <><Image source={{ uri: photo }} style={{ width: '100%', height: 220 }} resizeMode="contain" />
        <AppButton variant="secondary" disabled={!editable || busy} onPress={() => { void remove(); }}>{copy.remove}</AppButton></> : null}
      <AppButton variant="secondary" disabled={!editable} busy={busy} onPress={() => void pick(true)}>{copy.camera}</AppButton>
      <AppButton variant="secondary" disabled={!editable} busy={busy} onPress={() => void pick(false)}>{copy.gallery}</AppButton>
    </View>
  </SheetScreen>;
}
