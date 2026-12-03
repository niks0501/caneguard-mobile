import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import ActivityScreen from '@/app/(tabs)/activity';
import { AuthContext } from '@/features/auth/providers/AuthProvider';
import type { ScanRecordListItem } from '@/features/records/domain/recordTypes';
import type { FarmerScanState } from '@/features/records/domain/scanState';

// Proposal tests. Intent: farmer ActivityScreen becomes My Scans with state
// chips and no Reports/Assignments filters; RecordCard shows the state instead
// of "On this device / not sent"; inspector rendering is unchanged.

const mockStates = new Map<string, FarmerScanState>();
const mockThreads = new Map<string, { originalId: string }>();
const mockRecords: { data: ScanRecordListItem[] } = { data: [] };
let mockThreadStatus: 'loading' | 'ready' | 'error' = 'ready';
let mockLanguage: 'en' | 'tl' = 'en';

const mockDatabase = {};
const mockDeleteUnsentScans = jest.fn();
jest.mock('@/database/DatabaseProvider', () => ({
  ...jest.requireActual('@/database/DatabaseProvider'),
  useCaneGuardDatabase: () => mockDatabase,
}));
jest.mock('@/features/records/data/unsentScanDeletion', () => ({
  deleteUnsentScans: (...args: unknown[]) => mockDeleteUnsentScans(...args),
}));
jest.mock('@/features/records/hooks/useRecords', () => ({
  usePaginatedScanRecords: (query: { recordIds?: string[] } = {}) => ({
    // The real hook filters in SQLite; the mock applies the same recordIds rule.
    data: query.recordIds
      ? mockRecords.data.filter((record) => query.recordIds?.includes(record.id))
      : mockRecords.data,
    errorMessage: null,
    hasMore: false,
    loading: false,
    loadingMore: false,
    loadMore: jest.fn(),
    refresh: jest.fn(),
  }),
}));
jest.mock('@/features/records/hooks/useScanStates', () => ({
  useFarmerScans: () => ({ states: mockStates, threads: mockThreads, status: mockThreadStatus, refresh: jest.fn(async () => undefined) }),
}));
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY[mockLanguage],
  useLanguagePreference: () => ({ language: mockLanguage }),
}));

const base: ScanRecordListItem = {
  authorityReview: null,
  barangay: 'Wawa',
  confidence: 0.9,
  createdAt: '2026-11-01T05:30:00.000Z',
  hasFieldReport: false,
  id: 'scan-a',
  managedImageUri: 'file:///documents/caneguard/scan-images/a.jpg',
  predictedLabel: 'rust',
  syncStatus: 'local_only',
};

function renderAsFarmer() {
  return render(
    <AuthContext.Provider value={{ user: { role: 'farmer', uuid: 'u1' } } as never}>
      <ActivityScreen />
    </AuthContext.Provider>,
  );
}

