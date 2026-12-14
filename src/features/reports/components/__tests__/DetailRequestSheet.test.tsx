import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import FieldReportDetailRequestRoute from '@/app/field-report-detail-request';
import { DetailRequestCard } from '@/features/reports/components/DetailRequestCard';
import { saveDetailResponse } from '@/features/reports/data/fieldReportDetailResponseRepository';
import { useDetailRequests } from '@/features/reports/hooks/useDetailRequests';
import type { CachedDetailRequest } from '@/features/reports/domain/detailRequestTypes';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'client-uuid-1' }));
jest.mock('@/database/DatabaseProvider', () => ({
  EMPTY_DATABASE: Symbol('empty'),
  useCaneGuardDatabase: () => ({ fake: true }),
}));
jest.mock('@/features/auth/providers/AuthProvider', () => {
  const { createContext } = jest.requireActual('react');
  return { AuthContext: createContext({ session: { user: { uuid: 'owner-1' } } }) };
});
jest.mock('@/features/sync/hooks/useSync', () => ({
  useSync: () => ({ isOnline: false, syncNow: jest.fn().mockResolvedValue(null) }),
}));
jest.mock('@/features/reports/hooks/useDetailRequests', () => ({ useDetailRequests: jest.fn() }));
jest.mock('@/features/reports/data/fieldReportDetailResponseRepository', () => ({
  saveDetailResponse: jest.fn(),
}));

const mockParams = jest.mocked(useLocalSearchParams);
const mockHook = jest.mocked(useDetailRequests);
const mockSave = jest.mocked(saveDetailResponse);
const mockBack = router.back as jest.Mock;

const request: CachedDetailRequest = {
  answeredAt: null,
  barangay: 'Lumbangan',
  fields: ['crop_age', 'sugarcane_variety'],
  message: 'Age decides if this is early smut.',
  referenceCode: 'CG-0142',
  reportClientId: 'report-1',
  reportRemoteId: 'remote-1',
  requestedAt: '2026-09-20T10:04:00.000Z',
  status: 'open',
  uuid: 'request-1',
};

function snapshot(overrides: Partial<ReturnType<typeof useDetailRequests>> = {}) {
  mockHook.mockReturnValue({ ready: true, requests: [request], responses: [], unanswered: [request], ...overrides });
}

