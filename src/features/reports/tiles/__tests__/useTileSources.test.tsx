import { act, renderHook } from '@testing-library/react-native';

import type { MapTile } from '@/features/reports/domain/manualMap';
import { tileCache } from '@/features/reports/tiles';

import { tileCacheKey } from '../tileCache';
import { useTileSources } from '../useTileSources';

const template = 'https://tiles.example.test/{z}/{x}/{y}.png';
const tile = (x: number): MapTile => ({ key: `15/${x}/2`, left: 0, top: 0, url: `https://tiles.example.test/15/${x}/2.png`, x, y: 2, z: 15 });

describe('visible tile recovery (CAW-109)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(tileCache.resolve).mockReset();
    jest.mocked(tileCache.subscribe).mockReset().mockImplementation(() => () => undefined);
    jest.mocked(tileCache.resolveFallback).mockReset().mockResolvedValue(null);
    jest.mocked(tileCache.lastFailure).mockReset().mockReturnValue('HTTP 503');
    jest.mocked(tileCache.retryDelay).mockReset().mockResolvedValue(60_000);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('retries at the first eligible time after a nonzero request duration', async () => {
    jest.mocked(tileCache.resolve).mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(null), 1_500)));
    const tiles = [tile(1)];
    const view = await renderHook(() => useTileSources(tiles, template, { isOnline: true }));
    await act(async () => { await jest.advanceTimersByTimeAsync(1_500); });
    await act(async () => { await jest.advanceTimersByTimeAsync(59_999); });
    expect(tileCache.resolve).toHaveBeenCalledTimes(1);
    await act(async () => { await jest.advanceTimersByTimeAsync(1); });
    expect(tileCache.resolve).toHaveBeenCalledTimes(2);
    await view.unmount();
  });

  it('shows saved fallback while the exact image is pending and until it displays (CAW-109)', async () => {
    let finish!: (value: { kind: 'cached'; uri: string }) => void;
    jest.mocked(tileCache.resolve).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    jest.mocked(tileCache.resolveFallback).mockResolvedValue({ kind: 'overzoom', column: 0, row: 0, scale: 2, uri: 'file:///tiles/saved.png' });
    const tiles = [tile(1)];
    const view = await renderHook(() => useTileSources(tiles, template, { isOnline: true }));
    await act(async () => { await Promise.resolve(); });
    expect(view.result.current.fallbacks.has(tiles[0].key)).toBe(true);
    await act(async () => { finish({ kind: 'cached', uri: 'file:///tiles/exact.png' }); await Promise.resolve(); });
    expect(view.result.current.fallbacks.has(tiles[0].key)).toBe(true);
    const source = view.result.current.sources.get(tiles[0].key)!;
    await act(async () => view.result.current.reportTileDisplayed(tiles[0].key, source));
    expect(view.result.current.fallbacks.has(tiles[0].key)).toBe(false);
    await view.unmount();
  });

  it('keeps a saved fallback when an already displayed tile is replaced (CAW-109)', async () => {
    let notify!: (key: string) => void;
    let finishReplacement!: (value: { kind: 'cached'; uri: string }) => void;
    jest.mocked(tileCache.subscribe).mockImplementation((listener) => { notify = listener; return () => undefined; });
    jest.mocked(tileCache.resolve).mockResolvedValueOnce({ kind: 'cached', uri: 'file:///tiles/old.png' });
    const tiles = [tile(1)];
    const view = await renderHook(() => useTileSources(tiles, template, { isOnline: true }));
    await act(async () => { await Promise.resolve(); });
    const old = view.result.current.sources.get(tiles[0].key)!;
    await act(async () => view.result.current.reportTileDisplayed(tiles[0].key, old));
    const fallback = { kind: 'overzoom' as const, column: 0, row: 0, scale: 2, uri: 'file:///tiles/saved.png' };
    jest.mocked(tileCache.resolveFallback).mockResolvedValue(fallback);
    jest.mocked(tileCache.resolve).mockImplementationOnce(() => new Promise((resolve) => { finishReplacement = resolve; }));
    const request = jest.mocked(tileCache.resolve).mock.calls[0][0];
    await act(async () => { notify(tileCacheKey(request)); await Promise.resolve(); });
    await act(async () => { finishReplacement({ kind: 'cached', uri: 'file:///tiles/new.png' }); await Promise.resolve(); });
    expect(view.result.current.fallbacks.get(tiles[0].key)).toEqual(fallback);
    const replacement = view.result.current.sources.get(tiles[0].key)!;
    expect(replacement.uri).toBe('file:///tiles/new.png');
    await act(async () => view.result.current.reportTileDisplayed(tiles[0].key, replacement));
    expect(view.result.current.fallbacks.has(tiles[0].key)).toBe(false);
    await view.unmount();
  });

  it('does not schedule automatic retry for a terminal refusal', async () => {
    jest.mocked(tileCache.resolve).mockResolvedValue(null);
    jest.mocked(tileCache.lastFailure).mockReturnValue('HTTP 403');
    jest.mocked(tileCache.retryDelay).mockResolvedValue(null);
    const tiles = [tile(1)];
    const view = await renderHook(() => useTileSources(tiles, template, { isOnline: true }));
    await act(async () => { await jest.advanceTimersByTimeAsync(180_000); });
    expect(tileCache.resolve).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('aborts old viewport requests so they cannot retry after fallback lookup', async () => {
    let finishOld!: (value: null) => void;
    jest.mocked(tileCache.resolve).mockImplementation(() => new Promise((resolve) => { finishOld = resolve; }));
    const oldTiles = [tile(1)];
    const nextTiles = [tile(2)];
    const view = await renderHook(({ tiles }: { tiles: MapTile[] }) => useTileSources(tiles, template, { isOnline: true }), { initialProps: { tiles: oldTiles } });
    const signal = jest.mocked(tileCache.resolve).mock.calls[0][2];
    const finishFirst = finishOld;
    await view.rerender({ tiles: nextTiles });
    expect(signal?.aborted).toBe(true);
    await act(async () => { finishFirst(null); await Promise.resolve(); });
    await act(async () => { await jest.advanceTimersByTimeAsync(180_000); });
    expect(tileCache.resolveFallback).toHaveBeenCalledTimes(2);
    expect(tileCache.resolve).toHaveBeenCalledTimes(2);
    await view.unmount();
  });
});
