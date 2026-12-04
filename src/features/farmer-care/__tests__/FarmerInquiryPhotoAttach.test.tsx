import { fireEvent, render, screen } from '@testing-library/react-native';

import { FARMER_COPY } from '@/constants/copy';
import { FarmerInquiryPhotoAttach } from '@/features/farmer-care/components/FarmerInquiryPhotoAttach';
import {
  deleteUnsentFarmerInquiryPhoto,
  enqueueFarmerInquiryPhoto,
  retryFarmerInquiryPhoto,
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
  retryFarmerInquiryPhoto: jest.fn(),
  deleteUnsentFarmerInquiryPhoto: jest.fn(),
}));

const enqueue = jest.mocked(enqueueFarmerInquiryPhoto);
const retry = jest.mocked(retryFarmerInquiryPhoto);
const dismiss = jest.mocked(deleteUnsentFarmerInquiryPhoto);

const inquiry: FarmerInquiryItem = {
  id: 'req-1', scanRecordId: 'scan-1', scanChainId: 'scan-1', barangay: 'Aga', landmark: null, concern: null,
  aiLabel: 'smut', aiConfidencePercent: 91, syncStatus: 'synced', remoteId: 'remote-1', remoteStatus: 'reviewing',
  replies: [], lastSyncErrorCode: null, photoRefusalCode: null, createdAt: '2026-11-28T02:00:00.000Z',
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
    retry.mockReset();
    dismiss.mockReset();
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
    [{ syncStatus: 'failed', lastSyncErrorCode: 'INQUIRY_GONE' }, 'gone'],
    [{ syncStatus: 'failed', lastSyncErrorCode: 'IMAGE_MISSING' }, 'failed'],
  ] as const)('reads %j as "%s", in English and in Tagalog', async (state, key) => {
    mockPhoto = photo(state);
    await render(<FarmerInquiryPhotoAttach inquiry={inquiry} scanId="scan-2" />);
    expect(screen.getByTestId('farmer-care.photo.message')).toHaveTextContent(FARMER_COPY.en.care.photo[key]);
    expect(screen.queryByTestId('farmer-care.photo.add')).toBeNull();
    await screen.unmount();

    mockLanguage = 'tl';
    await render(<FarmerInquiryPhotoAttach inquiry={inquiry} scanId="scan-2" />);
    expect(screen.getByTestId('farmer-care.photo.message')).toHaveTextContent(FARMER_COPY.tl.care.photo[key]);
  });

  it.each(['PHOTO_LIMIT', 'INQUIRY_CLOSED', 'INQUIRY_GONE'])(
    'offers only Remove photo for the final refusal %s',
    async (code) => {
      mockPhoto = photo({ syncStatus: 'failed', lastSyncErrorCode: code });
      await render(<FarmerInquiryPhotoAttach inquiry={inquiry} scanId="scan-2" />);

      expect(screen.queryByTestId('farmer-care.photo.retry')).toBeNull();
      await fireEvent.press(screen.getByTestId('farmer-care.photo.dismiss'));
      expect(dismiss).toHaveBeenCalledWith({ mock: 'db' }, 'owner-1', 'p1');
    },
  );

  it('offers Try again and Remove for another failure, and Try again sends it again', async () => {
    mockPhoto = photo({ syncStatus: 'failed', lastSyncErrorCode: 'IMAGE_MISSING' });
    retry.mockReturnValue(true);
    await render(<FarmerInquiryPhotoAttach inquiry={inquiry} scanId="scan-2" />);

    expect(screen.getByTestId('farmer-care.photo.retry')).toHaveTextContent(FARMER_COPY.en.care.photo.retry);
    expect(screen.getByTestId('farmer-care.photo.dismiss')).toHaveTextContent(FARMER_COPY.en.care.photo.dismiss);
    await fireEvent.press(screen.getByTestId('farmer-care.photo.retry'));

    expect(retry).toHaveBeenCalledWith({ mock: 'db' }, 'owner-1', 'p1', expect.any(String));
    expect(mockSyncNow).toHaveBeenCalledTimes(1);
  });

  it('shows no buttons while the photo is waiting or already sent', async () => {
    for (const syncStatus of ['pending', 'synced'] as const) {
      mockPhoto = photo({ syncStatus });
      await render(<FarmerInquiryPhotoAttach inquiry={inquiry} scanId="scan-2" />);
      expect(screen.queryByTestId('farmer-care.photo.retry')).toBeNull();
      expect(screen.queryByTestId('farmer-care.photo.dismiss')).toBeNull();
      await screen.unmount();
    }
  });

  it.each([
    ['PHOTO_LIMIT', 'noMoreLimit'],
    ['INQUIRY_CLOSED', 'noMoreClosed'],
    ['INQUIRY_GONE', 'noMoreGone'],
  ] as const)('hides the add action and says why while a %s refusal stands, in English and Tagalog', async (code, key) => {
    const refused = { ...inquiry, photoRefusalCode: code };
    const { rerender } = await render(<FarmerInquiryPhotoAttach inquiry={refused} scanId="scan-2" />);
    expect(screen.queryByTestId('farmer-care.photo.add')).toBeNull();
    expect(screen.getByTestId('farmer-care.photo.refusal')).toHaveTextContent(FARMER_COPY.en.care.photo[key]);

    mockLanguage = 'tl';
    await rerender(<FarmerInquiryPhotoAttach inquiry={refused} scanId="scan-2" />);
    expect(screen.getByTestId('farmer-care.photo.refusal')).toHaveTextContent(FARMER_COPY.tl.care.photo[key]);
  });

  it('keeps explaining a refusal even after the request reads as replied', async () => {
    await render(
      <FarmerInquiryPhotoAttach inquiry={{ ...inquiry, remoteStatus: 'replied', photoRefusalCode: 'INQUIRY_CLOSED' }} scanId="scan-2" />,
    );
    expect(screen.getByTestId('farmer-care.photo.refusal')).toBeTruthy();
    expect(screen.queryByTestId('farmer-care.photo.add')).toBeNull();
  });
});
