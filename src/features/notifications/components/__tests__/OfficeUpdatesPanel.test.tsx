import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { type ComponentProps } from 'react';
import { StyleSheet } from 'react-native';

import { OFFICE_UPDATES_PANEL_CLOSE_LABEL } from '@/constants/copy';
import { OfficeUpdatesPanel } from '@/features/notifications/components/OfficeUpdatesPanel';
import { RECENT_NOTIFICATION_COUNT } from '@/features/notifications/components/NotificationInbox';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

let mockLanguage: 'en' | 'tl' = 'en';
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY[mockLanguage],
  useOptionalLanguage: () => mockLanguage,
}));

const NOTIFICATION: MobileNotification = {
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

async function renderPanel(overrides: Partial<ComponentProps<typeof OfficeUpdatesPanel>> = {}) {
  const props = {
    destinations: new Map(),
    errorMessage: null,
    notifications: [NOTIFICATION],
    onClose: jest.fn(),
    onMarkAllRead: jest.fn(),
    onNotificationPress: jest.fn(),
    partial: false,
    readActionError: null,
    visible: true,
    ...overrides,
  };
  const view = await render(<OfficeUpdatesPanel {...props} />);

  return { props, ...view };
}

describe('OfficeUpdatesPanel', () => {
  beforeEach(() => {
    mockLanguage = 'en';
  });

  it('renders nothing while it is hidden', async () => {
    await renderPanel({ visible: false });

    expect(screen.queryByTestId('office-updates.panel')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('office-updates.scrim')).not.toBeOnTheScreen();
  });

  it('localizes panel chrome while rendering the office-authored wording verbatim', async () => {
    mockLanguage = 'tl';
    await renderPanel();

    expect(screen.getByText('Mga update mula sa opisina')).toBeOnTheScreen();
    expect(screen.getByText('1 hindi pa nababasang update mula sa opisina.')).toBeOnTheScreen();
    expect(screen.getByText('Office review completed')).toBeOnTheScreen();
    expect(screen.getByText('CG-2026-0001 was reviewed by the office.')).toBeOnTheScreen();
    // Unread, category name, wording, then the reference and time line.
    expect(screen.getByLabelText(
      /^Hindi pa nababasa\. Update\. Office review completed: CG-2026-0001 was reviewed by the office\. CG-2026-0001/,
    )).toBeOnTheScreen();
  });

  it('floats the unread updates over the screen and closes on a scrim tap', async () => {
    const { props } = await renderPanel();

    expect(screen.getByTestId('office-updates.panel')).toBeOnTheScreen();
    expect(screen.getByText('1 unread item from the office.')).toBeOnTheScreen();
    expect(screen.getByText(NOTIFICATION.title)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('office-updates.scrim'));

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('centers the panel in the viewport while keeping the content column capped', async () => {
    await renderPanel();

    const rootStyle = StyleSheet.flatten(screen.getByTestId('office-updates.root').props.style);
    expect(rootStyle.justifyContent).toBe('center');
    expect(rootStyle.alignItems).toBe('center');

    const panelStyle = StyleSheet.flatten(screen.getByTestId('office-updates.panel').props.style);
    expect(panelStyle.width).toBe('100%');
    expect(panelStyle.maxWidth).toBeDefined();
  });

  it('closes from the header exit control using the canonical label', async () => {
    const { props } = await renderPanel();

    const close = screen.getByTestId('office-updates.close');
    expect(close).toHaveProp('accessibilityLabel', OFFICE_UPDATES_PANEL_CLOSE_LABEL);

    await fireEvent.press(close);

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('preserves office-authored legacy wording verbatim', async () => {
    const legacy = {
      ...NOTIFICATION,
      message: 'CG-2026-0001 was assigned to you for a field visit by 2026-08-20.',
      title: 'Field validation assigned',
    };

    await renderPanel({ notifications: [legacy] });

    expect(screen.getByText('Field validation assigned')).toBeOnTheScreen();
    expect(
      screen.getByText('CG-2026-0001 was assigned to you for a field visit by 2026-08-20.'),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText(
        /^Unread\. Update\. Field validation assigned: CG-2026-0001 was assigned to you for a field visit by 2026-08-20\. CG-2026-0001/,
      ),
    ).toBeOnTheScreen();
  });

  it('preserves the office-authored assignment phrase', async () => {
    const legacy = {
      ...NOTIFICATION,
      message: 'A field validation assignment is ready.',
      title: 'Field validation assigned',
    };

    await renderPanel({ notifications: [legacy] });

    expect(screen.getByText('A field validation assignment is ready.')).toBeOnTheScreen();
    expect(
      screen.getByLabelText(
        /^Unread\. Update\. Field validation assigned: A field validation assignment is ready\. CG-2026-0001/,
      ),
    ).toBeOnTheScreen();
  });

  it('names visits in the empty state', async () => {
    await renderPanel({ notifications: [] });

    expect(
      screen.getByText('Office review results and visits appear here after a refresh.'),
    ).toBeOnTheScreen();
  });

  it('hands a tapped update to the panel owner', async () => {
    const { props } = await renderPanel();

    await fireEvent.press(screen.getByTestId(`activity.notification.${NOTIFICATION.id}`));
    expect(props.onNotificationPress).toHaveBeenCalledWith(NOTIFICATION);
  });

  it('marks everything read at once and sends the call after the Undo window', async () => {
    jest.useFakeTimers();
    try {
      const { props } = await renderPanel();

      await fireEvent.press(screen.getByLabelText('Mark all office updates as read'));
      expect(screen.getByText('Every office update has been read.')).toBeOnTheScreen();
      expect(screen.getByText('Updates marked as read')).toBeOnTheScreen();
      expect(props.onMarkAllRead).not.toHaveBeenCalled();

      await act(async () => {
        jest.advanceTimersByTime(4999);
      });
      expect(props.onMarkAllRead).not.toHaveBeenCalled();

      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(props.onMarkAllRead).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('closes the panel and opens the full Updates screen from See all updates', async () => {
    const { props } = await renderPanel();

    await fireEvent.press(screen.getByTestId('office-updates.see-all'));

    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/notifications');
  });

  it('groups rows under day headers and shows no visible Unread text', async () => {
    await renderPanel({
      notifications: [{ ...NOTIFICATION, createdAt: new Date().toISOString() }],
    });

    expect(screen.getByText('Today')).toBeOnTheScreen();
    expect(screen.queryByText('Unread')).not.toBeOnTheScreen();
  });

  it('keeps load and read failures visible inside the panel', async () => {
    await renderPanel({
      errorMessage: 'Could not load every update.',
      partial: true,
      readActionError: 'Could not mark every update as read.',
    });

    expect(screen.getByText('Could not load every update.')).toBeOnTheScreen();
    expect(screen.getByText('Some office updates could not be loaded.')).toBeOnTheScreen();
    expect(screen.getByText('Could not mark every update as read.')).toBeOnTheScreen();
  });

  it('draws only the newest updates when the cached history is large', async () => {
    const notifications = Array.from({ length: 250 }, (_, index) => ({
      ...NOTIFICATION,
      createdAt: new Date(Date.UTC(2026, 7, 1, 0, index)).toISOString(),
      id: `notification-${index}`,
      // One case each: items that share a case would collapse into a single row.
      caseUuid: `case-${index}`,
      title: `Office update ${index}`,
    }));

    await renderPanel({ notifications });

    const renderedRows = screen.queryAllByTestId(/^activity\.notification\./);
    expect(renderedRows).toHaveLength(RECENT_NOTIFICATION_COUNT);
    expect(screen.getByText('Office update 249')).toBeOnTheScreen();
    expect(screen.queryByText('Office update 0')).not.toBeOnTheScreen();
    expect(renderedRows.map((node) => node.props.testID)).toEqual(
      Array.from({ length: RECENT_NOTIFICATION_COUNT }, (_, offset) =>
        `activity.notification.notification-${249 - offset}`,
      ),
    );
  });

  describe('Phase 1 fixes', () => {
    it('hides "See all updates" when there is nothing to see', async () => {
      await renderPanel({ notifications: [] });
      expect(screen.queryByTestId('office-updates.see-all')).not.toBeOnTheScreen();
      expect(screen.getByText('Office review results and visits appear here after a refresh.')).toBeOnTheScreen();
    });

    it('shows "See all updates" once there is at least one update', async () => {
      await renderPanel();
      expect(screen.getByTestId('office-updates.see-all')).toBeOnTheScreen();
    });

    it('decides the language of server errors from the language preference, not copy identity', async () => {
      mockLanguage = 'tl';
      await renderPanel({ errorMessage: 'Could not load every update.' });
      expect(screen.queryByText('Could not load every update.')).not.toBeOnTheScreen();
      expect(screen.getByText('Hindi makuha ang mga update sa opisina.')).toBeOnTheScreen();
    });
  });

  describe('Phase 2', () => {
    const CASE = '7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f';
    const capable = (overrides = {}) => ({
      archive: jest.fn(),
      capable: true,
      setRead: jest.fn(),
      syncBefore: '2026-08-13T12:06:00.000Z',
      unarchive: jest.fn(),
      ...overrides,
    });

    it('shows no row actions without server support', async () => {
      await renderPanel();
      expect(screen.queryByTestId('activity.notification.notification-1.menu')).not.toBeOnTheScreen();
    });

    it('shows no row actions when the server cannot archive', async () => {
      await renderPanel({ rowSupport: capable({ capable: false }) });
      expect(screen.queryByTestId('activity.notification.notification-1.menu')).not.toBeOnTheScreen();
    });

    it('archives from the row menu with an Undo that restores it', async () => {
      const rowSupport = capable();
      await renderPanel({ notifications: [{ ...NOTIFICATION, id: 'notification-1' }], rowSupport });

      await fireEvent.press(screen.getByTestId('activity.notification.notification-1.menu'));
      await fireEvent.press(screen.getByTestId('notifications.action-sheet.archive'));
      expect(rowSupport.archive).toHaveBeenCalledWith('notification-1');
      expect(screen.getByText('Update archived')).toBeOnTheScreen();

      await fireEvent.press(screen.getByLabelText('Undo archiving this update'));
      expect(rowSupport.unarchive).toHaveBeenCalledWith('notification-1');
    });

    it('collapses items of one case into a single row with "+N more"', async () => {
      await renderPanel({
        notifications: [
          { ...NOTIFICATION, id: 'newer', title: 'Latest item', caseUuid: CASE, createdAt: '2026-08-13T12:10:00.000Z' },
          { ...NOTIFICATION, id: 'older', title: 'Earlier item', caseUuid: CASE, createdAt: '2026-08-13T12:00:00.000Z' },
        ],
      });
      expect(screen.getByText('Latest item')).toBeOnTheScreen();
      expect(screen.queryByText('Earlier item')).not.toBeOnTheScreen();

      await fireEvent.press(screen.getByText('+1 more'));
      expect(screen.getByText('Earlier item')).toBeOnTheScreen();
    });

    it('sends mark-all with the checkpoint of the snapshot on screen when the server is capable', async () => {
      jest.useFakeTimers();
      try {
        const { props } = await renderPanel({ rowSupport: capable() });
        await fireEvent.press(screen.getByLabelText('Mark all office updates as read'));
        await act(async () => {
          jest.advanceTimersByTime(5000);
        });
        expect(props.onMarkAllRead).toHaveBeenCalledWith({ before: '2026-08-13T12:06:00.000Z' });
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
