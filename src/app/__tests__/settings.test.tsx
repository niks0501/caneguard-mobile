import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { router } from 'expo-router';

import SettingsScreenBase from '@/app/settings';
import { ToastProvider } from '@/components/ui/Toast';
import { LanguagePreferenceProvider } from '@/providers/LanguagePreferenceProvider';
import {
  clearCachedOfficeDataForOwner,
  clearLocalDataForOwner,
  getLocalDataRemovalPreview,
} from '@/database/localDataLifecycle';

const mockLogout = jest.fn(async () => ({
  localClearFailed: false,
  remoteRevocationFailed: false,
}));

jest.mock('@/database/DatabaseProvider', () => {
  const stableDatabase = {};
  return { useCaneGuardDatabase: () => stableDatabase };
});
const preview = {
  assignments: 2,
  boundaries: 1,
  draftCheckpoints: 1,
  draftReports: 1,
  finalizedUnsentReports: 0,
  notifications: 3,
  reports: 2,
  scans: 2,
  totalRecords: 11,
  totalUnsent: 2,
  unsentBoundaries: 1,
  unsentScans: 1,
  unsentVisits: 0,
  uploadInFlight: false,
  visits: 0,
};
jest.mock('@/database/localDataLifecycle', () => ({
  clearCachedOfficeDataForOwner: jest.fn(async () => ({
    deletedRows: 5,
    imageCleanupErrors: [],
  })),
  clearLocalDataForOwner: jest.fn(async () => ({
    deletedRows: 4,
    imageCleanupErrors: [],
  })),
  getLocalDataRemovalPreview: jest.fn(() => preview),
}));
let mockUnsentRequests = 0;
jest.mock('@/features/farmer-care/data/farmerCareRepository', () => ({
  countUnsentFarmerInquiries: jest.fn(() => mockUnsentRequests),
}));
const mockReadinessSession = {
  expiresAt: '2030-01-01T00:00:00.000Z',
  token: 'token-1',
  user: { uuid: 'user-uuid-1' },
};
let mockRole: 'farmer' | 'field_reporter' = 'field_reporter';
let mockCapabilities: string[] = [];
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: () => ({
    biometricEnabled: true,
    logout: mockLogout,
    session: mockReadinessSession,
    user: {
      uuid: 'user-uuid-1',
      name: 'Ana Reyes',
      email: 'ana.example.test',
      role: mockRole,
      capabilities: mockCapabilities,
    },
  }),
}));

let mockPendingCount = 0;
jest.mock('@/features/sync/hooks/useSync', () => ({
  useSync: () => ({ pendingCount: mockPendingCount }),
}));

function SettingsScreen() {
  return (
    <LanguagePreferenceProvider>
      <SettingsScreenBase />
    </LanguagePreferenceProvider>
  );
}

