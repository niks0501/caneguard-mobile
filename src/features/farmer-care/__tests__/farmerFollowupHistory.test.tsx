import { fireEvent, render, screen } from '@testing-library/react-native';
import type { DatabaseSync } from 'node:sqlite';

import { FarmerFollowupHistory } from '@/features/farmer-care/components/FarmerFollowupHistory';
import { cacheFarmerFollowups } from '@/features/farmer-care/data/farmerFollowupRepository';
import { FARMER_A, openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';

let mockDatabase: ReturnType<typeof openFarmerTestDatabase>['database'];
jest.mock('expo-crypto', () => jest.requireActual('node:crypto'));
jest.mock('@/database/DatabaseProvider', () => ({ useCaneGuardDatabase: () => mockDatabase }));
jest.mock('@/features/farmer-care/hooks/useFarmerCare', () => ({ useFarmerCare: () => ({ farmerOfflineGrace: false }) }));
jest.mock('@/providers/LanguagePreferenceProvider', () => ({ useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY.en }));

// CAW-138: completed rounds remain readable without crowding the active response.
it('discloses completed rounds while keeping the active request visible', async () => {
  const { database, native }: { database: ReturnType<typeof openFarmerTestDatabase>['database']; native: DatabaseSync } = openFarmerTestDatabase();
  try {
    mockDatabase = database;
    const inquiryId = '41576d8a-3d6a-49f5-8d04-0b2971757ea6';
    const base = { requested: 'both' as const, createdAt: null, answeredAt: null, withdrawnAt: null, missingInformation: false, missingPhoto: false, hasPhoto: false };
    cacheFarmerFollowups(database, FARMER_A, inquiryId, [
      { ...base, id: 'old-round', round: 1, prompt: 'Earlier prompt', answer: 'Earlier answer', state: 'answered' },
      { ...base, id: 'active-round', round: 2, prompt: 'Current prompt', answer: null, state: 'waiting' },
    ]);
    await render(<FarmerFollowupHistory owner={FARMER_A} inquiryId={inquiryId} />);
    expect(screen.getByText('Current prompt')).toBeOnTheScreen();
    expect(screen.queryByText('Earlier answer')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Show Follow-up round 1'));
    expect(screen.getByText('Earlier prompt')).toBeOnTheScreen();
    expect(screen.getByText('Earlier answer')).toBeOnTheScreen();
  } finally { native.close(); }
});
