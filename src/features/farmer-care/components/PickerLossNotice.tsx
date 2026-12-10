import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { abandonLaunchOnRootMount, setPickerSessionOwner } from '@/features/detection/imagePicker/pickerLaunchRecord';
import { saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { useLanguagePreference } from '@/providers/LanguagePreferenceProvider';
import { FARMER_COPY } from '@/constants/copy';

/**
 * Mounted once with the app root. Android recreated the activity while a picker was open, which is
 * detected once when the root mounts. The farmer is told once to take the photo again, but only
 * after the session and the saved language are restored, so the wording is in the right language
 * and the toast is not gone before the first screen appears.
 */
export function PickerLossNotice() {
  const { showToast } = useToast();
  const { status, user } = useAuth();
  const userId = user?.uuid ?? null;
  const { language, isHydrated } = useLanguagePreference();
  // The farmer whose photo was lost; only that signed-in session is told.
  const [lost, setLost] = useState<string | null>(null);
  const shown = useRef(false);
  useEffect(() => { setPickerSessionOwner(userId); }, [userId]);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    void abandonLaunchOnRootMount(saveFarmerFollowupPhoto).then(({ outcome, owner }) => { if (outcome === 'lost' && owner) setLost(owner); }).catch(() => undefined);
    // Once per root mount: later session or language changes must not look for a loss again.
  }, []);
  useEffect(() => {
    if (!lost || shown.current || !isHydrated || status !== 'authenticated' || userId !== lost) return;
    shown.current = true;
    showToast({ message: FARMER_COPY[language].care.followup.photoNotSaved, type: 'info' });
  }, [lost, isHydrated, status, userId, language, showToast]);
  return null;
}
