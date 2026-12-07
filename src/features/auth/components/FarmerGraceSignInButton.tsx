import { useState } from 'react';

import { AppButton } from '@/components/ui/AppButton';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { withCleanup, withFailureHandler } from '@/lib/withCleanup';
import type { FarmerCopyBlock } from '@/constants/copy';

/**
 * The direct way out of a farmer's offline grace: signing in again.
 *
 * Grace means the saved session has no server token left, so the sign-in screen is only reachable
 * once that empty session is closed. Closing it reaches no server (there is no token) and keeps every
 * saved scan and request on this phone, owner-scoped, for the same farmer's next sign-in.
 */
export function FarmerGraceSignInButton({
  copy,
  testID = 'farmer-grace.sign-in',
}: {
  copy: FarmerCopyBlock['offlineStatus'];
  testID?: string;
}) {
  const { logout } = useAuth();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  const signIn = async () => {
    if (busy) return;
    setBusy(true);
    await withCleanup(() => withFailureHandler(async () => {
      const { localClearFailed } = await logout();
      if (localClearFailed) showToast(copy.signInFailed, 'error');
    }, () => showToast(copy.signInFailed, 'error')), () => setBusy(false));
  };

  return (
    <AppButton
      testID={testID}
      variant="secondary"
      leadingIcon="log-in"
      busy={busy}
      disabled={busy}
      onPress={() => void signIn()}
      accessibilityLabel={copy.signInAccessibility}>
      {copy.signIn}
    </AppButton>
  );
}
