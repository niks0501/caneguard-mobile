import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type React from 'react';

import { AuthContext } from '@/features/auth/providers/AuthProvider';

import ActivityScreen from '@/app/(tabs)/activity';
import type { ScanRecordListItem } from '@/features/records/domain/recordTypes';
import { useFieldValidationAssignments } from '@/features/assignments/hooks/useFieldValidationAssignments';
import { useMobileNotifications } from '@/features/notifications/hooks/useMobileNotifications';
import { usePaginatedScanRecords } from '@/features/records/hooks/useRecords';

const mockRefresh = jest.fn(async () => true);
const mockLoadMore = jest.fn(async () => true);
let mockRecordsState: ReturnType<typeof usePaginatedScanRecords> = {
  data: [],
  errorMessage: null,
  hasMore: false,
  loading: false,
  loadingMore: false,
  loadMore: mockLoadMore,
  refresh: mockRefresh,
};

const AuthWrap = ({ children }: { children: React.ReactNode }) => (
  <AuthContext.Provider
    value={{ user: { uuid: 'owner-1', role: 'field_reporter', capabilities: ['report:submit'] } } as never}>
    {children}
  </AuthContext.Provider>
);
const renderAsInspector = (ui: React.ReactElement) => render(<AuthWrap>{ui}</AuthWrap>);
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
  usePaginatedScanRecords: jest.fn(() => mockRecordsState),
}));
const mockRefreshAssignments = jest.fn(async () => true);
let mockAssignmentsState: ReturnType<typeof useFieldValidationAssignments> = {
  assignments: [],
  canRead: true,
  capabilityUnavailable: false,
  errorMessage: null,
  failed: false,
  lastSuccessfulAt: null,
  ready: true,
  refreshing: false,
  skippedCount: 0,
  refresh: mockRefreshAssignments,
  refreshOutcome: async () => ((await mockRefreshAssignments()) ? 'ok' : 'failed'),
  sessionKey: 'session-1',
};
jest.mock('@/features/assignments/hooks/useFieldValidationAssignments', () => ({
  useFieldValidationAssignments: jest.fn(() => mockAssignmentsState),
}));
const mockRefreshNotifications = jest.fn(async () => true);
const mockMarkRead = jest.fn(async () => undefined);
const mockMarkAllRead = jest.fn(async () => undefined);
let mockNotificationsState: ReturnType<typeof useMobileNotifications> = {
  archive: jest.fn(async () => undefined),
  capable: false,
  setRead: jest.fn(async () => undefined),
  syncBefore: null,
  unarchive: jest.fn(async () => undefined),
  capabilityUnavailable: false,
  errorMessage: null,
  lastSuccessfulAt: null,
  markAllRead: mockMarkAllRead,
  markRead: mockMarkRead,
  notifications: [],
  partial: false,
  readActionError: null,
  refreshing: false,
  refresh: mockRefreshNotifications,
  sessionKey: 'session-1',
  unreadCount: 0,
};
jest.mock('@/features/notifications/hooks/useMobileNotifications', () => ({
  useMobileNotifications: jest.fn(() => mockNotificationsState),
}));
const mockOpenOfficeUpdates = jest.fn();
jest.mock('@/features/notifications/providers/OfficeUpdatesProvider', () => ({
  useOfficeUpdates: () => ({
    close: jest.fn(),
    isOpen: false,
    open: mockOpenOfficeUpdates,
    unreadCount: 0,
  }),
}));
jest.mock('@/features/reports/hooks/useAuthorityReviewStatus', () => ({
  useAuthorityReviewStatus: () => ({
    capabilityUnavailable: false,
    errorMessage: null,
    lastSuccessfulAt: null,
    refreshing: false,
    refresh: mockRefresh,
  }),
}));
jest.mock('@/features/sync/hooks/useSync', () => ({
  useSync: () => ({
    apiReachability: 'available',
    errorMessage: null,
    isOnline: true,
    isSyncing: false,
    lastSuccessfulSyncAt: null,
    pendingCount: 0,
    syncNow: jest.fn(async () => ({ failed: 0, authRequired: false } as never)),
  }),
}));

