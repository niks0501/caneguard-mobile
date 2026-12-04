import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';

import NotificationsScreen from '@/app/notifications';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import {
  OfficeUpdatesInboxProvider,
  type OfficeUpdatesInboxValue,
} from '@/features/notifications/providers/OfficeUpdatesProvider';
import type { NotificationDestination } from '@/features/notifications/services/resolveNotificationDestination';

let mockLanguage: 'en' | 'tl' = 'en';
// The push card reads the signed-in role to word itself for a farmer; these tests render no AuthProvider.
jest.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => ({ user: { role: 'inspector' } }) }));
let mockCloneCopy = false;
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useFarmerCopy: () => {
    const copy = jest.requireActual('@/constants/copy').FARMER_COPY[mockLanguage];
    // A structurally equal but different object: nothing may depend on copy identity.
    return mockCloneCopy ? { ...copy, officeUpdates: { ...copy.officeUpdates } } : copy;
  },
  useOptionalLanguage: () => mockLanguage,
}));

// A fixed midday in Manila (the app groups by Manila calendar day). The real clock made these
// tests fail for a few minutes after Manila midnight, when "5 minutes ago" is already yesterday.
const NOW = Date.parse('2026-11-18T04:00:00.000Z');

function notification(
  id: string,
  overrides: Partial<MobileNotification> = {},
): MobileNotification {
  return {
    advisory: null,
    assignmentUuid: null,
    cachedAt: new Date(NOW).toISOString(),
    caseUuid: null,
    content: null,
    createdAt: new Date(NOW - 60_000).toISOString(),
    eventType: 'office_review_completed',
    id,
    isRead: false,
    message: `Message ${id}`,
    ownerIdentity: 'owner',
    readAt: null,
    referenceCode: 'CG-2026-0001',
    title: `Title ${id}`,
    ...overrides,
  };
}

const NOTIFICATIONS = [
  notification('visit', {
    eventType: 'follow_up_due',
    createdAt: new Date(NOW - 5 * 60_000).toISOString(),
  }),
  notification('advice', {
    eventType: 'advisory_available',
    createdAt: new Date(NOW - 10 * 60_000).toISOString(),
  }),
  notification('review', {
    createdAt: new Date(NOW - 15 * 60_000).toISOString(),
    isRead: true,
  }),
];

const PHASE2 = NOTIFICATIONS.map((item) => ({ ...item, hasArchiveField: true, archivedAt: null }));

async function renderScreen(overrides: Partial<OfficeUpdatesInboxValue> = {}) {
  const value: OfficeUpdatesInboxValue = {
    archive: jest.fn(async () => undefined),
    capable: false,
    destinations: new Map<string, NotificationDestination>([
      ['visit', { kind: 'assignment', assignmentId: 'assignment-1' }],
    ]),
    errorMessage: null,
    lastSuccessfulAt: null,
    markAllRead: jest.fn(async () => undefined),
    markRead: jest.fn(async () => undefined),
    notifications: NOTIFICATIONS,
    onNotificationPress: jest.fn(),
    partial: false,
    readActionError: null,
    refresh: jest.fn(async () => true),
    refreshing: false,
    registerInboxScreen: jest.fn(() => jest.fn()),
    setRead: jest.fn(async () => undefined),
    syncBefore: null,
    unarchive: jest.fn(async () => undefined),
    ...overrides,
  };
  const view = await render(
    <OfficeUpdatesInboxProvider value={value}>
      <NotificationsScreen />
    </OfficeUpdatesInboxProvider>,
  );
  return { value, ...view };
}

