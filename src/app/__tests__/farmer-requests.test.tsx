import { render, screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';

import FarmerRequestsScreen from '@/app/farmer-requests';
import { fetchFarmerInquiry } from '@/features/farmer-care/api/farmerCareApi';
import { cacheRemoteFarmerInquiry } from '@/features/farmer-care/data/farmerCareRepository';
import { useFarmerCare } from '@/features/farmer-care/hooks/useFarmerCare';

jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY.en,
  useOptionalLanguage: () => 'en',
}));
jest.mock('@/database/DatabaseProvider', () => ({ useCaneGuardDatabase: () => ({}) }));
jest.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => ({ session: { token: 'test-token' } }) }));
jest.mock('@/features/farmer-care/hooks/useFarmerCare', () => ({ useFarmerCare: jest.fn() }));
jest.mock('@/features/farmer-care/api/farmerCareApi', () => ({ fetchFarmerInquiry: jest.fn() }));
jest.mock('@/features/farmer-care/data/farmerCareRepository', () => ({ cacheRemoteFarmerInquiry: jest.fn() }));

const inquiry = {
  id: 'local-1', remoteId: '8400404f-cedd-4e16-9287-9c14c1602490', remoteStatus: 'replied',
  syncStatus: 'synced', barangay: 'Aga', createdAt: '2026-12-08T02:00:00Z',
  replies: [{ id: 'reply-1', kind: 'note', body: 'Check the nearby shoots after rain.', advisoryTitle: null, createdAt: null }],
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(fetchFarmerInquiry).mockResolvedValue({ remoteId: inquiry.remoteId, clientUuid: null, status: 'replied', replies: [] });
  jest.mocked(useFarmerCare).mockReturnValue({ inquiries: [inquiry], isFarmer: true, ownerIdentity: 'owner-1', syncNow: jest.fn() } as never);
});

it('shows the reply of the request named by the alert, even without a local scan', async () => {
  (useLocalSearchParams as jest.Mock).mockReturnValue({ id: inquiry.remoteId });
  await render(<FarmerRequestsScreen />);
  expect(screen.getByText('Check the nearby shoots after rain.')).toBeOnTheScreen();
  await waitFor(() => expect(fetchFarmerInquiry).toHaveBeenCalledWith(inquiry.remoteId, 'test-token'));
});

it('loads the owner-scoped detail when the alert request is not cached', async () => {
  jest.mocked(useFarmerCare).mockReturnValue({ inquiries: [], isFarmer: true, ownerIdentity: 'owner-1', syncNow: jest.fn() } as never);
  (useLocalSearchParams as jest.Mock).mockReturnValue({ id: inquiry.remoteId });
  await render(<FarmerRequestsScreen />);
  await waitFor(() => expect(cacheRemoteFarmerInquiry).toHaveBeenCalledWith(expect.anything(), 'owner-1', expect.objectContaining({ remoteId: inquiry.remoteId }), expect.any(String)));
});
