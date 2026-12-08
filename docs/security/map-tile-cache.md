# Map-tile cache policy

Implemented in `src/features/reports/tiles/`. The limits live in
`tileCachePolicy.ts`; this page records the decisions and what is deliberately
not built.

## Scope

- **Built:** compliant on-demand caching of tiles the map actually displays
  (manual-map picker and Measure Plot map). Cached tiles stay visible offline,
  including after expiry; expired tiles refresh in the background when online.
  A tile not saved at its own zoom is drawn from saved tiles at other zooms
  (see Cross-zoom fallback), so zooming in or out offline still shows the area.
- **Not built:** offline map packages (bulk download, pinned areas, Wi-Fi/mobile
  data choice, 2 × 75 MB packages). They need a tile provider that explicitly
  permits offline downloads, and none is configured. The public OpenStreetMap
  servers prohibit bulk prefetching and offline downloads, so the app never
  prefetches. When such a provider exists, add the package flow on top of the
  cache: entries already carry a `pinned` flag that eviction never touches.

## Limits

| Rule | Value |
| --- | --- |
| Total cache | 200 MB, including the index file (4 MB reserved) and 4 KB block rounding |
| Freshness | Provider `Cache-Control`/`Expires`; 7 days when absent or unreadable; capped at 30 days |
| Expired tiles | Shown offline; refreshed when online (conditional `If-None-Match`) |
| Eviction | Unpinned tiles unused for 30 days, then least recently used |
| Concurrent requests | 3; queued tiles that scroll out of view are never fetched |
| Retries | 2 with 1 s / 2 s backoff on network errors, 408 and 5xx; 429 waits for its cooldown and any Retry-After; other 4xx stop until the request changes |
| Re-check | One network attempt per tile per 60 s |
| Disk guard | No write if less than 500 MB would stay free (the tile is still shown, uncached) |

## Cross-zoom fallback

Offline (or when a download fails), `TileCache.resolveFallback` looks in the
index only, never the network, for the same source's tiles at other zooms:

1. A complete set of the 4 saved children one zoom in, or the nearest saved
   ancestor (1 to 5 zooms out, so z20 can be drawn from a saved z15 tile),
   whichever is sharper.
2. Otherwise a partial set of children (1 to 2 zooms in); unsaved parts stay blank.

An ancestor is shown cropped and enlarged (`TileFallbackImage`), children side
by side; nothing is written to disk. Tiles used this way count as used for the
30-day eviction. An exact saved tile always wins, and a tile with no saved
relative stays the neutral background. The tile sources serve requests at any
zoom the map asks for (the survey map goes up to z20); there is no zoom limit
in the cache.

## Safeguards

- Tiles live in the app document directory (`map-tiles/`), apart from SQLite
  and managed images, so the OS does not purge saved map areas under storage
  pressure. Cleanup only deletes files matching the cache's own name pattern,
  so it cannot touch GPS coordinates, polygons, Scan Records or Field Reports.
  Tiles saved by earlier versions in the OS cache directory are moved over once
  at the first cache access after the update. The move is idempotent and never
  throws: files already present in the new directory win, a file that fails to
  move stays behind and is retried on the next start, and the old directory is
  removed only after every cache file has left it. A half-moved cache only
  means a smaller cache. The document directory can be included in device
  backups, so the 200 MB cap also bounds that.
- Replacement is atomic: the new file is written under a new name, the index is
  updated, then the old file is removed. Orphans from a crash are deleted on the
  next start.
- Responses are validated (status, image signature, size ≤ 512 KB) before they
  are stored; a tile that later fails to decode is discarded and downloaded again.
- A missing, corrupt or purged index/file is treated as a miss. Missing tiles
  render as the neutral map background and never block drawing or saving a draft.
  A new online pin needs a displayed map reference; offline, the coordinate grid remains available.
- `Cache-Control: no-store` tiles are shown from the provider and never stored.
  If a write fails (disk full) the tile is shown uncached.
- Index entries hold only file name, size, timestamps and an optional ETag.
  Bearer tokens, URLs and query strings never enter metadata or file names, and
  the token is never sent to `tile.openstreetmap.org`.
- If the directory is removed (for example by clearing app data), that is a
  plain cache miss, not data loss.

## Cross-repository prerequisite

The Laravel tile proxy is outside this repository. Public OpenStreetMap tiles
must not be relied on until that proxy forwards the upstream `Cache-Control`
and `Expires` headers (or sends a `max-age` of at least 7 days) instead of its
fixed one-day cache. Laravel's default `no-cache, private` is accepted but makes
every tile revalidate once per 60 s, so the proxy should set explicit headers.
