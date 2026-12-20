/**
 * Procedural map generation (Rules Spec M1-M9).
 *
 * Combines rng.ts (all randomness), layouts.ts (the 5 chest presets and 8 transforms)
 * and pathing.ts (BFS distance maps) into a complete, validated map:
 *
 * - M1/M2/M3: pick a layout and a transform, place the chests, build the tile grid.
 * - M4/M5: scatter rocks and trees (never on the centre, chests, or pick squares needed
 *   to keep minPickSquares per chest), Guard starts on the centre tile.
 * - M6: collect every open edge tile far enough from all chests' pick squares; the
 *   Thief start is drawn from them at random.
 * - M7: every chest keeps a minimum safe distance, and at least one pick
 *   approach must be catchable within the Guard's Leap-aware turn reach.
 * - M8: one rng stream per seed makes generation fully deterministic.
 * - M9: after mapRetries failed candidates, fall back to a pre-validated
 *   obstacle-free layout; throw if even that cannot be built.
 *
 * Pure TS: no DOM, no Node APIs.
 */

import { DEFAULT_CONFIG, type GameConfig } from './config.js';
import { chestPositions, LAYOUTS, TRANSFORMS, type ChestLayout } from './layouts.js';
import {
  bfsDistances,
  coordKey,
  guardTurnDistances,
  isWalkable,
  neighbours,
  type DistanceMap,
  type TileGrid,
} from './pathing.js';
import { createRng, type Rng } from './rng.js';
import type { ChestId, ChestState, Coord, TileType } from './types.js';

const CHEST_IDS: readonly ChestId[] = ['A', 'B', 'C'];
const MAX_PLACEMENT_TRIES = 1000;

export interface GeneratedMap {
  /** The seed passed to generateMap (M8). */
  readonly seed: string;
  /** Layout preset plus transform, e.g. 'triangle/rotate90' (M3). */
  readonly mapId: string;
  /** Row-major grid: tiles[y][x]. */
  readonly tiles: TileGrid;
  readonly chests: readonly ChestState[];
  /** The Guard's start tile: always the centre (M5). */
  readonly guardStart: Coord;
  /** The Thief's start tile, drawn from thiefStarts (M6). */
  readonly thiefStart: Coord;
  /** Every tile that qualified as a Thief start (M6). */
  readonly thiefStarts: readonly Coord[];
}

interface Candidate {
  readonly layout: ChestLayout;
  readonly transformIndex: number;
  readonly chestCoords: readonly Coord[];
  readonly tiles: TileType[][];
}

interface ValidMap {
  readonly chests: ChestState[];
  readonly thiefStarts: Coord[];
}

// ---------------------------------------------------------------------------
// Candidate construction
// ---------------------------------------------------------------------------

// config.chestCount is validated to 1..3 by validateConfig (ChestId only has A, B, C).

function makeGrid(size: number, chestCoords: readonly Coord[]): TileType[][] {
  const blocked = new Set(chestCoords.map(coordKey));
  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x): TileType =>
      blocked.has(coordKey({ x, y })) ? 'chest' : 'open',
    ),
  );
}

/**
 * Draw one candidate: layout, transform, chests, then obstacles (M4).
 * Returns null when the obstacle quota cannot be filled.
 */
function buildCandidate(rng: Rng, config: GameConfig): Candidate | null {
  const size = config.gridSize;
  const centre: Coord = { x: config.centre, y: config.centre };
  const layout = rng.pick(LAYOUTS);
  const transformIndex = rng.int(TRANSFORMS.length);
  const chestCoords = chestPositions(layout, transformIndex, centre).slice(0, config.chestCount);
  const tiles = makeGrid(size, chestCoords);

  if (!placeObstacles(rng, tiles, chestCoords, centre, config)) return null;

  return { layout, transformIndex, chestCoords, tiles };
}

/**
 * Scatter OBSTACLES_MIN..OBSTACLES_MAX rocks and trees. An obstacle may sit next to a
 * chest only while that chest keeps more than minPickSquares open neighbours (M4).
 */
