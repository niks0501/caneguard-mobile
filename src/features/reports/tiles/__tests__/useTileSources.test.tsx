import { act, renderHook } from '@testing-library/react-native';

import type { MapTile } from '@/features/reports/domain/manualMap';
import { tileCache } from '@/features/reports/tiles';

import { useTileSources } from '../useTileSources';

const template = 'https://tiles.example.test/{z}/{x}/{y}.png';
const tile = (x: number): MapTile => ({ key: `15/${x}/2`, left: 0, top: 0, url: `https://tiles.example.test/15/${x}/2.png`, x, y: 2, z: 15 });

describe('visible tile recovery (CAW-109)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(tileCache.resolve).mockReset();
    jest.mocked(tileCache.resolveFallback).mockReset().mockResolvedValue(null);
    jest.mocked(tileCache.lastFailure).mockReset().mockReturnValue('HTTP 503');
    jest.mocked(tileCache.retryDelay).mockReset().mockReturnValue(60_000);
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

  it('does not schedule automatic retry for a terminal refusal', async () => {
    jest.mocked(tileCache.resolve).mockResolvedValue(null);
    jest.mocked(tileCache.lastFailure).mockReturnValue('HTTP 403');
    jest.mocked(tileCache.retryDelay).mockReturnValue(null);
    const tiles = [tile(1)];
    const view = await renderHook(() => useTileSources(tiles, template, { isOnline: true }));
    await act(async () => { await jest.advanceTimersByTimeAsync(180_000); });
    expect(tileCache.resolve).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('aborts old viewport requests before they can request fallbacks or retry', async () => {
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
    expect(tileCache.resolveFallback).not.toHaveBeenCalled();
    expect(tileCache.resolve).toHaveBeenCalledTimes(2);
    await view.unmount();
  });
});
