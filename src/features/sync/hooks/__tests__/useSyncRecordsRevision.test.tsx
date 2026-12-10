import { act, render, screen } from '@testing-library/react-native';
import { Activity, type ReactElement } from 'react';
import { Text } from 'react-native';

import { useSyncRecordsRevision } from '@/features/sync/hooks/useSyncRecordsRevision';
import { emitSyncRecordsChanged, getSyncRecordsRevision } from '@/features/sync/services/syncEvents';

function Revision() {
  return <Text>{`revision ${useSyncRecordsRevision()}`}</Text>;
}
const shown = (mode: 'visible' | 'hidden'): ReactElement => <Activity mode={mode}><Revision /></Activity>;

// CAW-143: a screen kept behind a sheet must show records changed while it was hidden once it is visible again.
it('catches up on a change made while the screen was hidden', async () => {
  const view = await render(shown('visible'));
  await view.rerender(shown('hidden'));
  await act(async () => { emitSyncRecordsChanged(); });
  await view.rerender(shown('visible'));
  expect(screen.getByText(`revision ${getSyncRecordsRevision()}`)).toBeOnTheScreen();
});
