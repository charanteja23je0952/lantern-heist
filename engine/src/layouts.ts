/**
 * Hand-made chest layouts (Rules Spec M2, M3).
 *
 * Offsets are measured from the centre tile, in chest order (the first offset becomes a chest
 * before the generator assigns ids). Every layout was designed to pass the checks on an empty
 * map:
 *
 * - Each chest is at grid distance 5 or 6 from the centre (CHEST_DIST).
 * - Chests are at least 8 apart (CHEST_SPACING).
 * - EVERY chest is OFF the centre axes (|dx| >= 1 and |dy| >= 1). A chest on an axis blocks the
 *   straight walk to the pick square behind it, so that square needs 7 steps and fails M7
 *   (the Guard must reach a catch tile within 6 steps).
 *
 * For an off-axis chest at distance d, the far pick squares need exactly d steps and the near
 * ones d - 2, so d = 6 is the hardest case with zero slack. Chests at d = 5 have one step of
 * slack, which keeps more random obstacle layouts valid.
 *
 * The 8 transforms (4 rotations and 4 mirrors) keep all distances, so a valid layout stays valid.
 * Pure TS: no DOM, no Node APIs.
 */

import type { Coord } from './types.js';

export interface ChestLayout {
  /** Stored in GameState.mapId. A round never reuses the previous round's id (M3). */
  readonly id: string;
  /** One offset per chest, relative to the centre tile. */
  readonly offsets: readonly Coord[];
}

const layout = (id: string, ...offsets: [number, number][]): ChestLayout => ({
  id,
  offsets: offsets.map(([x, y]) => ({ x, y })),
});

export const LAYOUTS: readonly ChestLayout[] = [
  layout('triangle', [-3, -3], [4, -2], [-2, 4]),
  layout('wings', [-4, -2], [4, -2], [1, 4]),
  layout('pinwheel', [-2, -4], [4, -2], [-4, 2]),
  layout('spread', [3, -3], [-4, -2], [2, 4]),
  layout('close', [-4, -1], [3, -2], [-1, 4]),
];

export interface Transform {
  readonly id: string;
  apply(offset: Coord): Coord;
}

// `0 - n` instead of `-n` so a zero never becomes -0.
const neg = (n: number): number => 0 - n;

/** The 8 symmetries of the square (rotations and mirrors about the centre tile). */
export const TRANSFORMS: readonly Transform[] = [
  { id: 'identity', apply: (c) => ({ x: c.x, y: c.y }) },
  { id: 'rotate90', apply: (c) => ({ x: neg(c.y), y: c.x }) },
  { id: 'rotate180', apply: (c) => ({ x: neg(c.x), y: neg(c.y) }) },
  { id: 'rotate270', apply: (c) => ({ x: c.y, y: neg(c.x) }) },
  { id: 'mirror-x', apply: (c) => ({ x: neg(c.x), y: c.y }) },
  { id: 'mirror-y', apply: (c) => ({ x: c.x, y: neg(c.y) }) },
  { id: 'transpose', apply: (c) => ({ x: c.y, y: c.x }) },
  { id: 'anti-transpose', apply: (c) => ({ x: neg(c.y), y: neg(c.x) }) },
];

/** Absolute chest positions for a layout after applying one of the transforms. */
export function chestPositions(layoutToUse: ChestLayout, transformIndex: number, centre: Coord): Coord[] {
  const transform = TRANSFORMS[transformIndex];
  if (!transform) throw new RangeError(`unknown transform index ${transformIndex}`);
  return layoutToUse.offsets.map((offset) => {
    const moved = transform.apply(offset);
    return { x: centre.x + moved.x, y: centre.y + moved.y };
  });
}