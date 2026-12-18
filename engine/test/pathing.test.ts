import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bfsDistances,
  coordEquals,
  findPath,
  gridDistance,
  inBounds,
  isLegalMovePath,
  isNextTo,
  isWalkable,
  neighbours,
  pathDistance,
  pathForMove,
  reachableTiles,
  reachableWithin,
  shortestPath,
  STEPS,
  tileAt,
} from '../src/pathing.js';
import type { Coord, TileType, View } from '../src/types.js';

// A 5x5 grid with a vertical wall of rocks at x=2 (except a gap at y=4).
const W = 5;
const H = 5;
const grid: TileType[][] = Array.from({ length: H }, (_, y) =>
  Array.from({ length: W }, (_, x): TileType =>
    x === 2 && y < 4 ? 'rock' : 'open',
  ),
);
const open = (_c: { x: number; y: number }) => true;
const c = (x: number, y: number) => ({ x, y });

test('gridDistance and isNextTo', () => {
  assert.equal(gridDistance(c(0, 0), c(3, 4)), 7);
  assert.equal(gridDistance(c(2, 2), c(2, 2)), 0);
  assert.ok(isNextTo(c(1, 1), c(1, 2)));
  assert.ok(!isNextTo(c(1, 1), c(2, 2))); // diagonal is distance 2
});

test('neighbours follow the fixed north, east, south, west order', () => {
  assert.deepEqual(neighbours(c(1, 1)), [c(1, 0), c(2, 1), c(1, 2), c(0, 1)]);
});

test('inBounds / tileAt / isWalkable', () => {
  assert.ok(inBounds(grid, c(4, 4)));
  assert.ok(!inBounds(grid, c(5, 0)));
  assert.ok(!inBounds(grid, c(-1, 0)));
  assert.ok(!inBounds(grid, c(1.5, 0)));
  assert.equal(tileAt(grid, c(2, 0)), 'rock');
  assert.equal(tileAt(grid, c(9, 9)), undefined);
  assert.ok(isWalkable(grid, c(0, 0)));
  assert.ok(!isWalkable(grid, c(2, 0)));
});

test('bfsDistances on an open grid equals Manhattan distance', () => {
  const open5 = Array.from({ length: 5 }, () => Array<TileType>(5).fill('open'));
  const d = bfsDistances(open5, c(0, 0));
  assert.equal(d.at(c(4, 4)), 8);
  assert.equal(d.at(c(2, 3)), 5);
  assert.equal(d.at(c(0, 0)), 0);
});

test('bfsDistances routes around obstacles and reports -1 for unreachable', () => {
  const d = bfsDistances(grid, c(0, 0));
  // Wall at x=2 forces a detour through the gap at y=4: down 4, across 4, up 4.
  assert.equal(d.at(c(4, 0)), 12);
  assert.equal(d.at(c(2, 0)), -1); // inside the rock
  // A sealed pocket is unreachable.
  const sealed: TileType[][] = [
    ['open', 'rock', 'open'],
    ['open', 'rock', 'open'],
    ['open', 'rock', 'open'],
  ];
  assert.equal(bfsDistances(sealed, c(0, 0)).at(c(2, 0)), -1);
});

test('bfsDistances may start on a non-open tile', () => {
  const d = bfsDistances(grid, c(2, 0)); // a rock
  assert.equal(d.at(c(2, 0)), 0);
  assert.equal(d.at(c(1, 0)), 1);
  assert.equal(d.at(c(3, 0)), 1);
  assert.equal(d.at(c(0, 0)), 2);
});

test('bfsDistances respects maxSteps', () => {
  const open5 = Array.from({ length: 5 }, () => Array<TileType>(5).fill('open'));
  const d = bfsDistances(open5, c(0, 0), 2);
  assert.equal(d.at(c(1, 1)), 2);
  assert.equal(d.at(c(2, 0)), 2); // exactly at the cap
  assert.equal(d.at(c(3, 0)), -1); // 3 steps away, beyond the cap
});

test('pathDistance returns -1 when no route exists', () => {
  const sealed: TileType[][] = [
    ['open', 'rock'],
    ['rock', 'open'],
  ];
  assert.equal(pathDistance(sealed, c(0, 0), c(1, 1)), -1);
});

