import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import {
  LANGUAGE_PENDING_SYNC_KEY,
  LANGUAGE_STORAGE_KEY,
  LanguagePreferenceProvider,
  useFarmerCopy,
  useLanguagePreference,
} from '@/providers/LanguagePreferenceProvider';

let mockRole: 'farmer' | 'field_reporter' = 'farmer';
let mockToken: string | undefined;
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: () => ({ user: { role: mockRole, uuid: 'farmer-1' }, session: mockToken ? { token: mockToken } : null }),
}));
const mockUpdateProfile = jest.fn();
jest.mock('@/features/farmer-care/api/farmerCareApi', () => ({
  updateFarmerProfile: (...args: unknown[]) => mockUpdateProfile(...args),
}));

const api = {} as ReturnType<typeof useLanguagePreference>;
function Probe() {
  Object.assign(api, useLanguagePreference());
  const copy = useFarmerCopy();
  return <Text testID="greeting">{copy.greeting.morning}</Text>;
}

async function mount() {
  return render(
    <LanguagePreferenceProvider>
      <Probe />
    </LanguagePreferenceProvider>,
  );
}

beforeEach(async () => {
  mockRole = 'farmer';
  mockToken = undefined;
  mockUpdateProfile.mockReset().mockResolvedValue(undefined);
  await AsyncStorage.clear();
});

describe('LanguagePreferenceProvider', () => {
  it('syncs a changed Wika to the office when signed in', async () => {
    mockToken = 'tok';
    await mount();
    await waitFor(() => expect(api.isHydrated).toBe(true));
    await act(async () => api.setLanguage('en'));
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalledWith({ preferredLanguage: 'en' }, 'tok'));
    await waitFor(async () => expect(await AsyncStorage.getItem(LANGUAGE_PENDING_SYNC_KEY)).toBeNull());
  });

  it('keeps the change pending offline and never blocks the local choice', async () => {
    mockToken = 'tok';
    mockUpdateProfile.mockRejectedValue(new Error('offline'));
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await mount();
    await waitFor(() => expect(api.isHydrated).toBe(true));
    await act(async () => api.setLanguage('en'));
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalled());
    expect(api.language).toBe('en');
    expect(JSON.parse((await AsyncStorage.getItem(LANGUAGE_PENDING_SYNC_KEY)) as string)).toEqual({ owner: 'farmer-1', language: 'en' });
  });

  it('pushes a pending change once a token becomes available', async () => {
    await AsyncStorage.setItem(LANGUAGE_PENDING_SYNC_KEY, JSON.stringify({ owner: 'farmer-1', language: 'en' }));
    mockToken = 'late';
    await mount();
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalledWith({ preferredLanguage: 'en' }, 'late'));
  });

  it('does not call the office for an inspector', async () => {
    mockRole = 'field_reporter';
    mockToken = 'tok';
    await mount();
    await waitFor(() => expect(api.isHydrated).toBe(true));
    await act(async () => api.setLanguage('en'));
    expect(mockUpdateProfile).not.toHaveBeenCalled();
  });

  it('defaults to Tagalog for farmers and English for inspectors', async () => {
    const view = await mount();
    await waitFor(() => expect(api.isHydrated).toBe(true));
    expect(api.language).toBe('tl');
    expect(screen.getByTestId('greeting').props.children).toBe('Magandang umaga');
    await view.unmount();

    mockRole = 'field_reporter';
    await mount();
    await waitFor(() => expect(api.isHydrated).toBe(true));
    expect(api.language).toBe('en');
    expect(screen.getByTestId('greeting').props.children).toBe('Good morning');
  });

  it('persists the choice across a restart', async () => {
    const first = await mount();
    await waitFor(() => expect(api.isHydrated).toBe(true));
    await act(async () => api.setLanguage('en'));
    await waitFor(async () => expect(await AsyncStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en'));
    await first.unmount();

    await mount();
    await waitFor(() => expect(api.isHydrated).toBe(true));
    expect(api.language).toBe('en');
  });

  it('keeps an inspector on English even when Tagalog was saved', async () => {
    await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, 'tl');
    mockRole = 'field_reporter';

    const view = await mount();
    await waitFor(() => expect(api.isHydrated).toBe(true));

    expect(api.language).toBe('en');
    expect(screen.getByTestId('greeting').props.children).toBe('Good morning');
    await view.unmount();
  });

  it('keeps a choice made while the saved preference is still loading', async () => {
    let resolveStoredLanguage: (value: string | null) => void = () => undefined;
    const getItemSpy = jest.spyOn(AsyncStorage, 'getItem').mockReturnValueOnce(
      new Promise<string | null>((resolve) => {
        resolveStoredLanguage = resolve;
      }),
    );

    const view = await mount();
    await act(async () => api.setLanguage('en'));
    await act(async () => {
      resolveStoredLanguage('tl');
    });
    await waitFor(() => expect(api.isHydrated).toBe(true));

    expect(api.language).toBe('en');
    await waitFor(async () => expect(await AsyncStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en'));
    await view.unmount();
    getItemSpy.mockRestore();
  });
});
