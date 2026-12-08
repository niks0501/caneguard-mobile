import { coordinateToViewportPoint, moveMapCenter } from '../manualMap';
import {
  computeMapGrid,
  fromUtm,
  toUtm,
  utmZone,
  type GridLine,
  computeScaleBar,
  gridSpacingMeters,
  metersPerPixel,
  nearbySavedOutlines,
  visibleBounds,
} from '../mapOverlay';

const CENTER = { latitude: 14.0667, longitude: 120.6319 };

describe('gridSpacingMeters', () => {
  it('coarsens as the map zooms out and never gets closer than the minimum gap', () => {
    const spacings = [20, 19, 18, 17, 16, 15, 14, 12].map((zoom) => gridSpacingMeters(CENTER.latitude, zoom));
    expect(spacings).toEqual([...spacings].sort((a, b) => a - b));
    expect(spacings[0]).toBe(10);
    expect(spacings.at(-1)).toBeGreaterThanOrEqual(1000);
    for (const [index, zoom] of [20, 19, 18, 17, 16, 15, 14, 12].entries()) {
      expect(spacings[index] / metersPerPixel(CENTER.latitude, zoom)).toBeGreaterThanOrEqual(64);
    }
  });
  it('uses a coarser step nearer the poles-free equator vs high latitude correctly', () => {
    expect(gridSpacingMeters(0, 18)).toBeGreaterThanOrEqual(gridSpacingMeters(60, 18));
  });
});

describe('UTM projection', () => {
  it('puts the central meridian at 500 000 m east and the equator at 0 m north', () => {
    const origin = toUtm({ latitude: 0, longitude: 123 }, 51);
    expect(origin.easting).toBeCloseTo(500_000, 3);
    expect(origin.northing).toBeCloseTo(0, 3);
  });
  it('matches the known northing of one degree of latitude on the central meridian', () => {
    // 110 574.3 m of meridian arc from 0 to 1 degree, times the 0.9996 scale factor.
    expect(toUtm({ latitude: 1, longitude: 123 }, 51).northing).toBeCloseTo(110_574.3 * 0.9996, 0);
  });
  it('matches the known easting of one degree of longitude on the equator', () => {
    // 111 319.49 m per degree at the equator times 0.9996; the scale grows slightly away from the
    // central meridian (about +6 m here), so this checks the figure to within 10 m.
    const easting = toUtm({ latitude: 0, longitude: 124 }, 51).easting;
    expect(Math.abs(easting - (500_000 + 111_319.49 * 0.9996))).toBeLessThan(10);
    expect(easting).toBeGreaterThan(500_000 + 111_319.49 * 0.9996);
  });
  it('round-trips to well under a millimetre', () => {
    for (const point of [{ latitude: 14.5995, longitude: 120.9842 }, { latitude: 8.2, longitude: 126.4 }, { latitude: 45, longitude: 126 }]) {
    const { easting, northing } = toUtm(point, 51);
    const back = fromUtm(easting, northing, 51);
    expect(Math.abs(back.latitude - point.latitude)).toBeLessThan(1e-9);
    expect(Math.abs(back.longitude - point.longitude)).toBeLessThan(1e-9);
    }
  });
  it('picks the zone from longitude', () => {
    expect([utmZone(119.9), utmZone(120.5), utmZone(126.1)]).toEqual([50, 51, 52]);
  });
});

function distanceToLine(line: GridLine, x: number, y: number): number {
  const dx = line.x2 - line.x1;
  const dy = line.y2 - line.y1;
  return Math.abs(dy * (x - line.x1) - dx * (y - line.y1)) / Math.hypot(dx, dy);
}

