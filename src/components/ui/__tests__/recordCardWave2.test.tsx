import { render, screen } from '@testing-library/react-native';

import { getSyncPresentation, RecordCard } from '@/components/ui/RecordCard';
import { getScanCardId } from '@/features/records/domain/scanId';
import type { ScanRecordListItem } from '@/features/records/domain/recordTypes';
import { SYNC_TONE_COLOR } from '@/features/sync/utils/syncStatusCopy';

const RECORD: ScanRecordListItem = {
  authorityReview: null,
  barangay: 'Aga',
  confidence: 0.8,
  createdAt: '2026-08-13T12:00:00.000Z',
  hasFieldReport: false,
  id: '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2',
  managedImageUri: 'file:///documents/scan.jpg',
  predictedLabel: 'rust',
  syncStatus: 'local_only',
};

describe('RecordCard sync tone and farmer identity', () => {
  it('keeps a calm automatic retry out of Stop red when the error code is passed', async () => {
    await render(
      <RecordCard record={{ ...RECORD, syncStatus: 'failed', lastSyncErrorCode: 'NETWORK_REQUEST_FAILED' }} onPress={jest.fn()} />,
    );
    expect(screen.getByText('Waiting to send')).toBeOnTheScreen();
    expect(screen.queryByText('Could not send — try again')).toBeNull();
  });

  it('still shows Stop red for a failure that needs action', async () => {
    await render(
      <RecordCard record={{ ...RECORD, syncStatus: 'failed', lastSyncErrorCode: 'API_VALIDATION_FAILED' }} onPress={jest.fn()} />,
    );
    expect(screen.getByText('Could not send — try again')).toBeOnTheScreen();
    expect(getSyncPresentation('failed', 'API_VALIDATION_FAILED').color).toBe(SYNC_TONE_COLOR.stop);
  });

  it('shows the farmer\'s place and Scan ID', async () => {
    await render(
      <RecordCard
        record={{ ...RECORD, personalPlace: 'Tabing-ilog' }}
        farmerText={{ language: 'en', openLabel: 'Open scan', result: 'Possible Condition: Rust' }}
        onPress={jest.fn()}
      />,
    );
    expect(screen.getByTestId(`record-card.place.${RECORD.id}`)).toHaveTextContent('Place: Tabing-ilog');
    expect(screen.getByTestId(`record-card.scan-id.${RECORD.id}`)).toHaveTextContent(`Scan ID: ${getScanCardId(RECORD.id)}`);
  });

  it('shows no place or Scan ID for an inspector', async () => {
    await render(<RecordCard record={{ ...RECORD, personalPlace: 'Tabing-ilog' }} onPress={jest.fn()} />);
    expect(screen.queryByTestId(`record-card.place.${RECORD.id}`)).toBeNull();
    expect(screen.queryByTestId(`record-card.scan-id.${RECORD.id}`)).toBeNull();
  });
});
