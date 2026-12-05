import { childrenPlan, overzoomPlan } from '../tileFallback';

describe('tileFallback geometry', () => {
  it('maps a tile to its ancestor and the sub-square inside it', () => {
    expect(overzoomPlan({ x: 22, y: 13, z: 17 }, 2)).toEqual({
      column: 2,
      parent: { x: 5, y: 3, z: 15 },
      row: 1,
      scale: 4,
    });
  });

  it('refuses ancestors below zoom 0 and invalid depths', () => {
    expect(overzoomPlan({ x: 0, y: 0, z: 2 }, 3)).toBeNull();
    expect(overzoomPlan({ x: 0, y: 0, z: 5 }, 0)).toBeNull();
  });

  it('lists the 2^d x 2^d descendants with their position in the tile', () => {
    const plan = childrenPlan({ x: 3, y: 4, z: 15 }, 1)!;
    expect(plan.grid).toBe(2);
    expect(plan.placements).toEqual([
      { child: { x: 6, y: 8, z: 16 }, column: 0, row: 0 },
      { child: { x: 7, y: 8, z: 16 }, column: 1, row: 0 },
      { child: { x: 6, y: 9, z: 16 }, column: 0, row: 1 },
      { child: { x: 7, y: 9, z: 16 }, column: 1, row: 1 },
    ]);
    expect(childrenPlan({ x: 3, y: 4, z: 15 }, 2)!.placements).toHaveLength(16);
  });
});
