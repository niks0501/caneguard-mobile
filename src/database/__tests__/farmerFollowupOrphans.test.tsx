import AsyncStorage from '@react-native-async-storage/async-storage';

import { purgeExpiredLocalData } from '@/database/localDataLifecycle';
import { farmerFollowupResponses } from '@/database/schema';
import { holdLiveScanImage, releaseLiveScanImage } from '@/features/records/services/liveScanImages';
import { FARMER_A, openFarmerTestDatabase } from '../../../test/farmerCareTestDatabase';

const mockFiles = new Set<string>();
let mockListFails = false;
jest.mock('expo-file-system', () => {
  const join = (parts: (string | { uri: string })[]) => parts.map((part) => typeof part === 'string' ? part : part.uri).map((part) => part.replace(/\/$/, '')).join('/');
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = join(parts); }
    get exists() { return mockFiles.has(this.uri); }
    delete() { mockFiles.delete(this.uri); }
  }
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = `${join(parts)}/`; }
    get exists() { return [...mockFiles].some((uri) => uri.startsWith(this.uri)); }
    list() { if (mockListFails && this.uri.includes('/followup-photos/')) throw new Error('directory unavailable'); return [...mockFiles].filter((uri) => uri.startsWith(this.uri)).map((uri) => new File(uri)); }
  }
  return { Directory, File, Paths: { document: { uri: 'file:///documents' } } };
});

// CAW-138: cleanup retains unsent and active picker photos but removes private orphans.
it('sweeps an orphan while keeping retained and active follow-up photos', async () => {
  const { database, native } = openFarmerTestDatabase();
  const prefix = `file:///documents/caneguard/followup-photos/${FARMER_A}/`;
  const retained = `${prefix}a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17.jpg`;
  const orphan = `${prefix}51214146-7439-48e0-aef4-d0e003f194b4.jpg`;
  const active = `${prefix}41576d8a-3d6a-49f5-8d04-0b2971757ea6.jpg`;
  const acknowledged = `${prefix}01a25ba6-448b-70b0-8559-53882346aaa5.jpg`;
  try {
    mockFiles.clear();
    [retained, orphan, active, acknowledged].forEach((uri) => mockFiles.add(uri));
    holdLiveScanImage(active);
    database.insert(farmerFollowupResponses).values({ ownerIdentity: FARMER_A, inquiryId: 'inquiry', roundId: 'round', roundJson: '{}', clientUuid: 'key', sendState: 'draft', photoUri: retained, updatedAt: '2026-01-01' }).run();
    database.insert(farmerFollowupResponses).values({ ownerIdentity: FARMER_A, inquiryId: 'inquiry', roundId: 'old-round', roundJson: '{}', clientUuid: 'old-key', sendState: 'sent', photoUri: acknowledged, updatedAt: '2026-01-01' }).run();
    await purgeExpiredLocalData(database, FARMER_A, new Date('2026-12-10T00:00:00.000Z'));
    expect(mockFiles.has(retained)).toBe(true);
    expect(mockFiles.has(active)).toBe(true);
    expect(mockFiles.has(orphan)).toBe(false);
    expect(mockFiles.has(acknowledged)).toBe(false);
  } finally { releaseLiveScanImage(active); native.close(); mockFiles.clear(); }
});

// Retention must report filesystem cleanup failure without undoing completed database cleanup.
it('returns a cleanup warning if listing follow-up photos fails', async () => {
  const { database, native } = openFarmerTestDatabase();
  const uri = `file:///documents/caneguard/followup-photos/${FARMER_A}/51214146-7439-48e0-aef4-d0e003f194b4.jpg`;
  try {
    mockFiles.add(uri);
    mockListFails = true;
    const result = await purgeExpiredLocalData(database, FARMER_A, new Date('2026-12-10T00:00:00.000Z'));
    expect(result.imageCleanupErrors).toHaveLength(1);
    expect(mockFiles.has(uri)).toBe(true);
  } finally { mockListFails = false; mockFiles.clear(); native.close(); }
});

// CAW-143 review: a photo rescued after Android recreated the activity has no draft row yet, and the
// in-memory live set is empty after a restart, so cleanup must still keep it for its own farmer.
it('keeps a rescued photo waiting for its draft but removes an unrelated orphan', async () => {
  const { database, native } = openFarmerTestDatabase();
  const prefix = `file:///documents/caneguard/followup-photos/${FARMER_A}/`;
  const rescued = `${prefix}0d3c1c5e-9a53-4d4e-a6a0-5f1a7e3b2c11.jpg`;
  const orphan = `${prefix}51214146-7439-48e0-aef4-d0e003f194b4.jpg`;
  const launch = { flow: 'respond', owner: FARMER_A, inquiryId: 'inquiry', roundId: 'round' };
  try {
    await AsyncStorage.clear();
    mockFiles.clear();
    mockFiles.add(rescued);
    mockFiles.add(orphan);
    await AsyncStorage.setItem('@caneguard/rescued-picker-photo', JSON.stringify({ [JSON.stringify([FARMER_A, 'inquiry', 'round'])]: { launch, result: { canceled: false, assets: [] }, managedUri: rescued } }));
    await purgeExpiredLocalData(database, FARMER_A, new Date('2026-12-10T00:00:00.000Z'));
    expect(mockFiles.has(rescued)).toBe(true);
    expect(mockFiles.has(orphan)).toBe(false);
  } finally { await AsyncStorage.clear(); mockFiles.clear(); native.close(); }
});

// CAW-143 review: set-aside index text protects only the copies it names for this farmer.
it('keeps only the follow-up photos that set-aside index text names for this farmer', async () => {
  const { database, native } = openFarmerTestDatabase();
  const prefix = `file:///documents/caneguard/followup-photos/${FARMER_A}/`;
  const named = `${prefix}0d3c1c5e-9a53-4d4e-a6a0-5f1a7e3b2c11.jpg`;
  const unnamed = `${prefix}51214146-7439-48e0-aef4-d0e003f194b4.jpg`;
  try {
    await AsyncStorage.clear();
    mockFiles.clear();
    mockFiles.add(named);
    mockFiles.add(unnamed);
    await AsyncStorage.setItem('@caneguard/rescued-picker-photo.unreadable', JSON.stringify([`{broken "managedUri":"${named}"`]));
    await purgeExpiredLocalData(database, FARMER_A, new Date('2026-12-10T00:00:00.000Z'));
    expect(mockFiles.has(named)).toBe(true);
    expect(mockFiles.has(unnamed)).toBe(false);
  } finally { await AsyncStorage.clear(); mockFiles.clear(); native.close(); }
});

it('does not delete follow-up photos while the rescue index cannot be read at all', async () => {
  const { database, native } = openFarmerTestDatabase();
  const uri = `file:///documents/caneguard/followup-photos/${FARMER_A}/0d3c1c5e-9a53-4d4e-a6a0-5f1a7e3b2c11.jpg`;
  const original = jest.mocked(AsyncStorage.getItem).getMockImplementation();
  try {
    await AsyncStorage.clear();
    mockFiles.clear();
    mockFiles.add(uri);
    jest.mocked(AsyncStorage.getItem).mockImplementation(async (key: string) => { if (key === '@caneguard/rescued-picker-photo') throw new Error('storage unavailable'); return original ? original(key) : null; });
    await purgeExpiredLocalData(database, FARMER_A, new Date('2026-12-10T00:00:00.000Z'));
    expect(mockFiles.has(uri)).toBe(true);
  } finally { jest.mocked(AsyncStorage.getItem).mockImplementation(original as never); await AsyncStorage.clear(); mockFiles.clear(); native.close(); }
});
