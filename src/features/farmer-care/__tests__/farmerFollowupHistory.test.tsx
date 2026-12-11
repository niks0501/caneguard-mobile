import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { DatabaseSync } from 'node:sqlite';

import { FarmerFollowupHistory } from '@/features/farmer-care/components/FarmerFollowupHistory';
import { cacheFarmerFollowups, queueFarmerFollowupResponse, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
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

// CAW-138: a withdrawn round retains the farmer's unsent response without reopening it.
it('shows retained unsent text separately after withdrawal', async () => {
  const { database, native } = openFarmerTestDatabase();
  try {
    mockDatabase = database;
    const inquiryId = '41576d8a-3d6a-49f5-8d04-0b2971757ea6';
    const round = { id: 'round', round: 1, requested: 'both' as const, prompt: 'Show the leaf', answer: null, state: 'waiting' as const, createdAt: null, answeredAt: null, withdrawnAt: null, missingInformation: false, missingPhoto: false, hasPhoto: false };
    cacheFarmerFollowups(database, FARMER_A, inquiryId, [round]);
    saveFarmerFollowupDraft(database, FARMER_A, inquiryId, round.id, { body: 'The leaf is dry', photoUri: null });
    cacheFarmerFollowups(database, FARMER_A, inquiryId, [{ ...round, state: 'withdrawn' }]);
    await render(<FarmerFollowupHistory owner={FARMER_A} inquiryId={inquiryId} />);
    await fireEvent.press(screen.getByLabelText('Show Follow-up round 1'));
    expect(screen.getByText('Your unsent response')).toBeOnTheScreen();
    expect(screen.getByText('The leaf is dry')).toBeOnTheScreen();
    expect(screen.queryByText('Respond')).toBeNull();
  } finally { native.close(); }
});

// CAW-143: an open request screen must swap Respond for the queued label as soon as Send queues the draft.
it('shows the queued label without remounting after the response is queued', async () => {
  const { database, native } = openFarmerTestDatabase();
  try {
    mockDatabase = database;
    const inquiryId = '41576d8a-3d6a-49f5-8d04-0b2971757ea6';
    const round = { id: 'round', round: 1, requested: 'both' as const, prompt: 'Show the leaf', answer: null, state: 'waiting' as const, createdAt: null, answeredAt: null, withdrawnAt: null, missingInformation: false, missingPhoto: false, hasPhoto: false };
    cacheFarmerFollowups(database, FARMER_A, inquiryId, [round]);
    saveFarmerFollowupDraft(database, FARMER_A, inquiryId, round.id, { body: 'The leaf is dry', photoUri: null });
    await render(<FarmerFollowupHistory owner={FARMER_A} inquiryId={inquiryId} />);
    expect(screen.getByText('Respond')).toBeOnTheScreen();
    await act(async () => { queueFarmerFollowupResponse(database, FARMER_A, inquiryId, round.id); });
    expect(screen.queryByText('Respond')).toBeNull();
    expect(screen.getByText(/queued|Queued|waiting to send|Waiting to send/i)).toBeOnTheScreen();
  } finally { native.close(); }
});
