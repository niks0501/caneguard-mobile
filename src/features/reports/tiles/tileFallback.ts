/**
 * Cross-zoom tile fallback geometry. A tile that is not saved at its own zoom
 * can still be drawn from saved tiles at other zooms of the same map:
 *
 * - `overzoom`: a saved ancestor (lower zoom) holds the whole area; the tile is
 *   one cropped, enlarged sub-square of it.
 * - `children`: saved descendants (higher zoom) each cover a sub-square of the
 *   tile; drawn side by side they rebuild it.
 *
 * Pure arithmetic only, so it is testable without any file access.
 */

/** Furthest ancestor used: z20 can be drawn from a saved z15 tile at most. */
export const MAX_OVERZOOM_DEPTH = 5;
/** Deepest descendants used: 4 x 4 = 16 saved tiles rebuild one tile. */
export const MAX_CHILD_DEPTH = 2;

export interface TileAddress {
  x: number;
  y: number;
  z: number;
}

export interface OverzoomPlan {
  /** Ancestor tile to load. */
  parent: TileAddress;
  /** Enlargement: the ancestor image is drawn `scale` times its size (2^depth). */
  scale: number;
  /** Position of the wanted tile inside the ancestor, in whole tiles of the enlarged image. */
  column: number;
  row: number;
}

export interface ChildPlacement {
  /** Descendant tile to load. */
  child: TileAddress;
  /** Position inside the wanted tile, in units of one descendant (0..grid-1). */
  column: number;
  row: number;
}

export interface ChildrenPlan {
  /** Descendants per side: 2^depth. */
  grid: number;
  placements: ChildPlacement[];
}

export function overzoomPlan(tile: TileAddress, depth: number): OverzoomPlan | null {
  if (!Number.isInteger(depth) || depth < 1 || tile.z - depth < 0) return null;
  const scale = 2 ** depth;
  return {
    column: tile.x % scale,
    parent: { x: Math.floor(tile.x / scale), y: Math.floor(tile.y / scale), z: tile.z - depth },
    row: tile.y % scale,
    scale,
  };
}

export function childrenPlan(tile: TileAddress, depth: number): ChildrenPlan | null {
  if (!Number.isInteger(depth) || depth < 1) return null;
  const grid = 2 ** depth;
  const placements: ChildPlacement[] = [];
  for (let row = 0; row < grid; row += 1) {
    for (let column = 0; column < grid; column += 1) {
      placements.push({
        child: { x: tile.x * grid + column, y: tile.y * grid + row, z: tile.z + depth },
        column,
        row,
      });
    }
  }
  return { grid, placements };
}
