import { useEffect } from 'react';
import { Platform } from 'react-native';

import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { recoverFollowupPicker } from '@/features/farmer-care/services/followupPickerRecovery';

export function FollowupPickerRecovery() {
  const database = useCaneGuardDatabase();
  const { session, user, isSessionCurrent } = useAuth();
  const owner = user?.uuid ?? null;
  const isFarmer = user?.role === 'farmer';
  const token = session?.token;
  useEffect(() => {
    if (Platform.OS !== 'android' || !owner || !token) return;
    void recoverFollowupPicker(database, owner, () => isFarmer && isSessionCurrent(token, owner)).catch(() => {
      // A later app start can retry a stored launch if the picker read failed.
    });
  }, [database, owner, token, isFarmer, isSessionCurrent]);
  return null;
}
