import { act, fireEvent, render, screen } from '@testing-library/react-native';

import NotificationsScreen from '@/app/notifications';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import {
  OfficeUpdatesInboxProvider,
  type OfficeUpdatesInboxValue,
} from '@/features/notifications/providers/OfficeUpdatesProvider';
import type { NotificationDestination } from '@/features/notifications/services/resolveNotificationDestination';

let mockLanguage: 'en' | 'tl' = 'en';
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY[mockLanguage],
}));

const NOW = Date.now();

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

async function renderScreen(overrides: Partial<OfficeUpdatesInboxValue> = {}) {
  const value: OfficeUpdatesInboxValue = {
    destinations: new Map<string, NotificationDestination>([
      ['visit', { kind: 'assignment', assignmentId: 'assignment-1' }],
    ]),
    errorMessage: null,
    markAllRead: jest.fn(async () => undefined),
    notifications: NOTIFICATIONS,
    onNotificationPress: jest.fn(),
    partial: false,
    readActionError: null,
    refresh: jest.fn(async () => true),
    refreshing: false,
    registerInboxScreen: jest.fn(() => jest.fn()),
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
  beforeEach(() => {
    mockLanguage = 'en';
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

    expect(screen.getByTestId('activity.notification.visit')).toHaveProp(
      'accessibilityLabel',
      'Unread. Title visit: Message visit',
    );
    expect(screen.getByTestId('activity.notification.review')).toHaveProp(
      'accessibilityLabel',
      'Title review: Message review',
    );
    expect(screen.queryByText('Unread')).not.toBeOnTheScreen();
  });

  it('marks all read with Undo and sends the call only after 5 seconds', async () => {
    jest.useFakeTimers();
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
    jest.useFakeTimers();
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
    jest.useFakeTimers();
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
});
