import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CONFIG, makeConfig, type GameConfig } from '../src/config.js';
import { generateMap, type GeneratedMap } from '../src/mapgen.js';
import {
  bfsDistances,
  coordEquals,
  gridDistance,
  guardTurnDistances,
  isWalkable,
  neighbours,
  type TileGrid,
} from '../src/pathing.js';
import type { Coord } from '../src/types.js';

const GRID = DEFAULT_CONFIG.gridSize;
const CENTRE: Coord = { x: DEFAULT_CONFIG.centre, y: DEFAULT_CONFIG.centre };
const SEEDS = 100;

const key = (c: Coord) => `${c.x},${c.y}`;

function pickSquares(grid: TileGrid, chest: Coord): Coord[] {
  return neighbours(chest).filter((n) => isWalkable(grid, n));
}

/** Independent re-check of M7 (same definition as layouts.test.ts). */
function assertM7(grid: TileGrid, chests: readonly Coord[], config: GameConfig): void {
  const fromCentre = bfsDistances(grid, CENTRE);
  const budget = config.pickTurns - 1;
  const walkable = (c: Coord) => isWalkable(grid, c);
  const turnDistReady = guardTurnDistances(walkable, CENTRE, config.guardLeapDistance, config.guardLeapCooldownTurns, 0);
  const turnDistRecovering = guardTurnDistances(
    walkable,
    CENTRE,
    config.guardLeapDistance,
    config.guardLeapCooldownTurns,
    config.guardLeapCooldownTurns,
  );
  for (const chest of chests) {
    const squares = pickSquares(grid, chest);
    let chestMin = Number.POSITIVE_INFINITY;
    let catchable = false;
    for (const p of squares) {
      let cp = Number.POSITIVE_INFINITY;
      let readyOk = false;
      let recoveringOk = false;
      for (const q of neighbours(p).concat([p])) {
        if (!isWalkable(grid, q)) continue;
        const d = fromCentre.at(q);
        if (d >= 0 && d < cp) cp = d;
        const tReady = turnDistReady.at(q);
        if (tReady >= 0 && tReady <= budget) readyOk = true;
        const tRec = turnDistRecovering.at(q);
        if (tRec >= 0 && tRec <= budget) recoveringOk = true;
      }
      if (readyOk && recoveringOk) catchable = true;
      if (cp < chestMin) chestMin = cp;
    }
    assert.ok(catchable, `chest ${key(chest)} has no catchable pick approach`);
    assert.ok(chestMin >= 3, `chest ${key(chest)} has min cp ${chestMin} < 3`);
  }
}

function isEdgeTile(c: Coord, size: number): boolean {
  return c.x === 0 || c.y === 0 || c.x === size - 1 || c.y === size - 1;
}

/** Thief start must be an open edge tile at least thiefStartMin from every chest's pick squares (M6). */
function assertThiefStartOk(map: GeneratedMap, config: GameConfig): void {
  const dist = bfsDistances(map.tiles, map.thiefStart);
  for (const chest of map.chests) {
    let nearest = Number.POSITIVE_INFINITY;
    for (const s of chest.pickSquares) {
      const d = dist.at(s);
      if (d >= 0 && d < nearest) nearest = d;
    }
    assert.ok(
      Number.isFinite(nearest) && nearest >= config.thiefStartMin,
      `thief start ${key(map.thiefStart)} is only ${nearest} from chest ${chest.id}`,
    );
  }
}

