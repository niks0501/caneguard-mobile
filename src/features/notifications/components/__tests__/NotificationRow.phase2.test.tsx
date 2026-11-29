import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import {
  NotificationRow,
  type NotificationRowActions,
} from '@/features/notifications/components/NotificationRow';
import { groupNotifications } from '@/features/notifications/domain/notificationGroups';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

let mockLanguage: 'en' | 'tl' = 'en';
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY[mockLanguage],
  useOptionalLanguage: () => mockLanguage,
}));

// The Reanimated worklet runtime does not run under Jest (its shared values have no listeners), so the
// swipeable is replaced with a stand-in that hands the test its open callback and records close().
const mockSwipe: { onOpen?: (direction: 'left' | 'right') => void; close: jest.Mock } = { close: jest.fn() };
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  const Swipeable = React.forwardRef(
    (
      props: { children: unknown; testID?: string; onSwipeableOpen?: (direction: 'left' | 'right') => void },
      ref: unknown,
    ) => {
      const { onSwipeableOpen } = props;
      React.useEffect(() => {
        mockSwipe.onOpen = onSwipeableOpen;
      }, [onSwipeableOpen]);
      React.useImperativeHandle(ref, () => ({ close: mockSwipe.close }));
      return React.createElement(View, { testID: props.testID }, props.children);
    },
  );
  Swipeable.displayName = 'MockSwipeable';
  return { __esModule: true, default: Swipeable, SwipeDirection: { LEFT: 'left', RIGHT: 'right' } };
});

const CASE = '7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f';
const ASSIGNMENT = '3fbd7f77-7d6b-4eb0-a1c7-b673f5a2f39f';

function item(id: string, overrides: Partial<MobileNotification> = {}): MobileNotification {
  return {
    id,
    ownerIdentity: 'owner',
    eventType: 'follow_up_due',
    title: `Title ${id}`,
    message: `Message ${id}`,
    caseUuid: null,
    referenceCode: 'CG-2026-0142',
    assignmentUuid: null,
    content: null,
    advisory: null,
    isRead: false,
    readAt: null,
    createdAt: '2026-11-29T05:00:00.000Z',
    cachedAt: '2026-11-29T05:00:00.000Z',
    ...overrides,
  };
}

function stripe(id: string) {
  const style = screen.getByTestId(`activity.notification.${id}`).parent?.parent?.props.style;
  return JSON.stringify(style);
}

async function renderRow(
  notification: MobileNotification,
  props: Partial<React.ComponentProps<typeof NotificationRow>> = {},
) {
  const onPress = jest.fn();
  // The app root provides this; a swiped row needs it above it.
  await render(
    <GestureHandlerRootView>
      <NotificationRow
        destination={{ kind: 'assignment', assignmentId: 'a-1' }}
        notification={notification}
        onPress={onPress}
        showDivider={false}
        timeLabel="5m ago"
        {...props}
      />
    </GestureHandlerRootView>,
  );
  return { onPress };
}

const ACTIONS = (): NotificationRowActions => ({ archive: jest.fn(), setRead: jest.fn() });