describe('NotificationsScreen', () => {
  let dateNowSpy: jest.SpyInstance;

  beforeEach(() => {
    mockLanguage = 'en';
    mockCloneCopy = false;
    // The screen reads the clock through Date.now(); keep it on the fixtures' clock.
    dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(NOW);
  });

  afterEach(() => {
    dateNowSpy.mockRestore();
  });

  it('opens already filtered to the category of a tapped group push', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ filter: 'todo' });
    try {
      await renderScreen();
      expect(screen.getByLabelText('To do, 1').props.accessibilityState).toMatchObject({ selected: true });
    } finally {
      (useLocalSearchParams as jest.Mock).mockReturnValue({});
    }
  });

  it('lists cached history with day headers, counts and the shared row design', async () => {
    const { value } = await renderScreen();

    expect(screen.getByTestId('notifications.screen')).toBeOnTheScreen();
    expect(screen.getByText('Today')).toBeOnTheScreen();
    expect(screen.getByText('Title visit')).toBeOnTheScreen();
    expect(screen.getByText('CG-2026-0001 · 5m ago')).toBeOnTheScreen();
    expect(screen.getByLabelText('All, 3')).toBeOnTheScreen();
    expect(screen.getByLabelText('To do, 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Advisories, 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Unread, 2')).toBeOnTheScreen();
    expect(value.registerInboxScreen).toHaveBeenCalledTimes(1);
  });

  it('shows the whole cached history, not just the newest ten, in a virtualized list', async () => {
    const history = Array.from({ length: 300 }, (_, index) =>
      notification(`n${index}`, {
        createdAt: new Date(NOW - index * 3_600_000).toISOString(),
      }),
    );
    await renderScreen({ notifications: history });

    expect(screen.getByLabelText('All, 300')).toBeOnTheScreen();
    const rows = screen.queryAllByTestId(/^activity\.notification\./);
    expect(rows.length).toBeGreaterThan(0);
    // Virtualized: only a window is mounted, not the whole history.
    expect(rows.length).toBeLessThan(300);
    expect(screen.queryByText('Title n250')).not.toBeOnTheScreen();

    // Scrolling far down reaches rows well past the newest ten.
    await act(async () => {
      fireEvent.scroll(screen.getByTestId('notifications.list'), {
        nativeEvent: {
          contentOffset: { x: 0, y: 25_000 },
          contentSize: { height: 30_000, width: 400 },
          layoutMeasurement: { height: 900, width: 400 },
        },
      });
    });
    const scrolled = screen.queryAllByTestId(/^activity\.notification\./);
    expect(scrolled.some((row) => /^activity\.notification\.n(\d+)$/.test(row.props.testID)
      && Number(row.props.testID.split('.n').pop()) > 10)).toBe(true);
  });

  it('filters client-side and shows a per-filter empty state', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByTestId('notifications.filter.todo'));
    expect(screen.getByText('Title visit')).toBeOnTheScreen();
    expect(screen.queryByText('Title advice')).not.toBeOnTheScreen();
    expect(screen.getByTestId('notifications.filter.todo')).toHaveProp(
      'accessibilityState',
      expect.objectContaining({ selected: true }),
    );

    await fireEvent.press(screen.getByTestId('notifications.filter.advisories'));
    expect(screen.getByText('Title advice')).toBeOnTheScreen();
    expect(screen.queryByText('Title visit')).not.toBeOnTheScreen();
  });

  it('shows the empty message for a filter with nothing in it', async () => {
    await renderScreen({ notifications: [NOTIFICATIONS[2]] });

    await fireEvent.press(screen.getByTestId('notifications.filter.todo'));
    expect(screen.getByText('Nothing needs your action right now.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('notifications.filter.advisories'));
    expect(screen.getByText('No advisories from the office yet.')).toBeOnTheScreen();
  });

  it('localizes chips, headers, times and empty states in Tagalog', async () => {
    mockLanguage = 'tl';
    await renderScreen();

    expect(screen.getByText('Ngayon')).toBeOnTheScreen();
    expect(screen.getByLabelText('Lahat, 3')).toBeOnTheScreen();
    expect(screen.getByLabelText('Gagawin, 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Mga payo, 1')).toBeOnTheScreen();
    expect(screen.getByLabelText('Hindi pa nabasa, 2')).toBeOnTheScreen();
    expect(screen.getByText('CG-2026-0001 · 5m ang nakalipas')).toBeOnTheScreen();
  });

  it('opens a tapped row through the shared handler', async () => {
    const { value } = await renderScreen();

    await fireEvent.press(screen.getByTestId('activity.notification.visit'));

    expect(value.onNotificationPress).toHaveBeenCalledWith(NOTIFICATIONS[0]);
  });

  it('keeps unread in the accessibility label, with no visible Unread text', async () => {
    await renderScreen();

    // Unread state, category name, the wording, then the reference and time line.
    expect(screen.getByTestId('activity.notification.visit')).toHaveProp(
      'accessibilityLabel',
      'Unread. Needs action. Title visit: Message visit. CG-2026-0001 · 5m ago.',
    );
    expect(screen.getByTestId('activity.notification.review')).toHaveProp(
      'accessibilityLabel',
      'Update. Title review: Message review. CG-2026-0001 · 15m ago.',
    );
    expect(screen.queryByText('Unread')).not.toBeOnTheScreen();
  });

  it('marks all read with Undo and sends the call only after 5 seconds', async () => {
    jest.useFakeTimers({ now: NOW });
    try {
      const { value } = await renderScreen();

      await fireEvent.press(screen.getByTestId('notifications.mark-all-read'));
      expect(screen.getByLabelText('Unread, 0')).toBeOnTheScreen();
      expect(screen.getByText('Updates marked as read')).toBeOnTheScreen();
      expect(value.markAllRead).not.toHaveBeenCalled();

      await act(async () => {
        jest.advanceTimersByTime(5000);
      });
      expect(value.markAllRead).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('Undo restores the unread rows and cancels the call', async () => {
    jest.useFakeTimers({ now: NOW });
    try {
      const { value } = await renderScreen();

      await fireEvent.press(screen.getByTestId('notifications.mark-all-read'));
      await fireEvent.press(screen.getByTestId('notifications.undo'));
      await act(async () => {
        jest.advanceTimersByTime(10_000);
      });

      expect(screen.getByLabelText('Unread, 2')).toBeOnTheScreen();
      expect(value.markAllRead).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('sends a waiting mark-all when the screen unmounts', async () => {
    jest.useFakeTimers({ now: NOW });
    try {
      const { value, unmount } = await renderScreen();

      await fireEvent.press(screen.getByTestId('notifications.mark-all-read'));
      await unmount();

      expect(value.markAllRead).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('refreshes with pull-to-refresh', async () => {
    const { value } = await renderScreen();

    await act(async () => {
      screen.getByTestId('notifications.list').props.refreshControl.props.onRefresh();
    });

    expect(value.refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps load and read errors visible', async () => {
    await renderScreen({
      errorMessage: 'Could not load every update.',
      readActionError: 'Could not mark every update as read.',
    });

    expect(screen.getByText('Could not load every update.')).toBeOnTheScreen();
    expect(screen.getByText('Could not mark every update as read.')).toBeOnTheScreen();
  });

  describe('Phase 1 fixes', () => {
    it('decides English from the language preference, not from the identity of the copy object', async () => {
      mockCloneCopy = true;
      await renderScreen({ errorMessage: 'Could not load every update.' });
      expect(screen.getByText('Could not load every update.')).toBeOnTheScreen();
    });

    it('shows the farmer copy for a failure in Tagalog', async () => {
      mockLanguage = 'tl';
      await renderScreen({ errorMessage: 'Could not load every update.' });
      expect(screen.queryByText('Could not load every update.')).not.toBeOnTheScreen();
      expect(screen.getByText('Hindi makuha ang mga update sa opisina.')).toBeOnTheScreen();
    });

    it('adds bottom padding for the Undo snackbar so it never covers the last row', async () => {
      await renderScreen();
      const padding = () =>
        StyleSheet.flatten(screen.getByTestId('notifications.list').props.contentContainerStyle)
          .paddingBottom as number;
      const resting = padding();

      await fireEvent.press(screen.getByTestId('notifications.mark-all-read'));
      expect(screen.getByTestId('notifications.undo-snackbar')).toBeOnTheScreen();
      // One snackbar (44pt Undo) plus its own bottom margin and a gap above it.
      expect(padding()).toBeGreaterThanOrEqual(44 + 32);
      expect(padding()).toBeGreaterThan(resting);

      await fireEvent.press(screen.getByTestId('notifications.undo'));
      expect(padding()).toBe(resting);
    });

    it('grows the padding to the measured height of stacked snackbars', async () => {
      await renderScreen({ capable: true, notifications: PHASE2 });
      await fireEvent.press(screen.getByTestId('notifications.mark-all-read'));
      await act(async () => {
        screen.getByTestId('notifications.snackbars').props.onLayout({
          nativeEvent: { layout: { height: 120, width: 300, x: 0, y: 0 } },
        });
      });
      const padding = StyleSheet.flatten(screen.getByTestId('notifications.list').props.contentContainerStyle)
        .paddingBottom as number;
      expect(padding).toBeGreaterThanOrEqual(120 + 32);
    });
  });

  describe('Phase 2', () => {
    it('shows no row actions on a server that cannot archive', async () => {
      await renderScreen();
      expect(screen.queryByTestId('activity.notification.visit.menu')).not.toBeOnTheScreen();
    });

    it('archives from the row menu, offers Undo, and Undo restores it', async () => {
      const { value } = await renderScreen({ capable: true, notifications: PHASE2 });

      await fireEvent.press(screen.getByTestId('activity.notification.visit.menu'));
      await fireEvent.press(screen.getByTestId('notifications.action-sheet.archive'));

      expect(value.archive).toHaveBeenCalledWith('visit');
      expect(screen.getByText('Update archived')).toBeOnTheScreen();
      expect(screen.getByLabelText('Undo archiving this update')).toBeOnTheScreen();

      await fireEvent.press(screen.getByLabelText('Undo archiving this update'));
      expect(value.unarchive).toHaveBeenCalledWith('visit');
      expect(screen.queryByText('Update archived')).not.toBeOnTheScreen();
    });

    it('marks a read item unread from the row menu', async () => {
      const { value } = await renderScreen({ capable: true, notifications: PHASE2 });

      await fireEvent.press(screen.getByTestId('activity.notification.review.menu'));
      await fireEvent.press(screen.getByTestId('notifications.action-sheet.toggle-read'));

      expect(value.setRead).toHaveBeenCalledWith('review', false);
    });

    it('sends mark-all with the checkpoint of the snapshot on screen when capable', async () => {
      jest.useFakeTimers({ now: NOW });
      try {
        const { value } = await renderScreen({
          capable: true,
          notifications: PHASE2,
          syncBefore: '2026-11-29T05:59:00.000Z',
        });
        await fireEvent.press(screen.getByTestId('notifications.mark-all-read'));
        await act(async () => {
          jest.advanceTimersByTime(5000);
        });
        expect(value.markAllRead).toHaveBeenCalledWith({ before: '2026-11-29T05:59:00.000Z' });
      } finally {
        jest.useRealTimers();
      }
    });

    it('sends mark-all without a checkpoint when the server is not capable', async () => {
      jest.useFakeTimers({ now: NOW });
      try {
        const { value } = await renderScreen({ syncBefore: '2026-11-29T05:59:00.000Z' });
        await fireEvent.press(screen.getByTestId('notifications.mark-all-read'));
        await act(async () => {
          jest.advanceTimersByTime(5000);
        });
        expect(value.markAllRead).toHaveBeenCalledWith(undefined);
      } finally {
        jest.useRealTimers();
      }
    });

    it('collapses a case into one row with "+N more", expandable, with an OR unread state', async () => {
      const CASE = '7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f';
      const grouped = [
        notification('newest', { caseUuid: CASE, isRead: true, createdAt: new Date(NOW - 60_000).toISOString() }),
        notification('older', { caseUuid: CASE, createdAt: new Date(NOW - 120_000).toISOString() }),
        notification('solo', { createdAt: new Date(NOW - 180_000).toISOString() }),
      ];
      await renderScreen({ notifications: grouped });

      expect(screen.getByText('Title newest')).toBeOnTheScreen();
      expect(screen.queryByText('Title older')).not.toBeOnTheScreen();
      expect(screen.getByText('+1 more')).toBeOnTheScreen();
      expect(screen.getByTestId('activity.notification.newest')).toHaveProp(
        'accessibilityLabel',
        expect.stringContaining('Unread.'),
      );

      await fireEvent.press(screen.getByTestId('activity.notification.newest.more'));
      expect(screen.getByText('Title older')).toBeOnTheScreen();
      expect(screen.getByText('Show less')).toBeOnTheScreen();
    });

    it('renders localized wording from the server key and keeps the office text otherwise', async () => {
      mockLanguage = 'tl';
      await renderScreen({
        notifications: [
          notification('known', {
            titleKey: 'office_review_completed',
            params: { reference_code: 'CG-2026-0001' },
          }),
          notification('unknown', { titleKey: 'new_event', params: { reference_code: 'CG-1' } }),
        ],
      });
      expect(screen.getByText('Tapos na ang pagsusuri ng opisina: CG-2026-0001')).toBeOnTheScreen();
      expect(screen.getByText('Title unknown')).toBeOnTheScreen();
    });
  });

  describe('farmer variant', () => {
    const ADVICE = notification('advice', {
      eventType: 'advisory_available',
      actions: [{ id: 'read_advisory', primary: true, target: { type: 'case', uuid: 'case-1' } }],
    });
    const REVIEW = notification('review', { isRead: true });

    it('has no To do filter and no assignment or visit wording', async () => {
      await renderScreen({ audience: 'farmer', notifications: [ADVICE, REVIEW] });

      expect(screen.getByLabelText('All, 2')).toBeOnTheScreen();
      expect(screen.getByLabelText('Advisories, 1')).toBeOnTheScreen();
      expect(screen.getByLabelText('Unread, 1')).toBeOnTheScreen();
      expect(screen.queryByLabelText(/^To do/)).not.toBeOnTheScreen();
      expect(screen.queryByText('Open visit')).not.toBeOnTheScreen();
      expect(screen.queryByText(/visit/i)).not.toBeOnTheScreen();
      // The one action is reading the advice.
      expect(screen.getByText('Read advisory')).toBeOnTheScreen();
    });

    it('shows farmer empty copy without visits, in English and Tagalog', async () => {
      await renderScreen({ audience: 'farmer', notifications: [] });
      expect(screen.getByTestId('notifications.empty')).toHaveTextContent(
        'Advice and review updates from the office appear here.',
      );
      expect(screen.queryByText(/visit/i)).not.toBeOnTheScreen();
    });

    it('shows Tagalog farmer empty copy', async () => {
      mockLanguage = 'tl';
      await renderScreen({ audience: 'farmer', notifications: [] });
      expect(screen.getByTestId('notifications.empty')).toHaveTextContent(
        'Lalabas dito ang mga payo at update ng opisina sa pagsusuri.',
      );
    });

    it('opens as All when a stale group push asks for the To do filter', async () => {
      (useLocalSearchParams as jest.Mock).mockReturnValue({ filter: 'todo' });
      try {
        await renderScreen({ audience: 'farmer', notifications: [ADVICE, REVIEW] });
        expect(screen.getByLabelText('All, 2').props.accessibilityState).toMatchObject({ selected: true });
      } finally {
        (useLocalSearchParams as jest.Mock).mockReturnValue({});
      }
    });

    it('keeps the To do filter for inspectors', async () => {
      await renderScreen();
      expect(screen.getByLabelText('To do, 1')).toBeOnTheScreen();
    });
  });
});
