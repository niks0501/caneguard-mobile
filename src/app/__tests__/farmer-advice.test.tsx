import { fireEvent, render, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import FarmerAdviceScreen from '@/app/farmer-advice';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import {
  OfficeUpdatesInboxProvider,
  type OfficeUpdatesInboxValue,
} from '@/features/notifications/providers/OfficeUpdatesProvider';

let mockLanguage: 'en' | 'tl' = 'en';
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY[mockLanguage],
  useOptionalLanguage: () => mockLanguage,
}));

function notification(overrides: Partial<MobileNotification> = {}): MobileNotification {
  return {
    advisory: null,
    assignmentUuid: null,
    cachedAt: '2026-08-13T12:00:00.000Z',
    caseUuid: 'case-1',
    content: null,
    createdAt: '2026-08-13T12:00:00.000Z',
    eventType: 'advisory_available',
    id: 'n-1',
    isRead: false,
    message: 'The office has advice for your farm (CG-2026-0001). Tap to read.',
    ownerIdentity: 'o',
    readAt: null,
    referenceCode: 'CG-2026-0001',
    title: 'Advice from the office',
    ...overrides,
  };
}

async function renderPage(notifications: MobileNotification[], id: string | undefined = 'n-1') {
  (useLocalSearchParams as jest.Mock).mockReturnValue(id ? { id } : {});
  const refresh = jest.fn(async () => true);
  const value = {
    archive: jest.fn(),
    audience: 'farmer',
    capable: true,
    destinations: new Map(),
    errorMessage: null,
    markAllRead: jest.fn(),
    markRead: jest.fn(),
    notifications,
    onNotificationPress: jest.fn(),
    partial: false,
    readActionError: null,
    refresh,
    refreshing: false,
    registerInboxScreen: jest.fn(() => jest.fn()),
    setRead: jest.fn(),
    syncBefore: null,
    unarchive: jest.fn(),
  } as unknown as OfficeUpdatesInboxValue;
  await render(
    <OfficeUpdatesInboxProvider value={value}>
      <FarmerAdviceScreen />
    </OfficeUpdatesInboxProvider>,
  );
  return { refresh };
}

describe('FarmerAdviceScreen', () => {
  beforeEach(() => {
    mockLanguage = 'en';
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
  });

  it('shows the advice title, advice text and the reference code', async () => {
    await renderPage([
      notification({
        advisory: {
          code: 'ADV-1',
          content: 'Remove affected leaves and keep the field dry.',
          selectedAt: '2026-08-13T12:00:00.000Z',
          status: 'validated',
          title: 'Rust care',
          uuid: 'adv-1',
        },
      }),
    ]);
    expect(screen.getByTestId('farmer-advice.title')).toHaveTextContent('Rust care');
    expect(screen.getByTestId('farmer-advice.body')).toHaveTextContent(
      'Remove affected leaves and keep the field dry.',
    );
    expect(screen.getByTestId('farmer-advice.reference')).toHaveTextContent('CG-2026-0001');
    // Never the advisory code, and nothing that leads to a case or visit screen.
    expect(screen.queryByText('ADV-1')).not.toBeOnTheScreen();
    expect(screen.queryByText(/visit/i)).not.toBeOnTheScreen();
  });

  it('shows the message and the reference code when the payload has no advice text', async () => {
    await renderPage([
      notification({
        eventType: 'office_review_completed',
        message: 'The office finished its review of CG-2026-0001.',
        title: 'The office finished checking',
      }),
    ]);
    expect(screen.getByTestId('farmer-advice.title')).toHaveTextContent(/finished/i);
    expect(screen.getByTestId('farmer-advice.body')).toHaveTextContent(
      'The office finished its review of CG-2026-0001.',
    );
    expect(screen.getByTestId('farmer-advice.reference')).toHaveTextContent('CG-2026-0001');
  });

  it('uses the office message when advice text is only in `content`', async () => {
    await renderPage([notification({ content: 'Spray in the morning.' })]);
    expect(screen.getByTestId('farmer-advice.body')).toHaveTextContent('Spray in the morning.');
  });

  it('explains an update that is gone and offers a way out, in Tagalog too', async () => {
    mockLanguage = 'tl';
    const { refresh } = await renderPage([], 'missing');
    expect(screen.getByText('Hindi makita ang update')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Subukan muli'));
    expect(refresh).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('farmer-advice.back-to-updates'));
    expect(router.replace).toHaveBeenCalledWith('/notifications');
  });

  it('renders Tagalog chrome while keeping the office text as written', async () => {
    mockLanguage = 'tl';
    await renderPage([notification({ title: 'May payo mula sa opisina', message: 'Isinulat ng opisina.' })]);
    expect(screen.getByText('Payo mula sa opisina')).toBeOnTheScreen();
    expect(screen.getByText('Reference code')).toBeOnTheScreen();
    expect(screen.getByTestId('farmer-advice.body')).toHaveTextContent('Isinulat ng opisina.');
  });
});