const mockUsePaginatedScanRecords = jest.mocked(usePaginatedScanRecords);
const mockRouterPush = router.push as jest.Mock;
const SCAN: ScanRecordListItem = {
  authorityReview: null,
  barangay: 'Wawa',
  confidence: 0.76,
  createdAt: '2026-07-25T05:30:00.000Z',
  hasFieldReport: false,
  id: '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2',
  managedImageUri: 'file:///documents/caneguard/scan-images/scan.jpg',
  predictedLabel: 'mosaic',
  syncStatus: 'local_only',
};
const ASSIGNMENT = {
  id: '3fbd7f77-7d6b-4eb0-a1c7-b673f5a2f39f',
  ownerIdentity: 'owner-1',
  reportUuid: '7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f',
  reportClientUuid: 'cf9023da-e23c-43cb-a3ae-08ec6e0f302e',
  referenceCode: 'CG-2026-0001',
  submitter: { uuid: 'submitter-1', name: 'Ana Reporter' },
  assignee: { uuid: 'owner-1', name: 'Mara Reporter' },
  submitterIsAssignee: false,
  targetVisitDate: '2026-08-20',
  fieldValidationState: 'assigned' as const,
  assignedAt: '2026-08-13T12:00:00.000Z',
  updatedAt: '2026-08-13T12:00:00.000Z',
  cachedAt: '2026-08-13T12:05:00.000Z',
  case: {
    barangay: 'Mabini',
    province: 'Negros Occidental',
    municipality: 'Bago',
    farmerOrFarmOwnerName: 'Juan Dela Cruz',
    affectedAreaHectares: 12.5,
    affectedPortionPercent: 42.75,
    capturedAt: '2026-07-20T09:55:00.000Z',
    observedAt: '2026-07-20T09:58:00.000Z',
    submittedAt: '2026-07-20T10:00:00.000Z',
    predictedLabel: 'rust',
    confidence: 0.93,
  },
};
const REPORT: ScanRecordListItem = {
  ...SCAN,
  createdAt: '2026-07-26T05:30:00.000Z',
  hasFieldReport: true,
  id: '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
  predictedLabel: 'rust',
  syncStatus: 'synced',
};

const NOTIFICATION = {
  id: '4e04321c-a879-423f-875d-4cdce5e028a6',
  ownerIdentity: 'session-1',
  eventType: 'office_review_completed',
  title: 'Office review completed',
  message: 'CG-2026-0001 was reviewed by the office.',
  caseUuid: '7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f',
  referenceCode: 'CG-2026-0001',
  assignmentUuid: null,
  content: null,
  advisory: null,
  isRead: false,
  readAt: null,
  createdAt: '2026-08-13T12:00:00.000Z',
  cachedAt: '2026-08-13T12:05:00.000Z',
};

function largeHistory(count: number): ScanRecordListItem[] {
  return Array.from({ length: count }, (_, index) => ({
    ...SCAN,
    createdAt: new Date(Date.UTC(2026, 6, 1, 0, index)).toISOString(),
    id: `record-${index}`,
  }));
}

function mountedHistoryRows() {
  return screen.queryAllByTestId(/^activity\.(item\.record-|latest-record)/);
}

