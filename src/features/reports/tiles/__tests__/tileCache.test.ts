import { createHash } from 'node:crypto';

import { TileCache, type TileRequest, type TileStore } from '../tileCache';
import { TILE_MIN_FREE_DISK_BYTES } from '../tileCachePolicy';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, ...new Array(40).fill(1)]);
const DAY = 24 * 60 * 60 * 1000;
const GB = 1024 * 1024 * 1024;
let fileSequence = 0;
const uniqueId = () => (++fileSequence).toString(36);
const identify = async (value: TileRequest) => createHash('sha256')
  .update(JSON.stringify([value.url, Object.entries(value.headers).sort(([a], [b]) => a.localeCompare(b))])).digest('hex');

class MemoryStore implements TileStore {
  files = new Map<string, Uint8Array>();
  index: string | null = null;
  free: number | null = 10 * GB;
  failWrites = false;
  saveIndex = jest.fn(async (json: string) => {
    this.index = json;
  });
  freeDiskBytes() {
    return this.free;
  }
  listTileFiles() {
    return [...this.files.keys()];
  }
  async loadIndex() {
    return this.index;
  }
  removeTileFile(file: string) {
    this.files.delete(file);
  }
  tileFileSize(file: string) {
    return this.files.get(file)?.length ?? null;
  }
  uri(file: string) {
    return `file:///tiles/${file}`;
  }
  async writeTileFile(file: string, bytes: Uint8Array) {
    if (this.failWrites) throw new Error('disk full');
    this.files.set(file, bytes);
  }
}

function response(status: number, body: Uint8Array | string = PNG, headers: Record<string, string> = {}) {
  return {
    arrayBuffer: async () =>
      (typeof body === 'string' ? new TextEncoder().encode(body) : body).slice().buffer,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    ok: status >= 200 && status < 300,
    status,
  } as unknown as Response;
}

function request(x = 1, extra: Partial<TileRequest> = {}): TileRequest {
  return {
    headers: { Authorization: 'Bearer secret-token', 'User-Agent': 'test' },
    sourceId: 'abcdef12',
    url: `https://api.example.test/tiles/15/${x}/2.png`,
    x,
    y: 2,
    z: 15,
    ...extra,
  };
}

function setup(responder: (url: string, init: RequestInit) => Promise<Response> | Response) {
  const store = new MemoryStore();
  const clock = { now: 1_700_000_000_000 };
  const fetchMock = jest.fn(async (url: string, init: RequestInit) => responder(url, init));
  const sleep = jest.fn(async (_ms: number) => undefined);
  const make = () =>
    new TileCache(store, { fetch: fetchMock as unknown as typeof fetch, identify, uniqueId, now: () => clock.now, sleep });
  return { clock, fetchMock, make, sleep, store, cache: make() };
}

