import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { FARMER_COPY } from '@/constants/copy';
import { router, useLocalSearchParams } from 'expo-router';

import AccountPasswordRoute from '@/app/account-password';
import AccountEmailRoute from '@/app/account-email';
import AccountDeviceEnrollmentRoute from '@/app/account-device-enrollment';
import AccountBiometricRoute from '@/app/account-biometric';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { AccountSecurityScreen } from '@/features/auth/components/AccountSecurityScreen';
import { ToastProvider } from '@/components/ui/Toast';

jest.mock('expo-device', () => ({
  deviceName: 'Test installation',
  modelName: 'Test model',
}));
jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    dismissTo: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
  },
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: jest.fn(),
}));
let mockLanguage: 'en' | 'tl' = 'en';
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useLanguagePreference: () => ({ language: mockLanguage }),
}));

const SESSION = {
  deviceId: 'installation-uuid',
  expiresAt: null,
  token: 'test-session-value',
  user: {
    email: 'reporter@example.test',
    name: 'Field Reporter',
    role: 'field_reporter' as const,
    uuid: 'user-uuid',
  },
};

const mockChangePassword = jest.fn();
const mockChangeEmail = jest.fn();
const mockDisableBiometric = jest.fn();
const mockDisableLocalLock = jest.fn();
const mockEnableBiometric = jest.fn();
const mockEnroll = jest.fn();

function authState(overrides: Record<string, unknown> = {}) {
  return {
    appPinConfigured: false,
    biometricCapability: {
      deviceCredentialAvailable: true,
      status: 'available',
      strongBiometricsAvailable: true,
    },
    biometricEnabled: false,
    biometricLoading: false,
    changeEmail: mockChangeEmail,
    changePassword: mockChangePassword,
    clearSessionAfterRemoteRevocation: jest.fn(async () => true),
    disableBiometric: mockDisableBiometric,
    disableLocalLock: mockDisableLocalLock,
    dismissInitialPinSetup: jest.fn(),
    enableBiometricUnlock: mockEnableBiometric,
    enrollMobileDevice: mockEnroll,
    errorMessage: null,
    farmerOfflineGrace: false,
    hasCompletedLogin: true,
    hasPersistedSession: true,
    localLockMode: 'none',
    login: jest.fn(async () => true),
    logout: jest.fn(async () => ({
      localClearFailed: false,
      remoteRevocationFailed: false,
    })),
    markSessionExpired: jest.fn(async () => undefined),
    needsInitialPinSetup: false,
    requiresAppPinUnlock: false,
    session: SESSION,
    sessionVerification: 'verified',
    setupAppPin: jest.fn(async () => true),
    status: 'authenticated',
    unlockWithAppPin: jest.fn(async () => true),
    unlockWithBiometrics: jest.fn(async () => true),
    user: SESSION.user,
    ...overrides,
  } as never;
}

