import {
  accountedBytes,
  isTileExpired,
  isValidTileImage,
  planEviction,
  resolveTileFreshness,
  TILE_MAX_CONCURRENT_REQUESTS,
  TILE_MIN_FREE_DISK_BYTES,
  TILE_RECHECK_COOLDOWN_MS,
  TILE_REQUEST_TIMEOUT_MS,
  TILE_RETRY_DELAYS_MS,
  type TileCacheEntry,
} from './tileCachePolicy';
import {
  childrenPlan,
  MAX_CHILD_DEPTH,
  MAX_OVERZOOM_DEPTH,
  overzoomPlan,
  type TileAddress,
} from './tileFallback';

export interface TileRequest {
  /** Headers for the network request only; never persisted. */
  headers: Record<string, string>;
  sourceId: string;
  url: string;
  x: number;
  y: number;
  z: number;
}

/** `cached`: a local file. `remote`: show straight from the provider (nothing persisted). */
export type TileResult =
  | { kind: 'cached'; uri: string }
  | { headers: Record<string, string>; kind: 'remote'; uri: string };

/**
 * A tile with no saved copy of its own, drawn from saved tiles at other zooms.
 * `overzoom`: show `uri` enlarged `scale` times and crop the square at (`column`, `row`).
 * `children`: place each part in a `grid` x `grid` layout covering the tile.
 */
export type TileFallback =
  | { column: number; kind: 'overzoom'; row: number; scale: number; uri: string }
  | {
      grid: number;
      kind: 'children';
      parts: { column: number; row: number; uri: string }[];
    };

/** File and index access. The only place that touches the filesystem. */
export interface TileStore {
  /** Free device bytes, or null when the platform cannot say. */
  freeDiskBytes(): number | null;
  /** Names of tile files on disk (only files this cache could have written). */
  listTileFiles(): string[];
  loadIndex(): Promise<string | null>;
  removeTileFile(file: string): void;
  saveIndex(json: string): Promise<void>;
  /** Size in bytes, or null when the file is missing. */
  tileFileSize(file: string): number | null;
  uri(file: string): string;
  writeTileFile(file: string, bytes: Uint8Array): Promise<void>;
}

interface TileCacheDeps {
  /** Tile storage budget; the policy default unless a test shrinks it. */
  budgetBytes?: number;
  fetch: typeof fetch;
  identify: (request: TileRequest) => Promise<string>;
  uniqueId: () => string;
  /** Diagnostics sink (development builds only); never receives URLs, headers or tokens. */
  log?: (message: string) => void;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

interface Job {
  background: boolean;
  key: string;
  promise: Promise<TileResult | null>;
  request: TileRequest;
  /** False when the job was dropped unrun (tile left the view), so it must not start a cooldown. */
  ran: boolean;
  start: () => void;
  waiters: number;
}

const INDEX_VERSION = 1;
const INDEX_FLUSH_INTERVAL_MS = 60_000;

export function tileCacheKey(request: Pick<TileRequest, 'sourceId' | 'x' | 'y' | 'z'>) {
  return `${request.sourceId}/${request.z}/${request.x}/${request.y}`;
}

function isEntry(value: unknown): value is TileCacheEntry {
  const entry = value as Partial<TileCacheEntry> | null;
  return (
    !!entry &&
    typeof entry.file === 'string' &&
    [entry.bytes, entry.fetchedAt, entry.expiresAt, entry.lastUsedAt].every(
      (field) => typeof field === 'number' && Number.isFinite(field),
    ) &&
    (entry.etag === undefined || typeof entry.etag === 'string') &&
    (entry.pinned === undefined || typeof entry.pinned === 'boolean')
  );
}

export class TileCache {
  private active = 0;
  private dirty = false;
  private index: Record<string, TileCacheEntry> = {};
  private readonly inflight = new Map<string, Job>();
  private readonly generations = new Map<string, number>();
  private readonly publications = new Map<string, Promise<void>>();
  private readonly lastAttempt = new Map<string, number>();
  private readonly transientHold = new Map<string, number>();
  private readonly failures = new Map<string, { notBefore: number; reason: string; retryable: boolean }>();
  private readonly failureReasons = new Map<string, string>();
  private readonly loggedFailures = new Set<string>();
  private lastFlush = 0;
  private readonly listeners = new Set<(key: string) => void>();
  private queue: Job[] = [];
  private ready: Promise<void> | null = null;
  private saving = false;