describe('SettingsScreen', () => {
  beforeEach(() => {
    mockRole = 'field_reporter';
    mockCapabilities = [];
    mockPendingCount = 0;
    mockUnsentRequests = 0;
    mockLogout.mockClear();
  });

  it('presents honest active settings without dead Coming later rows', async () => {
    await render(<SettingsScreen />);

    expect(screen.queryByText('Coming later')).not.toBeOnTheScreen();
    expect(screen.queryByText('High Contrast Mode')).not.toBeOnTheScreen();
    expect(screen.queryByText('Sync Alerts')).not.toBeOnTheScreen();
    expect(screen.queryByText('Office Advisories')).not.toBeOnTheScreen();

    expect(screen.queryByText('Language / Wika')).not.toBeOnTheScreen();
    const darkMode = screen.getByLabelText('Dark Mode');
    expect(darkMode).toBeEnabled();
    expect(screen.getByTestId('settings.disease-reference')).toBeOnTheScreen();
    expect(screen.getByText('Account security')).toBeOnTheScreen();
  });

  it('offers the language switch to farmers and switches the copy', async () => {
    mockRole = 'farmer';
    await render(<SettingsScreen />);

    expect(screen.getByText('Language / Wika')).toBeOnTheScreen();
    expect(screen.getByText('Madilim na itsura')).toBeOnTheScreen();
    expect(screen.getByText('ACCOUNT AT SEGURIDAD')).toBeOnTheScreen();
    expect(
      screen.getByText('Piliin ang wika para sa mga screen ng magsasaka'),
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('settings.language.en'));

    expect(
      screen.getByText('Choose the language for farmer screens'),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('settings.language.en').props.accessibilityState).toEqual({
      selected: true,
    });
    expect(screen.getByTestId('settings.language.tl').props.accessibilityState).toEqual({
      selected: false,
    });
  });

  it('localizes the Settings field-guide description in Tagalog', async () => {
    mockRole = 'farmer';
    await render(<SettingsScreen />);
    await fireEvent.press(screen.getByTestId('settings.language.tl'));

    expect(screen.getByText('Alamin ang tungkol sa mga sakit at peste ng tubo')).toBeOnTheScreen();
    expect(screen.queryByText('Read about sugarcane diseases and pests')).not.toBeOnTheScreen();
  });

  it('links to the field guide', async () => {
    await render(<SettingsScreen />);

    await fireEvent.press(screen.getByTestId('settings.disease-reference'));
    expect(router.push).toHaveBeenCalledWith('/field-guide');
  });

  it('displays confirmation toast when logging out', async () => {
    await render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByTestId('settings.logout'));
    expect(screen.getByTestId('settings.logout-dialog')).toHaveTextContent(/Log out\?/);
    await fireEvent.press(screen.getByTestId('settings.logout-dialog.confirm'));

    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('app-toast')).toBeOnTheScreen();
    expect(screen.getByTestId('app-toast')).toHaveTextContent('Signed out');
  });

  it('shows a busy logout dialog until the server session is revoked', async () => {
    let finishLogout!: (result: {
      localClearFailed: boolean;
      remoteRevocationFailed: boolean;
    }) => void;
    mockLogout.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishLogout = resolve;
        }),
    );
    await render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByTestId('settings.logout'));
    await fireEvent.press(screen.getByTestId('settings.logout-dialog.confirm'));

    const confirm = screen.getByTestId('settings.logout-dialog.confirm');
    expect(confirm.props.accessibilityState).toEqual({ disabled: true, busy: true });
    expect(screen.getByText('Signing out…')).toBeOnTheScreen();
    expect(screen.getByTestId('settings.logout-dialog')).toHaveTextContent(/up to 20 seconds/);
    expect(screen.getByTestId('settings.logout-dialog.cancel')).toBeDisabled();

    await fireEvent.press(confirm);
    expect(mockLogout).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishLogout({ localClearFailed: false, remoteRevocationFailed: false });
    });
    expect(screen.queryByTestId('settings.logout-dialog')).toBeNull();
    expect(screen.getByTestId('app-toast')).toHaveTextContent('Signed out');
  });

  it('names the unsent item count in the logout confirmation', async () => {
    mockPendingCount = 3;
    await render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByTestId('settings.logout'));
    expect(screen.getByTestId('settings.logout-dialog')).toHaveTextContent(
      /3 saved items have not reached the office yet/,
    );
  });

  it('describes farmer pending work as saved only on this phone', async () => {
    mockRole = 'farmer';
    mockPendingCount = 3;
    await render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );
    await fireEvent.press(screen.getByTestId('settings.language.tl'));
    await fireEvent.press(screen.getByTestId('settings.logout'));

    const message = screen.getByTestId('settings.logout-dialog');
    expect(message).toHaveTextContent(/Nasa teleponong ito lamang ang 3 na-save na item\./);
    expect(message).not.toHaveTextContent(/hindi pa (naipadala|nakararating)|not sent|not reached/i);
  });

  it('warns a farmer, in Tagalog and English, about unsent requests to the office before logout', async () => {
    mockRole = 'farmer';
    mockUnsentRequests = 2;
    await render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );
    await fireEvent.press(screen.getByTestId('settings.logout'));
    expect(screen.getByTestId('settings.logout-dialog')).toHaveTextContent(
      /2 tanong sa opisina ang hindi pa naipapadala/,
    );
    await fireEvent.press(screen.getByText('Cancel'));

    await fireEvent.press(screen.getByTestId('settings.language.en'));
    await fireEvent.press(screen.getByTestId('settings.logout'));
    expect(screen.getByTestId('settings.logout-dialog')).toHaveTextContent(
      /2 requests to the office have not been sent yet/,
    );
  });

  it('lists unsent answers to office detail requests in the inspector removal breakdown', async () => {
    jest.spyOn(Alert, 'alert');
    jest.mocked(getLocalDataRemovalPreview).mockReturnValueOnce({
      ...preview,
      detailAnswers: 3,
      unsentDetailAnswers: 2,
      totalUnsent: 4,
    });
    await render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByTestId('settings.remove-local-records'));
    const firstCall = jest
      .mocked(Alert.alert)
      .mock.calls.find((call) => call[0] === 'Remove all local records?');
    expect(firstCall?.[1]).toContain('3 answers to office detail requests (2 not sent)');
  });

  it('counts farmer requests and barangay advisories in the farmer removal breakdown', async () => {
    mockRole = 'farmer';
    jest.spyOn(Alert, 'alert');
    jest.mocked(getLocalDataRemovalPreview).mockReturnValueOnce({
      ...preview,
      farmerRequests: 2,
      farmerAdvisories: 1,
    });
    await render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );
    await fireEvent.press(screen.getByTestId('settings.remove-local-records'));
    const call = jest.mocked(Alert.alert).mock.calls.find((c) => String(c[1]).includes('office requests'));
    expect(call?.[1]).toContain('2 office requests');
    expect(call?.[1]).toContain('1 barangay advisory');
  });

  it('clears only downloaded office data without touching unsent work', async () => {
    jest.spyOn(Alert, 'alert');
    await render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByTestId('settings.clear-cached-office-data'));
    const alertCall = jest
      .mocked(Alert.alert)
      .mock.calls.find((call) => call[0] === 'Clear downloaded office data?');
    const clearAction = alertCall?.[2]?.find(
      (action) => action.text === 'Clear downloaded data',
    );

    await act(async () => {
      clearAction?.onPress?.();
    });

    expect(clearCachedOfficeDataForOwner).toHaveBeenCalledTimes(1);
    expect(clearLocalDataForOwner).not.toHaveBeenCalled();
    expect(screen.getByTestId('app-toast')).toHaveTextContent(
      'Downloaded office data cleared',
    );
  });

  it('keeps the clearing button in full ink with a spinner while office data clears', async () => {
    jest.spyOn(Alert, 'alert');
    type ClearResult = Awaited<ReturnType<typeof clearCachedOfficeDataForOwner>>;
    let releaseClear: (result: ClearResult) => void = () => undefined;
    jest.mocked(clearCachedOfficeDataForOwner).mockImplementationOnce(
      () => new Promise<ClearResult>((resolve) => { releaseClear = resolve; }),
    );

    await render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByTestId('settings.clear-cached-office-data'));
    const alertCall = jest
      .mocked(Alert.alert)
      .mock.calls.find((call) => call[0] === 'Clear downloaded office data?');
    const clearAction = alertCall?.[2]?.find(
      (action) => action.text === 'Clear downloaded data',
    );

    await act(async () => {
      clearAction?.onPress?.();
    });

    const clearingButton = screen.getByTestId('settings.clear-cached-office-data');
    expect(screen.getByText('Clearing downloaded data…')).toHaveStyle({ color: 'primary' });
    expect(
      screen.getByTestId('settings.clear-cached-office-data.spinner'),
    ).toBeOnTheScreen();
    expect(clearingButton).toBeDisabled();
    expect(clearingButton.props.accessibilityState).toEqual({ disabled: true, busy: true });

    await act(async () => {
      releaseClear({ deletedRows: 5, imageCleanupErrors: [] });
    });

    expect(screen.getByText('Clear downloaded office data')).toHaveStyle({ color: 'primary' });
    expect(screen.queryByTestId('settings.clear-cached-office-data.spinner')).toBeNull();
  });

  it('keeps the irreversible local-records removal action in the danger treatment', async () => {
    await render(<SettingsScreen />);

    expect(screen.getByTestId('settings.remove-local-records')).toHaveStyle({
      backgroundColor: 'dangerBg',
      borderColor: 'danger',
    });
    expect(screen.getByText('Remove all local records')).toHaveStyle({ color: 'danger' });
  });

  it('warns farmers that local-only work will be permanently erased without a not-sent status', async () => {
    mockRole = 'farmer';
    jest.spyOn(Alert, 'alert');
    await render(<SettingsScreen />);
    await fireEvent.press(screen.getByTestId('settings.language.tl'));
    await fireEvent.press(screen.getByTestId('settings.remove-local-records'));

    const firstCall = jest.mocked(Alert.alert).mock.calls.find(
      (call) => call[0] === 'Alisin ang lahat ng lokal na tala?',
    );
    expect(firstCall?.[1]).toContain(
      'Permanenteng mabubura sa teleponong ito ang 2 item na dito lamang naka-save.',
    );
    expect(firstCall?.[1]).not.toMatch(/hindi pa naipapadala|hindi pa nakakarating/i);

    firstCall?.[2]?.find((action) => action.text === 'Magpatuloy sa pagbura ng mga item sa teleponong ito lamang')?.onPress?.();
    const secondCall = jest.mocked(Alert.alert).mock.calls.find(
      (call) => call[0] === 'Burahin ang mga item na nasa teleponong ito lamang?',
    );
    expect(secondCall?.[1]).toContain(
      'Permanenteng mabubura ang 2 item na naka-save lamang sa teleponong ito.',
    );
    expect(secondCall?.[1]).not.toMatch(/hindi pa naipapadala|hindi pa nakakarating/i);
  });

  it('previews counts and requires an explicit unsent-loss acknowledgement before permanent removal', async () => {
    jest.spyOn(Alert, 'alert');
    await render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByTestId('settings.remove-local-records'));

    expect(getLocalDataRemovalPreview).toHaveBeenCalledTimes(1);
    const firstCall = jest
      .mocked(Alert.alert)
      .mock.calls.find((call) => call[0] === 'Remove all local records?');
    expect(firstCall?.[1]).toContain('2 reports');
    expect(firstCall?.[1]).toContain('2 downloaded visits');
    expect(firstCall?.[1]).toContain('2 items on this device have not reached the office and will be lost permanently.');
    expect(firstCall?.[1]).toContain('1 boundary');

    const continueAction = firstCall?.[2]?.find(
      (action) => action.text === 'Continue without unsent work',
    );
    continueAction?.onPress?.();

    const secondCall = jest
      .mocked(Alert.alert)
      .mock.calls.find((call) => call[0] === 'Lose unsent work permanently?');
    expect(secondCall).toBeDefined();
    expect(clearLocalDataForOwner).not.toHaveBeenCalled();

    const deleteAction = secondCall?.[2]?.find(
      (action) => action.text === 'Delete unsent work',
    );
    await act(async () => {
      deleteAction?.onPress?.();
    });

    expect(clearLocalDataForOwner).toHaveBeenCalledWith(
      expect.anything(),
      'user-uuid-1',
      { expectedPreview: preview },
    );
    expect(screen.getByTestId('app-toast')).toHaveTextContent(
      'Local records removed',
    );
  });

  it('does not claim saved scans reached the office when nothing is unsent', async () => {
    jest.spyOn(Alert, 'alert');
    jest.mocked(getLocalDataRemovalPreview).mockReturnValueOnce({
      ...preview,
      draftCheckpoints: 0,
      scans: 2,
      totalUnsent: 0,
      unsentBoundaries: 0,
      unsentScans: 0,
      unsentVisits: 0,
    });

    await render(
      <ToastProvider>
        <SettingsScreen />
      </ToastProvider>,
    );
    await fireEvent.press(screen.getByTestId('settings.remove-local-records'));

    const call = jest
      .mocked(Alert.alert)
      .mock.calls.find((entry) => entry[0] === 'Remove all local records?');

    expect(call?.[1]).toContain('2 saved scans');
    expect(call?.[1]).not.toContain('not sent to the office');
    expect(call?.[1]).toContain(
      'Every listed report, visit and boundary has already reached the office.',
    );
    expect(call?.[1]).not.toContain('Everything listed has already reached the office.');
  });

  it('refuses permanent removal while an upload is in flight', async () => {
    jest.spyOn(Alert, 'alert');
    jest.mocked(getLocalDataRemovalPreview).mockReturnValueOnce({
      ...preview,
      uploadInFlight: true,
    });
    await render(<SettingsScreen />);

    await fireEvent.press(screen.getByTestId('settings.remove-local-records'));

    expect(clearLocalDataForOwner).not.toHaveBeenCalled();
    expect(
      jest
        .mocked(Alert.alert)
        .mock.calls.some((call) => call[0] === 'An upload is still running'),
    ).toBe(true);
  });

  it('shows the offline readiness check from the persisted session state', async () => {
    await render(<SettingsScreen />);

    expect(screen.getByTestId('settings.offline-readiness')).toBeOnTheScreen();
    expect(screen.getByText('Offline access')).toBeOnTheScreen();
  });

  it('shows a calm bilingual offline status card for farmers without inspector plot links', async () => {
    mockRole = 'farmer';
    await render(<SettingsScreen />);

    expect(screen.getByTestId('settings.offline-readiness')).toBeOnTheScreen();
    expect(screen.getByText('PAGGAMIT OFFLINE')).toBeOnTheScreen();
    expect(screen.getByText('Handa offline')).toBeOnTheScreen();
    expect(screen.queryByTestId('settings.saved-plot-maps')).toBeNull();
  });

  describe('case-link privacy notice', () => {
    const SERVER_EN =
      "Your inspector or the office may connect your account to a visit. When they do, you get the office's advice and review updates for that visit. You can ask the office to remove the connection.";

    it('shows the notice to a farmer holding farmer:notification, in English and Tagalog', async () => {
      mockRole = 'farmer';
      mockCapabilities = ['farmer:notification'];
      await render(<SettingsScreen />);

      expect(screen.getByTestId('settings.case-link-notice')).toBeOnTheScreen();
      expect(screen.getByText(/Maaaring ikonekta ng inyong inspektor/)).toBeOnTheScreen();

      await fireEvent.press(screen.getByTestId('settings.language.en'));
      expect(screen.getByText(SERVER_EN)).toBeOnTheScreen();
    });

    it('hides it while the server has the farmer switch off', async () => {
      mockRole = 'farmer';
      mockCapabilities = ['farmer:advisory'];
      await render(<SettingsScreen />);
      expect(screen.queryByTestId('settings.case-link-notice')).not.toBeOnTheScreen();
    });

    it('never shows it to an inspector', async () => {
      mockCapabilities = ['farmer:notification'];
      await render(<SettingsScreen />);
      expect(screen.queryByTestId('settings.case-link-notice')).not.toBeOnTheScreen();
    });
  });
});