describe('ActivityScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAssignmentsState = {
      ...mockAssignmentsState,
      assignments: [ASSIGNMENT],
      skippedCount: 0,
    };
    mockNotificationsState = {
      ...mockNotificationsState,
      notifications: [],
      unreadCount: 0,
    };
    mockRecordsState = {
      data: [SCAN, REPORT],
      errorMessage: null,
      hasMore: false,
      loading: false,
      loadingMore: false,
      loadMore: mockLoadMore,
      refresh: mockRefresh,
    };
  });

  it('shows one timeline with All, Reports, Visits, and Scans filters', async () => {
    await renderAsInspector(<ActivityScreen />);

    expect(screen.getByTestId('activity.screen')).toBeOnTheScreen();
    expect(screen.getByRole('header')).toHaveTextContent('Activity');
    for (const label of ['All', 'Reports', 'Visits', 'Scans']) {
      expect(screen.getByText(label)).toBeOnTheScreen();
    }
    expect(screen.getByTestId('activity.timeline')).toBeOnTheScreen();
    expect(screen.getByLabelText('Field Report activity')).toBeOnTheScreen();
    expect(screen.getByLabelText('Scan activity')).toBeOnTheScreen();
    expect(screen.getByTestId(`activity.assignment.${ASSIGNMENT.id}`)).toBeOnTheScreen();
    expect(mockUsePaginatedScanRecords).toHaveBeenLastCalledWith(
      { hasFieldReport: undefined, search: undefined },
      25,
    );
  });

  it('opens the shared floating office-updates panel instead of an inline list', async () => {
    mockNotificationsState = {
      ...mockNotificationsState,
      notifications: [NOTIFICATION],
      unreadCount: 1,
    };
    await renderAsInspector(<ActivityScreen />);

    expect(screen.queryByTestId('activity.notifications')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('activity.needs-attention')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('activity.today-entry')).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('activity.notifications-open'));

    expect(mockOpenOfficeUpdates).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('activity.notifications-open')).toHaveProp(
      'accessibilityLabel',
      'Open office updates',
    );
    // The updates themselves live in the shared panel now; opening one from the
    // panel is covered by the OfficeUpdatesProvider and
    // useOpenMobileNotification suites.
    expect(screen.queryByTestId('activity.notifications')).not.toBeOnTheScreen();
  });

  it('runs one Refresh all scope that covers every eligible subsystem once', async () => {
    await renderAsInspector(<ActivityScreen />);
    await fireEvent.press(screen.getByLabelText('Show Report status'));

    expect(screen.queryByLabelText('Refresh notifications')).not.toBeOnTheScreen();
    expect(screen.queryByLabelText('Refresh office review updates')).not.toBeOnTheScreen();
    expect(screen.queryByLabelText('Refresh field assignments')).not.toBeOnTheScreen();
    expect(screen.queryByLabelText('Send saved work now')).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('activity.refresh-all'));

    expect(mockRefreshNotifications).toHaveBeenCalledTimes(1);
    expect(mockRefreshAssignments).toHaveBeenCalledTimes(1);
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Everything is up to date.')).toBeOnTheScreen();
  });

  it('surfaces cached refresh failures in the aggregate result', async () => {
    mockRefreshNotifications.mockResolvedValue(false);
    mockRefreshAssignments.mockResolvedValue(false);
    mockRefresh.mockResolvedValue(false);

    await renderAsInspector(<ActivityScreen />);
    await fireEvent.press(screen.getByLabelText('Show Report status'));
    await fireEvent.press(screen.getByTestId('activity.refresh-all'));

    expect(screen.getByText(/Couldn.t refresh/)).toBeOnTheScreen();
    expect(screen.getByText(/Saved content is still available/)).toBeOnTheScreen();
  });

  it('warns how many assigned cases this app version could not show', async () => {
    mockAssignmentsState = { ...mockAssignmentsState, skippedCount: 2 };
    await renderAsInspector(<ActivityScreen />);
    await fireEvent.press(screen.getByLabelText('Show Report status'));

    expect(screen.getByTestId('activity.assignments-skipped')).toHaveTextContent(
      /2 assigned cases could not be shown/,
    );
  });

  it('omits the Needs-you section and the duplicate Today entry from Activity', async () => {
    mockAssignmentsState = {
      ...mockAssignmentsState,
      assignments: Array.from({ length: 5 }, (_, index) => ({
        ...ASSIGNMENT,
        id: `assignment-${index}`,
        referenceCode: `CG-2026-000${index}`,
      })),
    };
    await renderAsInspector(<ActivityScreen />);

    expect(screen.queryByTestId('activity.needs-attention')).not.toBeOnTheScreen();
    expect(screen.queryByLabelText(/attention items/)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('activity.today-entry')).not.toBeOnTheScreen();
    expect(screen.queryByText("Today's visits")).not.toBeOnTheScreen();
  });

  it('orders history timeline by reverse chronological timestamp', async () => {
    await renderAsInspector(<ActivityScreen />);

    expect(screen.getByTestId('activity.timeline')).toBeOnTheScreen();
    expect(screen.queryByTestId('activity.needs-attention')).not.toBeOnTheScreen();

    expect(screen.getByTestId(`activity.assignment.${ASSIGNMENT.id}`)).toBeOnTheScreen();
    expect(screen.getByTestId('activity.latest-record')).toBeOnTheScreen();
    expect(screen.getByTestId(`activity.item.${SCAN.id}`)).toBeOnTheScreen();

    // Reverse chronological order: assignment (13 Aug), report (26 Jul), scan (25 Jul).
    const tree = JSON.stringify(screen.toJSON());
    const order = [
      `testID":"activity.assignment.${ASSIGNMENT.id}`,
      'testID":"activity.latest-record',
      `testID":"activity.item.${SCAN.id}`,
    ];
    expect(order.every((entry) => tree.includes(entry))).toBe(true);
    expect([...order].sort((a, b) => tree.indexOf(a) - tree.indexOf(b))).toEqual(order);
  });

  it('mounts a window of a large history instead of every row', async () => {
    mockRecordsState = {
      ...mockRecordsState,
      data: largeHistory(300),
    };

    await renderAsInspector(<ActivityScreen />);

    expect(screen.getByText('301 activity items')).toBeOnTheScreen();
    // Newest row is drawn, and the tail of the history stays unmounted.
    expect(screen.getByTestId('activity.latest-record')).toBeOnTheScreen();
    expect(screen.queryByTestId('activity.item.record-0')).not.toBeOnTheScreen();
    expect(mountedHistoryRows().length).toBeLessThan(40);
  });

  it('keeps the mounted window bounded while scrolling a large history', async () => {
    mockRecordsState = {
      ...mockRecordsState,
      data: largeHistory(300),
    };

    await renderAsInspector(<ActivityScreen />);
    const firstWindow = mountedHistoryRows().map((node) => node.props.testID);
    expect(firstWindow.length).toBeLessThan(40);

    await fireEvent.scroll(screen.getByTestId('activity.timeline'), {
      nativeEvent: {
        contentOffset: { x: 0, y: 20000 },
        contentSize: { height: 30100, width: 400 },
        layoutMeasurement: { height: 900, width: 400 },
      },
    });

    const scrolledWindow = mountedHistoryRows().map((node) => node.props.testID);
    // Scrolling reaches different rows without growing the mounted window.
    expect(scrolledWindow).not.toEqual(firstWindow);
    expect(scrolledWindow.length).toBeLessThan(40);
  });

  it('opens a cached assignment in the field validation flow', async () => {
    await renderAsInspector(<ActivityScreen />);

    await fireEvent.press(screen.getByTestId(`activity.assignment.${ASSIGNMENT.id}`));

    expect(mockRouterPush).toHaveBeenCalledWith({
      pathname: '/field-validation',
      params: { assignmentId: ASSIGNMENT.id },
    });
  });

  it('filters assignments independently from local report and scan activity', async () => {
    const view = await renderAsInspector(<ActivityScreen />);

    await fireEvent.press(screen.getByTestId('activity.filter.reports'));
    expect(mockUsePaginatedScanRecords).toHaveBeenLastCalledWith(
      { hasFieldReport: true, search: undefined },
      25,
    );

    mockRecordsState = { ...mockRecordsState, data: [REPORT] };
    await view.rerender(<AuthWrap><ActivityScreen /></AuthWrap>);
    expect(screen.getByLabelText('Field Report activity')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Scan activity')).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('activity.filter.assignments'));
    expect(screen.getByTestId(`activity.assignment.${ASSIGNMENT.id}`)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Field Report activity')).not.toBeOnTheScreen();
    expect(screen.getByTestId('activity.count')).toHaveTextContent('1 visit');

    await fireEvent.press(screen.getByTestId('activity.filter.scans'));
    expect(mockUsePaginatedScanRecords).toHaveBeenLastCalledWith(
      { hasFieldReport: false, search: undefined },
      25,
    );
  });

  it('counts Visits with the approved word', async () => {
    mockAssignmentsState = {
      ...mockAssignmentsState,
      assignments: [
        ASSIGNMENT,
        { ...ASSIGNMENT, id: 'assignment-2', referenceCode: 'CG-2026-0002' },
      ],
    };
    await renderAsInspector(<ActivityScreen />);

    await fireEvent.press(screen.getByTestId('activity.filter.assignments'));

    expect(screen.getByTestId('activity.count')).toHaveTextContent('2 visits');
  });

  it('opens saved activity in the existing record detail flow', async () => {
    await renderAsInspector(<ActivityScreen />);

    await fireEvent.press(
      screen.getByLabelText(/Open Possible Condition: Rust report saved/),
    );

    expect(mockRouterPush).toHaveBeenCalledWith({
      pathname: '/record-details',
      params: { id: REPORT.id },
    });
  });

  it('exposes the newest visible record as activity.latest-record', async () => {
    await renderAsInspector(<ActivityScreen />);

    const latest = screen.getByTestId('activity.latest-record');
    expect(latest).toBeOnTheScreen();
    expect(latest.props.accessibilityLabel).toMatch(
      /Open Possible Condition: Rust report saved/,
    );
    expect(screen.queryByTestId(`activity.item.${REPORT.id}`)).not.toBeOnTheScreen();
    expect(screen.getByTestId(`activity.item.${SCAN.id}`)).toBeOnTheScreen();
  });

  it('moves the latest-record target when the visible record set changes', async () => {
    const view = await renderAsInspector(<ActivityScreen />);

    mockRecordsState = { ...mockRecordsState, data: [SCAN] };
    await view.rerender(<AuthWrap><ActivityScreen /></AuthWrap>);

    const latest = screen.getByTestId('activity.latest-record');
    expect(latest).toBeOnTheScreen();
    expect(latest.props.accessibilityLabel).toMatch(
      /Open Possible Condition: Mosaic scan saved/,
    );
    expect(screen.queryByTestId(`activity.item.${SCAN.id}`)).not.toBeOnTheScreen();
  });

  it('keeps search and empty states scoped to Activity', async () => {
    const view = await renderAsInspector(<ActivityScreen />);

    await fireEvent.changeText(screen.getByLabelText('Search activity'), 'Wawa');
    await fireEvent.press(screen.getByLabelText('Submit activity search'));
    expect(mockUsePaginatedScanRecords).toHaveBeenLastCalledWith(
      { hasFieldReport: undefined, search: 'Wawa' },
      25,
    );

    mockRecordsState = {
      ...mockRecordsState,
      data: [],
    };
    await view.rerender(<AuthWrap><ActivityScreen /></AuthWrap>);
    expect(screen.getByText('No matching activity')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Clear Filters'));
    expect(mockUsePaginatedScanRecords).toHaveBeenLastCalledWith(
      { hasFieldReport: undefined, search: undefined },
      25,
    );
  });

  it('renders the records list before the sync panel', async () => {
    mockNotificationsState = {
      ...mockNotificationsState,
      notifications: [NOTIFICATION],
      unreadCount: 1,
    };
    await renderAsInspector(<ActivityScreen />);

    expect(screen.getByTestId('activity.timeline')).toBeOnTheScreen();
    // Status panels stay behind their taps: the list leads.
    expect(screen.queryByTestId('activity.refresh-scope')).not.toBeOnTheScreen();

    await fireEvent.press(screen.getByLabelText('Show Report status'));

    expect(screen.getByTestId('activity.refresh-scope')).toBeOnTheScreen();

    const tree = JSON.stringify(screen.toJSON());
    const order = ['testID":"activity.timeline', 'testID":"activity.refresh-scope'];
    expect([...order].sort((a, b) => tree.indexOf(a) - tree.indexOf(b))).toEqual(order);
  });

  describe('deleting unsent scans and draft reports', () => {
    const DELETABLE: ScanRecordListItem = { ...SCAN, deletable: true };
    const DRAFT_REPORT: ScanRecordListItem = {
      ...SCAN,
      deletable: true,
      hasFieldReport: true,
      id: 'draft-report-scan',
      reportDraft: true,
    };
    const SENT: ScanRecordListItem = { ...REPORT, deletable: false };

    beforeEach(() => {
      mockDeleteUnsentScans.mockReset();
      mockRecordsState = { ...mockRecordsState, data: [DELETABLE, DRAFT_REPORT, SENT] };
    });

    it('ticks only what can be deleted, and select all skips sent reports', async () => {
      await renderAsInspector(<ActivityScreen />);
      await fireEvent.press(screen.getByTestId('activity.select'));

      expect(screen.getByText('0 selected')).toBeOnTheScreen();
      expect(screen.getByTestId('records.delete-selected')).toBeDisabled();

      await fireEvent.press(screen.getByTestId('activity.latest-record'));
      expect(screen.getByText('0 selected')).toBeOnTheScreen();

      await fireEvent.press(screen.getByTestId('records.select-all'));
      expect(screen.getByText('2 selected')).toBeOnTheScreen();
    });

    it('asks first, then deletes exactly the ticked records for this owner', async () => {
      mockDeleteUnsentScans.mockReturnValue({ deletedIds: [DELETABLE.id], refusedIds: [] });
      await renderAsInspector(<ActivityScreen />);
      await fireEvent.press(screen.getByTestId('activity.select'));
      await fireEvent.press(screen.getByTestId(`activity.item.${DELETABLE.id}`));
      await fireEvent.press(screen.getByTestId('records.delete-selected'));

      expect(screen.getByTestId('activity.confirm-delete')).toHaveTextContent(/Delete 1 item\?/);
      expect(screen.getByTestId('activity.confirm-delete')).toHaveTextContent(/cannot be undone/);
      expect(mockDeleteUnsentScans).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId('activity.confirm-delete.confirm'));

      expect(mockDeleteUnsentScans).toHaveBeenCalledWith(mockDatabase, 'owner-1', [DELETABLE.id]);
      expect(mockRefresh).toHaveBeenCalled();
      expect(screen.queryByTestId('records.selection-bar')).toBeNull();
    });

    it('deletes nothing when the confirmation is cancelled', async () => {
      await renderAsInspector(<ActivityScreen />);
      await fireEvent.press(screen.getByTestId('activity.select'));
      await fireEvent.press(screen.getByTestId('records.select-all'));
      await fireEvent.press(screen.getByTestId('records.delete-selected'));
      await fireEvent.press(screen.getByTestId('activity.confirm-delete.cancel'));

      expect(mockDeleteUnsentScans).not.toHaveBeenCalled();
      expect(screen.getByText('2 selected')).toBeOnTheScreen();
    });

    it('opens a record on press when not selecting', async () => {
      await renderAsInspector(<ActivityScreen />);
      await fireEvent.press(screen.getByTestId(`activity.item.${DELETABLE.id}`));

      expect(mockRouterPush).toHaveBeenCalled();
    });
  });
});
