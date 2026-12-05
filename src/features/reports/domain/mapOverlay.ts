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

const METERS_PER_DEGREE = 111_319.490793;
/** Latitude bands this wide share one east-west spacing, so meridians do not creep while panning. */
const LATITUDE_BAND_DEGREES = 0.05;

export function gridSpacingMeters(latitude: number, zoom: number): number {
  const pxPerMeter = 1 / metersPerPixel(latitude, zoom);
  return (
    GRID_SPACINGS_METERS.find((spacing) => spacing * pxPerMeter >= GRID_MIN_LINE_GAP_PX)
    ?? GRID_SPACINGS_METERS[GRID_SPACINGS_METERS.length - 1]
  );
}

export interface MapGrid {
  spacingMeters: number;
  /** Screen x of each north-south line. */
  verticalX: number[];
  /** Screen y of each east-west line. */
  horizontalY: number[];
}

/**
 * Surveyor grid at fixed ground spacing, anchored to the world: east-west lines sit at multiples of
 * the spacing northward of the equator, north-south lines at multiples of the spacing eastward of
 * Greenwich (measured at the latitude band of the view). The lines depend only on the place, never
 * on where the view is centred, so they stay on the same ground when you pan or zoom. Positions
 * are projected with the map's own projection, so they line up with tiles and boundaries.
 */
export function computeMapGrid(
  center: MapCoordinate,
  zoom: number,
  width: number,
  height: number,
): MapGrid {
  const spacingMeters = gridSpacingMeters(center.latitude, zoom);
  const empty = { spacingMeters, verticalX: [], horizontalY: [] };
  if (width <= 0 || height <= 0) return empty;

  const northWest = coordinateAtViewportPoint(center, zoom, width, height, 0, 0);
  const southEast = coordinateAtViewportPoint(center, zoom, width, height, width, height);

  const latStep = spacingMeters / METERS_PER_DEGREE;
  const band = Math.round(center.latitude / LATITUDE_BAND_DEGREES) * LATITUDE_BAND_DEGREES;
  const lonStep = spacingMeters / (METERS_PER_DEGREE * Math.cos((band * Math.PI) / 180));

  const horizontalY: number[] = [];
  for (let index = Math.ceil(southEast.latitude / latStep); index * latStep <= northWest.latitude; index += 1) {
    horizontalY.push(coordinateToViewportPoint(center, { latitude: index * latStep, longitude: center.longitude }, zoom, width, height).y);
  }
  const verticalX: number[] = [];
  for (let index = Math.ceil(northWest.longitude / lonStep); index * lonStep <= southEast.longitude; index += 1) {
    verticalX.push(coordinateToViewportPoint(center, { latitude: center.latitude, longitude: index * lonStep }, zoom, width, height).x);
  }
  return { spacingMeters, verticalX, horizontalY };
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