describe('DetailRequestSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams.mockReturnValue({ requestUuid: 'request-1' });
    snapshot();
  });

  it('asks only the requested fields, with the office note and hints', async () => {
    await render(<FieldReportDetailRequestRoute />);
    expect(screen.getByRole('header', { name: 'Add details for CG-0142' })).toBeOnTheScreen();
    expect(screen.getByTestId('detail-request.crop_age-input')).toBeOnTheScreen();
    expect(screen.getByTestId('detail-request.sugarcane_variety-input')).toBeOnTheScreen();
    expect(screen.queryByTestId('detail-request.cane_class-input')).toBeNull();
    expect(screen.getByText('“Age decides if this is early smut.”')).toBeOnTheScreen();
    expect(screen.getByText("Saved on this phone. Sends when you're online.")).toBeOnTheScreen();
    expect(screen.getByText('Send to office')).toBeOnTheScreen();
  });

  it('will not send until every field has a value or "Planter doesn\'t know"', async () => {
    await render(<FieldReportDetailRequestRoute />);
    await fireEvent.changeText(screen.getByTestId('detail-request.crop_age-input'), '7 months');
    await fireEvent.press(screen.getByTestId('detail-request.submit'));
    expect(mockSave).not.toHaveBeenCalled();
    expect(screen.getByTestId('detail-request.sugarcane_variety-error')).toBeOnTheScreen();
  });

  it('saves one value and one "doesn\'t know" on the phone, then shows Waiting to send', async () => {
    mockSave.mockResolvedValue({
      answers: { crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } },
      createdAt: '2026-09-20T11:00:00.000Z',
      id: 'client-uuid-1',
      lastSyncAttemptAt: null,
      lastSyncErrorCode: null,
      lastSyncedAt: null,
      ownerIdentity: 'owner-1',
      reportRemoteId: 'remote-1',
      requestUuid: 'request-1',
      syncAttemptCount: 0,
      syncStatus: 'pending',
      updatedAt: '2026-09-20T11:00:00.000Z',
    });
    await render(<FieldReportDetailRequestRoute />);
    await fireEvent.changeText(screen.getByTestId('detail-request.crop_age-input'), ' 7 months ');
    await fireEvent.press(screen.getByTestId('detail-request.sugarcane_variety-unknown'));
    await fireEvent.press(screen.getByTestId('detail-request.submit'));

    await waitFor(() => expect(screen.getByTestId('detail-request.state')).toBeOnTheScreen());
    expect(mockSave).toHaveBeenCalledWith(
      { fake: true },
      {
        answers: { crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } },
        id: 'client-uuid-1',
        ownerIdentity: 'owner-1',
        request,
      },
    );
    expect(screen.getByTestId('detail-request.state')).toHaveTextContent('Waiting to send');
    expect(screen.getByText("Planter doesn't know")).toBeOnTheScreen();
  });

  it('shows Sent once the outbox row is synced', async () => {
    snapshot({
      responses: [
        {
          answers: { crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } },
          createdAt: '2026-09-20T11:00:00.000Z',
          id: 'c1',
          lastSyncAttemptAt: '2026-09-20T11:01:00.000Z',
          lastSyncErrorCode: null,
          lastSyncedAt: '2026-09-20T11:01:00.000Z',
          ownerIdentity: 'owner-1',
          reportRemoteId: 'remote-1',
          requestUuid: 'request-1',
          syncAttemptCount: 1,
          syncStatus: 'synced',
          updatedAt: '2026-09-20T11:01:00.000Z',
        },
      ],
    });
    await render(<FieldReportDetailRequestRoute />);
    expect(screen.getByTestId('detail-request.state')).toHaveTextContent('Sent');
  });

  it('says the office no longer needs it, calmly, when the request was closed', async () => {
    snapshot({
      responses: [
        {
          answers: { crop_age: { value: '7 months' }, sugarcane_variety: { unknown: true } },
          createdAt: '2026-09-20T11:00:00.000Z',
          id: 'c1',
          lastSyncAttemptAt: '2026-09-20T11:01:00.000Z',
          lastSyncErrorCode: 'REQUEST_CLOSED',
          lastSyncedAt: '2026-09-20T11:01:00.000Z',
          ownerIdentity: 'owner-1',
          reportRemoteId: 'remote-1',
          requestUuid: 'request-1',
          syncAttemptCount: 1,
          syncStatus: 'synced',
          updatedAt: '2026-09-20T11:01:00.000Z',
        },
      ],
    });
    await render(<FieldReportDetailRequestRoute />);
    expect(screen.getByTestId('detail-request.closed')).toHaveTextContent('The office no longer needs this');
    expect(screen.getByText('Your answers stay saved on this phone.')).toBeOnTheScreen();
    expect(screen.queryByTestId('detail-request.state')).toBeNull();
  });

  it('closes on Cancel', async () => {
    await render(<FieldReportDetailRequestRoute />);
    await fireEvent.press(screen.getByText('Cancel'));
    expect(mockBack).toHaveBeenCalled();
  });
});

describe('DetailRequestCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    snapshot();
  });

  it('shows the fields, the office note and an Add details button that opens the sheet', async () => {
    await render(<DetailRequestCard reportClientId="report-1" reportRemoteId="remote-1" />);
    expect(screen.getByText('The office asked for details')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.detail-request-fields')).toHaveTextContent('Crop age · Sugarcane variety');
    expect(screen.getByText('“Age decides if this is early smut.”')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('field-report.detail-request-add'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/field-report-detail-request',
      params: { requestUuid: 'request-1' },
    });
  });

  it('is gone once the request is answered, withdrawn or closed, or belongs to another report', async () => {
    snapshot({ unanswered: [] });
    await render(<DetailRequestCard reportClientId="report-1" reportRemoteId="remote-1" />);
    expect(screen.queryByTestId('field-report.detail-request-card')).toBeNull();

    snapshot();
    await render(<DetailRequestCard reportClientId="other" reportRemoteId="other-remote" />);
    expect(screen.queryByTestId('field-report.detail-request-card')).toBeNull();
  });
});
