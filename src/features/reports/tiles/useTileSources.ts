import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { MapTile } from '@/features/reports/domain/manualMap';

import { tileCache } from './index';
import { tileCacheKey, type TileFallback, type TileRequest, type TileResult } from './tileCache';
import { tileRequestHeaders, tileSourceId } from './tileCachePolicy';

export interface TileImageSource {
  headers?: Record<string, string>;
  uri: string;
}

export interface TileSources {
  /**
   * Development builds only: why tiles failed, e.g. "HTTP 403 x12". Always null
   * in release builds, so no diagnostics reach inspectors.
   */
  diagnostic: string | null;
  /**
   * Tiles with no image of their own that can be drawn from saved tiles at
   * other zooms (render with `TileFallbackImage`). Such a tile is still in
   * `missing`, so code that ignores `fallbacks` behaves exactly as before.
   */
  fallbacks: ReadonlyMap<string, TileFallback>;
  /** Tile keys that settled with no image: not cached and not loadable right now. */
  missing: ReadonlySet<string>;
  /** Call when an image failed to decode so the cache drops it and re-downloads. */
  reportTileError: (tileKey: string) => void;
  /** Stable per-tile source, so a re-render never makes expo-image reload. */
  sources: ReadonlyMap<string, TileImageSource>;
}

function toSource(result: TileResult): TileImageSource {
  return result.kind === 'cached'
    ? { uri: result.uri }
    : { headers: result.headers, uri: result.uri };
}

/**
 * Resolves each visible tile through the on-device cache: cached tiles show
 * even offline or expired, expired ones refresh in the background when online,
 * and missing ones download once online. Nothing here ever blocks drawing or
 * saving; an unavailable tile simply stays out of `sources`.
 */
export function useTileSources(
  tiles: readonly MapTile[],
  urlTemplate: string | null,
  { authToken, isOnline }: { authToken?: string | null; isOnline: boolean | null },
): TileSources {
  const [state, setState] = useState<{
    fallbacks: ReadonlyMap<string, TileFallback>;
    missing: ReadonlySet<string>;
    reasons: ReadonlyMap<string, string>;
    sources: ReadonlyMap<string, TileImageSource>;
  }>({ fallbacks: new Map(), missing: new Set(), reasons: new Map(), sources: new Map() });
  const online = isOnline === true;
  const requests = useRef(new Map<string, TileRequest>());
  const refreshVisible = useRef<(key: string) => void>(() => undefined);

  const tilesSignature = tiles.map((tile) => tile.key).join('|');
  const resolvedRequests = useMemo(() => {
    const sourceId = urlTemplate ? tileSourceId(urlTemplate) : '';
    return tiles.map((tile) => ({
      key: tile.key,
      request: {
        headers: tileRequestHeaders(tile.url, authToken),
        sourceId,
        url: tile.url,
        x: tile.x,
        y: tile.y,
        z: tile.z,
      } satisfies TileRequest,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tiles are fully described by their keys
  }, [authToken, tilesSignature, urlTemplate]);

  const load = useCallback(
    async (key: string, request: TileRequest, signal?: AbortSignal) => {
      let result: TileResult | null = null;
      try {
        result = await tileCache.resolve(request, online, signal);
      } catch {
        result = null;
      }
      if (signal?.aborted) return false;
      let fallback: TileFallback | null = null;
      if (!result) {
        try {
          fallback = await tileCache.resolveFallback(request);
        } catch {
          fallback = null;
        }
      }
      if (signal?.aborted) return false;
      setState((current) => {
        // Prune to the tiles currently requested so state cannot grow while panning.
        const sources = new Map(
          [...current.sources].filter(([tileKey]) => requests.current.has(tileKey)),
        );
        const missing = new Set(
          [...current.missing].filter((tileKey) => requests.current.has(tileKey)),
        );
        const reasons = new Map(
          [...current.reasons].filter(([tileKey]) => requests.current.has(tileKey)),
        );
        const fallbacks = new Map(
          [...current.fallbacks].filter(([tileKey]) => requests.current.has(tileKey)),
        );
        if (fallback && !sources.has(key)) fallbacks.set(key, fallback);
        else fallbacks.delete(key);
        const reason = result ? undefined : tileCache.lastFailure(request);
        if (reason) reasons.set(key, reason);
        else reasons.delete(key);
        if (result) {
          const next = toSource(result);
          const previous = sources.get(key);
          if (previous?.uri !== next.uri) sources.set(key, next);
          missing.delete(key);
        } else if (!sources.has(key)) {
          missing.add(key);
        }
        return { fallbacks, missing, reasons, sources };
      });
      return result === null;
    },
    [online],
  );

  useEffect(() => {
    const controller = new AbortController();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    requests.current = new Map(resolvedRequests.map(({ key, request }) => [key, request]));
    const refresh = (key: string) => {
      const request = requests.current.get(key);
      if (!request || controller.signal.aborted) return;
      const timer = timers.get(key);
      if (timer !== undefined) clearTimeout(timer);
      timers.delete(key);
      void load(key, request, controller.signal).then((missing) => {
        if (!missing || !online || controller.signal.aborted) return;
        const delay = tileCache.retryDelay(request);
        if (delay === null) return;
        const wait = delay === 0 && !tileCache.lastFailure(request) ? 1_000 : Math.max(1, delay);
        timers.set(key, setTimeout(() => refresh(key), Math.min(wait, 2_147_483_647)));
      });
    };
    refreshVisible.current = refresh;
    for (const { key } of resolvedRequests) refresh(key);
    return () => {
      controller.abort();
      for (const timer of timers.values()) clearTimeout(timer);
      refreshVisible.current = () => undefined;
    };
  }, [load, online, resolvedRequests]);

  useEffect(
    () =>
      tileCache.subscribe((cacheKey) => {
        for (const [key, request] of requests.current) {
          if (tileCacheKey(request) === cacheKey) refreshVisible.current(key);
        }
      }),
    [load],
  );

  const reportTileError = useCallback(
    (key: string) => {
      const request = requests.current.get(key);
      if (!request) return;
      void tileCache.discard(request).then(() => {
        setState((current) => {
          const sources = new Map(current.sources);
          sources.delete(key);
          return { fallbacks: current.fallbacks, missing: current.missing, reasons: current.reasons, sources };
        });
        refreshVisible.current(key);
      });
    },
    [],
  );

  // Only tiles currently on screen count; keeps state from growing while panning.
  const visible = new Set(tiles.map((tile) => tile.key));
  const sources = useMemo(
    () => new Map([...state.sources].filter(([key]) => visible.has(key))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- visible derives from tilesSignature
    [state.sources, tilesSignature],
  );
  const fallbacks = useMemo(
    () => new Map([...state.fallbacks].filter(([key]) => visible.has(key) && !sources.has(key))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- visible derives from tilesSignature
    [state.fallbacks, sources, tilesSignature],
  );
  const missing = useMemo(
    () => new Set([...state.missing].filter((key) => visible.has(key) && !sources.has(key))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- visible derives from tilesSignature
    [state.missing, sources, tilesSignature],
  );

  let diagnostic: string | null = null;
  if (__DEV__) {
    const counts = new Map<string, number>();
    for (const key of missing) {
      const reason = state.reasons.get(key);
      if (reason) counts.set(reason, (counts.get(reason) ?? 0) + 1);
    }
    diagnostic =
      counts.size > 0
        ? [...counts].map(([reason, count]) => `${reason} x${count}`).join(', ')
        : null;
  }

  return { diagnostic, fallbacks, missing, reportTileError, sources };
}
