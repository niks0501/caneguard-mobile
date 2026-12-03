import { fireEvent, render, screen } from '@testing-library/react-native';

import { HomeAttentionCard } from '@/features/activity/components/HomeAttentionCard';
import {
  buildNeedsAttention,
  type NeedsAttentionItem,
} from '@/features/activity/domain/needsAttention';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

const noop = () => undefined;

const UNREAD_UPDATE: MobileNotification = {
  id: '6f1b1c0e-1111-4111-8111-111111111111',
  ownerIdentity: 'owner-1',
  eventType: 'office_review_completed',
  title: 'Office review completed',
  message: 'CG-2026-0002 was reviewed by the office.',
  caseUuid: 'case-2',
  referenceCode: 'CG-2026-0002',
  assignmentUuid: null,
  content: null,
  advisory: null,
  isRead: false,
  readAt: null,
  createdAt: '2026-09-10T00:00:00.000Z',
  cachedAt: '2026-09-10T00:00:00.000Z',
};

function visit(id: string, referenceCode: string): NeedsAttentionItem {
  return {
    bucket: 'today',
    destination: { kind: 'assignment', assignmentId: `assign-${id}` },
    id,
    kind: 'assignment',
    message: 'Mabini · submitted by Ana Reporter',
    meta: 'Visit due today',
    place: 'Mabini',
    referenceCode,
    title: `Field visit for ${referenceCode}`,
  };
}

function renderCard(items: NeedsAttentionItem[], onOpenItem = noop) {
  return render(
    <HomeAttentionCard
      items={items}
      onOpenItem={onOpenItem}
      onSeeAll={noop}
      total={items.length}
    />,
  );
}

describe('HomeAttentionCard', () => {
  it('shows what the office asked for on a detail-request row, not only the place', async () => {
    const request: NeedsAttentionItem = {
      destination: { kind: 'detail_request', requestUuid: 'req-1' },
      id: 'detail-request-req-1',
      kind: 'detail_request',
      message: 'CG-2026-0003 · Brgy. Mabini · variety, crop age',
      meta: 'Add details',
      place: 'Mabini',
      referenceCode: 'CG-2026-0003',
      title: 'Office needs 2 details',
      tone: 'whisper',
    };
    await renderCard([request]);

    expect(screen.getByText('Office needs 2 details')).toBeOnTheScreen();
    expect(screen.getByText('CG-2026-0003 · Brgy. Mabini · variety, crop age')).toBeOnTheScreen();
    expect(screen.getByText('Add details')).toBeOnTheScreen();
  });

  it('keeps two visits in the same barangay distinguishable by their case reference', async () => {
    await renderCard([visit('assignment-1', 'CG-2026-0001'), visit('assignment-2', 'CG-2026-0002')]);

    expect(screen.getAllByText('Mabini')).toHaveLength(2);
    expect(screen.getAllByText('Visit due today')).toHaveLength(2);
    expect(screen.getByText('CG-2026-0001')).toBeOnTheScreen();
    expect(screen.getByText('CG-2026-0002')).toBeOnTheScreen();
  });

  it('shows why an office update cannot be opened on this device', async () => {
    const onOpenItem = jest.fn();
    await renderCard(
      buildNeedsAttention({
        assignments: [],
        destinations: new Map(),
        notifications: [UNREAD_UPDATE],
        pendingUploadCount: 0,
        syncErrorMessage: null,
        today: '2026-09-15',
      }).items,
      onOpenItem,
    );

    expect(screen.getByText('Office review completed')).toBeOnTheScreen();
    expect(screen.getByText('CG-2026-0002 was reviewed by the office.')).toBeOnTheScreen();
    expect(screen.getByText('Not on this phone: open on the web')).toBeOnTheScreen();

    await fireEvent.press(
      screen.getByTestId('home.attention.notification-6f1b1c0e-1111-4111-8111-111111111111'),
    );
    expect(onOpenItem).not.toHaveBeenCalled();
  });

  it('opens an office update that can be read here and shows its case reference', async () => {
    const item: NeedsAttentionItem = {
      destination: { kind: 'field_report', scanRecordId: 'scan-1' },
      id: 'notification-2',
      kind: 'notification',
      message: 'CG-2026-0003 was reviewed by the office.',
      meta: 'CG-2026-0003',
      title: 'Office review completed',
    };
    const onOpenItem = jest.fn();
    await renderCard([item], onOpenItem);

    expect(screen.getByText('CG-2026-0003')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('home.attention.notification-2'));
    expect(onOpenItem).toHaveBeenCalledWith(item);
  });
});

describe('unfinished draft rows', () => {
  it('shows all drafts above up next without consuming its row limit', async () => {
    const drafts: NeedsAttentionItem[] = [
      { id: 'report', kind: 'draft', destination: { kind: 'field_report', scanRecordId: 'r' }, title: 'Finish report', message: 'Not finished', meta: 'Saved' },
      { id: 'visit', kind: 'draft', destination: { kind: 'assignment', assignmentId: 'v' }, title: 'Finish visit', message: 'Not finished', meta: 'Saved' },
      { id: 'plot', kind: 'draft', destination: { kind: 'field_survey', surveyId: 'p' }, title: 'Finish plot', message: 'Not finished', meta: 'Saved' },
    ];
    const onOpen = jest.fn();
    const view = await renderCard([...drafts, visit('1', 'CG-1'), visit('2', 'CG-2'), visit('3', 'CG-3')], onOpen);
    const sections = view.getByTestId('home.needs-attention').children;
    expect(sections.indexOf(view.getByTestId('home.unfinished'))).toBeLessThan(
      sections.indexOf(view.getByTestId('home.up-next')),
    );
    for (const draft of drafts) {
      await fireEvent.press(view.getByTestId(`home.attention.${draft.id}`));
      expect(onOpen).toHaveBeenCalledWith(draft);
    }
    expect(view.getByText('CG-1')).toBeOnTheScreen();
    expect(view.getByText('CG-2')).toBeOnTheScreen();
    expect(view.queryByText('CG-3')).toBeNull();
    expect(view.getByText('See all 3 in Activity')).toBeOnTheScreen();
  });

  it('names the draft "Not finished" and opens the resume destination on one tap', async () => {
    const draft: NeedsAttentionItem = {
      destination: { kind: 'field_report', scanRecordId: 'scan-1' },
      id: 'draft-report-scan-1',
      kind: 'draft',
      message: 'Not finished',
      meta: 'Not finished · saved on this device',
      place: 'Lumbangan',
      title: 'Finish your field report',
    };
    const onOpenItem = jest.fn();
    const view = await renderCard([draft], onOpenItem);

    expect(view.getByText('Not finished')).toBeOnTheScreen();
    expect(view.getByText('Finish your field report')).toBeTruthy();
    expect(view.getByText('Not finished · saved on this device')).toBeTruthy();
    await fireEvent.press(view.getByTestId('home.attention.draft-report-scan-1'));
    expect(onOpenItem).toHaveBeenCalledWith(draft);
  });
});