describe('NotificationRow Phase 2', () => {
  beforeEach(() => {
    mockLanguage = 'en';
    mockSwipe.close.mockClear();
  });

  describe('urgent stripe', () => {
    it('shows the warning stripe only while an urgent item is unread', async () => {
      await renderRow(item('u'));
      expect(stripe('u')).toContain('"borderLeftColor":"warning"');
    });

    it('drops the stripe once the urgent item is read', async () => {
      await renderRow(item('r', { isRead: true }));
      expect(stripe('r')).toContain('"borderLeftColor":"transparent"');
      expect(stripe('r')).not.toContain('warning');
    });
  });

  describe('accessibility label', () => {
    it('names unread state, category, wording, reference and time', async () => {
      await renderRow(item('a'));
      expect(screen.getByTestId('activity.notification.a')).toHaveProp(
        'accessibilityLabel',
        'Unread. Needs action. Title a: Message a. CG-2026-0142 · 5m ago.',
      );
    });

    it('uses the server category over the client map', async () => {
      await renderRow(item('a', { isRead: true, category: 'reminder' }));
      expect(screen.getByTestId('activity.notification.a')).toHaveProp(
        'accessibilityLabel',
        'Reminder. Title a: Message a. CG-2026-0142 · 5m ago.',
      );
    });
  });

  describe('localized wording', () => {
    it('renders Tagalog copy for a known key with its params', async () => {
      mockLanguage = 'tl';
      await renderRow(
        item('a', {
          titleKey: 'follow_up_due',
          params: { reference_code: 'CG-2026-0142', target_visit_date: '2026-11-28' },
        }),
      );
      expect(screen.getByText('Kailangan nang balikan: CG-2026-0142')).toBeOnTheScreen();
    });

    it('shows the server text exactly for an unknown key', async () => {
      await renderRow(item('a', { titleKey: 'brand_new', params: { reference_code: 'CG-1' } }));
      expect(screen.getByText('Title a')).toBeOnTheScreen();
      expect(screen.getByText('Message a')).toBeOnTheScreen();
    });
  });

  describe('inline primary action', () => {
    const primary = { id: 'open_assignment', primary: true, target: { type: 'assignment', uuid: ASSIGNMENT } } as const;

    it('shows a button for a known action and routes it through the row press', async () => {
      const notification = item('a', { actions: [primary] });
      const { onPress } = await renderRow(notification);

      const button = screen.getByTestId('activity.notification.a.action');
      expect(button).toHaveProp('accessibilityLabel', 'Open visit');
      await fireEvent.press(button);
      expect(onPress).toHaveBeenCalledWith(notification);
    });

    it('shows no button without a primary action', async () => {
      await renderRow(item('a', { actions: [{ ...primary, primary: false }] }));
      expect(screen.queryByTestId('activity.notification.a.action')).not.toBeOnTheScreen();
    });

    it('does not offer a button that could only end in "not on this phone"', async () => {
      await renderRow(item('a', { actions: [primary] }), { destination: { kind: 'unavailable' } });
      expect(screen.queryByTestId('activity.notification.a.action')).not.toBeOnTheScreen();
    });

    it('keeps the button while the destination is still resolving, so the row does not shift', async () => {
      await renderRow(item('a', { actions: [primary] }), { destination: undefined });
      expect(screen.getByTestId('activity.notification.a.action')).toBeOnTheScreen();
    });

    it('is at least 44pt tall', async () => {
      await renderRow(item('a', { actions: [primary] }));
      const style = JSON.stringify(screen.getByTestId('activity.notification.a.action').props.style);
      expect(style).toContain('"minHeight":44');
    });
  });

  describe('row actions', () => {
    it('shows no menu, swipe or accessibility actions on a server that cannot archive', async () => {
      await renderRow(item('a'));
      expect(screen.queryByTestId('activity.notification.a.menu')).not.toBeOnTheScreen();
      expect(screen.queryByTestId('activity.notification.a.swipe')).not.toBeOnTheScreen();
      expect(screen.getByTestId('activity.notification.a').props.accessibilityActions).toBeUndefined();
    });

    it('offers a 44pt menu button with a labelled, hinted target and wraps the row in a swipe', async () => {
      await renderRow(item('a'), { rowActions: ACTIONS() });
      const menu = screen.getByTestId('activity.notification.a.menu');
      expect(menu).toHaveProp('accessibilityLabel', 'More actions for Title a');
      expect(menu).toHaveProp('accessibilityRole', 'button');
      const style = JSON.stringify(menu.props.style);
      expect(style).toContain('"height":44');
      expect(style).toContain('"width":44');
      expect(screen.getByTestId('activity.notification.a.swipe')).toBeOnTheScreen();
    });

    it('opens the action sheet from the menu button and from a long press', async () => {
      await renderRow(item('a'), { rowActions: ACTIONS() });
      expect(screen.queryByTestId('notifications.action-sheet')).not.toBeOnTheScreen();

      await fireEvent.press(screen.getByTestId('activity.notification.a.menu'));
      expect(screen.getByTestId('notifications.action-sheet')).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId('notifications.action-sheet.cancel'));
      expect(screen.queryByTestId('notifications.action-sheet')).not.toBeOnTheScreen();

      await fireEvent(screen.getByTestId('activity.notification.a'), 'longPress');
      expect(screen.getByTestId('notifications.action-sheet')).toBeOnTheScreen();
    });

    describe('why am I seeing this', () => {
      it('shows the reason and a settings link from the sheet item', async () => {
        const openSettings = jest.fn();
        await renderRow(item('a', { eventType: 'field_validation_assigned' }), {
          rowActions: { ...ACTIONS(), openSettings },
        });
        await fireEvent.press(screen.getByTestId('activity.notification.a.menu'));
        expect(screen.queryByTestId('notifications.action-sheet.why-reason')).not.toBeOnTheScreen();

        await fireEvent.press(screen.getByTestId('notifications.action-sheet.why-item'));
        expect(screen.getByTestId('notifications.action-sheet.why-reason')).toHaveTextContent(
          "You're assigned to visit CG-2026-0142.",
        );

        await fireEvent.press(screen.getByTestId('notifications.action-sheet.settings'));
        expect(openSettings).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId('notifications.action-sheet')).not.toBeOnTheScreen();
      });

      it('words the reason for a farmer and falls back for an unknown event', async () => {
        await renderRow(item('a', { eventType: 'advisory_available' }), {
          audience: 'farmer',
          rowActions: { ...ACTIONS(), openSettings: jest.fn() },
        });
        await fireEvent.press(screen.getByTestId('activity.notification.a.menu'));
        await fireEvent.press(screen.getByTestId('notifications.action-sheet.why-item'));
        expect(screen.getByTestId('notifications.action-sheet.why-reason')).toHaveTextContent(
          "Advice for CG-2026-0142, a case you're linked to as the farmer.",
        );
      });

      it('uses the generic reason for an unknown event type', async () => {
        await renderRow(item('a', { eventType: 'brand_new_event' }), { rowActions: ACTIONS() });
        await fireEvent.press(screen.getByTestId('activity.notification.a.menu'));
        await fireEvent.press(screen.getByTestId('notifications.action-sheet.why-item'));
        expect(screen.getByTestId('notifications.action-sheet.why-reason')).toHaveTextContent(
          "You got this because it's about a case you're linked to.",
        );
        // No settings destination was given, so no link is offered.
        expect(screen.queryByTestId('notifications.action-sheet.settings')).not.toBeOnTheScreen();
      });

      it('offers the same answer as an accessibility action on the row', async () => {
        await renderRow(item('a'), { rowActions: ACTIONS() });
        const row = screen.getByTestId('activity.notification.a');
        expect(row.props.accessibilityActions).toContainEqual({ name: 'why', label: 'Why am I seeing this?' });
        await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'why' } });
        expect(screen.getByTestId('notifications.action-sheet.why-reason')).toBeOnTheScreen();
      });
    });

    it('marks an unread item read from the sheet and an unread-again item unread', async () => {
      const unread = item('a');
      const actions = ACTIONS();
      await renderRow(unread, { rowActions: actions });
      await fireEvent.press(screen.getByTestId('activity.notification.a.menu'));
      expect(screen.getByText('Mark as read')).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId('notifications.action-sheet.toggle-read'));
      expect(actions.setRead).toHaveBeenCalledWith([unread], true);
    });

    it('offers mark as unread for a read item', async () => {
      const read = item('a', { isRead: true });
      const actions = ACTIONS();
      await renderRow(read, { rowActions: actions });
      await fireEvent.press(screen.getByTestId('activity.notification.a.menu'));
      expect(screen.getByText('Mark as unread')).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId('notifications.action-sheet.toggle-read'));
      expect(actions.setRead).toHaveBeenCalledWith([read], false);
    });

    it('archives from the sheet', async () => {
      const notification = item('a');
      const actions = ACTIONS();
      await renderRow(notification, { rowActions: actions });
      await fireEvent.press(screen.getByTestId('activity.notification.a.menu'));
      await fireEvent.press(screen.getByTestId('notifications.action-sheet.archive'));
      expect(actions.archive).toHaveBeenCalledWith([notification]);
    });

    it('swipes right to archive and left to toggle read, closing the row each time', async () => {
      const notification = item('a');
      const actions = ACTIONS();
      await renderRow(notification, { rowActions: actions });

      await act(async () => mockSwipe.onOpen?.('right'));
      expect(actions.archive).toHaveBeenCalledWith([notification]);
      expect(mockSwipe.close).toHaveBeenCalledTimes(1);

      await act(async () => mockSwipe.onOpen?.('left'));
      expect(actions.setRead).toHaveBeenCalledWith([notification], true);
      expect(mockSwipe.close).toHaveBeenCalledTimes(2);
    });

    it('exposes mark read and archive as screen-reader actions', async () => {
      const notification = item('a');
      const actions = ACTIONS();
      await renderRow(notification, { rowActions: actions });
      const row = screen.getByTestId('activity.notification.a');
      expect(row.props.accessibilityActions).toEqual([
        { name: 'toggleRead', label: 'Mark as read' },
        { name: 'archive', label: 'Archive' },
        { name: 'why', label: 'Why am I seeing this?' },
      ]);

      await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'toggleRead' } });
      expect(actions.setRead).toHaveBeenCalledWith([notification], true);
      await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'archive' } });
      expect(actions.archive).toHaveBeenCalledWith([notification]);
    });
  });

  describe('grouped row', () => {
    const newest = item('new', { caseUuid: CASE, isRead: true, createdAt: '2026-11-29T05:00:00.000Z' });
    const older = item('old', { caseUuid: CASE, createdAt: '2026-11-29T04:00:00.000Z' });
    const [group] = groupNotifications([newest, older]);
    const more = [{ notification: older, timeLabel: '1h ago' }];

    it('shows the newest item with "+N more", collapsed, and unread as the OR of the group', async () => {
      await renderRow(newest, { group, more });
      expect(screen.getByText('Title new')).toBeOnTheScreen();
      expect(screen.queryByText('Title old')).not.toBeOnTheScreen();
      expect(screen.getByText('+1 more')).toBeOnTheScreen();
      // The newest is read, but the group still reads unread.
      expect(screen.getByTestId('activity.notification.new')).toHaveProp(
        'accessibilityLabel',
        expect.stringContaining('Unread.'),
      );
    });

    it('expands the rest of the group and collapses it again', async () => {
      const onToggleExpanded = jest.fn();
      await renderRow(newest, { group, more, expanded: true, onToggleExpanded });
      expect(screen.getByText('Title old')).toBeOnTheScreen();
      expect(screen.getByText('Show less')).toBeOnTheScreen();

      await fireEvent.press(screen.getByTestId('activity.notification.new.more'));
      expect(onToggleExpanded).toHaveBeenCalledWith(group.key);
    });

    it('opens an expanded sub-item with its own press', async () => {
      const { onPress } = await renderRow(newest, { group, more, expanded: true });
      await fireEvent.press(screen.getByTestId('activity.notification.old'));
      expect(onPress).toHaveBeenCalledWith(older);
    });

    it('marks every unread item of the group read, and archives them all', async () => {
      const actions = ACTIONS();
      await renderRow(newest, { group, more, rowActions: actions });
      await fireEvent.press(screen.getByTestId('activity.notification.new.menu'));
      await fireEvent.press(screen.getByTestId('notifications.action-sheet.toggle-read'));
      expect(actions.setRead).toHaveBeenCalledWith([older], true);

      await fireEvent.press(screen.getByTestId('activity.notification.new.menu'));
      await fireEvent.press(screen.getByTestId('notifications.action-sheet.archive'));
      expect(actions.archive).toHaveBeenCalledWith([newest, older]);
    });

    it('keeps the "+N more" toggle at least 44pt tall', async () => {
      await renderRow(newest, { group, more });
      const style = JSON.stringify(screen.getByTestId('activity.notification.new.more').props.style);
      expect(style).toContain('"minHeight":44');
    });
  });
});
