import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { abandonLaunchOnRootMount } from '@/features/detection/imagePicker/pickerLaunchRecord';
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
  const { status } = useAuth();
  const { language, isHydrated } = useLanguagePreference();
  const [lost, setLost] = useState(false);
  const shown = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    void abandonLaunchOnRootMount().then((outcome) => { if (outcome === 'lost') setLost(true); }).catch(() => undefined);
    // Once per root mount: later session or language changes must not look for a loss again.
  }, []);
  useEffect(() => {
    if (!lost || shown.current || !isHydrated || status === 'restoring') return;
    shown.current = true;
    showToast({ message: FARMER_COPY[language].care.followup.photoNotSaved, type: 'info' });
  }, [lost, isHydrated, status, language, showToast]);
  return null;
}
