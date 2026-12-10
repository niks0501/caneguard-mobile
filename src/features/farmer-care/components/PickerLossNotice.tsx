import { useEffect } from 'react';
import { Platform } from 'react-native';

import { useToast } from '@/components/ui/Toast';
import { abandonLaunchOnRootMount } from '@/features/detection/imagePicker/pickerLaunchRecord';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

/**
 * Mounted once with the app root. When Android recreated the activity while a picker was open, the
 * photo is confirmed lost and the farmer is told once to take it again.
 */
export function PickerLossNotice() {
  const { showToast } = useToast();
  const copy = useFarmerCopy().care.followup;
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    void abandonLaunchOnRootMount().then((outcome) => {
      if (outcome === 'lost') showToast({ message: copy.photoNotSaved, type: 'info' });
    }).catch(() => undefined);
    // Once per root mount: the message must not repeat when the language or toast changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