test('shortestPath excludes the start tile and is deterministic', () => {
  const p = shortestPath(grid, c(0, 0), c(4, 4));
  assert.ok(p);
  assert.ok(!p.some((s) => coordEquals(s, c(0, 0))));
  assert.ok(coordEquals(p[p.length - 1] as Coord, c(4, 4)));
  assert.deepEqual(p, shortestPath(grid, c(0, 0), c(4, 4)));
});

test('findPath tie-breaks north, east, south, west', () => {
  const open2: TileType[][] = [
    ['open', 'open'],
    ['open', 'open'],
  ];
  const inGrid = (t: { x: number; y: number }) => isWalkable(open2, t);
  // From (0,0) to (1,1): the east neighbour is expanded before south, so the
  // path goes via (1,0).
  const p = findPath(c(0, 0), c(1, 1), inGrid);
  assert.deepEqual(p, [c(1, 0), c(1, 1)]);
});

test('findPath returns [] for same tile and null when unreachable or over maxSteps', () => {
  assert.deepEqual(findPath(c(1, 1), c(1, 1), open), []);
  const wall: TileType[][] = [
    ['open', 'rock'],
    ['rock', 'open'],
  ];
  const walk = (t: { x: number; y: number }) => isWalkable(wall, t);
  assert.equal(findPath(c(0, 0), c(1, 1), walk), null);
  const open5 = Array.from({ length: 5 }, () => Array<TileType>(5).fill('open'));
  const inGrid = (t: { x: number; y: number }) => isWalkable(open5, t);
  const far = findPath(c(0, 0), c(4, 4), inGrid, 3);
  assert.equal(far, null); // needs 8 steps
  const near = findPath(c(0, 0), c(2, 0), inGrid, 2);
  assert.deepEqual(near, [c(1, 0), c(2, 0)]);
});

test('reachableTiles returns 1..maxSteps tiles, excludes start, sorted', () => {
  const open3: TileType[][] = [
    ['open', 'open', 'open'],
    ['open', 'open', 'open'],
    ['open', 'open', 'open'],
  ];
  const in3 = (t: { x: number; y: number }) => isWalkable(open3, t);
  const one = reachableTiles(c(1, 1), in3, 1);
  assert.deepEqual(one, [c(1, 0), c(0, 1), c(2, 1), c(1, 2)]);
  const two = reachableTiles(c(1, 1), in3, 2);
  assert.equal(two.length, 8); // 3x3 minus the centre
  assert.ok(!two.some((t) => coordEquals(t, c(1, 1))));
  // Obstacles are respected.
  const withRock = reachableWithin(grid, c(0, 0), 1);
  assert.ok(withRock.every((t) => isWalkable(grid, t)));
});

test('isLegalMovePath validates A2 move paths', () => {
  const open5 = Array.from({ length: 5 }, () => Array<TileType>(5).fill('open'));
  const from = c(0, 0);
  assert.ok(isLegalMovePath(open5, from, [c(1, 0)], 1)); // thief speed
  assert.ok(isLegalMovePath(open5, from, [c(1, 0), c(2, 0)], 2)); // guard speed
  assert.ok(!isLegalMovePath(open5, from, [], 2)); // empty path is Wait, not Move
  assert.ok(!isLegalMovePath(open5, from, [c(1, 0), c(2, 0), c(3, 0)], 2)); // too long
  assert.ok(!isLegalMovePath(open5, from, [c(2, 0)], 2)); // not adjacent
  assert.ok(!isLegalMovePath(grid, from, [c(2, 0)], 5)); // rock
  // Returning to the start tile mid-path is legal.
  assert.ok(isLegalMovePath(open5, from, [c(1, 0), c(0, 0)], 2));
});

test('pathForMove uses only what the view shows', () => {
  const view = {
    self: { id: 'p1', pos: c(1, 1), lanternsLeft: 3 },
    visibleTiles: [
      { pos: c(1, 1), type: 'open' },
      { pos: c(2, 1), type: 'open' },
      { pos: c(1, 2), type: 'open' },
      { pos: c(3, 1), type: 'rock' }, // visible but not open
    ],
    reachable: [c(2, 1), c(1, 2), c(0, 1)],
  } as unknown as View;

  assert.deepEqual(pathForMove(view, c(2, 1), 1), [c(2, 1)]);
  // (0,1) is reachable but not visible -> no path through fog.
  assert.equal(pathForMove(view, c(0, 1), 1), null);
  // Not in reachable at all.
  assert.equal(pathForMove(view, c(1, 0), 1), null);
});
