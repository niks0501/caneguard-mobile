import {
  MAP_TILE_SIZE,
  coordinateAtViewportPoint,
  coordinateToViewportPoint,
  type MapCoordinate,
} from './manualMap';

/** Ground metres per screen pixel at a latitude and zoom (the tile size is 256 px). */
export function metersPerPixel(latitude: number, zoom: number): number {
  const equator = 40_075_016.686;
  return (equator * Math.cos((latitude * Math.PI) / 180)) / (MAP_TILE_SIZE * 2 ** zoom);
}

/** Ground spacings the surveyor grid may use, smallest first. */
export const GRID_SPACINGS_METERS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000, 25_000] as const;
/** Round lengths the scale bar may show. */
export const SCALE_BAR_METERS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000] as const;

/** Grid lines are never drawn closer together than this, so they stay readable under a thumb. */
export const GRID_MIN_LINE_GAP_PX = 64;
export const SCALE_BAR_MAX_WIDTH_PX = 110;

/* ---- UTM (WGS84, Krüger series): the survey grid's frame ---- */
const WGS84_A = 6_378_137;
const WGS84_F = 1 / 298.257223563;
const UTM_K0 = 0.9996;
const N3 = WGS84_F / (2 - WGS84_F);
const RECT_RADIUS = (WGS84_A / (1 + N3)) * (1 + N3 ** 2 / 4 + N3 ** 4 / 64);
const ALPHA = [
  N3 / 2 - (2 * N3 ** 2) / 3 + (5 * N3 ** 3) / 16 + (41 * N3 ** 4) / 180,
  (13 * N3 ** 2) / 48 - (3 * N3 ** 3) / 5 + (557 * N3 ** 4) / 1440,
  (61 * N3 ** 3) / 240 - (103 * N3 ** 4) / 140,
  (49_561 * N3 ** 4) / 161_280,
];
const BETA = [
  N3 / 2 - (2 * N3 ** 2) / 3 + (37 * N3 ** 3) / 96 - N3 ** 4 / 360,
  N3 ** 2 / 48 + N3 ** 3 / 15 - (437 * N3 ** 4) / 1440,
  (17 * N3 ** 3) / 480 - (37 * N3 ** 4) / 840,
  (4397 * N3 ** 4) / 161_280,
];
const DELTA = [
  2 * N3 - (2 * N3 ** 2) / 3 - 2 * N3 ** 3 + (116 * N3 ** 4) / 45,
  (7 * N3 ** 2) / 3 - (8 * N3 ** 3) / 5 - (227 * N3 ** 4) / 45,
  (56 * N3 ** 3) / 15 - (136 * N3 ** 4) / 35,
  (4279 * N3 ** 4) / 630,
];
const RAD = Math.PI / 180;

export function utmZone(longitude: number): number {
  return Math.min(60, Math.max(1, Math.floor((longitude + 180) / 6) + 1));
}

/** Metres east and north in the UTM grid of `zone` (north hemisphere false northing 0, south 10 000 km). */
export function toUtm(point: MapCoordinate, zone: number): { easting: number; northing: number } {
  const lambda = (point.longitude - (zone * 6 - 183)) * RAD;
  const phi = point.latitude * RAD;
  const c = (2 * Math.sqrt(N3)) / (1 + N3);
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - c * Math.atanh(c * Math.sin(phi)));
  const xiP = Math.atan2(t, Math.cos(lambda));
  const etaP = Math.asinh(Math.sin(lambda) / Math.hypot(t, Math.cos(lambda)));
  let xi = xiP;
  let eta = etaP;
  ALPHA.forEach((alpha, index) => {
    const j = 2 * (index + 1);
    xi += alpha * Math.sin(j * xiP) * Math.cosh(j * etaP);
    eta += alpha * Math.cos(j * xiP) * Math.sinh(j * etaP);
  });
  return {
    easting: 500_000 + UTM_K0 * RECT_RADIUS * eta,
    northing: (point.latitude < 0 ? 10_000_000 : 0) + UTM_K0 * RECT_RADIUS * xi,
  };
}

export function fromUtm(easting: number, northing: number, zone: number, south = false): MapCoordinate {
  const xi = ((northing - (south ? 10_000_000 : 0)) / (UTM_K0 * RECT_RADIUS));
  const eta = (easting - 500_000) / (UTM_K0 * RECT_RADIUS);
  let xiP = xi;
  let etaP = eta;
  BETA.forEach((beta, index) => {
    const j = 2 * (index + 1);
    xiP -= beta * Math.sin(j * xi) * Math.cosh(j * eta);
    etaP -= beta * Math.cos(j * xi) * Math.sinh(j * eta);
  });
  const chi = Math.asin(Math.sin(xiP) / Math.cosh(etaP));
  let phi = chi;
  DELTA.forEach((delta, index) => {
    phi += delta * Math.sin(2 * (index + 1) * chi);
  });
  const lambda = Math.atan2(Math.sinh(etaP), Math.cos(xiP));
  return { latitude: phi / RAD, longitude: zone * 6 - 183 + lambda / RAD };
}

