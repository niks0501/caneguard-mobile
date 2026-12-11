import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render } from '@testing-library/react-native';
import type { CaneGuardDatabase } from '@/database/database';
import { useFarmerCare } from '@/features/farmer-care/hooks/useFarmerCare';
import { syncFarmerCare } from '@/features/farmer-care/services/syncFarmerCare';
import { syncFarmerFollowups } from '@/features/farmer-care/services/syncFarmerFollowups';
import { openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';

let mockDatabase: CaneGuardDatabase;
let mockSessionActive = true;
jest.mock('@/database/DatabaseProvider', () => ({ useCaneGuardDatabase: () => mockDatabase }));
jest.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: () => ({ session: { token: 'token' }, user: { uuid: jest.requireActual('../../../../test/farmerCareTestDatabase').FARMER_A, role: 'farmer' }, isSessionCurrent: () => mockSessionActive }) }));
jest.mock('@/features/farmer-care/services/syncFarmerCare', () => ({ syncFarmerCare: jest.fn() }));
jest.mock('@/features/farmer-care/services/syncFarmerFollowups', () => ({ syncFarmerFollowups: jest.fn() }));

// CAW-138: a queued answer retries when the office's Retry-After hold ends.
it('wakes the existing sync path at the hold deadline while the session is current', async () => {
  jest.useFakeTimers();
  const { database, native } = openFarmerTestDatabase();
  mockDatabase = database;
  mockSessionActive = true;
  try {
    await AsyncStorage.clear();
    jest.mocked(syncFarmerCare).mockReset().mockResolvedValue({ sent: 0, waiting: 0, failed: 0, newlyAnswered: 0, held: false, advisoriesRefreshed: false });
    jest.mocked(syncFarmerFollowups).mockReset().mockImplementationOnce(async (_db, _owner, _token, now, _exists, _current, onHold) => { onHold?.(now + 1000); }).mockResolvedValue(undefined);
    let care!: ReturnType<typeof useFarmerCare>;
    function Harness() { care = useFarmerCare(); return null; }
    await render(<Harness />);
    await act(async () => { await care.syncNow(); });
    expect(syncFarmerCare).toHaveBeenCalledTimes(1);
    await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
    expect(syncFarmerCare).toHaveBeenCalledTimes(2);
  } finally { native.close(); jest.useRealTimers(); }
});

// CAW-138: independent refreshed responses can send when another detail is unavailable.
it('starts the worker with only refreshed payloads when another detail is unavailable', async () => {
  const { database, native } = openFarmerTestDatabase();
  mockDatabase = database;
  mockSessionActive = true;
  try {
    await AsyncStorage.clear();
    jest.mocked(syncFarmerCare).mockReset().mockResolvedValue({ sent: 0, waiting: 0, failed: 0, newlyAnswered: 0, held: false, advisoriesRefreshed: false, followupRefreshFailed: true, followupReady: ['ready-key'] });
    jest.mocked(syncFarmerFollowups).mockReset().mockResolvedValue(undefined);
    let care!: ReturnType<typeof useFarmerCare>;
    function Harness() { care = useFarmerCare(); return null; }
    await render(<Harness />);
    await act(async () => { await care.syncNow(); });
    expect(syncFarmerFollowups).toHaveBeenCalledTimes(1);
    expect(jest.mocked(syncFarmerFollowups).mock.calls[0][7]).toEqual(new Set(['ready-key']));
  } finally { native.close(); }
});

// A queued private photo waits if the round detail cannot be refreshed.
it('does not start a follow-up send when queued detail is unavailable', async () => {
  const { database, native } = openFarmerTestDatabase();
  mockDatabase = database;
  mockSessionActive = true;
  try {
    await AsyncStorage.clear();
    jest.mocked(syncFarmerCare).mockReset().mockResolvedValue({ sent: 0, waiting: 0, failed: 0, newlyAnswered: 0, held: false, advisoriesRefreshed: false, followupRefreshFailed: true });
    jest.mocked(syncFarmerFollowups).mockReset().mockResolvedValue(undefined);
    let care!: ReturnType<typeof useFarmerCare>;
    function Harness() { care = useFarmerCare(); return null; }
    await render(<Harness />);
    await act(async () => { await care.syncNow(); });
    expect(syncFarmerFollowups).not.toHaveBeenCalled();
  } finally { native.close(); }
});