/** Every invariant a valid map must satisfy (tests 3-9). */
function assertValidMap(map: GeneratedMap, config: GameConfig, checkObstacles = true): void {
  // Exactly the configured number of chests, on 'chest' tiles, no duplicates.
  assert.equal(map.chests.length, config.chestCount);
  const chestKeys = new Set(map.chests.map((c) => key(c.pos)));
  assert.equal(chestKeys.size, map.chests.length);
  for (const chest of map.chests) {
    assert.equal(map.tiles[chest.pos.y]?.[chest.pos.x], 'chest');
  }

  // Obstacle count within bounds; nothing on the centre tile.
  let obstacles = 0;
  for (const row of map.tiles) {
    for (const t of row) if (t === 'rock' || t === 'tree') obstacles++;
  }
  if (checkObstacles) {
    assert.ok(obstacles >= config.obstaclesMin && obstacles <= config.obstaclesMax, `${obstacles} obstacles`);
  }
  assert.notEqual(map.tiles[CENTRE.y]?.[CENTRE.x], 'rock');
  assert.notEqual(map.tiles[CENTRE.y]?.[CENTRE.x], 'tree');

  // Every chest has enough pick squares, matching its stored ChestState.
  for (const chest of map.chests) {
    const squares = pickSquares(map.tiles, chest.pos);
    assert.ok(squares.length >= config.minPickSquares, `chest ${chest.id} has ${squares.length} pick squares`);
    assert.deepEqual(
      chest.pickSquares.map(key).sort(),
      squares.map(key).sort(),
    );
  }

  // All open tiles form one connected region.
  const dist = bfsDistances(map.tiles, CENTRE);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      if (map.tiles[y]?.[x] === 'open') {
        assert.ok(dist.at({ x, y }) >= 0, `open tile ${x},${y} is disconnected`);
      }
    }
  }

  // M7 catch-path rule.
  assertM7(map.tiles, map.chests.map((c) => c.pos), config);

  // M6: enough thief starts, thiefStart is one of them and satisfies the distance rule.
  assert.ok(map.thiefStarts.length >= config.minThiefStarts, `${map.thiefStarts.length} thief starts`);
  for (const s of map.thiefStarts) {
    assert.equal(map.tiles[s.y]?.[s.x], 'open');
    assert.ok(isEdgeTile(s, GRID), `thief start ${key(s)} is not on an edge`);
  }
  assert.ok(map.thiefStarts.some((s) => coordEquals(s, map.thiefStart)), 'thiefStart not in thiefStarts');
  assert.equal(map.tiles[map.thiefStart.y]?.[map.thiefStart.x], 'open');
  assert.ok(isEdgeTile(map.thiefStart, GRID));
  assertThiefStartOk(map, config);

  // Guard starts on the centre tile (M5).
  assert.ok(coordEquals(map.guardStart, CENTRE));
  assert.equal(map.tiles[CENTRE.y]?.[CENTRE.x], 'open');
}

test('same seed and config produce identical maps (M8)', () => {
  const config = makeConfig();
  for (const seed of ['alpha', 'beta', 'gamma', 12345]) {
    const a = generateMap(seed, config);
    const b = generateMap(seed, config);
    assert.deepEqual(a.tiles, b.tiles);
    assert.deepEqual(a.chests, b.chests);
    assert.deepEqual(a.thiefStart, b.thiefStart);
    assert.deepEqual(a.thiefStarts, b.thiefStarts);
    assert.equal(a.mapId, b.mapId);
  }
});

test('different seeds can produce different maps', () => {
  const config = makeConfig();
  const signatures = new Set<string>();
  for (let i = 0; i < 30; i++) {
    const map = generateMap(`variety-${i}`, config);
    signatures.add(`${map.mapId}|${map.tiles.flat().join('')}`);
  }
  assert.ok(signatures.size > 1, 'all 30 seeds produced the same map');
});

test('generated maps satisfy every rule invariant', () => {
  const config = makeConfig();
  for (let i = 0; i < SEEDS; i++) {
    const map = generateMap(`invariant-${i}`, config);
    assert.doesNotThrow(() => assertValidMap(map, config), `seed invariant-${i}`);
  }
});

test('chestCount is validated, not silently clamped', () => {
  assert.throws(() => makeConfig({ chestCount: 0 }), /chestCount/);
  assert.throws(() => makeConfig({ chestCount: 4 }), /chestCount/);
  assert.equal(makeConfig({ chestCount: 2 }).chestCount, 2);
});

test('fallback returns a valid obstacle-free map when retries are exhausted (M9)', () => {
  // 220 obstacles can never be placed on a 15x15 board, so every candidate fails.
  const config = makeConfig({ obstaclesMin: 220, obstaclesMax: 220, mapRetries: 5 });
  const a = generateMap('fallback-seed', config);
  const b = generateMap('fallback-seed', config);

  let obstacles = 0;
  for (const row of a.tiles) for (const t of row) if (t === 'rock' || t === 'tree') obstacles++;
  assert.equal(obstacles, 0, 'fallback map must be obstacle-free');

  assert.deepEqual(a.tiles, b.tiles);
  assert.deepEqual(a.thiefStart, b.thiefStart);
  assert.equal(a.mapId, b.mapId);
  // Everything except the obstacle-count bound still holds.
  assert.doesNotThrow(() => assertValidMap(a, config, false));
});

test('generateMap throws when no valid obstacle-free layout exists', () => {
  // No tile can be 1000 steps from a pick square, so even the M9 fallback fails.
  const config = makeConfig({ thiefStartMin: 1000, mapRetries: 3 });
  assert.throws(() => generateMap('impossible', config), /no valid obstacle-free layout/);
});
