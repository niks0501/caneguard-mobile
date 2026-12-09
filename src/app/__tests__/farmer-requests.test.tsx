import { act, render, screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import type { DatabaseSync } from 'node:sqlite';

import FarmerRequestsScreen from '@/app/farmer-requests';
import type { CaneGuardDatabase } from '@/database/database';
import { clearLocalDataForOwner } from '@/database/localDataLifecycle';
import { syncFarmerCare, type FarmerCareApi } from '@/features/farmer-care/services/syncFarmerCare';
import { fetchFarmerInquiries, fetchFarmerInquiry } from '@/features/farmer-care/api/farmerCareApi';
import { cacheRemoteFarmerInquiry, listFarmerInquiries } from '@/features/farmer-care/data/farmerCareRepository';
import { parseNotificationServerFields } from '@/features/notifications/api/parseNotificationServerFields';
import { listCachedMobileNotifications, replaceCachedMobileNotifications } from '@/features/notifications/data/notificationCacheRepository';
import { farmerInquiryRoute } from '@/features/notifications/domain/farmerInquiryRoute';
import { FARMER_A, openFarmerTestDatabase } from '../../../test/farmerCareTestDatabase';

let mockDatabase: CaneGuardDatabase;
let native: DatabaseSync;
let mockFarmerGrace = false;
const target = '8400404f-cedd-4e16-9287-9c14c1602490';
const other = 'cfa167ae-c920-49ad-b81d-7358e28d822f';

jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY.en,
  useOptionalLanguage: () => 'en',
}));
jest.mock('@/database/DatabaseProvider', () => ({ useCaneGuardDatabase: () => mockDatabase }));
jest.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => ({ session: { token: 'test-token' }, farmerOfflineGrace: mockFarmerGrace }) }));
jest.mock('@/features/auth/components/FarmerGraceSignInButton', () => ({ FarmerGraceSignInButton: () => null }));
jest.mock('@/features/farmer-care/hooks/useFarmerCare', () => ({
  useFarmerCare: () => {
    const { useSyncRecordsRevision } = jest.requireActual('@/features/sync/hooks/useSyncRecordsRevision');
    useSyncRecordsRevision();
    const { listFarmerInquiries: readInquiries } = jest.requireActual('@/features/farmer-care/data/farmerCareRepository');
    const { FARMER_A: owner } = jest.requireActual('../../../test/farmerCareTestDatabase');
    return { inquiries: readInquiries(mockDatabase, owner), isFarmer: true, ownerIdentity: owner };
  },
}));
jest.mock('@/features/farmer-care/api/farmerCareApi', () => ({ fetchFarmerInquiry: jest.fn(), fetchFarmerInquiries: jest.fn() }));

beforeEach(() => {
  ({ database: mockDatabase, native } = openFarmerTestDatabase());
  jest.clearAllMocks();
  mockFarmerGrace = false;
});
afterEach(() => native.close());

it('opens the uncached request named by a cached inquiry alert and displays its reply (CAW-132)', async () => {
  cacheRemoteFarmerInquiry(mockDatabase, FARMER_A, { remoteId: other, clientUuid: null, status: 'replied', replies: [] }, '2026-12-08T02:00:00Z');
  const fields = parseNotificationServerFields({ actions: [{ id: 'open_inquiry', primary: true, target: { type: 'inquiry', uuid: target } }] });
  await replaceCachedMobileNotifications(mockDatabase, FARMER_A, [{
    id: '0cfd13e3-2496-46e9-8a56-5c7b89ad013a', eventType: 'farmer_inquiry_reply',
    title: 'Office reply', message: 'Your request has a reply.', caseUuid: null, referenceCode: null,
    assignmentUuid: null, content: null, advisory: null, isRead: false, readAt: null,
    createdAt: '2026-12-08T02:00:00Z', ...fields,
  }], '2026-12-08T02:00:00Z');
  const [alert] = await listCachedMobileNotifications(mockDatabase, FARMER_A);
  const route = farmerInquiryRoute(alert);
  expect(route?.params.id).toBe(target);
  (useLocalSearchParams as jest.Mock).mockReturnValue(route?.params);
  jest.mocked(fetchFarmerInquiry).mockResolvedValue({ remoteId: target, clientUuid: null, status: 'replied', replies: [
    { id: 'reply-1', kind: 'note', body: 'Check the nearby shoots after rain.', advisoryTitle: null, advisoryContent: null, officerNote: null, createdAt: null },
  ] });
  await render(<FarmerRequestsScreen />);
  await waitFor(() => expect(screen.getByText('Check the nearby shoots after rain.')).toBeOnTheScreen());
  expect(fetchFarmerInquiry).toHaveBeenCalledWith(target, 'test-token');
  expect(listFarmerInquiries(mockDatabase, FARMER_A)).toHaveLength(2);
});