function placeObstacles(
  rng: Rng,
  tiles: TileType[][],
  chestCoords: readonly Coord[],
  centre: Coord,
  config: GameConfig,
): boolean {
  const size = tiles.length;
  const target = rng.intRange(config.obstaclesMin, config.obstaclesMax);

  // Open-neighbour count per chest; chests are keyed by coordKey of their position.
  const openNeighbours = new Map<number, number>();
  for (const chest of chestCoords) {
    openNeighbours.set(
      coordKey(chest),
      neighbours(chest).filter((n) => n.x >= 0 && n.y >= 0 && n.x < size && n.y < size && tiles[n.y]?.[n.x] === 'open').length,
    );
  }
  const chestAt = new Map<number, Coord>();
  for (const chest of chestCoords) chestAt.set(coordKey(chest), chest);

  let placed = 0;
  for (let tries = 0; placed < target && tries < MAX_PLACEMENT_TRIES; tries++) {
    const pos: Coord = { x: rng.int(size), y: rng.int(size) };
    if (tiles[pos.y]?.[pos.x] !== 'open') continue;
    if (pos.x === centre.x && pos.y === centre.y) continue;

    // Every chest next to this tile must keep at least minPickSquares open squares.
    let allowed = true;
    for (const n of neighbours(pos)) {
      const chest = chestAt.get(coordKey(n));
      if (chest && (openNeighbours.get(coordKey(chest)) ?? 0) <= config.minPickSquares) {
        allowed = false;
        break;
      }
    }
    if (!allowed) continue;

    tiles[pos.y]![pos.x] = rng.chance(0.5) ? 'rock' : 'tree';
    for (const n of neighbours(pos)) {
      const chest = chestAt.get(coordKey(n));
      if (chest) openNeighbours.set(coordKey(chest), (openNeighbours.get(coordKey(chest)) ?? 0) - 1);
    }
    placed++;
  }
  return placed === target;
}

// ---------------------------------------------------------------------------
// Validation (M2, M4, M6, M7)
// ---------------------------------------------------------------------------

function pickSquares(tiles: TileGrid, chest: Coord): Coord[] {
  return neighbours(chest).filter((n) => isWalkable(tiles, n));
}

/** All open tiles reachable from the centre; -1 everywhere else (connectivity, M4). */
function openReachable(tiles: TileGrid, centre: Coord): { map: DistanceMap; count: number } {
  const dist = bfsDistances(tiles, centre);
  let open = 0;
  let reached = 0;
  for (let y = 0; y < tiles.length; y++) {
    for (let x = 0; x < (tiles[y]?.length ?? 0); x++) {
      if (tiles[y]?.[x] !== 'open') continue;
      open++;
      if (dist.at({ x, y }) >= 0) reached++;
    }
  }
  return { map: dist, count: open === reached ? open : -1 };
}

/**
 * M7: each chest keeps a minimum safe distance (its smallest cp(P) >= 3), and
 * at least one pick approach must be robustly catchable: some pick square P
 * has a catch tile q (within grid distance 1 of P, P included) reachable from
 * the centre within pickTurns - 1 informed moves in Leap-aware turns, from
 * BOTH possible cooldown states (Leap ready and Leap recovering — the Guard
 * may have Leapt on the alarm turn). The catch tile may differ between the
 * two states, but the pick square must be the same. Other pick approaches
 * may sit outside that reach.
 */