describe('TileCache', () => {
  it('downloads a missing tile once, then serves it from disk', async () => {
    const { cache, fetchMock, store } = setup(() => response(200));
    const first = await cache.resolve(request(), true);
    expect(first).toEqual({ kind: 'cached', uri: expect.stringMatching(/^file:\/\/\/tiles\/abcdef12-15-1-2-/) });
    expect(await cache.resolve(request(), false)).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(store.files.size).toBe(1);
  });

  it('keeps tokens and request headers out of the persisted index', async () => {
    const { cache, store } = setup(() => response(200, PNG, { etag: '"v1"' }));
    await cache.resolve(request(), true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(store.index).not.toContain('secret-token');
    expect(store.index).not.toContain('api.example.test');
    expect(store.index).toContain('v1');
  });

  it('serves expired tiles offline and returns null for tiles never saved', async () => {
    const { cache, clock } = setup(() => response(200));
    const saved = await cache.resolve(request(), true);
    clock.now += 40 * DAY - 1;
    expect(await cache.resolve(request(), false)).toEqual(saved);
    expect(await cache.resolve(request(2), false)).toBeNull();
  });

  it('shows the stale tile at once, refreshes it in the background, then swaps files atomically', async () => {
    let version = 0;
    const { cache, clock, store, fetchMock } = setup(() =>
      response(200, Uint8Array.from([0x89, 0x50, 0x4e, 0x47, ...new Array(40 + version++).fill(2)])),
    );
    const refreshed = jest.fn();
    cache.subscribe(refreshed);
    const first = await cache.resolve(request(), true);
    clock.now += 8 * DAY;

    const stale = await cache.resolve(request(), true);
    expect(stale).toEqual(first);
    await new Promise((resolve) => setImmediate(resolve));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(refreshed).toHaveBeenCalledWith('abcdef12/15/1/2');
    expect(store.files.size).toBe(1);
    const next = await cache.resolve(request(), false);
    expect(next).not.toEqual(first);
  });

  it('keeps the existing tile when the refresh fails or returns junk', async () => {
    let mode: 'ok' | 'junk' | 'fail' = 'ok';
    const { cache, clock, store } = setup(() => {
      if (mode === 'fail') throw new Error('offline');
      return mode === 'junk' ? response(200, '<html>nope</html>') : response(200);
    });
    const first = await cache.resolve(request(), true);
    for (const next of ['junk', 'fail'] as const) {
      mode = next;
      clock.now += 8 * DAY;
      await cache.resolve(request(), true);
      await new Promise((resolve) => setImmediate(resolve));
      expect(await cache.resolve(request(), false)).toEqual(first);
      expect(store.files.size).toBe(1);
    }
  });

  it('sends If-None-Match and extends freshness on 304 without rewriting the file', async () => {
    const calls: RequestInit[] = [];
    const { cache, clock, store } = setup((_url, init) => {
      calls.push(init);
      return calls.length === 1 ? response(200, PNG, { etag: '"abc"' }) : response(304);
    });
    await cache.resolve(request(), true);
    const [file] = [...store.files.keys()];
    clock.now += 8 * DAY;
    await cache.resolve(request(), true);
    await new Promise((resolve) => setImmediate(resolve));
    expect((calls[1].headers as Record<string, string>)['If-None-Match']).toBe('"abc"');
    expect([...store.files.keys()]).toEqual([file]);
  });

  it('does not retry a sleeping 503 request during a parallel 429 hold (CAW-109)', async () => {
    jest.useFakeTimers();
    try {
      const { cache, clock, fetchMock, sleep } = setup((_url, init) =>
        (init.headers as Record<string, string>).Authorization === 'Bearer secret-token'
          ? response(503)
          : response(429, '', { 'retry-after': '120' }),
      );
      sleep.mockImplementation((delay) => new Promise((resolve) => setTimeout(resolve, delay)));
      const old = cache.resolve(request(), true);
      await jest.advanceTimersByTimeAsync(0);
      expect(sleep).toHaveBeenCalledWith(1_000);
      const renewed = request(1, { headers: { Authorization: 'Bearer renewed-token' } });
      expect(await cache.resolve(renewed, true)).toBeNull();
      clock.now += 1_000;
      await jest.advanceTimersByTimeAsync(1_000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(await old).toBeNull();
      expect(await cache.retryDelay(request())).toBe(119_000);
    } finally {
      jest.useRealTimers();
    }
  });

  it('retries twice with backoff on server errors, then gives up without retrying 4xx', async () => {
    const server = setup(() => response(503));
    expect(await server.cache.resolve(request(), true)).toBeNull();
    expect(server.fetchMock).toHaveBeenCalledTimes(3);
    expect(server.sleep.mock.calls).toEqual([[1000], [2000]]);

    const blocked = setup(() => response(403));
    expect(await blocked.cache.resolve(request(), true)).toBeNull();
    expect(blocked.fetchMock).toHaveBeenCalledTimes(1);
  });

  it('records why a tile failed and logs each distinct cause once without URLs or tokens', async () => {
    const log = jest.fn();
    const store = new MemoryStore();
    const cache = new TileCache(store, {
      fetch: (async (url: string) =>
        url.includes('/15/9/') ? response(403) : response(503)) as unknown as typeof fetch,
      identify,
      uniqueId,
      log,
      now: () => 1_700_000_000_000,
      sleep: async () => undefined,
    });
    await cache.resolve(request(1), true);
    await cache.resolve(request(2), true);
    await cache.resolve(request(9, { url: 'https://api.example.test/tiles/15/9/2.png?key=secret' }), true);

    expect(cache.lastFailure(request(1))).toBe('HTTP 503');
    expect(cache.lastFailure(request(9))).toBe('HTTP 403');
    expect(log.mock.calls.map(([line]) => line)).toEqual([
      '[map-tiles] HTTP 503 from https://api.example.test',
      '[map-tiles] HTTP 403 from https://api.example.test',
    ]);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret/);
  });

  it('reports a timeout or network error and clears the failure after a success', async () => {
    let mode: 'timeout' | 'network' | 'ok' = 'timeout';
    const { cache, clock } = setup(() => {
      if (mode === 'ok') return response(200);
      const error = new Error(mode);
      if (mode === 'timeout') error.name = 'AbortError';
      throw error;
    });
    await cache.resolve(request(), true);
    expect(cache.lastFailure(request())).toBe('timeout');
    mode = 'network';
    clock.now += 61_000;
    await cache.resolve(request(), true);
    expect(cache.lastFailure(request())).toBe('network error');
    mode = 'ok';
    clock.now += 61_000;
    await cache.resolve(request(), true);
    expect(cache.lastFailure(request())).toBeUndefined();
  });

  it('does not hammer a failing tile: one network attempt per cooldown window', async () => {
    const { cache, clock, fetchMock } = setup(() => response(503));
    await cache.resolve(request(), true);
    await cache.resolve(request(), true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    clock.now += 61_000;
    await cache.resolve(request(), true);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('retries recoverable failures at the cooldown measured from completion (CAW-109)', async () => {
    const { cache, clock, fetchMock } = setup(() => { clock.now += 1_500; return response(503); });
    await cache.resolve(request(), true);
    expect(await cache.retryDelay(request())).toBe(60_000);
    clock.now += 59_999;
    expect(await cache.retryDelay(request())).toBe(1);
    await cache.resolve(request(), true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    clock.now += 1;
    await cache.resolve(request(), true);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('does not retry a terminal refusal until request credentials change (CAW-109)', async () => {
    const { cache, clock, fetchMock } = setup(() => response(403));
    await cache.resolve(request(), true);
    expect(await cache.retryDelay(request())).toBeNull();
    const failureTable = (cache as unknown as { failures: Map<string, unknown> }).failures;
    const retained = JSON.stringify([...failureTable]);
    expect(retained).not.toContain('secret-token');
    expect(retained).not.toContain('api.example.test');
    clock.now += 120_000;
    await cache.resolve(request(), true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await cache.resolve(request(1, { headers: { Authorization: 'Bearer renewed-token' } }), true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('starts renewed credentials without joining the previous pending refusal (CAW-109)', async () => {
    let refuseOld!: (value: Response) => void;
    let finishNew!: (value: Response) => void;
    const { cache, fetchMock } = setup((_url, init) => new Promise((resolve) => {
      if ((init.headers as Record<string, string>).Authorization === 'Bearer secret-token') refuseOld = resolve;
      else finishNew = resolve;
    }));
    const old = cache.resolve(request(), true);
    await new Promise((resolve) => setImmediate(resolve));
    const renewed = request(1, { headers: { Authorization: 'Bearer renewed-token' } });
    const next = cache.resolve(renewed, true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    refuseOld(response(403));
    await old;
    expect(await cache.retryDelay(renewed)).toBe(0);
    finishNew(response(200));
    expect(await next).toMatchObject({ kind: 'cached' });
  });

  it('keeps the newer tile when an older credential request finishes last (CAW-109)', async () => {
    let finishOld!: (value: Response) => void;
    let finishNew!: (value: Response) => void;
    const { cache, store } = setup((_url, init) => new Promise((resolve) => {
      if ((init.headers as Record<string, string>).Authorization === 'Bearer secret-token') finishOld = resolve;
      else finishNew = resolve;
    }));
    const old = cache.resolve(request(), true);
    await new Promise((resolve) => setImmediate(resolve));
    const renewed = request(1, { headers: { Authorization: 'Bearer renewed-token' } });
    const next = cache.resolve(renewed, true);
    await new Promise((resolve) => setImmediate(resolve));
    const newerBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, ...new Array(40).fill(3)]);
    finishNew(response(200, newerBytes));
    const expected = await next;
    finishOld(response(200, PNG));
    await old;
    expect(await cache.resolve(request(), false)).toEqual(expected);
    expect([...store.files.values()]).toEqual([newerBytes]);
  });

  it('keeps a newer replacement when an older same-time file write fails (CAW-109)', async () => {
    const { cache, store } = setup(() => response(200));
    const write = store.writeTileFile.bind(store);
    let releaseOld!: () => void;
    let oldWritten!: () => void;
    const started = new Promise<void>((resolve) => { oldWritten = resolve; });
    let writes = 0;
    store.writeTileFile = async (file, bytes) => {
      await write(file, bytes);
      if (++writes === 1) {
        oldWritten();
        await new Promise<void>((resolve) => { releaseOld = resolve; });
        throw new Error('interrupted write');
      }
    };
    const old = cache.resolve(request(), true);
    await started;
    const newer = cache.resolve(request(1, { headers: { Authorization: 'Bearer renewed-token' } }), true);
    await new Promise((resolve) => setImmediate(resolve));
    releaseOld();
    await old;
    const saved = await newer;
    expect(saved?.kind).toBe('cached');
    expect(await cache.resolve(request(), false)).toEqual(saved);
    expect([...store.files.values()]).toEqual([PNG]);
  });

  it('rechecks a queued renewed request after a shared rate limit starts (CAW-109)', async () => {
    let refuseOld!: (value: Response) => void;
    const releaseFillers: ((value: Response) => void)[] = [];
    const { cache, fetchMock } = setup((url) => new Promise((resolve) => {
      if (url.includes('/15/1/')) refuseOld = resolve;
      else releaseFillers.push(resolve);
    }));
    const old = cache.resolve(request(), true);
    const fillers = [cache.resolve(request(2), true), cache.resolve(request(3), true)];
    await new Promise((resolve) => setImmediate(resolve));
    const renewed = request(1, { headers: { Authorization: 'Bearer renewed-token' } });
    const queued = cache.resolve(renewed, true);
    await new Promise((resolve) => setImmediate(resolve));
    refuseOld(response(429, '', { 'retry-after': '120' }));
    await old;
    await new Promise((resolve) => setImmediate(resolve));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(await queued).toBeNull();
    expect(await cache.retryDelay(renewed)).toBe(120_000);
    releaseFillers.forEach((resolve) => resolve(response(200)));
    await Promise.all(fillers);
  });

  it('honors a rate-limit retry-after before retrying a visible tile (CAW-109)', async () => {
    const { cache, clock, fetchMock } = setup(() => response(429, '', { 'retry-after': '120' }));
    await cache.resolve(request(), true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await cache.retryDelay(request())).toBe(120_000);
    const renewed = request(1, { headers: { Authorization: 'Bearer renewed-token' } });
    expect(await cache.retryDelay(renewed)).toBe(120_000);
    await cache.resolve(renewed, true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    clock.now += 119_999;
    await cache.resolve(request(), true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    clock.now += 1;
    await cache.resolve(request(), true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retains a terminal refusal when a stale image is discarded (CAW-109)', async () => {
    let calls = 0;
    const { cache, clock, fetchMock } = setup(() => ++calls === 1 ? response(200) : response(403));
    const saved = await cache.resolve(request(), true);
    clock.now += 8 * DAY;
    await cache.resolve(request(), true);
    await new Promise((resolve) => setImmediate(resolve));
    await cache.discard(request(), saved!.uri);
    expect(await cache.retryDelay(request())).toBeNull();
    expect(await cache.resolve(request(), true)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps a rate-limit hold if a stale image is discarded (CAW-109)', async () => {
    let calls = 0;
    const { cache, clock, fetchMock } = setup(() => ++calls === 1 ? response(200) : response(429, '', { 'retry-after': '120' }));
    const saved = await cache.resolve(request(), true);
    clock.now += 8 * DAY;
    await cache.resolve(request(), true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await cache.discard(request(), saved!.uri);
    expect(await cache.retryDelay(request())).toBe(120_000);
    expect(await cache.resolve(request(), true)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('removes the viewport abort listener once a tile request settles (CAW-109)', async () => {
    const { cache } = setup(() => response(200));
    const controller = new AbortController();
    const remove = jest.spyOn(controller.signal, 'removeEventListener');
    await cache.resolve(request(), true, controller.signal);
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('never persists no-store tiles and serves them straight from the provider', async () => {
    const { cache, store } = setup(() => response(200, PNG, { 'cache-control': 'no-store' }));
    expect(await cache.resolve(request(), true)).toEqual({
      headers: expect.any(Object),
      kind: 'remote',
      uri: 'https://api.example.test/tiles/15/1/2.png',
    });
    expect(store.files.size).toBe(0);
  });

  it('stops writing when the device would drop below 500 MB free, but still shows the tile', async () => {
    const { cache, store } = setup(() => response(200));
    store.free = TILE_MIN_FREE_DISK_BYTES + 1000;
    expect(await cache.resolve(request(), true)).toMatchObject({ kind: 'remote' });
    expect(store.files.size).toBe(0);
  });

  it('falls back to the provider when the write fails and leaves no partial file', async () => {
    const { cache, store } = setup(() => response(200));
    store.failWrites = true;
    expect(await cache.resolve(request(), true)).toMatchObject({ kind: 'remote' });
    expect(store.files.size).toBe(0);
  });

  it('evicts the least recently used tile when the cap is reached', async () => {
    const store = new MemoryStore();
    const clock = { now: 1_700_000_000_000 };
    const cache = new TileCache(store, {
      budgetBytes: 4096 * 2, // room for two tiles
      fetch: (async () => response(200)) as unknown as typeof fetch,
      identify,
      uniqueId,
      now: () => clock.now,
      sleep: async () => undefined,
    });
    await cache.resolve(request(1), true);
    clock.now += 1000;
    await cache.resolve(request(2), true);
    clock.now += 1000;
    await cache.resolve(request(1), false); // tile 2 is now the least recently used
    clock.now += 1000;

    await cache.resolve(request(3), true);
    expect(await cache.resolve(request(2), false)).toBeNull();
    expect(await cache.resolve(request(1), false)).not.toBeNull();
    expect(await cache.resolve(request(3), false)).not.toBeNull();
    expect(store.files.size).toBe(2);
  });

  it('survives an app restart with its tiles intact', async () => {
    const { cache, make, store } = setup(() => response(200));
    const saved = await cache.resolve(request(), true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(await make().resolve(request(), false)).toEqual(saved);
    expect(store.files.size).toBe(1);
  });

  it('rebuilds from a corrupted index by deleting unreferenced tile files', async () => {
    const { cache, make, store } = setup(() => response(200));
    await cache.resolve(request(), true);
    await new Promise((resolve) => setImmediate(resolve));
    store.index = '{not json';
    expect(await make().resolve(request(), false)).toBeNull();
    expect(store.files.size).toBe(0);
  });

  it('drops index entries whose file vanished or no longer matches its size', async () => {
    const { cache, make, store } = setup(() => response(200));
    await cache.resolve(request(1), true);
    await cache.resolve(request(2), true);
    await new Promise((resolve) => setImmediate(resolve));
    const [first, second] = [...store.files.keys()];
    store.files.delete(first); // purged by the OS
    store.files.set(second, new Uint8Array(100_000)); // truncated/replaced
    const restarted = make();
    expect(await restarted.resolve(request(1), false)).toBeNull();
    expect(await restarted.resolve(request(2), false)).toBeNull();
  });

  it('does not discard a replacement when an older image reports an error (CAW-109)', async () => {
    let version = 0;
    const { cache, clock } = setup(() => response(200, Uint8Array.from([0x89, 0x50, 0x4e, 0x47, ...new Array(40 + version++).fill(2)])));
    const original = await cache.resolve(request(), true);
    clock.now += 8 * DAY;
    await cache.resolve(request(), true);
    await new Promise((resolve) => setImmediate(resolve));
    const replacement = await cache.resolve(request(), false);
    expect(replacement).not.toEqual(original);
    await cache.discard(request(), original!.uri);
    expect(await cache.resolve(request(), false)).toEqual(replacement);
  });

  it('discards a tile that fails to decode so it downloads again', async () => {
    const { cache, fetchMock, store, clock } = setup(() => response(200));
    await cache.resolve(request(), true);
    await cache.discard(request());
    expect(store.files.size).toBe(0);
    clock.now += 60_000;
    await cache.resolve(request(), true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(store.files.size).toBe(1);
  });

  it('runs at most 3 requests at once and skips queued tiles that scrolled away', async () => {
    let active = 0;
    let peak = 0;
    const gates: (() => void)[] = [];
    const { cache, fetchMock } = setup(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => gates.push(resolve));
      active -= 1;
      return response(200);
    });
    const controllers = Array.from({ length: 6 }, () => new AbortController());
    const pending = controllers.map((controller, index) =>
      cache.resolve(request(index + 1), true, controller.signal),
    );
    await new Promise((resolve) => setImmediate(resolve));
    expect(active).toBe(3);
    // Tiles 1-3 are running. Scroll away from the three still queued.
    controllers.slice(0, 3).forEach(() => undefined);
    controllers.slice(3).forEach((controller) => controller.abort());
    gates.splice(0).forEach((open) => open());
    await Promise.all(pending);
    await new Promise((resolve) => setImmediate(resolve));
    expect(peak).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not start a cooldown for a queued tile that was dropped unrun', async () => {
    const gates: (() => void)[] = [];
    const { cache, fetchMock } = setup(async () => {
      await new Promise<void>((resolve) => gates.push(resolve));
      return response(200);
    });
    const running = [1, 2, 3].map((x) => cache.resolve(request(x), true));
    const abort = new AbortController();
    const dropped = cache.resolve(request(4), true, abort.signal);
    await new Promise((resolve) => setImmediate(resolve));
    abort.abort();
    gates.splice(0).forEach((open) => open());
    await Promise.all([...running, dropped]);
    expect(await dropped).toBeNull();
    const again = cache.resolve(request(4), true);
    await new Promise((resolve) => setImmediate(resolve));
    gates.splice(0).forEach((open) => open());
    expect(await again).toMatchObject({ kind: 'cached' });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  describe('cross-zoom fallback', () => {
    const at = (z: number, x: number, y: number): TileRequest =>
      request(x, { url: `https://api.example.test/tiles/${z}/${x}/${y}.png`, y, z });
    async function saved(cache: TileCache, ...tiles: [number, number, number][]) {
      for (const [z, x, y] of tiles) await cache.resolve(at(z, x, y), true);
    }

    it('returns null for an exact hit candidate with nothing saved around it', async () => {
      const { cache } = setup(() => response(200));
      expect(await cache.resolveFallback(at(17, 5, 5))).toBeNull();
    });

    it('still serves an exact hit through resolve, untouched by the fallback', async () => {
      const { cache } = setup(() => response(200));
      await saved(cache, [17, 5, 5]);
      expect(await cache.resolve(at(17, 5, 5), false)).toMatchObject({ kind: 'cached' });
    });

    it.each([
      [1, 16],
      [2, 15],
      [3, 14],
      [4, 13],
      [5, 12],
    ])('overzooms a saved ancestor %i level(s) up (z%i) for a z17 tile', async (depth, parentZ) => {
      const { cache } = setup(() => response(200));
      const x = 0b10110, y = 0b01101; // x=22, y=13 at z17 -> parent at 17-depth
      const scale = 2 ** depth;
      await saved(cache, [parentZ, Math.floor(x / scale), Math.floor(y / scale)]);
      const result = await cache.resolveFallback(at(17, x, y));
      expect(result).toMatchObject({ column: x % scale, kind: 'overzoom', row: y % scale, scale });
      expect((result as { uri: string }).uri).toContain(`-${parentZ}-${Math.floor(x / scale)}-${Math.floor(y / scale)}-`);
    });

    it('reaches z20 from a saved z15 tile but not from z14', async () => {
      const { cache } = setup(() => response(200));
      await saved(cache, [14, 1, 1]);
      expect(await cache.resolveFallback(at(20, 32, 32))).toBeNull();
      await saved(cache, [15, 1, 1]);
      expect(await cache.resolveFallback(at(20, 32, 32))).toMatchObject({ kind: 'overzoom', scale: 32 });
    });

    it('prefers the nearest ancestor', async () => {
      const { cache } = setup(() => response(200));
      await saved(cache, [14, 2, 2], [16, 10, 10]);
      expect(await cache.resolveFallback(at(17, 20, 21))).toMatchObject({ kind: 'overzoom', scale: 2 });
    });

    it('rebuilds a tile from its four saved children', async () => {
      const { cache } = setup(() => response(200));
      await saved(cache, [16, 6, 8], [16, 7, 8], [16, 6, 9], [16, 7, 9]);
      const result = await cache.resolveFallback(at(15, 3, 4));
      expect(result).toMatchObject({ grid: 2, kind: 'children' });
      const parts = (result as { parts: { column: number; row: number }[] }).parts;
      expect(parts.map(({ column, row }) => `${column},${row}`).sort()).toEqual(['0,0', '0,1', '1,0', '1,1']);
    });

    it('uses a complete child set before a further ancestor, and a partial set only as a last resort', async () => {
      const { cache } = setup(() => response(200));
      await saved(cache, [13, 0, 1], [16, 6, 8]);
      // Partial child set (1 of 4) loses to the saved ancestor.
      expect(await cache.resolveFallback(at(15, 3, 4))).toMatchObject({ kind: 'overzoom', scale: 4 });
      const other = setup(() => response(200));
      await saved(other.cache, [16, 6, 8]);
      expect(await other.cache.resolveFallback(at(15, 3, 4))).toMatchObject({
        grid: 2,
        kind: 'children',
        parts: [{ column: 0, row: 0 }],
      });
    });

    it('rebuilds from grandchildren when only z+2 is saved', async () => {
      const { cache } = setup(() => response(200));
      await saved(cache, [17, 12, 16]);
      expect(await cache.resolveFallback(at(15, 3, 4))).toMatchObject({ grid: 4, kind: 'children' });
    });

    it('never mixes sources and never fetches', async () => {
      const { cache, fetchMock } = setup(() => response(200));
      await saved(cache, [16, 5, 5]);
      fetchMock.mockClear();
      expect(await cache.resolveFallback({ sourceId: 'other000', x: 11, y: 11, z: 17 })).toBeNull();
      expect(await cache.resolveFallback(at(17, 11, 11))).not.toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('serves expired and restarted-cache ancestors offline', async () => {
      const { cache, clock, make } = setup(() => response(200));
      await saved(cache, [16, 5, 5]);
      await new Promise((resolve) => setImmediate(resolve));
      clock.now += 20 * DAY;
      expect(await make().resolveFallback(at(17, 10, 11))).toMatchObject({ kind: 'overzoom' });
    });

    it('does not use an ancestor whose file vanished', async () => {
      const { cache, store } = setup(() => response(200));
      await saved(cache, [16, 5, 5]);
      store.files.clear();
      expect(await cache.resolveFallback(at(17, 10, 11))).toBeNull();
    });

    it('keeps tiles used as fallback from being evicted as unused', async () => {
      const { cache, clock, make, store } = setup(() => response(200));
      await saved(cache, [16, 5, 5]);
      clock.now += 25 * DAY;
      await cache.resolveFallback(at(17, 10, 11));
      store.index && (await new Promise((resolve) => setImmediate(resolve)));
      await cache.resolve(at(16, 5, 5), false); // flush due
      clock.now += 25 * DAY;
      expect(await make().resolveFallback(at(17, 10, 11))).not.toBeNull();
    });
  });

  describe('eviction limits', () => {
    it('drops tiles unused for 30 days on the next start', async () => {
      const { cache, clock, make, store } = setup(() => response(200));
      await cache.resolve(request(1), true);
      await new Promise((resolve) => setImmediate(resolve));
      clock.now += 31 * DAY;
      expect(await make().resolve(request(1), false)).toBeNull();
      expect(store.files.size).toBe(0);
    });
  });
});
