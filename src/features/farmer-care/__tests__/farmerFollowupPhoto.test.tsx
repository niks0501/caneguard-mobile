import { isFarmerFollowupPhotoUri, saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';
import { fetchFarmerInquiry } from '@/features/farmer-care/api/farmerCareApi';
import { cacheFarmerFollowups, listFarmerFollowups, queueFarmerFollowupResponse, saveFarmerFollowupDraft } from '@/features/farmer-care/data/farmerFollowupRepository';
import { syncFarmerFollowups } from '@/features/farmer-care/services/syncFarmerFollowups';
import { apiRequest } from '@/features/shared/api/apiClient';
import { FARMER_A, openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';
import waiting from './fixtures/farmer-inquiry-followup-waiting.json';
import answered from './fixtures/farmer-inquiry-followup-answered.json';

const mockFiles = new Map<string, number>();
jest.mock('@/features/shared/api/apiClient', () => ({ ...jest.requireActual('@/features/shared/api/apiClient'), apiRequest: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17' }));
jest.mock('expo-image-manipulator', () => ({ manipulateAsync: jest.fn(async () => ({ uri: 'file:///cache/resized.jpg' })), SaveFormat: { JPEG: 'jpeg' } }));
jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = `${parts.map((part) => typeof part === 'string' ? part : part.uri).map((part) => part.replace(/\/$/, '')).join('/')}/`; }
    create() {}
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = parts.map((part) => typeof part === 'string' ? part : part.uri).map((part) => part.replace(/\/$/, '')).join('/'); }
    get exists() { return mockFiles.has(this.uri); }
    get size() { return mockFiles.get(this.uri) ?? 0; }
    async copy(destination: File) { await Promise.resolve(); if (!this.exists) throw new Error('missing source'); mockFiles.set(destination.uri, 714); }
    delete() { mockFiles.delete(this.uri); }
  }
  return { Directory, File, Paths: { document: { uri: 'file:///documents' } } };
});

// CAW-138: selecting a photo must finish its managed copy before verification or cleanup.
it('waits for the managed copy before removing the temporary image', async () => {
  mockFiles.set('file:///cache/resized.jpg', 714);
  const uri = await saveFarmerFollowupPhoto('a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17', 'file:///picker/leaf.jpg');
  expect(mockFiles.get(uri)).toBe(714);
  expect(isFarmerFollowupPhotoUri('a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17', uri)).toBe(true);
  expect(mockFiles.has('file:///cache/resized.jpg')).toBe(false);
});

// CAW-138: managed Android-shaped photos use the real upload eligibility check.
it('uploads and removes a managed photo through the default worker path', async () => {
  const { database, native } = openFarmerTestDatabase();
  try {
    mockFiles.set('file:///cache/resized.jpg', 714);
    const uri = await saveFarmerFollowupPhoto(FARMER_A, 'file:///picker/leaf.jpg');
    jest.mocked(apiRequest).mockReset().mockResolvedValueOnce(waiting).mockResolvedValueOnce(answered);
    const remote = await fetchFarmerInquiry(waiting.data.uuid, 'token');
    const round = remote.followups![0];
    cacheFarmerFollowups(database, FARMER_A, remote.remoteId, [round]);
    saveFarmerFollowupDraft(database, FARMER_A, remote.remoteId, round.id, { body: '', photoUri: uri });
    queueFarmerFollowupResponse(database, FARMER_A, remote.remoteId, round.id);
    await syncFarmerFollowups(database, FARMER_A, 'token', Date.parse('2026-12-10T01:00:00Z'));
    expect(listFarmerFollowups(database, FARMER_A, remote.remoteId)[0]).toMatchObject({ sendState: 'sent', photoUri: null });
    expect(mockFiles.has(uri)).toBe(false);
  } finally { native.close(); }
});
