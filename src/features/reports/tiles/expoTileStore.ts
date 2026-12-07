import { Directory, File, Paths } from 'expo-file-system';

import type { TileStore } from './tileCache';
import { migrateTileDirectory, type TileDirectoryFs } from './tileDirectoryMigration';

const INDEX_FILE = 'index.json';
const INDEX_TEMP_FILE = 'index.json.tmp';
/** The only names this cache ever writes, so cleanup can never touch anything else. */
const TILE_FILE_PATTERN = /^[0-9a-f]{8}-\d+-\d+-\d+-[0-9a-z]+\.tile$/;

const DIRECTORY_NAME = 'map-tiles';

function isCacheFile(name: string) {
  return name === INDEX_FILE || TILE_FILE_PATTERN.test(name);
}

/** Adapts expo-file-system to the migration's tiny interface (URIs as directory ids). */
const migrationFs: TileDirectoryFs = {
  exists: (dir, name) => (name ? new File(dir, name).exists : new Directory(dir).exists),
  list: (dir) => new Directory(dir).list().map((item) => item.name),
  move: (from, to, name) => {
    new File(from, name).moveSync(new File(to, name));
  },
  removeDirectory: (dir) => {
    new Directory(dir).delete();
  },
};

let migrated = false;

/**
 * Tiles live in the app document directory, apart from the SQLite database and
 * the managed scan images, so clearing or evicting them can never remove GPS
 * coordinates, polygons, Scan Records or Field Reports. Unlike the OS cache
 * directory, the OS does not purge it under storage pressure, so saved map
 * areas survive for offline use; the 200 MB cap and 30-day eviction keep it
 * bounded. Tiles saved by earlier versions in the cache directory are moved
 * over once (see `migrateTileDirectory`).
 */
function directory() {
  const dir = new Directory(Paths.document, DIRECTORY_NAME);
  if (!dir.exists) dir.create({ idempotent: true, intermediates: true });
  if (!migrated) {
    // One attempt per app start: anything left behind is retried on the next start.
    migrated = true;
    migrateTileDirectory(migrationFs, new Directory(Paths.cache, DIRECTORY_NAME).uri, dir.uri, isCacheFile);
  }
  return dir;
}

export const expoTileStore: TileStore = {
  freeDiskBytes() {
    try {
      const free = Paths.availableDiskSpace;
      return Number.isFinite(free) ? free : null;
    } catch {
      return null;
    }
  },
  listTileFiles() {
    try {
      return directory()
        .list()
        .filter((item) => item instanceof File && TILE_FILE_PATTERN.test(item.name))
        .map((item) => item.name);
    } catch {
      return [];
    }
  },
  async loadIndex() {
    const file = new File(directory(), INDEX_FILE);
    return file.exists ? file.text() : null;
  },
  removeTileFile(name) {
    if (!TILE_FILE_PATTERN.test(name)) return;
    try {
      const file = new File(directory(), name);
      if (file.exists) file.delete();
    } catch {
      // Best effort: an orphan is removed on the next start.
    }
  },
  async saveIndex(json) {
    const temporary = new File(directory(), INDEX_TEMP_FILE);
    if (temporary.exists) temporary.delete();
    temporary.create();
    await temporary.write(json);
    await temporary.move(new File(directory(), INDEX_FILE), { overwrite: true });
  },
  tileFileSize(name) {
    if (!TILE_FILE_PATTERN.test(name)) return null;
    try {
      const file = new File(directory(), name);
      return file.exists ? file.size : null;
    } catch {
      return null;
    }
  },
  uri(name) {
    return new File(directory(), name).uri;
  },
  async writeTileFile(name, bytes) {
    const file = new File(directory(), name);
    if (file.exists) file.delete();
    file.create();
    await file.write(bytes);
  },
};