it('keeps server-backed request history hidden during personal-scan grace (CAW-132)', async () => {
  cacheRemoteFarmerInquiry(mockDatabase, FARMER_A, { remoteId: target, clientUuid: null, status: 'replied', replies: [{ id: 'reply-1', kind: 'note', body: 'Check the nearby shoots after rain.', advisoryTitle: null, advisoryContent: null, officerNote: null, createdAt: null }] }, '2026-12-08T02:00:00Z');
  mockFarmerGrace = true;
  (useLocalSearchParams as jest.Mock).mockReturnValue({ id: target });
  await render(<FarmerRequestsScreen />);
  expect(screen.queryByText('Check the nearby shoots after rain.')).toBeNull();
  expect(fetchFarmerInquiry).not.toHaveBeenCalled();
});

it('does not restore requests when real local removal overtakes list and detail reads (CAW-132)', async () => {
  (useLocalSearchParams as jest.Mock).mockReturnValue({ id: target });
  let finishDetail!: (item: Awaited<ReturnType<typeof fetchFarmerInquiry>>) => void;
  let finishList!: (items: Awaited<ReturnType<FarmerCareApi['fetchInquiries']>>) => void;
  jest.mocked(fetchFarmerInquiry).mockReturnValue(new Promise((resolve) => { finishDetail = resolve; }));
  const api: FarmerCareApi = { submit: jest.fn(), submitPhoto: jest.fn(), fetchInquiry: jest.fn(), fetchAdvisories: jest.fn(), fetchInquiries: jest.fn(() => new Promise((resolve) => { finishList = resolve; })) };
  const list = syncFarmerCare({ database: mockDatabase, ownerIdentity: FARMER_A, token: 'test-token', api });
  await render(<FarmerRequestsScreen />);
  await waitFor(() => expect(fetchFarmerInquiry).toHaveBeenCalled());
  await act(async () => { await clearLocalDataForOwner(mockDatabase, FARMER_A); });
  const remote = { remoteId: target, clientUuid: null, status: 'replied', replies: [] };
  await act(async () => { finishList([{ ...remote, remoteId: other }]); finishDetail(remote); await list; });
  expect(listFarmerInquiries(mockDatabase, FARMER_A)).toEqual([]);
});

it('keeps cached content visible and offers retry when a detail refresh fails (CAW-132)', async () => {
  cacheRemoteFarmerInquiry(mockDatabase, FARMER_A, { remoteId: target, clientUuid: null, status: 'replied', replies: [{ id: 'reply-1', kind: 'note', body: 'Check the nearby shoots after rain.', advisoryTitle: null, advisoryContent: null, officerNote: null, createdAt: null }] }, '2026-12-08T02:00:00Z');
  (useLocalSearchParams as jest.Mock).mockReturnValue({ id: target });
  jest.mocked(fetchFarmerInquiry).mockRejectedValue(new Error('offline'));
  await render(<FarmerRequestsScreen />);
  await waitFor(() => expect(screen.getByText('This request is not available. Check your connection and try again.')).toBeOnTheScreen());
  expect(screen.getByText('Check the nearby shoots after rain.')).toBeOnTheScreen();
  expect(screen.getByText('Try again')).toBeOnTheScreen();
});

it('does not claim an empty history while its initial list is still loading (CAW-132)', async () => {
  (useLocalSearchParams as jest.Mock).mockReturnValue({});
  let finish!: (items: Awaited<ReturnType<typeof fetchFarmerInquiries>>) => void;
  jest.mocked(fetchFarmerInquiries).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  await render(<FarmerRequestsScreen />);
  expect(screen.queryByText('You have no requests yet.')).toBeNull();
  finish([]);
  await waitFor(() => expect(screen.getByText('You have no requests yet.')).toBeOnTheScreen());
});