describe('AccountSecurityScreen', () => {
  const mockUseAuth = jest.mocked(useAuth);
  const mockUseLocalSearchParams = jest.mocked(useLocalSearchParams);
  const mockPush = router.push as jest.Mock;
  const mockReplace = router.replace as jest.Mock;
  const mockBack = router.back as jest.Mock;
  const mockDismissTo = (router.dismissTo as unknown) as jest.Mock;

  beforeEach(() => {
    mockLanguage = 'en';
    jest.clearAllMocks();
    mockChangePassword.mockResolvedValue(false);
    mockChangeEmail.mockResolvedValue(false);
    mockDisableBiometric.mockResolvedValue(false);
    mockDisableLocalLock.mockResolvedValue(true);
    mockEnableBiometric.mockResolvedValue(false);
    mockEnroll.mockResolvedValue(false);
    mockUseLocalSearchParams.mockReturnValue({});
    mockUseAuth.mockReturnValue(authState());
  });

  it('localizes the farmer account security screen in Tagalog', async () => {
    mockLanguage = 'tl';
    mockUseAuth.mockReturnValue(authState({
      user: { ...SESSION.user, role: 'farmer' },
    }));
    await render(<AccountSecurityScreen />);

    expect(screen.getByText('Seguridad ng account')).toBeOnTheScreen();
    expect(screen.getByText('Paggamit offline')).toBeOnTheScreen();
    expect(screen.getByText('Lock ng app')).toBeOnTheScreen();
    expect(screen.getByText('Palitan ang password')).toBeOnTheScreen();
    expect(screen.getByText('Palitan ang email')).toBeOnTheScreen();
    expect(screen.getByLabelText('Buksan ang form para mag-enroll ng device')).toBeOnTheScreen();
    expect(screen.queryByText('Account & security')).toBeNull();
  });

  it('offers a direct Sign in and inerts token-needing rows in farmer offline grace', async () => {
    const logout = jest.fn(async () => ({ localClearFailed: false, remoteRevocationFailed: false }));
    mockUseAuth.mockReturnValue(authState({
      farmerOfflineGrace: true,
      logout,
      user: { ...SESSION.user, role: 'farmer' },
    }));
    await render(
      <ToastProvider>
        <AccountSecurityScreen />
      </ToastProvider>,
    );

    // The three rows that need a server token cannot be opened and say what to do.
    await fireEvent.press(screen.getByTestId('account-security.open-change-password'));
    await fireEvent.press(screen.getByTestId('account-security.open-change-email'));
    await fireEvent.press(screen.getByTestId('account-security.open-enroll-device'));
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getAllByText(FARMER_COPY.en.offlineStatus.needsSignIn)).toHaveLength(3);

    await fireEvent.press(screen.getByTestId('account-security.grace-sign-in'));
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
  });

  it('keeps those rows open and shows no Sign in once the account is signed in', async () => {
    mockUseAuth.mockReturnValue(authState({ user: { ...SESSION.user, role: 'farmer' } }));
    await render(<AccountSecurityScreen />);

    expect(screen.queryByTestId('account-security.grace-sign-in')).toBeNull();
    await fireEvent.press(screen.getByTestId('account-security.open-change-password'));
    expect(mockPush).toHaveBeenCalledWith('/account-password');
  });

  it('describes a session without a scheduled expiry', async () => {
    await render(<AccountSecurityScreen />);

    expect(
      screen.getByText(
        'Local session safety expiry unavailable; sign in again before continuing.',
      ),
    ).toBeOnTheScreen();
  });

  it('renders offline access, app lock, and account rows with no password input at first render', async () => {
    await render(<AccountSecurityScreen />);

    expect(screen.getByTestId('account-security.offline-access')).toBeOnTheScreen();
    expect(screen.getByText('App lock')).toBeOnTheScreen();
    expect(screen.getByText('Change password')).toBeOnTheScreen();
    expect(screen.getByText('Change email')).toBeOnTheScreen();
    expect(screen.getByText('Device enrollment')).toBeOnTheScreen();

    // A closed sheet cannot receive input: no form field is mounted.
    expect(screen.queryByTestId('account-security.current-password')).toBeNull();
    expect(screen.queryByTestId('account-security.new-password')).toBeNull();
    expect(screen.queryByTestId('account-security.email-password')).toBeNull();
    expect(screen.queryByTestId('account-security.enrollment-password')).toBeNull();
    expect(screen.queryByTestId('account-security.disable-biometric-password')).toBeNull();
  });

  it('names the device credential path when no strong biometric is enrolled', async () => {
    mockUseAuth.mockReturnValue(authState({
      biometricCapability: {
        deviceCredentialAvailable: true,
        status: 'available',
        strongBiometricsAvailable: false,
      },
    }));

    await render(<AccountSecurityScreen />);

    expect(screen.getByText('App lock')).toBeOnTheScreen();
    expect(screen.getByText('Enable device unlock')).toBeOnTheScreen();
    expect(screen.getByText(FARMER_COPY.en.unlock.deviceCredential.enable)).toBeOnTheScreen();
    expect(screen.getByTestId('account-security.setup-app-pin')).toBeOnTheScreen();
  });

  it('opens each form through its native sheet route', async () => {
    await render(<AccountSecurityScreen />);

    await fireEvent.press(screen.getByTestId('account-security.open-change-password'));
    expect(mockPush).toHaveBeenCalledWith('/account-password');
    await fireEvent.press(screen.getByTestId('account-security.open-change-email'));
    expect(mockPush).toHaveBeenCalledWith('/account-email');
    await fireEvent.press(screen.getByTestId('account-security.open-enroll-device'));
    expect(mockPush).toHaveBeenCalledWith('/account-device-enrollment');
  });

  it('turns off local app lock in place without logging out', async () => {
    mockUseAuth.mockReturnValue(authState({ biometricEnabled: true, localLockMode: 'device' }));
    await render(
      <ToastProvider>
        <AccountSecurityScreen />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByTestId('account-security.disable-app-lock'));
    await waitFor(() => expect(mockDisableLocalLock).toHaveBeenCalledTimes(1));
    expect(mockReplace).not.toHaveBeenCalledWith('/login');
    expect(screen.getByTestId('app-toast')).toHaveTextContent('App lock turned off');
  });

  it('shows the enrollment result banner returned from the sheet', async () => {
    mockUseLocalSearchParams.mockReturnValue({ notice: 'enrolled' });
    await render(<AccountSecurityScreen />);

    expect(screen.getByTestId('account-security.success')).toBeOnTheScreen();
    expect(screen.getByTestId('account-security.success')).toHaveTextContent(/fresh server session/);
  });

  it('localizes known farmer auth errors on Account security', async () => {
    mockLanguage = 'tl';
    mockUseAuth.mockReturnValue(authState({
      errorMessage: 'The email or password is incorrect.',
      user: { ...SESSION.user, role: 'farmer' },
    }));
    await render(<AccountSecurityScreen />);

    expect(screen.getByTestId('account-security.error')).toHaveTextContent('Hindi tama ang email o password.');
    expect(screen.queryByText('The email or password is incorrect.')).toBeNull();
  });

  it('localizes Quick PIN and app lock errors in Tagalog for farmers', async () => {
    mockLanguage = 'tl';
    mockUseAuth.mockReturnValue(authState({
      errorMessage: 'CaneGuard could not update app lock right now. Try again.',
      user: { ...SESSION.user, role: 'farmer' },
    }));
    await render(<AccountSecurityScreen />);

    expect(screen.getByTestId('account-security.error')).toHaveTextContent(
      'Hindi ma-update ng CaneGuard ang lock ng app ngayon. Subukan muli.',
    );
  });

  it('localizes known auth errors returned by the farmer change-password form', async () => {
    mockLanguage = 'tl';
    mockUseAuth.mockReturnValue(authState({
      errorMessage: 'The email or password is incorrect.',
      user: { ...SESSION.user, role: 'farmer' },
    }));
    await render(<AccountPasswordRoute />);
    await fireEvent.changeText(screen.getByTestId('account-security.current-password'), 'current-password');
    await fireEvent.changeText(screen.getByTestId('account-security.new-password'), 'a-new-password-long');
    await fireEvent.press(screen.getByTestId('account-security.change-password'));
    await fireEvent.press(screen.getByRole('button', { name: 'Kumpirmahin ang pagpapalit' }));

    expect(screen.getByTestId('account-security.error')).toHaveTextContent('Hindi tama ang email o password.');
    expect(screen.queryByText('The email or password is incorrect.')).toBeNull();
  });

  it('localizes the farmer change-password sheet and dismissal guard', async () => {
    mockLanguage = 'tl';
    mockUseAuth.mockReturnValue(authState({ user: { ...SESSION.user, role: 'farmer' } }));
    await render(<AccountPasswordRoute />);

    expect(screen.getByRole('header', { name: 'Palitan ang password' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Kasalukuyang password')).toBeOnTheScreen();
    expect(screen.getByLabelText('Bagong password')).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId('account-security.new-password'), 'long-enough-password');
    await fireEvent.press(screen.getByLabelText('Isara'));

    expect(screen.getByText('Itapon ang mga pagbabago?')).toBeOnTheScreen();
    expect(screen.getByText('Ipagpatuloy ang pag-edit')).toBeOnTheScreen();
  });

  it('cancels a clean password sheet without side effects', async () => {
    await render(<AccountPasswordRoute />);

    expect(screen.getByRole('header', { name: 'Change password' })).toBeOnTheScreen();
    expect(screen.getByTestId('account-security.current-password')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockChangePassword).not.toHaveBeenCalled();
    expect(screen.queryByRole('header', { name: 'Change password' })).toBeNull();
    expect(screen.queryByTestId('account-security.current-password')).toBeNull();
  });

  it('asks once before discarding a dirty password sheet', async () => {
    await render(<AccountPasswordRoute />);

    await fireEvent.changeText(
      screen.getByTestId('account-security.current-password'),
      'current-password',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    expect(mockBack).not.toHaveBeenCalled();
    expect(screen.getByText('Discard changes?')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('account-security.current-password')).toBeNull();
  });

  it('routes password changes through the sheet confirmation gate', async () => {
    mockChangePassword.mockResolvedValueOnce(true);

    await render(
      <ToastProvider>
        <AccountPasswordRoute />
      </ToastProvider>,
    );
    await fireEvent.changeText(
      screen.getByTestId('account-security.current-password'),
      'current-password',
    );
    await fireEvent.changeText(
      screen.getByTestId('account-security.new-password'),
      'a-new-password-long',
    );
    await fireEvent.press(screen.getByTestId('account-security.change-password'));

    // C7: the gate opens first; nothing is sent yet.
    expect(mockChangePassword).not.toHaveBeenCalled();
    expect(screen.getByTestId('account-security.confirm-dialog-password')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Confirm change' }));

    await waitFor(() =>
      expect(mockChangePassword).toHaveBeenCalledWith({
        currentPassword: 'current-password',
        password: 'a-new-password-long',
      }),
    );
    expect(screen.getByTestId('app-toast')).toBeOnTheScreen();
    expect(screen.getByTestId('app-toast')).toHaveTextContent('Password updated');
    expect(mockReplace).toHaveBeenCalledWith('/login');
  });

  it('keeps the sheet open with values intact when the password change fails', async () => {
    mockChangePassword.mockResolvedValueOnce(false);
    mockUseAuth.mockReturnValue(authState({ errorMessage: 'Current password incorrect' }));

    await render(
      <ToastProvider>
        <AccountPasswordRoute />
      </ToastProvider>,
    );
    await fireEvent.changeText(
      screen.getByTestId('account-security.current-password'),
      'wrong-password',
    );
    await fireEvent.changeText(
      screen.getByTestId('account-security.new-password'),
      'a-new-password-long',
    );
    await fireEvent.press(screen.getByTestId('account-security.change-password'));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm change' }));

    await waitFor(() => expect(mockChangePassword).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('account-security.current-password')).toBeOnTheScreen();
    expect(screen.getByTestId('account-security.current-password')).toHaveProp('value', 'wrong-password');
    expect(screen.getByTestId('account-security.new-password')).toHaveProp('value', 'a-new-password-long');
    expect(screen.getByTestId('account-security.error')).toHaveTextContent('Current password incorrect');
  });

  it('disables the sheet and sends one request while the password change is pending', async () => {
    let resolveChange!: (value: boolean) => void;
    mockChangePassword.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveChange = resolve;
      }),
    );

    await render(
      <ToastProvider>
        <AccountPasswordRoute />
      </ToastProvider>,
    );
    await fireEvent.changeText(
      screen.getByTestId('account-security.current-password'),
      'current-password',
    );
    await fireEvent.changeText(
      screen.getByTestId('account-security.new-password'),
      'a-new-password-long',
    );
    await fireEvent.press(screen.getByTestId('account-security.change-password'));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm change' }));

    await waitFor(() => expect(mockChangePassword).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('account-security.change-password')).toBeDisabled();

    resolveChange(true);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login'));
    expect(mockChangePassword).toHaveBeenCalledTimes(1);
  });

  it('routes email changes through the sheet confirmation gate', async () => {
    mockChangeEmail.mockResolvedValueOnce(true);

    await render(
      <ToastProvider>
        <AccountEmailRoute />
      </ToastProvider>,
    );
    await fireEvent.changeText(
      screen.getByTestId('account-security.new-email'),
      'new@example.test',
    );
    await fireEvent.changeText(
      screen.getByTestId('account-security.email-password'),
      'current-password',
    );
    await fireEvent.press(screen.getByTestId('account-security.change-email'));

    // C8: nothing is sent before the explicit confirmation.
    expect(mockChangeEmail).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm change' }));

    await waitFor(() =>
      expect(mockChangeEmail).toHaveBeenCalledWith({
        currentPassword: 'current-password',
        email: 'new@example.test',
      }),
    );
    expect(screen.getByTestId('app-toast')).toBeOnTheScreen();
    expect(screen.getByTestId('app-toast')).toHaveTextContent('Email updated');
    expect(mockReplace).toHaveBeenCalledWith('/login');
  });

  it('routes enrollment through the sheet confirmation gate and returns to the screen', async () => {
    mockEnroll.mockResolvedValueOnce(true);

    await render(
      <ToastProvider>
        <AccountDeviceEnrollmentRoute />
      </ToastProvider>,
    );
    await fireEvent.changeText(
      screen.getByTestId('account-security.enrollment-password'),
      'current-password',
    );
    await fireEvent.press(screen.getByTestId('account-security.enroll-device'));

    // C9: nothing is sent before the explicit confirmation.
    expect(mockEnroll).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Enroll' }));

    await waitFor(() =>
      expect(mockEnroll).toHaveBeenCalledWith('current-password', 'Test installation'),
    );
    expect(screen.getByTestId('app-toast')).toBeOnTheScreen();
    expect(screen.getByTestId('app-toast')).toHaveTextContent('Device enrolled');
    expect(mockDismissTo).toHaveBeenCalledWith({
      params: { notice: 'enrolled' },
      pathname: '/account-security',
    });
  });

  it('routes biometric disable through its password step-up and signs out', async () => {
    mockDisableBiometric.mockResolvedValueOnce(true);
    mockUseAuth.mockReturnValue(authState({ biometricEnabled: true }));

    await render(<AccountBiometricRoute />);
    await fireEvent.changeText(
      screen.getByTestId('account-security.disable-biometric-password'),
      'current-password',
    );
    await fireEvent.press(screen.getByTestId('account-security.disable-biometric'));

    await waitFor(() =>
      expect(mockDisableBiometric).toHaveBeenCalledWith('current-password'),
    );
    expect(mockReplace).toHaveBeenCalledWith('/login');
  });

  it('offers 4-digit Quick PIN setup on phones with no biometrics or screen lock', async () => {
    mockUseAuth.mockReturnValue(
      authState({
        biometricCapability: {
          deviceCredentialAvailable: false,
          status: 'unsupported',
          strongBiometricsAvailable: false,
        },
      }),
    );

    await render(<AccountSecurityScreen />);

    expect(screen.queryByTestId('account-security.enable-biometric')).toBeNull();
    const pinBtn = screen.getByTestId('account-security.setup-app-pin');
    expect(pinBtn).toBeEnabled();
    await fireEvent.press(pinBtn);
    expect(mockPush).toHaveBeenCalledWith('/account-app-pin');
  });
});

