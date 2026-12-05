import Svg, { Line, Polygon } from 'react-native-svg';

import { computeMapGrid, type SavedPlotOutline } from '@/features/reports/domain/mapOverlay';
import type { MapCoordinate } from '@/features/reports/domain/manualMap';

/**
 * Surveyor grid drawn in the map layer, so it moves with the map. Lines are anchored to real-world
 * metres (see `computeMapGrid`), which keeps the grid readable when tiles are missing or offline.
 * `width` and `height` are the layer's size, with the map centre at its middle.
 */
export function OfflineMapGridLayer({
  center,
  zoom,
  width,
  height,
  color,
}: {
  center: MapCoordinate;
  zoom: number;
  width: number;
  height: number;
  color: string;
}) {
  const grid = computeMapGrid(center, zoom, width, height);
  return (
    <Svg testID="map.grid" pointerEvents="none" width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }}>
      {grid.verticalX.map((x) => (
        <Line key={`x-${x.toFixed(2)}`} x1={x} y1={0} x2={x} y2={height} stroke={color} strokeOpacity={0.5} strokeWidth={1} />
      ))}
      {grid.horizontalY.map((y) => (
        <Line key={`y-${y.toFixed(2)}`} x1={0} y1={y} x2={width} y2={y} stroke={color} strokeOpacity={0.5} strokeWidth={1} />
      ))}
    </Svg>
  );
}

/** Outlines of other saved plots: dashed and muted so they never read as the plot being measured. */
export function SavedPlotOutlinesLayer({
  outlines,
  project,
  stroke,
}: {
  outlines: readonly SavedPlotOutline[];
  project: (point: MapCoordinate) => { x: number; y: number };
  stroke: string;
}) {
  return (
    <>
      {outlines.map((outline) => (
        <Polygon
          key={`saved-plot-${outline.key}`}
          testID="map.saved-plot"
          pointerEvents="none"
          points={outline.points.map((point) => { const at = project(point); return `${at.x},${at.y}`; }).join(' ')}
          fill="none"
          stroke={stroke}
          strokeOpacity={0.8}
          strokeWidth={2}
          strokeDasharray="8 5"
        />
      ))}
    </>
  );
}
