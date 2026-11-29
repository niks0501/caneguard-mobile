import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { NotificationFreshnessLine } from '@/features/notifications/components/NotificationFreshnessLine';

jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY.en,
  useOptionalLanguage: () => 'en',
}));

let mockOnline = true;
jest.mock('@/features/notifications/hooks/useIsOnline', () => ({ useIsOnline: () => mockOnline }));

const START = Date.parse('2026-11-29T06:00:00.000Z');

describe('NotificationFreshnessLine', () => {
  beforeEach(() => {
    mockOnline = true;
    jest.useFakeTimers({ now: START });
  });
  afterEach(() => jest.useRealTimers());

  it('ages while the screen is open', async () => {
    await render(
      <NotificationFreshnessLine
        failed={false}
        lastSuccessfulAt={new Date(START).toISOString()}
        onRetry={jest.fn()}
        refreshing={false}
      />,
    );
    expect(screen.getByTestId('notifications.freshness.text')).toHaveTextContent('Updated just now');
    expect(screen.queryByTestId('notifications.freshness.retry')).not.toBeOnTheScreen();
    await act(async () => {
      jest.advanceTimersByTime(5 * 60_000);
    });
    expect(screen.getByTestId('notifications.freshness.text')).toHaveTextContent('Updated 5m ago');
  });

  it('says offline and retries', async () => {
    mockOnline = false;
    const onRetry = jest.fn();
    await render(
      <NotificationFreshnessLine
        failed={false}
        lastSuccessfulAt={new Date(START).toISOString()}
        onRetry={onRetry}
        refreshing={false}
      />,
    );
    expect(screen.getByTestId('notifications.freshness.text')).toHaveTextContent(/^Offline · showing saved updates from /);
    await fireEvent.press(screen.getByTestId('notifications.freshness.retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('says the refresh failed, and shows progress while retrying', async () => {
    const { rerender } = await render(
      <NotificationFreshnessLine failed lastSuccessfulAt={null} onRetry={jest.fn()} refreshing={false} />,
    );
    expect(screen.getByTestId('notifications.freshness.text')).toHaveTextContent(/^Couldn't refresh/);
    await rerender(<NotificationFreshnessLine failed lastSuccessfulAt={null} onRetry={jest.fn()} refreshing />);
    expect(screen.getByTestId('notifications.freshness.text')).toHaveTextContent('Updating…');
    expect(screen.getByTestId('notifications.freshness.retry')).toBeDisabled();
  });
});
