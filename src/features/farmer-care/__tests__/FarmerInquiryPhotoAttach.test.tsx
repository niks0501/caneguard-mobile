import { fireEvent, render, screen } from '@testing-library/react-native';

import { FARMER_COPY } from '@/constants/copy';
import { FarmerInquiryPhotoAttach } from '@/features/farmer-care/components/FarmerInquiryPhotoAttach';
import {
  enqueueFarmerInquiryPhoto,
  type FarmerInquiryItem,
  type FarmerInquiryPhotoItem,
} from '@/features/farmer-care/data/farmerCareRepository';

let mockLanguage: 'en' | 'tl' = 'en';
let mockPhoto: FarmerInquiryPhotoItem | null = null;
const mockSyncNow = jest.fn();

jest.mock('expo-crypto', () => ({ randomUUID: () => 'photo-uuid-1' }));
jest.mock('@/database/DatabaseProvider', () => ({ useCaneGuardDatabase: () => ({ mock: 'db' }) }));
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY[mockLanguage],
}));
jest.mock('@/features/farmer-care/hooks/useFarmerCare', () => ({
  useFarmerCare: () => ({ ownerIdentity: 'owner-1', syncNow: mockSyncNow }),
  useInquiryPhoto: () => mockPhoto,
}));
jest.mock('@/features/farmer-care/data/farmerCareRepository', () => ({
  ...jest.requireActual('@/features/farmer-care/data/farmerCareRepository'),
  enqueueFarmerInquiryPhoto: jest.fn(),
}));

const enqueue = jest.mocked(enqueueFarmerInquiryPhoto);

const inquiry: FarmerInquiryItem = {
  id: 'req-1', scanRecordId: 'scan-1', scanChainId: 'scan-1', barangay: 'Aga', landmark: null, concern: null,
  aiLabel: 'smut', aiConfidencePercent: 91, syncStatus: 'synced', remoteId: 'remote-1', remoteStatus: 'reviewing',
  replies: [], lastSyncErrorCode: null, createdAt: '2026-11-28T02:00:00.000Z',
};

const photo = (patch: Partial<FarmerInquiryPhotoItem>): FarmerInquiryPhotoItem => ({
  id: 'p1', inquiryId: 'req-1', scanRecordId: 'scan-2', syncStatus: 'pending', lastSyncErrorCode: null,
  createdAt: '2026-11-28T03:00:00.000Z', ...patch,
});

describe('FarmerInquiryPhotoAttach', () => {
  beforeEach(() => {
    mockLanguage = 'en';
    mockPhoto = null;
    mockSyncNow.mockReset();
    enqueue.mockReset();
  });

  it('offers to add a later Check again photo to an open request, saves it and sends it', async () => {
    await render(<FarmerInquiryPhotoAttach inquiry={inquiry} scanId="scan-2" />);
    expect(screen.getByText(FARMER_COPY.en.care.photo.hint)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('farmer-care.photo.add'));

    expect(enqueue).toHaveBeenCalledWith(
      { mock: 'db' },
      expect.objectContaining({ id: 'photo-uuid-1', ownerIdentity: 'owner-1', inquiryId: 'req-1', scanRecordId: 'scan-2' }),
    );
    expect(mockSyncNow).toHaveBeenCalledTimes(1);
  });

  it('says so in plain words when the photo could not be saved', async () => {
    enqueue.mockImplementation(() => {
      throw new Error('not open');
    });
    await render(<FarmerInquiryPhotoAttach inquiry={inquiry} scanId="scan-2" />);
    await fireEvent.press(screen.getByTestId('farmer-care.photo.add'));

    expect(screen.getByTestId('farmer-care.photo.save-failed')).toHaveTextContent(FARMER_COPY.en.care.photo.addFailed);
    expect(mockSyncNow).not.toHaveBeenCalled();
  });

  it('shows nothing for the request\'s own photo', async () => {
    await render(<FarmerInquiryPhotoAttach inquiry={inquiry} scanId="scan-1" />);
    expect(screen.queryByTestId('farmer-care.photo')).toBeNull();
    expect(screen.queryByTestId('farmer-care.photo.status')).toBeNull();
  });

  it('shows nothing once the office has answered and no photo was added', async () => {
    await render(<FarmerInquiryPhotoAttach inquiry={{ ...inquiry, remoteStatus: 'replied' }} scanId="scan-2" />);
    expect(screen.queryByTestId('farmer-care.photo')).toBeNull();
  });

  it.each([
    [{ syncStatus: 'pending' }, 'pending'],
    [{ syncStatus: 'syncing' }, 'pending'],
    [{ syncStatus: 'synced' }, 'sent'],
    [{ syncStatus: 'failed', lastSyncErrorCode: 'PHOTO_LIMIT' }, 'limit'],
    [{ syncStatus: 'failed', lastSyncErrorCode: 'INQUIRY_CLOSED' }, 'closed'],
    [{ syncStatus: 'failed', lastSyncErrorCode: 'IMAGE_MISSING' }, 'failed'],
  ] as const)('reads %j as "%s", in English and in Tagalog', async (state, key) => {
    mockPhoto = photo(state);
    await render(<FarmerInquiryPhotoAttach inquiry={inquiry} scanId="scan-2" />);
    expect(screen.getByTestId('farmer-care.photo.status')).toHaveTextContent(FARMER_COPY.en.care.photo[key]);
    expect(screen.queryByTestId('farmer-care.photo.add')).toBeNull();
    await screen.unmount();

    mockLanguage = 'tl';
    await render(<FarmerInquiryPhotoAttach inquiry={inquiry} scanId="scan-2" />);
    expect(screen.getByTestId('farmer-care.photo.status')).toHaveTextContent(FARMER_COPY.tl.care.photo[key]);
  });
});