export function gridSpacingMeters(latitude: number, zoom: number): number {
  const pxPerMeter = 1 / metersPerPixel(latitude, zoom);
  return (
    GRID_SPACINGS_METERS.find((spacing) => spacing * pxPerMeter >= GRID_MIN_LINE_GAP_PX)
    ?? GRID_SPACINGS_METERS[GRID_SPACINGS_METERS.length - 1]
  );
}

export interface GridLine {
  /** Stable per ground line, e.g. "E512300", so a line keeps its identity while you pan. */
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface MapGrid {
  spacingMeters: number;
  lines: GridLine[];
}

/**
 * Surveyor grid in UTM: lines at whole multiples of the spacing in metres east and north, the grid
 * surveyors use. It depends only on the place, never on where the view is centred, so lines stay on
 * the same ground when you pan or zoom, except at a 6 degree zone border or the equator's
 * false-northing boundary. Ends of each line are projected with the map's own projection, so they line up with
 * tiles and boundaries; lines tilt slightly away from the zone's central meridian.
 */
export function computeMapGrid(
  center: MapCoordinate,
  zoom: number,
  width: number,
  height: number,
): MapGrid {
  const spacingMeters = gridSpacingMeters(center.latitude, zoom);
  if (width <= 0 || height <= 0) return { spacingMeters, lines: [] };

  const zone = utmZone(center.longitude);
  const south = center.latitude < 0;
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => {
    const point = coordinateAtViewportPoint(center, zoom, width, height, x, y);
    const projected = toUtm(point, zone);
    // Use one hemisphere's false northing for the whole viewport across the equator.
    return {
      ...projected,
      northing: projected.northing + (south ? 10_000_000 : 0) - (point.latitude < 0 ? 10_000_000 : 0),
    };
  });
  const minE = Math.min(...corners.map((corner) => corner.easting));
  const maxE = Math.max(...corners.map((corner) => corner.easting));
  const minN = Math.min(...corners.map((corner) => corner.northing));
  const maxN = Math.max(...corners.map((corner) => corner.northing));

  const project = (easting: number, northing: number) =>
    coordinateToViewportPoint(center, fromUtm(easting, northing, zone, south), zoom, width, height);
  const lines: GridLine[] = [];
  for (let index = Math.ceil(minE / spacingMeters); index * spacingMeters <= maxE; index += 1) {
    const easting = index * spacingMeters;
    const from = project(easting, minN);
    const to = project(easting, maxN);
    lines.push({ id: `E${zone}-${easting}`, x1: from.x, y1: from.y, x2: to.x, y2: to.y });
  }
  for (let index = Math.ceil(minN / spacingMeters); index * spacingMeters <= maxN; index += 1) {
    const northing = index * spacingMeters;
    const from = project(minE, northing);
    const to = project(maxE, northing);
    lines.push({ id: `N${zone}-${northing}`, x1: from.x, y1: from.y, x2: to.x, y2: to.y });
  }
  return { spacingMeters, lines };
}

export interface ScaleBar {
  meters: number;
  widthPx: number;
}

/** The longest round distance whose bar fits in `maxWidthPx` at this latitude and zoom. */
export function computeScaleBar(
  latitude: number,
  zoom: number,
  maxWidthPx: number = SCALE_BAR_MAX_WIDTH_PX,
): ScaleBar {
  const mpp = metersPerPixel(latitude, zoom);
  let meters: number = SCALE_BAR_METERS[0];
  for (const candidate of SCALE_BAR_METERS) {
    if (candidate / mpp <= maxWidthPx) meters = candidate;
  }
  return { meters, widthPx: meters / mpp };
}

export interface SavedPlotOutline {
  key: string;
  points: MapCoordinate[];
}

export interface OutlineSource {
  clientUuid: string;
  waypoints: readonly MapCoordinate[];
}

export interface MapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export function visibleBounds(center: MapCoordinate, zoom: number, width: number, height: number): MapBounds {
  const northWest = coordinateAtViewportPoint(center, zoom, width, height, 0, 0);
  const southEast = coordinateAtViewportPoint(center, zoom, width, height, width, height);
  return { north: northWest.latitude, south: southEast.latitude, west: northWest.longitude, east: southEast.longitude };
}

/** Saved plots (other than the one being surveyed) whose box touches the visible map. */
export function nearbySavedOutlines(
  sources: readonly OutlineSource[],
  excludeClientUuid: string,
  bounds: MapBounds,
): SavedPlotOutline[] {
  const outlines: SavedPlotOutline[] = [];
  for (const source of sources) {
    if (source.clientUuid === excludeClientUuid || source.waypoints.length < 3) continue;
    const latitudes = source.waypoints.map((point) => point.latitude);
    const longitudes = source.waypoints.map((point) => point.longitude);
    if (
      Math.max(...latitudes) < bounds.south || Math.min(...latitudes) > bounds.north
      || Math.max(...longitudes) < bounds.west || Math.min(...longitudes) > bounds.east
    ) continue;
    outlines.push({
      key: source.clientUuid,
      points: source.waypoints.map(({ latitude, longitude }) => ({ latitude, longitude })),
    });
  }
  return outlines;
}