describe('computeMapGrid', () => {
  function sharedLinesAfterPan(from: { latitude: number; longitude: number }, panX: number, panY: number) {
    const before = computeMapGrid(from, 18, 600, 800);
    const panned = moveMapCenter(from, 18, panX, panY);
    const after = computeMapGrid(panned, 18, 600, 800);
    const shiftX = coordinateToViewportPoint(from, panned, 18, 600, 800).x - 300;
    const shiftY = coordinateToViewportPoint(from, panned, 18, 600, 800).y - 400;
    const shared = after.lines.filter((line) => before.lines.some((other) => other.id === line.id));
    // A shared ground line, moved into the original view, lies on the original line.
    for (const line of shared) {
      const original = before.lines.find((other) => other.id === line.id)!;
      expect(distanceToLine(original, line.x1 + shiftX, line.y1 + shiftY)).toBeLessThan(0.05);
      expect(distanceToLine(original, line.x2 + shiftX, line.y2 + shiftY)).toBeLessThan(0.05);
    }
    return { before, after, shared };
  }

  it('anchors lines to the world: the same ground gets the same line before and after a pan', () => {
    const { before, after, shared } = sharedLinesAfterPan(CENTER, 37, -52);
    expect(after.spacingMeters).toBe(before.spacingMeters);
    expect(shared.length).toBeGreaterThan(4);
  });
  it('does not move lines when panning across the old 0.25 degree latitude band edge', () => {
    // 14.125 degrees is a former band edge; pan from just below it to just above it.
    const { shared } = sharedLinesAfterPan({ latitude: 14.1245, longitude: 120.6319 }, 0, -40);
    expect(shared.length).toBeGreaterThan(4);
  });
  it('spaces lines by whole ground metres in UTM', () => {
    const grid = computeMapGrid(CENTER, 18, 600, 800);
    const ids = grid.lines.filter((line) => line.id.startsWith('E')).map((line) => Number(line.id.split('-')[1]));
    for (const [index, value] of ids.entries()) {
      expect(value % grid.spacingMeters).toBe(0);
      if (index > 0) expect(value - ids[index - 1]).toBe(grid.spacingMeters);
    }
    const first = grid.lines.find((line) => line.id.startsWith('E'))!;
    const second = grid.lines.filter((line) => line.id.startsWith('E'))[1];
    // Neighbouring lines are the chosen number of metres apart on screen.
    expect(Math.abs(second.x1 - first.x1)).toBeCloseTo(grid.spacingMeters / metersPerPixel(CENTER.latitude, 18), 0);
  });
  it.each([0, -0.001])('keeps the grid bounded when a viewport at latitude %d crosses the equator (CAW-109)', (latitude) => {
    const grid = computeMapGrid({ latitude, longitude: 0 }, 15, 902, 872);
    expect(grid.lines.length).toBeGreaterThan(0);
    expect(grid.lines.length).toBeLessThan(100);
    for (const line of grid.lines) {
      expect([line.x1, line.y1, line.x2, line.y2].every((value) => Number.isFinite(value) && Math.abs(value) < 1_200)).toBe(true);
    }
  });
  it('draws nothing for an empty viewport', () => {
    expect(computeMapGrid(CENTER, 18, 0, 0).lines).toEqual([]);
  });
});

describe('computeScaleBar', () => {
  it.each([
    [0, 20, 10],
    [14, 20, 10],
    [14, 18, 50],
    [14, 15, 500],
    [14, 12, 2000],
    [60, 15, 200],
  ])('at latitude %d zoom %d shows a round %d m bar that fits', (latitude, zoom, meters) => {
    const bar = computeScaleBar(latitude, zoom);
    expect(bar.meters).toBe(meters);
    expect(bar.widthPx).toBeLessThanOrEqual(110);
    expect(bar.widthPx).toBeCloseTo(meters / metersPerPixel(latitude, zoom), 5);
  });
});

describe('nearbySavedOutlines', () => {
  const square = (uuid: string, lat: number, lon: number) => ({
    clientUuid: uuid,
    waypoints: [
      { latitude: lat, longitude: lon },
      { latitude: lat, longitude: lon + 0.001 },
      { latitude: lat + 0.001, longitude: lon + 0.001 },
    ],
  });
  it('keeps plots in view, drops the active plot and far-away plots', () => {
    const bounds = visibleBounds(CENTER, 17, 600, 800);
    const result = nearbySavedOutlines(
      [square('near', 14.0667, 120.6319), square('active', 14.0667, 120.6319), square('far', 10, 100)],
      'active',
      bounds,
    );
    expect(result.map((outline) => outline.key)).toEqual(['near']);
    expect(result[0].points).toHaveLength(3);
  });
});
