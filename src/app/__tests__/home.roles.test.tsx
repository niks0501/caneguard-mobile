import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import HomeScreen from '@/app/(tabs)/home';

import type { NeedsAttentionItem } from '@/features/activity/domain/needsAttention';

let mockIsOnline: boolean | null = true;
let mockUserName: string | null = 'Ari Santos';
let mockApiReachability: 'unknown' | 'available' | 'unavailable' = 'unknown';
let mockSessionVerification: 'idle' | 'pending' | 'verified' | 'unavailable' = 'idle';
let mockAttentionItems: NeedsAttentionItem[] = [];
let mockPendingCount = 1;
let mockRole: 'field_reporter' | 'farmer' = 'field_reporter';
let mockCapabilities: string[] = [];
let mockScanStates = new Map<string, string>();
let mockScanThreads = new Map<string, { originalId: string }>();
let mockInspectorWorkWaiting = false;
let mockLanguage: 'en' | 'tl' = 'en';
let mockSyncError: string | null = null;
let mockIsSyncing = false;
let mockFarmerGrace = false;
const mockLogout = jest.fn(async () => ({ localClearFailed: false, remoteRevocationFailed: false }));
const mockMarkRead = jest.fn(async () => undefined);
let mockUnreadCount = 0;
const mockOpenOfficeUpdates = jest.fn();

// The push primer has its own tests; Home only hosts it.
jest.mock('@/features/push/components/PushPrimerCard', () => ({ PushPrimerCard: () => null }));

jest.mock('@/features/notifications/providers/OfficeUpdatesProvider', () => ({
  useOfficeUpdates: () => ({
    close: jest.fn(),
    isOpen: false,
    open: mockOpenOfficeUpdates,
    unreadCount: mockUnreadCount,
  }),
}));

jest.mock('@/features/activity/hooks/useHomeAttention', () => ({
  useHomeAttention: () => ({
    items: mockAttentionItems,
    markRead: mockMarkRead,
    total: mockAttentionItems.length,
  }),
}));
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: () => ({
    farmerOfflineGrace: mockFarmerGrace,
    logout: mockLogout,
    sessionVerification: mockSessionVerification,
    user: {
      email: 'ari@example.test',
      get name() {
        return mockUserName;
      },
      get role() {
        return mockRole;
      },
      get capabilities() {
        return mockCapabilities;
      },
      uuid: 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
    },
  }),
}));
jest.mock('@/features/sync/hooks/useSync', () => ({
  useSync: () => ({
    apiReachability: mockApiReachability,
    get errorMessage() {
      return mockSyncError;
    },
    get isOnline() {
      return mockIsOnline;
    },
    get inspectorWorkWaiting() {
      return mockInspectorWorkWaiting;
    },
    isSyncing: mockIsSyncing,
    lastSuccessfulSyncAt: null,
    get pendingCount() {
      return mockPendingCount;
    },
    get pendingReportsCount() {
      return mockPendingCount;
    },
    pendingSurveysCount: 0,
    pendingCompletionsCount: 0,
    syncNow: jest.fn(async () => null),
  }),
}));

jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useLanguagePreference: () => ({ language: mockLanguage }),
  useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY[mockLanguage],
}));

jest.mock('@/features/records/hooks/useScanStates', () => ({
  useFarmerScans: () => ({ states: mockScanStates, threads: mockScanThreads }),
}));

const mockRouterPush = router.push as jest.Mock;