function checkM7(
  tiles: TileGrid,
  chests: readonly Coord[],
  fromCentre: DistanceMap,
  turnDistReady: DistanceMap,
  turnDistRecovering: DistanceMap,
  pickTurns: number,
): boolean {
  const budget = pickTurns - 1;
  for (const chest of chests) {
    const squares = pickSquares(tiles, chest);
    let chestMin = Number.POSITIVE_INFINITY;
    let catchable = false;
    for (const p of squares) {
      let cp = Number.POSITIVE_INFINITY;
      let readyOk = false;
      let recoveringOk = false;
      for (const q of neighbours(p).concat([p])) {
        if (!isWalkable(tiles, q)) continue;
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
    if (!catchable) return false;
    if (!(chestMin >= 3)) return false;
  }
  return true;
}

/**
 * M6: every open edge tile whose path distance to the nearest pick square of EVERY
 * chest is at least thiefStartMin. Row-major order keeps the result deterministic.
 */
function thiefStartTiles(
  tiles: TileGrid,
  chestsPickSquares: readonly (readonly Coord[])[],
  config: GameConfig,
): Coord[] {
  const size = tiles.length;
  const out: Coord[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (tiles[y]?.[x] !== 'open') continue;
      if (x !== 0 && y !== 0 && x !== size - 1 && y !== size - 1) continue;

      const dist = bfsDistances(tiles, { x, y });
      let ok = true;
      for (const squares of chestsPickSquares) {
        let nearest = Number.POSITIVE_INFINITY;
        for (const s of squares) {
          const d = dist.at(s);
          if (d >= 0 && d < nearest) nearest = d;
        }
        if (!Number.isFinite(nearest) || nearest < config.thiefStartMin) {
          ok = false;
          break;
        }
      }
      if (ok) out.push({ x, y });
    }
  }
  return out;
}

/** Returns the validated chest states and Thief starts, or null when the map is invalid. */
function validateCandidate(candidate: Candidate, config: GameConfig): ValidMap | null {
  const { tiles, chestCoords } = candidate;
  const centre: Coord = { x: config.centre, y: config.centre };

  // M4: one connected open region.
  const { map: fromCentre, count } = openReachable(tiles, centre);
  if (count < 0) return null;

  // M2: enough pick squares per chest.
  const squaresPerChest = chestCoords.map((c) => pickSquares(tiles, c));
  if (squaresPerChest.some((s) => s.length < config.minPickSquares)) return null;

  // M7: Guard catch reach, with Leap availability and cooldown accounted for.
  // Evaluate both cooldown states: the Guard may already be recovering when
  // the alarm triggers (it could have Leapt on the same turn).
  const walkable = (c: Coord) => isWalkable(tiles, c);
  const turnDistReady = guardTurnDistances(walkable, centre, config.guardLeapDistance, config.guardLeapCooldownTurns, 0);
  const turnDistRecovering = guardTurnDistances(
    walkable,
    centre,
    config.guardLeapDistance,
    config.guardLeapCooldownTurns,
    config.guardLeapCooldownTurns,
  );
  if (!checkM7(tiles, chestCoords, fromCentre, turnDistReady, turnDistRecovering, config.pickTurns)) return null;

  // M6: enough valid Thief starts.
  const thiefStarts = thiefStartTiles(tiles, squaresPerChest, config);
  if (thiefStarts.length < config.minThiefStarts) return null;

  const chests: ChestState[] = chestCoords.map((pos, i) => ({
    id: CHEST_IDS[i] as ChestId,
    pos,
    pickSquares: squaresPerChest[i] as Coord[],
  }));
  return { chests, thiefStarts };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generate a complete, validated map from a seed (M8). Deterministic: the same
 * seed and config always produce the same map.
 *
 * Draws up to config.mapRetries candidates; on exhaustion falls back to a
 * pre-validated obstacle-free layout (M9) and throws only if none exists.
 */
export function generateMap(seed: string | number, config: GameConfig = DEFAULT_CONFIG): GeneratedMap {
  const rng = createRng(seed);
  const centre: Coord = { x: config.centre, y: config.centre };

  for (let attempt = 0; attempt < config.mapRetries; attempt++) {
    const candidate = buildCandidate(rng, config);
    if (!candidate) continue;
    const valid = validateCandidate(candidate, config);
    if (!valid) continue;

    return {
      seed: rng.seed,
      mapId: `${candidate.layout.id}/${TRANSFORMS[candidate.transformIndex]?.id ?? candidate.transformIndex}`,
      tiles: candidate.tiles,
      chests: valid.chests,
      guardStart: centre,
      thiefStart: rng.pick(valid.thiefStarts),
      thiefStarts: valid.thiefStarts,
    };
  }

  return fallbackMap(rng, config, centre);
}

/**
 * M9: every layout was designed to pass M7 on an obstacle-free map, so try all
 * layout/transform pairs (shuffled by the rng for variety) until one validates.
 */
function fallbackMap(rng: Rng, config: GameConfig, centre: Coord): GeneratedMap {
  const combos: { layout: ChestLayout; transformIndex: number }[] = [];
  for (const layout of LAYOUTS) {
    for (let t = 0; t < TRANSFORMS.length; t++) combos.push({ layout, transformIndex: t });
  }

  for (const { layout, transformIndex } of rng.shuffle(combos)) {
    const chestCoords = chestPositions(layout, transformIndex, centre).slice(0, config.chestCount);
    const tiles = makeGrid(config.gridSize, chestCoords);
    const valid = validateCandidate({ layout, transformIndex, chestCoords, tiles }, config);
    if (!valid) continue;
    return {
      seed: rng.seed,
      mapId: `${layout.id}/${TRANSFORMS[transformIndex]?.id ?? transformIndex}`,
      tiles,
      chests: valid.chests,
      guardStart: centre,
      thiefStart: rng.pick(valid.thiefStarts),
      thiefStarts: valid.thiefStarts,
    };
  }
  throw new Error('mapgen: no valid obstacle-free layout found (M9 fallback failed)');
}
