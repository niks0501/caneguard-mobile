import { migrateTileDirectory, type TileDirectoryFs } from '../tileDirectoryMigration';

const TILE = 'abcdef12-15-1-2-lx.tile';
const isCacheFile = (name: string) => name === 'index.json' || name.endsWith('.tile');

function memoryFs(initial: Record<string, string[]>, opts: { failMove?: string[]; failRemove?: boolean } = {}) {
  const dirs = new Map(Object.entries(initial).map(([dir, names]) => [dir, new Set(names)]));
  const fs: TileDirectoryFs = {
    exists: (dir, name) => (name ? !!dirs.get(dir)?.has(name) : dirs.has(dir)),
    list: (dir) => {
      const names = dirs.get(dir);
      if (!names) throw new Error('missing');
      return [...names];
    },
    move: (from, to, name) => {
      if (opts.failMove?.includes(name)) throw new Error('io');
      dirs.get(from)!.delete(name);
      dirs.get(to)!.add(name);
    },
    removeDirectory: (dir) => {
      if (opts.failRemove) throw new Error('io');
      dirs.delete(dir);
    },
  };
  return { dirs, fs };
}

describe('migrateTileDirectory', () => {
  it('does nothing on a fresh install', () => {
    const { dirs, fs } = memoryFs({ new: [] });
    expect(migrateTileDirectory(fs, 'old', 'new', isCacheFile)).toBe('nothing-to-migrate');
    expect([...dirs.get('new')!]).toEqual([]);
  });

  it('moves tiles and index, then removes the old directory', () => {
    const { dirs, fs } = memoryFs({ new: [], old: [TILE, 'index.json', 'index.json.tmp'] });
    expect(migrateTileDirectory(fs, 'old', 'new', isCacheFile)).toBe('migrated');
    expect([...dirs.get('new')!].sort()).toEqual([TILE, 'index.json']);
    expect(dirs.has('old')).toBe(false);
  });

  it('is idempotent: a second run finds nothing to do', () => {
    const { fs } = memoryFs({ new: [], old: [TILE, 'index.json'] });
    migrateTileDirectory(fs, 'old', 'new', isCacheFile);
    expect(migrateTileDirectory(fs, 'old', 'new', isCacheFile)).toBe('nothing-to-migrate');
  });

  it('never overwrites what already exists in the new directory', () => {
    const { dirs, fs } = memoryFs({ new: ['index.json'], old: [TILE, 'index.json'] });
    const move = jest.spyOn(fs, 'move');
    migrateTileDirectory(fs, 'old', 'new', isCacheFile);
    expect(move).not.toHaveBeenCalledWith('old', 'new', 'index.json');
    expect([...dirs.get('new')!].sort()).toEqual([TILE, 'index.json']);
  });

  it('keeps the old directory and retries when a move fails, moving the rest', () => {
    const other = 'abcdef12-15-3-4-lx.tile';
    const { dirs, fs } = memoryFs({ new: [], old: [TILE, other, 'index.json'] }, { failMove: [TILE] });
    expect(migrateTileDirectory(fs, 'old', 'new', isCacheFile)).toBe('incomplete');
    expect([...dirs.get('old')!]).toEqual([TILE]);
    expect([...dirs.get('new')!].sort()).toEqual([other, 'index.json']);
  });

  it('leaves unrelated files alone and never throws', () => {
    const { dirs, fs } = memoryFs({ new: [], old: ['notes.txt'] }, { failRemove: true });
    expect(migrateTileDirectory(fs, 'old', 'new', isCacheFile)).toBe('failed');
    expect(dirs.get('old')!.has('notes.txt')).toBe(true);
    const broken: TileDirectoryFs = { ...fs, exists: () => { throw new Error('io'); } };
    expect(migrateTileDirectory(broken, 'old', 'new', isCacheFile)).toBe('failed');
  });
});
