import { localValidationImage, prepareValidationImage } from '../fixtureImage';

type FixtureTestState = typeof globalThis & { __fixtureDownloads: number; __validationFiles: Map<string, Buffer> };

jest.mock('expo-asset', () => ({
  Asset: { fromModule: jest.fn(() => ({
    localUri: 'file:///downloaded-fixture.jpg',
    downloadAsync: jest.fn(async () => { (globalThis as FixtureTestState).__fixtureDownloads += 1; }),
  })) },
}));

jest.mock('expo-file-system', () => {
  const fs = jest.requireActual<typeof import('node:fs')>('node:fs');
  const crypto = jest.requireActual<typeof import('node:crypto')>('node:crypto');
  const bytes = fs.readFileSync('dev-assets/model-fixtures/v1-mosaic.jpg');
  const files = new Map<string, Buffer>([['file:///downloaded-fixture.jpg', bytes]]);
  (globalThis as FixtureTestState).__validationFiles = files;
  return {
    Paths: { cache: 'file:///cache' },
    File: class {
      uri: string;
      constructor(base: string, name?: string) { this.uri = name ? `${base}/${name}` : base; }
      get exists() { return files.has(this.uri); }
      async digest() {
        const contents = files.get(this.uri);
        if (!contents) throw new Error('Missing file');
        return crypto.createHash('sha256').update(contents).digest('hex');
      }
      async copy(destination: { uri: string }) { files.set(destination.uri, Buffer.from(files.get(this.uri)!)); }
    },
  };
});

describe('Android validation cold offline fixture', () => {
  it('prepares the real fixture online, then reads verified local bytes without another download', async () => {
    (globalThis as FixtureTestState).__fixtureDownloads = 0;
    const files = (globalThis as FixtureTestState).__validationFiles as Map<string, Buffer>;
    files.delete('file:///cache/android-validation-mosaic.jpg');
    await expect(localValidationImage()).rejects.toThrow(/Prepare/);
    await prepareValidationImage();
    expect((globalThis as FixtureTestState).__fixtureDownloads).toBe(1);
    await expect(localValidationImage()).resolves.toBe('file:///cache/android-validation-mosaic.jpg');
    expect((globalThis as FixtureTestState).__fixtureDownloads).toBe(1);
    files.set('file:///cache/android-validation-mosaic.jpg', Buffer.from('corrupt'));
    await expect(localValidationImage()).rejects.toThrow(/Prepare/);
    expect((globalThis as FixtureTestState).__fixtureDownloads).toBe(1);
  });
});
