/**
 * One-time move of the tile cache from the OS cache directory (which the OS may
 * purge, taking the offline map with it) to the app document directory.
 *
 * Idempotent and failure-safe: it never throws, never overwrites a file that
 * already exists in the new place, and removes the old directory only after
 * every file left it. Anything that fails stays where it is and is retried on
 * the next start; a half-moved cache is just a smaller cache (the index drops
 * entries whose file is gone and the loader deletes files the index lacks).
 */
export interface TileDirectoryFs {
  /** Entries directly inside `dir` (names only). Throws if `dir` is unreadable. */
  list(dir: string): string[];
  /** Move `name` from `from` to `to`; throws on failure. */
  move(from: string, to: string, name: string): void;
  exists(dir: string, name?: string): boolean;
  /** Remove a directory and what is left in it; throws on failure. */
  removeDirectory(dir: string): void;
}

export type TileMigrationResult = 'nothing-to-migrate' | 'migrated' | 'incomplete' | 'failed';

export function migrateTileDirectory(
  fs: TileDirectoryFs,
  legacyDir: string,
  currentDir: string,
  /** Only these names are moved (tile files and the index), nothing else is touched. */
  isCacheFile: (name: string) => boolean,
): TileMigrationResult {
  try {
    if (!fs.exists(legacyDir)) return 'nothing-to-migrate';
    const names = fs.list(legacyDir);
    // Tiles first, then the index: a crash in between leaves orphans the loader deletes.
    const ordered = [...names.filter((name) => name !== 'index.json'), ...names.filter((name) => name === 'index.json')];
    let incomplete = false;
    for (const name of ordered) {
      if (!isCacheFile(name)) continue;
      try {
        if (fs.exists(currentDir, name)) continue;
        fs.move(legacyDir, currentDir, name);
      } catch {
        incomplete = true;
      }
    }
    if (incomplete) return 'incomplete';
    fs.removeDirectory(legacyDir);
    return 'migrated';
  } catch {
    return 'failed';
  }
}
