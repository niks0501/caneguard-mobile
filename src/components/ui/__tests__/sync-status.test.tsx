import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { SyncStatusPanel } from '@/components/ui/SyncStatusPanel';
import { SyncStatusRow } from '@/components/ui/SyncStatusRow';
import { ToastProvider } from '@/components/ui/Toast';
import type { ApiReachability } from '@/features/sync/providers/SyncProvider';

type MockSyncState = {
  apiReachability: ApiReachability;
  errorMessage: string | null;
  isOnline: boolean | null;
  isSyncing: boolean;
  lastSuccessfulSyncAt: string | null;
  pendingCount: number;
  pendingReportsCount?: number;
  pendingCompletionsCount?: number;
  pendingSurveysCount?: number;
  pendingAerialsCount?: number;
  pendingAnswersCount?: number;
  retryHoldUntilMs?: number | null;
  retryReport: jest.Mock;
  syncNow: jest.Mock;
};

let mockSyncState: MockSyncState = {
  apiReachability: 'unavailable' as const,
  errorMessage: null,
  isOnline: true as boolean | null,
  isSyncing: false,
  lastSuccessfulSyncAt: null,
  pendingCount: 1,
  retryReport: jest.fn(),
  syncNow: jest.fn(),
};

jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: () => ({ sessionVerification: 'idle' }),
}));
jest.mock('@/features/sync/hooks/useSync', () => ({
  useSync: () => mockSyncState,
}));

describe('sync status UI', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSyncState = {
      apiReachability: 'unavailable',
      errorMessage: null,
      isOnline: true,
      isSyncing: false,
      lastSuccessfulSyncAt: null,
      pendingCount: 1,
      retryReport: jest.fn(),
      syncNow: jest.fn(),
    };
  });

  it('names server unavailability separately from available phone network', async () => {
    await render(
      <>
        <SyncStatusRow onPress={jest.fn()} />
        <SyncStatusPanel />
      </>,
    );

    expect(
      screen.getByText('1 report waiting to send · Cannot reach the office'),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('Network available · Cannot reach the office · 1 report waiting to send'),
    ).toBeOnTheScreen();
  });

  it('does not claim that the server is available before a sync observation', async () => {
    mockSyncState = {
      ...mockSyncState,
      apiReachability: 'unknown',
      pendingCount: 0,
    };

    await render(<SyncStatusPanel />);

    expect(
      screen.getByText('Network available · Office status not checked · Nothing waiting to send'),
    ).toBeOnTheScreen();
  });

  it('itemizes saved work by kind instead of calling everything a report', async () => {
    mockSyncState = {
      ...mockSyncState,
      apiReachability: 'available',
      pendingCount: 7,
      pendingReportsCount: 1,
      pendingCompletionsCount: 2,
      pendingSurveysCount: 1,
      pendingAerialsCount: 1,
      pendingAnswersCount: 2,
    };

    await render(<SyncStatusPanel />);

    expect(
      screen.getByText(
        'Network and office available · 1 plot map, 1 report, 2 visits, 1 aerial photo, 2 answers waiting to send',
      ),
    ).toBeOnTheScreen();
  });

  it('counts down live while the office asks the phone to wait', async () => {
    jest.useFakeTimers();
    try {
      mockSyncState = {
        ...mockSyncState,
        apiReachability: 'available',
        retryHoldUntilMs: Date.now() + 42_000,
      };

      await render(<SyncStatusPanel />);
      expect(screen.getByTestId('sync.retry-countdown')).toHaveTextContent(/Retrying in 42s/);

      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });
      expect(screen.getByTestId('sync.retry-countdown')).toHaveTextContent(/Retrying in 32s/);

      await act(async () => {
        jest.advanceTimersByTime(40_000);
      });
      expect(screen.queryByTestId('sync.retry-countdown')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('displays confirmation toast on successful manual sync', async () => {
    mockSyncState = {
      ...mockSyncState,
      apiReachability: 'available',
      syncNow: jest.fn(async () => ({ authRequired: false, failed: 0, synced: 1 })),
    };

    await render(
      <ToastProvider>
        <SyncStatusPanel />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Send saved work now' }));
    expect(screen.getByTestId('app-toast')).toBeOnTheScreen();
    expect(screen.getByTestId('app-toast')).toHaveTextContent('Sent to office');
  });
});
