import { render, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { FARMER_COPY } from '@/constants/copy';
import { PickerLossNotice } from '@/features/farmer-care/components/PickerLossNotice';

const mockShowToast = jest.fn();
const mockAbandon = jest.fn();
let mockLanguage: 'en' | 'tl' = 'en';
let mockHydrated = true;
let mockStatus = 'authenticated';
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: mockShowToast }) }));
jest.mock('@/features/detection/imagePicker/pickerLaunchRecord', () => ({ abandonLaunchOnRootMount: () => mockAbandon() }));
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useLanguagePreference: () => ({ language: mockLanguage, isHydrated: mockHydrated }),
}));
jest.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => ({ status: mockStatus }) }));

const originalOS = Platform.OS;
afterEach(() => { Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS }); mockShowToast.mockClear(); mockAbandon.mockReset(); mockLanguage = 'en'; mockHydrated = true; mockStatus = 'authenticated'; });

// CAW-143: a picker lost to Android recreating the activity is reported once, in the farmer's language.
describe('PickerLossNotice', () => {
  it('says the photo was not saved, once, when a launch was lost', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockAbandon.mockResolvedValue('lost');
    const view = await render(<PickerLossNotice />);
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledTimes(1));
    expect(mockShowToast).toHaveBeenCalledWith({ message: 'The photo was not saved. Please take it again.', type: 'info' });
    await view.rerender(<PickerLossNotice />);
    expect(mockShowToast).toHaveBeenCalledTimes(1);
  });

  it('uses the Tagalog wording for a Tagalog farmer', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockLanguage = 'tl';
    mockAbandon.mockResolvedValue('lost');
    await render(<PickerLossNotice />);
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledWith({ message: 'Hindi na-save ang larawan. Pakikuha ulit.', type: 'info' }));
  });

  it('stays silent on a normal start or return', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockAbandon.mockResolvedValue('none');
    await render(<PickerLossNotice />);
    await waitFor(() => expect(mockAbandon).toHaveBeenCalledTimes(1));
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  it('waits for the session and the saved language before it speaks', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockAbandon.mockResolvedValue('lost');
    mockHydrated = false;
    mockStatus = 'restoring';
    mockLanguage = 'tl';
    const view = await render(<PickerLossNotice />);
    await waitFor(() => expect(mockAbandon).toHaveBeenCalledTimes(1));
    expect(mockShowToast).not.toHaveBeenCalled();
    mockHydrated = true;
    await view.rerender(<PickerLossNotice />);
    expect(mockShowToast).not.toHaveBeenCalled();
    mockStatus = 'authenticated';
    await view.rerender(<PickerLossNotice />);
    await waitFor(() => expect(mockShowToast).toHaveBeenCalledTimes(1));
    expect(mockShowToast).toHaveBeenCalledWith({ message: 'Hindi na-save ang larawan. Pakikuha ulit.', type: 'info' });
    await view.rerender(<PickerLossNotice />);
    expect(mockShowToast).toHaveBeenCalledTimes(1);
  });

  it('stays silent when the lost launch kept its photo for recovery', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockAbandon.mockResolvedValue('kept');
    await render(<PickerLossNotice />);
    await waitFor(() => expect(mockAbandon).toHaveBeenCalledTimes(1));
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  it('does not ask again when the app rerenders after sign-in or navigation', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    mockAbandon.mockResolvedValue('none');
    const view = await render(<PickerLossNotice />);
    await waitFor(() => expect(mockAbandon).toHaveBeenCalledTimes(1));
    await view.rerender(<PickerLossNotice />);
    await view.rerender(<PickerLossNotice />);
    expect(mockAbandon).toHaveBeenCalledTimes(1);
  });

  it('does nothing on iOS', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    await render(<PickerLossNotice />);
    expect(mockAbandon).not.toHaveBeenCalled();
  });

  it('keeps both languages in the copy', () => {
    expect(FARMER_COPY.en.care.followup.photoNotSaved).toBe('The photo was not saved. Please take it again.');
    expect(FARMER_COPY.tl.care.followup.photoNotSaved).toBe('Hindi na-save ang larawan. Pakikuha ulit.');
  });
});
