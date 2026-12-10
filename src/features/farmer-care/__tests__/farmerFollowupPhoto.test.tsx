import { saveFarmerFollowupPhoto } from '@/features/farmer-care/services/farmerFollowupPhoto';

const mockFiles = new Map<string, number>();
jest.mock('expo-crypto', () => ({ randomUUID: () => 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17' }));
jest.mock('expo-image-manipulator', () => ({ manipulateAsync: jest.fn(async () => ({ uri: 'file:///cache/resized.jpg' })), SaveFormat: { JPEG: 'jpeg' } }));
jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = parts.map((part) => typeof part === 'string' ? part : part.uri).join('/'); }
    create() {}
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = parts.map((part) => typeof part === 'string' ? part : part.uri).join('/'); }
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
  expect(mockFiles.has('file:///cache/resized.jpg')).toBe(false);
});
