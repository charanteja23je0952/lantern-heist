import assert from 'node:assert/strict';
import test from 'node:test';
import { chestPositions, LAYOUTS, TRANSFORMS } from '../src/layouts.js';
import {
  bfsDistances,
  gridDistance,
  guardTurnDistances,
  isWalkable,
  neighbours,
  type TileGrid,
} from '../src/pathing.js';
import type { Coord, TileType } from '../src/types.js';
import { DEFAULT_CONFIG } from '../src/config.js';

const GRID = DEFAULT_CONFIG.gridSize;
const CENTRE: Coord = { x: DEFAULT_CONFIG.centre, y: DEFAULT_CONFIG.centre };

const key = (c: Coord) => `${c.x},${c.y}`;

/** An empty GRID x GRID map with the given chest tiles blocked. */
function emptyMapWithChests(chests: readonly Coord[]): TileGrid {
  const chestSet = new Set(chests.map(key));
  return Array.from({ length: GRID }, (_, y) =>
    Array.from({ length: GRID }, (_, x): TileType =>
      chestSet.has(`${x},${y}`) ? 'chest' : 'open',
    ),
  );
}

/** Pick squares of a chest: its open 4-neighbours (M2 wants at least 3). */
function pickSquares(grid: TileGrid, chest: Coord): Coord[] {
  return neighbours(chest).filter((n) => isWalkable(grid, n));
}

/**
 * M7 catch-path check for one chest layout on an obstacle-free map:
 * cp(P) = path distance from the centre to the nearest open tile within grid
 * distance 1 of P (P included). Each chest's smallest cp(P) must be >= 3, and
 * at least one pick square must have a catch tile reachable within
 * pickTurns - 1 Leap-aware turns from BOTH cooldown states.
 */
function checkM7(grid: TileGrid, chests: readonly Coord[]): { minCp: number; catchable: boolean } {
  const fromCentre = bfsDistances(grid, CENTRE);
  const budget = DEFAULT_CONFIG.pickTurns - 1;
  const walkable = (c: Coord) => isWalkable(grid, c);
  const turnDistReady = guardTurnDistances(walkable, CENTRE, DEFAULT_CONFIG.guardLeapDistance, DEFAULT_CONFIG.guardLeapCooldownTurns, 0);
  const turnDistRecovering = guardTurnDistances(
    walkable,
    CENTRE,
    DEFAULT_CONFIG.guardLeapDistance,
    DEFAULT_CONFIG.guardLeapCooldownTurns,
    DEFAULT_CONFIG.guardLeapCooldownTurns,
  );
  let minCp = Number.POSITIVE_INFINITY;
  let catchable = false;
  for (const chest of chests) {
    const squares = pickSquares(grid, chest);
    assert.ok(squares.length >= 3, `chest at ${key(chest)} has ${squares.length} pick squares`);
    let chestMin = Number.POSITIVE_INFINITY;
    let chestCatchable = false;
    for (const p of squares) {
      // Open tiles within grid distance 1 of P (P included).
      const candidates = neighbours(p).concat([p]);
      let cp = Number.POSITIVE_INFINITY;
      let readyOk = false;
      let recoveringOk = false;
      for (const q of candidates) {
        if (!isWalkable(grid, q)) continue;
        const d = fromCentre.at(q);
        if (d >= 0 && d < cp) cp = d;
        const tReady = turnDistReady.at(q);
        if (tReady >= 0 && tReady <= budget) readyOk = true;
        const tRec = turnDistRecovering.at(q);
        if (tRec >= 0 && tRec <= budget) recoveringOk = true;
      }
      if (readyOk && recoveringOk) chestCatchable = true;
      if (cp < chestMin) chestMin = cp;
    }
    assert.ok(chestCatchable, `chest at ${key(chest)} has no catchable pick approach`);
    assert.ok(chestMin >= 3, `chest at ${key(chest)} has min cp ${chestMin} < 3`);
    catchable = catchable || chestCatchable;
    if (chestMin < minCp) minCp = chestMin;
  }
  return { minCp, catchable };
}

test('there are at least 3 hand-made layouts (M3)', () => {
  assert.ok(LAYOUTS.length >= 3);
  assert.equal(new Set(LAYOUTS.map((l) => l.id)).size, LAYOUTS.length);
});

test('every layout has 3 chests off the centre axes at distance 5-6', () => {
  for (const l of LAYOUTS) {
    assert.equal(l.offsets.length, 3, `${l.id} offset count`);
    for (const o of l.offsets) {
      const d = gridDistance(o, { x: 0, y: 0 });
      assert.ok(d >= 5 && d <= 6, `${l.id} offset ${key(o)} distance ${d}`);
      assert.ok(o.x !== 0 && o.y !== 0, `${l.id} offset ${key(o)} lies on a centre axis`);
    }
  }
});

test('chests inside a layout are at least CHEST_SPACING apart', () => {
  const spacing = DEFAULT_CONFIG.chestSpacing;
  for (const l of LAYOUTS) {
    const pts = l.offsets.map((o) => ({ x: CENTRE.x + o.x, y: CENTRE.y + o.y }));
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const d = gridDistance(pts[i] as Coord, pts[j] as Coord);
        assert.ok(d >= spacing, `${l.id}: chests ${i}/${j} only ${d} apart, need ${spacing}`);
      }
    }
  }
});

test('chestPositions stays in bounds for every layout and transform', () => {
  for (const l of LAYOUTS) {
    for (let t = 0; t < TRANSFORMS.length; t++) {
      for (const p of chestPositions(l, t, CENTRE)) {
        assert.ok(p.x >= 0 && p.x < GRID && p.y >= 0 && p.y < GRID, `${l.id} t${t} -> ${key(p)}`);
      }
    }
  }
});

test('every layout passes M7 under all 8 transforms on an empty map', () => {
  for (const l of LAYOUTS) {
    for (let t = 0; t < TRANSFORMS.length; t++) {
      const chests = chestPositions(l, t, CENTRE);
      const grid = emptyMapWithChests(chests);
      const { minCp, catchable } = checkM7(grid, chests);
      assert.ok(minCp >= 3 && catchable);
    }
  }
});

test('transforms preserve pairwise distances (M3 symmetry argument)', () => {
  const l = LAYOUTS[0] as (typeof LAYOUTS)[number];
  const base = chestPositions(l, 0, CENTRE);
  for (let t = 1; t < TRANSFORMS.length; t++) {
    const moved = chestPositions(l, t, CENTRE);
    const dists = (pts: Coord[]) =>
      pts.flatMap((a, i) => pts.slice(i + 1).map((b) => gridDistance(a, b))).sort((a, b) => a - b);
    assert.deepEqual(dists(moved), dists(base));
  }
});

test('chestPositions rejects an unknown transform index', () => {
  const l = LAYOUTS[0] as (typeof LAYOUTS)[number];
  assert.throws(() => chestPositions(l, 99, CENTRE), RangeError);
});
