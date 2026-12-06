import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { Linking } from 'react-native';

import { LocationAccuracy } from '@/features/reports/components/LocationAccuracy';

jest.mock('@/features/reports/hooks/useWarmLocation', () => ({
  useWarmLocation: () => ({ latitude: 14.0667, longitude: 120.6319, accuracy: 8, timestamp: Date.now() }),
}));

jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: jest.fn(),
  PermissionStatus: { GRANTED: 'granted' },
}));

it('shows the approved live accuracy and links approximate permission to Settings', async () => {
  jest.mocked(Location.getForegroundPermissionsAsync).mockResolvedValue({
    status: Location.PermissionStatus.GRANTED, granted: true, canAskAgain: true, expires: 'never',
    android: { accuracy: 'coarse' },
  });
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  await render(<LocationAccuracy />);
  expect(screen.getByText('GPS ±8 m')).toBeTruthy();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Allow precise location in Settings for a more accurate GPS reading.' })).toBeTruthy());
  fireEvent.press(screen.getByRole('button', { name: 'Allow precise location in Settings for a more accurate GPS reading.' }));
  expect(openSettings).toHaveBeenCalledTimes(1);
  openSettings.mockRestore();
});
