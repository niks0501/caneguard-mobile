import { coordinateToViewportPoint, moveMapCenter } from '../manualMap';
import {
  computeMapGrid,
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

describe('computeMapGrid', () => {
  it('anchors lines to the world: the same ground gets a line before and after a pan', () => {
    const before = computeMapGrid(CENTER, 18, 600, 800);
    const panned = moveMapCenter(CENTER, 18, 37, -52);
    const after = computeMapGrid(panned, 18, 600, 800);
    expect(after.spacingMeters).toBe(before.spacingMeters);
    // Convert both sets of lines back to screen positions in the original view; shared lines coincide.
    const shiftX = coordinateToViewportPoint(CENTER, panned, 18, 600, 800).x - 300;
    const shiftY = coordinateToViewportPoint(CENTER, panned, 18, 600, 800).y - 400;
    const inOriginalX = after.verticalX.map((x) => x + shiftX);
    const inOriginalY = after.horizontalY.map((y) => y + shiftY);
    const shared = before.verticalX.filter((x) => inOriginalX.some((other) => Math.abs(other - x) < 0.01));
    expect(shared.length).toBeGreaterThan(2);
    expect(before.horizontalY.filter((y) => inOriginalY.some((other) => Math.abs(other - y) < 0.01)).length).toBeGreaterThan(2);
  });
  it('keeps the same ground lines across a pan inside one latitude band', () => {
    const a = computeMapGrid({ latitude: 14.06, longitude: 120.6319 }, 18, 600, 800);
    const b = computeMapGrid({ latitude: 14.1, longitude: 120.6319 }, 18, 600, 800);
    // A 0.04 degree pan stays within the 0.25 degree band, so the spacing in longitude is unchanged.
    expect(b.verticalX).toHaveLength(a.verticalX.length);
    for (const [index, x] of a.verticalX.entries()) expect(b.verticalX[index]).toBeCloseTo(x, 3);
  });
  it('spaces lines by the chosen number of ground metres', () => {
    const grid = computeMapGrid(CENTER, 18, 600, 800);
    const gaps = grid.horizontalY.slice(1).map((y, index) => y - grid.horizontalY[index]);
    const expectedPx = grid.spacingMeters / metersPerPixel(CENTER.latitude, 18);
    for (const gap of gaps) expect(Math.abs(gap)).toBeCloseTo(expectedPx, 0);
  });
  it('draws nothing for an empty viewport', () => {
    expect(computeMapGrid(CENTER, 18, 0, 0).verticalX).toEqual([]);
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
