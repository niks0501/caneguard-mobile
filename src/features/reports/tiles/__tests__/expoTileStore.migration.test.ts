/**
 * Regression for Sentry CANEGUARD-MOBILE-1: preserve tiles during migration.
 *
 * The stand-in for expo-file-system works on the real disk and keeps the native
 * Android contract of expo-file-system 58 (android FileSystemModule.kt):
 *  - File.move is AsyncFunction(...) Coroutine -> returns a Promise, the rename
 *    happens later on Dispatchers.IO (modelled by setImmediate);
 *  - File.moveSync / Directory.delete / list / exists / create are sync Functions.
 */
import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const root = nodeFs.mkdtempSync(path.join(process.env.REPRO_TMP ?? os.tmpdir(), 'tiles-repro-'));
const documentDir = path.join(root, 'files');
const cacheDir = path.join(root, 'cache');

jest.mock('expo-file-system', () => {
  const fs = jest.requireActual('node:fs') as typeof import('node:fs');
  const p = jest.requireActual('node:path') as typeof import('node:path');
  const toPath = (parts: any[]) =>
    p.join(...parts.map((part) => (typeof part === 'string' ? part.replace(/^file:\/\//, '') : part.path)));
  class Directory {
    path: string;
    constructor(...parts: any[]) { this.path = toPath(parts); }
    get uri() { return `file://${this.path}`; }
    get name() { return p.basename(this.path); }
    get exists() { return fs.existsSync(this.path) && fs.statSync(this.path).isDirectory(); }
    create() { fs.mkdirSync(this.path, { recursive: true }); }
    delete() { fs.rmSync(this.path, { recursive: true }); }
    list() {
      return fs.readdirSync(this.path, { withFileTypes: true }).map((d) =>
        d.isDirectory() ? new Directory(this.path, d.name) : new File(this.path, d.name));
    }
  }
  class File {
    path: string;
    constructor(...parts: any[]) { this.path = toPath(parts); }
    get uri() { return `file://${this.path}`; }
    get name() { return p.basename(this.path); }
    get exists() { return fs.existsSync(this.path) && fs.statSync(this.path).isFile(); }
    get size() { return fs.statSync(this.path).size; }
    create() { fs.writeFileSync(this.path, ''); }
    delete() { fs.rmSync(this.path); }
    text() { return Promise.resolve(fs.readFileSync(this.path, 'utf8')); }
    write(data: any) { fs.writeFileSync(this.path, data); return Promise.resolve(); }
    moveSync(dest: File) {
      if (!fs.existsSync(this.path)) {
        throw new Error(`Call to function 'FileSystemFile.moveSync' has been rejected.\n→ Caused by: java.nio.file.NoSuchFileException: ${this.path}`);
      }
      fs.renameSync(this.path, dest.path);
      this.path = dest.path;
    }
    move(dest: File) {
      return new Promise<void>((resolve, reject) =>
        setImmediate(() => {
          if (!fs.existsSync(this.path)) {
            reject(new Error(`Call to function 'FileSystemFile.move' has been rejected.\n→ Caused by: java.nio.file.NoSuchFileException: ${this.path}`));
            return;
          }
          fs.renameSync(this.path, dest.path);
          this.path = dest.path;
          resolve();
        }));
    }
  }
  return { Directory, File, Paths: { document: { path: documentDir }, cache: { path: cacheDir }, availableDiskSpace: 1e10 } };
});

// The exact tile file named in the Sentry event, plus neighbours and the index a 3.7.0 install left in cache/.
const REPORTED_TILE = '509bd2db-17-109463-60363-mx9r2e3h.tile';
const LEGACY_FILES = [REPORTED_TILE, '509bd2db-17-109462-60363-mx9r2e3h.tile', '509bd2db-17-109463-60362-mx9r2e3h.tile', 'index.json'];

describe('CANEGUARD-MOBILE-1: first start of 3.8.0 over a 3.7.0 tile cache', () => {
  const rejections: unknown[] = [];
  const onRejection = (reason: unknown) => rejections.push(reason);

  beforeAll(() => {
    process.on('unhandledRejection', onRejection);
    nodeFs.mkdirSync(path.join(cacheDir, 'map-tiles'), { recursive: true });
    nodeFs.mkdirSync(documentDir, { recursive: true });
    for (const name of LEGACY_FILES) nodeFs.writeFileSync(path.join(cacheDir, 'map-tiles', name), name === 'index.json' ? '{"version":1,"entries":[]}' : 'png-bytes');
  });
  afterAll(() => {
    process.off('unhandledRejection', onRejection);
    nodeFs.rmSync(root, { recursive: true, force: true });
  });

  it('moves the saved tiles to the document directory without an unhandled move rejection', async () => {
    const { expoTileStore } = require('../expoTileStore') as typeof import('../expoTileStore');
    expoTileStore.listTileFiles(); // first directory() call runs the one-time migration
    await new Promise((resolve) => setImmediate(resolve)); // let the simulated native moves settle

    const moved = nodeFs.existsSync(path.join(documentDir, 'map-tiles'))
      ? nodeFs.readdirSync(path.join(documentDir, 'map-tiles')).sort() : [];
    expect(rejections).toEqual([]);
    expect(moved).toEqual([...LEGACY_FILES].sort());
  });
});