describe('My Scans (farmer Activity)', () => {
  beforeEach(() => {
    mockLanguage = 'en';
    mockThreadStatus = 'ready';
    mockStates.clear();
    mockThreads.clear();
    mockStates.set('scan-a', 'needs_checking');
    mockStates.set('scan-b', 'followed_up');
    mockStates.set('scan-c', 'saved');
    mockRecords.data = [
      base,
      { ...base, id: 'scan-b', createdAt: '2026-10-31T05:30:00.000Z' },
      { ...base, id: 'scan-c', createdAt: '2026-10-30T05:30:00.000Z', predictedLabel: 'healthy' },
    ];
  });

  // Proves: "My Scans screen ... no Reports or Assignments filters and state chips instead".
  it('shows My Scans with state chips and no Reports or Assignments filters', async () => {
    await renderAsFarmer();
    expect(screen.getByText('My Scans')).toBeOnTheScreen();
    for (const label of ['All', 'Needs checking', 'Followed up', 'Saved']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText('Reports')).toBeNull();
    expect(screen.queryByText('Assignments')).toBeNull();
  });

  // Proves: "RecordCard.tsx shows the state in place of 'On this device / not sent' for farmers".
  it('shows each scan state on its card instead of the device and sync status', async () => {
    await renderAsFarmer();
    expect(screen.getByTestId('record-card.state.scan-a')).toHaveTextContent('Needs checking');
    expect(screen.getByTestId('record-card.state.scan-b')).toHaveTextContent('Followed up');
    expect(screen.getByTestId('record-card.state.scan-c')).toHaveTextContent('Saved');
    expect(screen.queryByText(/not sent|On this device|Waiting to send/i)).toBeNull();
  });

  // Proves: state chips filter the list by computed state.
  it('does not reveal inspector send status while computed state is unavailable', async () => {
    mockStates.clear();
    await renderAsFarmer();
    expect(screen.queryByText(/not sent|On this device|Waiting to send/i)).toBeNull();
    expect(screen.queryByTestId('record-card.state.scan-a')).toBeNull();
  });

  it('does not split plant checks when thread relationships fail to load', async () => {
    mockThreadStatus = 'error';
    mockThreads.clear();
    await renderAsFarmer();
    expect(screen.getByText('We could not read your scans on this phone.')).toBeOnTheScreen();
    expect(screen.queryByTestId('my-scans.item.scan-a')).toBeNull();
    expect(screen.queryByTestId('my-scans.item.scan-b')).toBeNull();
  });

  it('filters the list by state chip', async () => {
    await renderAsFarmer();
    await fireEvent.press(screen.getByTestId('my-scans.filter.followed_up'));
    expect(screen.getByTestId('my-scans.item.scan-b')).toBeOnTheScreen();
    expect(screen.queryByTestId('my-scans.item.scan-a')).toBeNull();
  });

  // Proves: "group checks by plant" - a first check and its follow-ups are one card.
  it('shows one card per plant without exposing a check count', async () => {
    mockThreads.set('scan-a', { originalId: 'scan-b' });
    mockThreads.set('scan-b', { originalId: 'scan-b' });
    await renderAsFarmer();
    expect(screen.getByTestId('my-scans.item.scan-a')).toBeOnTheScreen();
    expect(screen.queryByTestId('my-scans.item.scan-b')).toBeNull();
    expect(screen.queryByTestId('record-card.checks.scan-a')).toBeNull();
    expect(screen.getByTestId('my-scans.count')).toHaveTextContent('2 scans');
  });

  it('opens the record on press', async () => {
    await renderAsFarmer();
    await fireEvent.press(screen.getByTestId('my-scans.item.scan-a'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/record-details',
      params: { id: 'scan-a' },
    });
  });
});

describe('My Scans language preference', () => {
  it('shows the approved Tagalog state label when Tagalog is selected', async () => {
    mockLanguage = 'tl';
    await renderAsFarmer();
    expect(screen.getByTestId('my-scans.filter.needs_checking')).toHaveTextContent(
      'Kailangang suriin',
    );
    expect(screen.queryByText('Needs checking')).toBeNull();
  });

  describe('deleting unsent scans', () => {
    const MINE: ScanRecordListItem = { ...base, deletable: true, id: 'scan-mine' };
    const WITH_OFFICE: ScanRecordListItem = { ...base, deletable: false, id: 'scan-sent', createdAt: '2026-11-02T05:30:00.000Z' };

    beforeEach(() => {
      mockDeleteUnsentScans.mockReset();
      mockRecords.data = [MINE, WITH_OFFICE];
      mockThreads.set('scan-mine', { originalId: 'scan-mine' });
      mockThreads.set('scan-sent', { originalId: 'scan-sent' });
    });

    it('lets a farmer tick only scans not yet with the office and confirm in their language', async () => {
      mockLanguage = 'tl';
      mockDeleteUnsentScans.mockReturnValue({ deletedIds: ['scan-mine'], refusedIds: [] });
      await renderAsFarmer();
      await fireEvent.press(screen.getByTestId('my-scans.select'));

      await fireEvent.press(screen.getByTestId('my-scans.item.scan-sent'));
      expect(screen.getByText('0 ang napili')).toBeOnTheScreen();

      await fireEvent.press(screen.getByTestId('my-scans.item.scan-mine'));
      await fireEvent.press(screen.getByTestId('records.delete-selected'));
      expect(screen.getByTestId('my-scans.confirm-delete')).toHaveTextContent(/Burahin ang 1 scan\?/);

      await fireEvent.press(screen.getByTestId('my-scans.confirm-delete.confirm'));

      expect(mockDeleteUnsentScans).toHaveBeenCalledWith(mockDatabase, 'u1', ['scan-mine']);
    });

    it('deletes nothing when cancelled', async () => {
      await renderAsFarmer();
      await fireEvent.press(screen.getByTestId('my-scans.select'));
      await fireEvent.press(screen.getByTestId('records.select-all'));
      await fireEvent.press(screen.getByTestId('records.delete-selected'));
      await fireEvent.press(screen.getByTestId('my-scans.confirm-delete.cancel'));

      expect(mockDeleteUnsentScans).not.toHaveBeenCalled();
    });
  });
});