describe('HomeScreen by role (P1-5)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRole = 'farmer';
    mockFarmerGrace = false;
    mockCapabilities = [];
    mockLanguage = 'en';
    mockPendingCount = 3;
    mockUnreadCount = 0;
    mockScanStates = new Map();
    mockScanThreads = new Map();
    mockAttentionItems = [
      {
        bucket: 'today',
        destination: { kind: 'assignment', assignmentId: 'a1' },
        id: 'assignment-a1',
        kind: 'assignment',
        message: 'Brgy · submitted by X',
        meta: 'Due today',
        title: 'Field visit for CG-1',
      },
    ];
  });

  it('gives a farmer in offline grace a direct Sign in, in Tagalog too', async () => {
    mockFarmerGrace = true;
    mockLanguage = 'tl';
    await render(<HomeScreen />);

    expect(screen.getByTestId('home.farmer-offline-grace')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('home.farmer-grace-sign-in'));
    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Mag-sign in')).toBeOnTheScreen();
  });

  it('hides server-backed request history during personal-scan grace (CAW-132)', async () => {
    mockFarmerGrace = true;
    await render(<HomeScreen />);
    expect(screen.queryByText('Your requests')).toBeNull();
  });

  it('shows no Sign in button when the farmer is not in offline grace', async () => {
    await render(<HomeScreen />);
    expect(screen.queryByTestId('home.farmer-grace-sign-in')).toBeNull();
  });

  // Proves: farmer Home hides Measure a plot and the visits/office glance.
  it('hides Measure a plot, visits glance and attention card for a farmer', async () => {
    await render(<HomeScreen />);
    expect(screen.queryByTestId('home.field-survey')).toBeNull();
    expect(screen.queryByText('Visits today')).toBeNull();
    expect(screen.queryByText('Waiting to send')).toBeNull();
    expect(screen.queryByText(/visit/i)).toBeNull();
  });

  // Proves: farmer Home leads with Start a scan, then My Scans, then Field guide.
  it('orders Start a scan, My Scans, Field guide for a farmer', async () => {
    await render(<HomeScreen />);
    const tree = JSON.stringify(screen.toJSON());
    const at = (id: string) => tree.indexOf(`"testID":"${id}"`);
    expect(at('home.primary-action')).toBeGreaterThan(-1);
    expect(at('home.primary-action')).toBeLessThan(at('home.my-scans'));
    expect(at('home.my-scans')).toBeLessThan(at('home.disease-reference'));
    expect(screen.getByText('Start a scan')).toBeTruthy();
  });

  // Proves: the My Scans entry shows the Needs-checking count from the shared state derivation.
  it('shows the Needs checking count and opens My Scans', async () => {
    mockScanStates = new Map([
      ['a', 'needs_checking'],
      ['b', 'needs_checking'],
      ['a-follow-up', 'needs_checking'],
      ['c', 'saved'],
      ['d', 'followed_up'],
    ]);
    mockScanThreads = new Map([
      ['a', { originalId: 'a' }],
      ['b', { originalId: 'b' }],
      ['a-follow-up', { originalId: 'a' }],
    ]);
    await render(<HomeScreen />);
    expect(screen.getByTestId('home.my-scans.needs-checking')).toHaveTextContent('2 Needs checking');
    fireEvent.press(screen.getByTestId('home.my-scans'));
    expect(mockRouterPush).toHaveBeenCalledWith('/activity');
  });

  // Proves: with nothing to check the count is hidden rather than shown as zero.
  it('hides the count when nothing needs checking', async () => {
    mockScanStates = new Map([['c', 'saved']]);
    await render(<HomeScreen />);
    expect(screen.getByTestId('home.my-scans')).toBeTruthy();
    expect(screen.queryByTestId('home.my-scans.needs-checking')).toBeNull();
  });

  // Proves: inspector Home has no My Scans card and no standalone Measure a plot tile.
  it('keeps the inspector Home without My Scans or a standalone Measure tile', async () => {
    mockRole = 'field_reporter';
    await render(<HomeScreen />);
    expect(screen.queryByTestId('home.field-survey')).toBeNull();
    expect(screen.queryByText('Visits today')).toBeNull();
    expect(screen.queryByTestId('home.my-scans')).toBeNull();
  });

  describe('office updates entry for farmers', () => {
    it('is absent while the server has not granted farmer:notification', async () => {
      await render(<HomeScreen />);
      expect(screen.queryByTestId('home.farmer-updates')).toBeNull();
    });

    it('is shown with the unread count and opens the inbox', async () => {
      mockCapabilities = ['farmer:notification'];
      mockUnreadCount = 2;
      await render(<HomeScreen />);
      const entry = screen.getByTestId('home.farmer-updates');
      expect(entry.props.accessibilityLabel).toBe('Updates from the office, 2 new');
      await fireEvent.press(entry);
      expect(mockRouterPush).toHaveBeenCalledWith('/notifications');
    });

    it('is still offered with nothing unread, in Tagalog', async () => {
      mockCapabilities = ['farmer:notification'];
      mockLanguage = 'tl';
      await render(<HomeScreen />);
      expect(screen.getByTestId('home.farmer-updates').props.accessibilityLabel).toBe(
        'Mga update mula sa opisina',
      );
    });

    it('is never shown to an inspector', async () => {
      mockRole = 'field_reporter';
      mockCapabilities = ['farmer:notification'];
      await render(<HomeScreen />);
      expect(screen.queryByTestId('home.farmer-updates')).toBeNull();
    });
  });
});