  constructor(
    private readonly store: TileStore,
    private readonly deps: TileCacheDeps,
  ) {}

  /** Called when a background refresh replaced a tile that is already on screen. */
  subscribe(listener: (key: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Cached tile (even when expired), else a fetch when online, else null.
   * An expired tile is returned immediately and refreshed in the background.
   * `signal` drops a still-queued fetch once the tile scrolls out of view.
   */
  async resolve(
    request: TileRequest,
    online: boolean,
    signal?: AbortSignal,
  ): Promise<TileResult | null> {
    await this.ensureReady();
    const key = tileCacheKey(request);
    const entry = this.validEntry(key);
    const now = this.deps.now();

    if (entry) {
      entry.lastUsedAt = now;
      this.flushIfDue(now);
      if (online && isTileExpired(entry, now)) {
        void this.requestKey(request).then((identity) => {
          if (!signal?.aborted && this.mayAttempt(identity, key)) void this.enqueue(request, true, identity);
        }).catch(() => this.deps.log?.('[map-tiles] request identity unavailable'));
      }
      return { kind: 'cached', uri: this.store.uri(entry.file) };
    }
    if (!online || signal?.aborted) return null;
    const identity = await this.requestKey(request);
    if (!this.mayAttempt(identity, key) || signal?.aborted) return null;
    const job = this.enqueue(request, false, identity);
    job.waiters += 1;
    const onAbort = () => { job.waiters -= 1; };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      return await job.promise;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /**
   * Offline stand-in for a tile that is not saved at its own zoom, from saved
   * tiles of the same source at other zooms. Order: complete set of 4 children
   * or the nearest saved ancestor (nearer = sharper), then partial children.
   * Never touches the network; null when nothing usable is saved.
   */
  async resolveFallback(
    request: Pick<TileRequest, 'sourceId' | 'x' | 'y' | 'z'>,
  ): Promise<TileFallback | null> {
    await this.ensureReady();
    const now = this.deps.now();
    const tile: TileAddress = { x: request.x, y: request.y, z: request.z };
    const saved = (address: TileAddress) => {
      const entry = this.validEntry(tileCacheKey({ ...address, sourceId: request.sourceId }));
      return entry ? { entry, uri: this.store.uri(entry.file) } : null;
    };
    const touch = (...entries: TileCacheEntry[]) => {
      for (const entry of entries) entry.lastUsedAt = now;
      this.flushIfDue(now);
    };
    const children = (depth: number) => {
      const plan = childrenPlan(tile, depth);
      const parts = (plan?.placements ?? []).flatMap(({ child, column, row }) => {
        const found = saved(child);
        return found ? [{ column, entry: found.entry, row, uri: found.uri }] : [];
      });
      return plan && parts.length > 0 ? { grid: plan.grid, parts } : null;
    };
    const fromChildren = (found: NonNullable<ReturnType<typeof children>>): TileFallback => {
      touch(...found.parts.map((part) => part.entry));
      return {
        grid: found.grid,
        kind: 'children',
        parts: found.parts.map(({ column, row, uri }) => ({ column, row, uri })),
      };
    };

    for (let depth = 1; depth <= MAX_OVERZOOM_DEPTH; depth += 1) {
      const plan = overzoomPlan(tile, depth);
      const parent = plan ? saved(plan.parent) : null;
      if (plan && parent) {
        touch(parent.entry);
        return { column: plan.column, kind: 'overzoom', row: plan.row, scale: plan.scale, uri: parent.uri };
      }
      if (depth === 1) {
        const nearChildren = children(1);
        if (nearChildren && nearChildren.parts.length === nearChildren.grid ** 2) {
          return fromChildren(nearChildren);
        }
      }
    }
    for (let depth = 1; depth <= MAX_CHILD_DEPTH; depth += 1) {
      const found = children(depth);
      if (found) return fromChildren(found);
    }
    return null;
  }

  /**
   * Why the last download of this tile failed (e.g. "HTTP 403", "timeout"), so
   * a blank map can be diagnosed. Short text only: no URL, header or token.
   */
  lastFailure(request: Pick<TileRequest, 'sourceId' | 'x' | 'y' | 'z'>): string | undefined {
    return this.failureReasons.get(tileCacheKey(request));
  }

  private async requestKey(request: TileRequest): Promise<string> {
    return `${tileCacheKey(request)}/${await this.deps.identify(request)}`;
  }

  async retryDelay(request: TileRequest): Promise<number | null> {
    return this.retryDelayForKey(await this.requestKey(request), tileCacheKey(request));
  }

  private retryDelayForKey(key: string, tileKey: string): number | null {
    const failure = this.failures.get(key);
    if (failure && !failure.retryable) return null;
    const last = this.lastAttempt.get(key);
    const now = this.deps.now();
    const cooldown = last === undefined || now < last ? 0 : Math.max(0, last + TILE_RECHECK_COOLDOWN_MS - now);
    return Math.max(cooldown, failure?.retryable ? failure.notBefore - now : 0, (this.transientHold.get(tileKey) ?? 0) - now);
  }

  /** Drop a tile that failed to decode so the next request downloads it again. */
  async discard(request: Pick<TileRequest, 'sourceId' | 'x' | 'y' | 'z'>, expectedUri?: string) {
    await this.ensureReady();
    const key = tileCacheKey(request);
    const entry = this.index[key];
    if (!entry || (expectedUri !== undefined && this.store.uri(entry.file) !== expectedUri)) return;
    delete this.index[key];
    this.store.removeTileFile(entry.file);
    void this.persist();
  }

  private ensureReady(): Promise<void> {
    this.ready ??= this.load().catch(() => {
      this.index = {};
    });
    return this.ready;
  }

  /** Rebuilds a trustworthy index: corrupt/missing data is discarded, never trusted. */
  private async load() {
    let parsed: unknown = null;
    try {
      const raw = await this.store.loadIndex();
      parsed = raw ? JSON.parse(raw) : null;
    } catch {
      parsed = null;
    }
    const source =
      (parsed as { entries?: unknown; version?: unknown } | null)?.version === INDEX_VERSION
        ? (parsed as { entries?: Record<string, unknown> }).entries
        : null;
    const referenced = new Set<string>();
    let changed = false;
    for (const [key, value] of Object.entries(source ?? {})) {
      if (isEntry(value) && !referenced.has(value.file) && this.fileMatches(value)) {
        this.index[key] = value;
        referenced.add(value.file);
      } else {
        changed = true;
      }
    }
    for (const file of this.store.listTileFiles()) {
      if (!referenced.has(file)) {
        this.store.removeTileFile(file);
        changed = true;
      }
    }
    const { evict } = planEviction(this.index, { budgetBytes: this.deps.budgetBytes, now: this.deps.now() });
    for (const key of evict) this.evict(key);
    if (evict.length > 0 || changed) await this.persist();
  }

  private fileMatches(entry: TileCacheEntry) {
    const size = this.store.tileFileSize(entry.file);
    return size !== null && accountedBytes(size) === entry.bytes;
  }

  private validEntry(key: string): TileCacheEntry | null {
    const entry = this.index[key];
    if (!entry) return null;
    if (this.fileMatches(entry)) return entry;
    this.evict(key);
    void this.persist();
    return null;
  }

  private evict(key: string) {
    const entry = this.index[key];
    if (!entry) return;
    delete this.index[key];
    this.store.removeTileFile(entry.file);
  }

  private mayAttempt(identity: string, tileKey: string) {
    return this.retryDelayForKey(identity, tileKey) === 0;
  }

  private enqueue(request: TileRequest, background: boolean, key: string): Job {
    const existing = this.inflight.get(key);
    if (existing) return existing;

    let start!: () => void;
    const started = new Promise<void>((resolve) => {
      start = resolve;
    });
    const job: Job = {
      background,
      key,
      promise: Promise.resolve(null),
      ran: false,
      request,
      start,
      waiters: 0,
    };
    job.promise = started
      .then(() => {
        const tileKey = tileCacheKey(request);
        if ((!job.background && job.waiters <= 0) || !this.mayAttempt(key, tileKey)) return null;
        job.ran = true;
        const generation = (this.generations.get(tileKey) ?? 0) + 1;
        this.generations.set(tileKey, generation);
        return this.download(request, key, generation);
      })
      .finally(() => {
        this.inflight.delete(key);
        this.active -= 1;
        if (job.ran) {
          const now = this.deps.now();
          this.lastAttempt.set(key, now);
          const failure = this.failures.get(key);
          const tileKey = tileCacheKey(request);
          if (failure?.retryable) this.transientHold.set(tileKey, Math.max(this.transientHold.get(tileKey) ?? 0, now + TILE_RECHECK_COOLDOWN_MS, failure.notBefore));
        }
        this.pump();
      });
    this.inflight.set(key, job);
    this.queue.push(job);
    this.pump();
    return job;
  }

  private pump() {
    while (this.active < TILE_MAX_CONCURRENT_REQUESTS && this.queue.length > 0) {
      // Newest request first: the tile the user is looking at now matters most.
      const job = this.queue.pop()!;
      this.active += 1;
      job.start();
    }
  }

  private async download(request: TileRequest, identity: string, generation: number): Promise<TileResult | null> {
    const key = tileCacheKey(request);
    const previous = this.index[key] ?? null;
    const remote: TileResult = {
      headers: request.headers,
      kind: 'remote',
      uri: request.url,
    };

    for (let attempt = 0; ; attempt += 1) {
      if (attempt > 0 && (this.transientHold.get(key) ?? 0) > this.deps.now()) {
        const current = this.validEntry(key);
        return current ? this.cachedResult(current) : null;
      }
      let statusRecorded = false;
      try {
        const response = await this.fetchWithTimeout(request, previous?.etag);
        if (response.status === 304 && previous) {
          return this.publish(key, generation, () => {
            const current = this.index[key];
            return current === previous ? this.renew(key, current, response.headers, identity) : current ? this.cachedResult(current) : null;
          });
        }
        if (response.status >= 500 || response.status === 408 || response.status === 429) {
          const retryAfter = response.headers.get('retry-after');
          const seconds = retryAfter === null ? NaN : Number(retryAfter);
          const retryAt = Number.isFinite(seconds) && seconds >= 0
            ? this.deps.now() + seconds * 1000
            : retryAfter === null ? NaN : Date.parse(retryAfter);
          this.recordFailure(identity, request, `HTTP ${response.status}`, true, Number.isFinite(retryAt) ? retryAt : 0);
          if (response.status === 429 || retryAt > this.deps.now()) {
            this.transientHold.set(key, Math.max(this.transientHold.get(key) ?? 0, this.deps.now() + TILE_RECHECK_COOLDOWN_MS, Number.isFinite(retryAt) ? retryAt : 0));
            return previous ? this.cachedResult(previous) : null;
          }
          statusRecorded = true;
          throw new Error(`Tile server error ${response.status}`);
        }
        if (!response.ok) {
          this.recordFailure(identity, request, `HTTP ${response.status}`, false);
          return previous ? this.cachedResult(previous) : null;
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (!isValidTileImage(bytes)) {
          this.recordFailure(identity, request, 'response was not a map image', true);
          return previous ? this.cachedResult(previous) : null;
        }
        this.failures.delete(identity);
        this.failureReasons.delete(key);
        const freshness = resolveTileFreshness(response.headers, this.deps.now());
        if (!freshness.cacheable) return remote;
        const saved = await this.publish(key, generation, () => this.commit(key, request, bytes, freshness.expiresAt, response.headers, generation));
        return saved ?? remote;
      } catch (error) {
        if (!statusRecorded) {
          const aborted = (error as { name?: string } | null)?.name === 'AbortError';
          this.recordFailure(identity, request, aborted ? 'timeout' : 'network error', true);
        }
        const delay = TILE_RETRY_DELAYS_MS[attempt];
        if (delay === undefined) return previous ? this.cachedResult(previous) : null;
        await this.deps.sleep(delay);
      }
    }
  }

  private recordFailure(key: string, request: TileRequest, reason: string, retryable: boolean, notBefore = 0) {
    this.failures.set(key, { notBefore, reason, retryable });
    this.failureReasons.set(tileCacheKey(request), reason);
    let origin = 'tile server';
    try {
      origin = new URL(request.url).origin;
    } catch {
      // Keep the generic label.
    }
    const line = `[map-tiles] ${reason} from ${origin}`;
    if (this.loggedFailures.has(line)) return;
    this.loggedFailures.add(line);
    this.deps.log?.(line);
  }

  private cachedResult(entry: TileCacheEntry): TileResult {
    return { kind: 'cached', uri: this.store.uri(entry.file) };
  }

  private async fetchWithTimeout(request: TileRequest, etag?: string) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TILE_REQUEST_TIMEOUT_MS);
    try {
      return await this.deps.fetch(request.url, {
        headers: { ...request.headers, ...(etag ? { 'If-None-Match': etag } : {}) },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async publish(key: string, generation: number, operation: () => Promise<TileResult | null> | TileResult | null): Promise<TileResult | null> {
    const previous = this.publications.get(key) ?? Promise.resolve();
    const result = previous.then(() => {
      if (this.generations.get(key) !== generation) {
        const current = this.index[key];
        return current ? this.cachedResult(current) : null;
      }
      return operation();
    });
    const tail = result.then(() => undefined, () => undefined);
    this.publications.set(key, tail);
    try {
      return await result;
    } finally {
      if (this.publications.get(key) === tail) this.publications.delete(key);
    }
  }

  private renew(key: string, entry: TileCacheEntry, headers: Headers, identity: string): TileResult {
    this.failures.delete(identity);
    this.failureReasons.delete(key);
    const now = this.deps.now();
    const freshness = resolveTileFreshness(headers, now);
    entry.fetchedAt = now;
    entry.expiresAt = freshness.cacheable ? freshness.expiresAt : now;
    void this.persist();
    this.emit(key);
    return this.cachedResult(entry);
  }

  /**
   * Atomic replace: the new file is fully written under a new name before the
   * index points at it; the old file is removed only after that. A crash in
   * between leaves an orphan that the next start deletes.
   */
  private async commit(
    key: string,
    request: TileRequest,
    bytes: Uint8Array,
    expiresAt: number,
    headers: Headers,
    generation: number,
  ): Promise<TileResult | null> {
    const now = this.deps.now();
    const size = accountedBytes(bytes.length);
    const free = this.store.freeDiskBytes();
    if (free !== null && free - size < TILE_MIN_FREE_DISK_BYTES) return null;

    const file = `${request.sourceId}-${request.z}-${request.x}-${request.y}-${now.toString(36)}${this.deps.uniqueId()}.tile`;
    try {
      await this.store.writeTileFile(file, bytes);
    } catch {
      this.store.removeTileFile(file);
      return null;
    }
    if (this.generations.get(key) !== generation) {
      this.store.removeTileFile(file);
      const current = this.index[key];
      return current ? this.cachedResult(current) : null;
    }
    const previous = this.index[key] ?? null;
    const others = { ...this.index };
    delete others[key];
    const plan = planEviction(others, { budgetBytes: this.deps.budgetBytes, incomingBytes: size, now });
    if (!plan.fits) {
      this.store.removeTileFile(file);
      return null;
    }
    for (const evicted of plan.evict) this.evict(evicted);
    const etag = headers.get('etag');
    const entry: TileCacheEntry = {
      bytes: size,
      expiresAt,
      fetchedAt: now,
      file,
      lastUsedAt: now,
      ...(etag && etag.length <= 200 ? { etag } : {}),
    };
    this.index[key] = entry;
    if (previous && previous.file !== file) this.store.removeTileFile(previous.file);
    void this.persist();
    if (previous) this.emit(key);
    return this.cachedResult(entry);
  }

  private emit(key: string) {
    for (const listener of this.listeners) listener(key);
  }

  private flushIfDue(now: number) {
    if (now - this.lastFlush >= INDEX_FLUSH_INTERVAL_MS) void this.persist();
  }

  /** Serialized, coalesced index writes so concurrent commits never interleave. */
  private async persist() {
    this.dirty = true;
    if (this.saving) return;
    this.saving = true;
    try {
      while (this.dirty) {
        this.dirty = false;
        this.lastFlush = this.deps.now();
        await this.store
          .saveIndex(JSON.stringify({ entries: this.index, version: INDEX_VERSION }))
          .catch(() => undefined);
      }
    } finally {
      this.saving = false;
    }
  }
}
