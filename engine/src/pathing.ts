/**
 * Grid distance, path distance (BFS) and move-path helpers (Rules Spec section 2, A2, M7).
 *
 * - Grid distance = |dx| + |dy|. It ignores obstacles. Use it for senses (vision, footsteps,
 *   the empty check) and for the catch check.
 * - Path distance = the shortest walk around rocks, trees and chests. Use it for movement and
 *   map validation.
 *
 * Only 'open' tiles can be walked on. Neighbours are always tried in the fixed order
 * north, east, south, west, so ties between equal paths always break the same way.
 * A search may START on a non-walkable tile (for example a chest) but never ENTERS one.
 *
 * Pure TS: no DOM, no Node APIs.
 */

import type { Coord, TileType, View } from './types.js';

export type TileGrid = readonly (readonly TileType[])[];

/** The four steps, in the fixed tie-break order: north, east, south, west. */
export const STEPS: readonly Coord[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export function coordEquals(a: Coord, b: Coord): boolean {
  return a.x === b.x && a.y === b.y;
}

/** Numeric key for sets and maps. Valid for coordinates from 0 to 999. */
export function coordKey(c: Coord): number {
  return c.y * 1000 + c.x;
}

/** |dx| + |dy|, ignoring obstacles. */
export function gridDistance(a: Coord, b: Coord): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** True when the two tiles are 4-neighbours ("next to" in the spec). */
export function isNextTo(a: Coord, b: Coord): boolean {
  return gridDistance(a, b) === 1;
}

export function inBounds(grid: TileGrid, c: Coord): boolean {
  if (!Number.isInteger(c.x) || !Number.isInteger(c.y)) return false;
  const row = grid[c.y];
  return row !== undefined && c.x >= 0 && c.x < row.length;
}

/** The tile type at a coordinate, or undefined when out of bounds. */
export function tileAt(grid: TileGrid, c: Coord): TileType | undefined {
  return grid[c.y]?.[c.x];
}

export function isWalkable(grid: TileGrid, c: Coord): boolean {
  return tileAt(grid, c) === 'open';
}

/** The four 4-neighbours of a tile, in the fixed order. May include out-of-bounds tiles. */
export function neighbours(c: Coord): Coord[] {
  return STEPS.map((s) => ({ x: c.x + s.x, y: c.y + s.y }));
}

/** The 4-neighbours that are open tiles inside the grid. */
export function walkableNeighbours(grid: TileGrid, c: Coord): Coord[] {
  return neighbours(c).filter((n) => isWalkable(grid, n));
}

// ---------------------------------------------------------------------------
// Distance maps
// ---------------------------------------------------------------------------

export interface DistanceMap {
  /** Steps from the start tile, or -1 when unreachable, blocked or out of bounds. */
  at(c: Coord): number;
}

/**
 * Breadth-first distances from one tile to every reachable open tile.
 * Build it once and query many tiles (for example M7 and the Thief-start check in mapgen).
 * maxSteps limits the search depth; tiles beyond it report -1.
 */
export function bfsDistances(grid: TileGrid, from: Coord, maxSteps = Number.POSITIVE_INFINITY): DistanceMap {
  const height = grid.length;
  const width = grid[0]?.length ?? 0;
  const dist = new Int16Array(width * height).fill(-1);
  const queue: number[] = [];

  if (inBounds(grid, from)) {
    const start = from.y * width + from.x;
    dist[start] = 0;
    queue.push(start);
  }

  for (let head = 0; head < queue.length; head++) {
    const idx = queue[head] as number;
    const d = dist[idx] as number;
    if (d >= maxSteps) continue;
    const x = idx % width;
    const y = (idx - x) / width;
    for (const s of STEPS) {
      const nx = x + s.x;
      const ny = y + s.y;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const n = ny * width + nx;
      if (dist[n] !== -1) continue;
      if (grid[ny]?.[nx] !== 'open') continue;
      dist[n] = d + 1;
      queue.push(n);
    }
  }

  return {
    at(c: Coord): number {
      if (!inBounds(grid, c)) return -1;
      return dist[c.y * width + c.x] ?? -1;
    },
  };
}

/** Path distance between two tiles, or -1 when there is no walkable route. */
export function pathDistance(grid: TileGrid, a: Coord, b: Coord): number {
  return bfsDistances(grid, a).at(b);
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

/**
 * Shortest path from `from` to `to`, EXCLUDING the start tile (the same shape as MoveAction.path).
 * Returns [] when from equals to, and null when there is no route within maxSteps.
 * `walkable` decides which tiles may be entered, so the same search works on a full grid
 * (server, bots) or on the tiles a player can see (client).
 */
export function findPath(
  from: Coord,
  to: Coord,
  walkable: (c: Coord) => boolean,
  maxSteps = Number.POSITIVE_INFINITY,
): Coord[] | null {
  if (coordEquals(from, to)) return [];

  const parents = new Map<number, Coord | null>();
  parents.set(coordKey(from), null);
  let frontier: Coord[] = [from];

  for (let depth = 0; depth < maxSteps && frontier.length > 0; depth++) {
    const next: Coord[] = [];
    for (const cur of frontier) {
      for (const s of STEPS) {
        const n: Coord = { x: cur.x + s.x, y: cur.y + s.y };
        const k = coordKey(n);
        if (parents.has(k) || !walkable(n)) continue;
        parents.set(k, cur);
        if (coordEquals(n, to)) return rebuildPath(parents, from, n);
        next.push(n);
      }
    }
    frontier = next;
  }
  return null;
}

function rebuildPath(parents: Map<number, Coord | null>, from: Coord, end: Coord): Coord[] {
  const path: Coord[] = [];
  let cur: Coord = end;
  while (!coordEquals(cur, from)) {
    path.push(cur);
    const parent = parents.get(coordKey(cur));
    if (!parent) break;
    cur = parent;
  }
  return path.reverse();
}

/** Shortest path on a full grid (excludes the start tile), or null if unreachable. */
export function shortestPath(grid: TileGrid, from: Coord, to: Coord, maxSteps = Number.POSITIVE_INFINITY): Coord[] | null {
  return findPath(from, to, (c) => isWalkable(grid, c), maxSteps);
}

function byRowThenColumn(a: Coord, b: Coord): number {
  return a.y - b.y || a.x - b.x;
}

/**
 * Every tile reachable in 1 to maxSteps steps (the start tile is not included), sorted by row
 * then column so the result is deterministic.
 */
export function reachableTiles(from: Coord, walkable: (c: Coord) => boolean, maxSteps: number): Coord[] {
  const out: Coord[] = [];
  const seen = new Set<number>([coordKey(from)]);
  let frontier: Coord[] = [from];

  for (let depth = 0; depth < maxSteps && frontier.length > 0; depth++) {
    const next: Coord[] = [];
    for (const cur of frontier) {
      for (const s of STEPS) {
        const n: Coord = { x: cur.x + s.x, y: cur.y + s.y };
        const k = coordKey(n);
        if (seen.has(k) || !walkable(n)) continue;
        seen.add(k);
        out.push(n);
        next.push(n);
      }
    }
    frontier = next;
  }
  return out.sort(byRowThenColumn);
}

/** Tiles a player can move to this turn on a full grid: pass THIEF_SPEED or GUARD_SPEED. */
export function reachableWithin(grid: TileGrid, from: Coord, maxSteps: number): Coord[] {
  return reachableTiles(from, (c) => isWalkable(grid, c), maxSteps);
}

/**
 * Validates a MoveAction path (A2): 1 to maxSteps steps, each to an open tile next to the
 * previous one. The path excludes the start tile. Rules about the opponent are not checked
 * here because players may pass each other. A path that walks back onto the start tile is
 * legal, it just ends where it began.
 */
export function isLegalMovePath(grid: TileGrid, from: Coord, path: readonly Coord[], maxSteps: number): boolean {
  if (path.length < 1 || path.length > maxSteps) return false;
  let prev = from;
  for (const step of path) {
    if (!isNextTo(prev, step) || !isWalkable(grid, step)) return false;
    prev = step;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Client and bot helper (uses only a View, never GameState)
// ---------------------------------------------------------------------------

/**
 * The WALK path for a tap-to-move or a bot move, built only from what the
 * player can see. `target` must be in view.reachable (walking destinations
 * only — Guard Leap landings are handled by leapPathForMove), otherwise null.
 * `speed` is THIEF_SPEED or GUARD_SPEED from the config. Normal vision is at
 * least 2 tiles, so every tile of a walk step is already in view.visibleTiles.
 */
export function pathForMove(view: View, target: Coord, speed: number): Coord[] | null {
  if (!view.reachable.some((c) => coordEquals(c, target))) return null;
  const open = new Set<number>();
  for (const t of view.visibleTiles) {
    if (t.type === 'open') open.add(coordKey(t.pos));
  }
  const path = findPath(view.self.pos, target, (c) => open.has(coordKey(c)), speed);
  return path && path.length > 0 ? path : null;
}

// ---------------------------------------------------------------------------
// Guard Leap: straight-line moves with a cooldown (Rules Spec section 5)
// ---------------------------------------------------------------------------

/**
 * Every legal Leap path from `from`: `distance` tiles in one straight
 * orthogonal direction where EVERY tile along the line is walkable, so Leap
 * can never jump over obstacles. Each returned path includes every stepped
 * tile (the midpoint for distance 2) and ends on the destination.
 */
export function leapPaths(from: Coord, distance: number, walkable: (c: Coord) => boolean): Coord[][] {
  const out: Coord[][] = [];
  for (const s of STEPS) {
    const path: Coord[] = [];
    let ok = true;
    for (let i = 1; i <= distance; i++) {
      const c = { x: from.x + s.x * i, y: from.y + s.y * i };
      if (!walkable(c)) {
        ok = false;
        break;
      }
      path.push(c);
    }
    if (ok) out.push(path);
  }
  return out;
}

/** Destination tiles of every legal Leap from `from`, in STEPS order. */
export function leapDestinations(from: Coord, distance: number, walkable: (c: Coord) => boolean): Coord[] {
  return leapPaths(from, distance, walkable).map((p) => p[p.length - 1]!);
}

/**
 * The Leap path from `from` to `to`, or null when `to` is not exactly
 * `distance` tiles away in a straight orthogonal line or the line is blocked.
 */
export function leapPath(from: Coord, to: Coord, distance: number, walkable: (c: Coord) => boolean): Coord[] | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const straight = (Math.abs(dx) === distance && dy === 0) || (Math.abs(dy) === distance && dx === 0);
  if (!straight) return null;
  const sx = dx === 0 ? 0 : Math.sign(dx);
  const sy = dy === 0 ? 0 : Math.sign(dy);
  const path: Coord[] = [];
  for (let i = 1; i <= distance; i++) {
    const c = { x: from.x + sx * i, y: from.y + sy * i };
    if (!walkable(c)) return null;
    path.push(c);
  }
  return path;
}

/**
 * The Leap path for a tap-to-move on a Guard view, built only from visible
 * tiles. Returns null unless Leap is ready, `target` is in
 * view.guard.leapReachable and the whole line is visible and open.
 */
export function leapPathForMove(view: View, target: Coord, distance: number): Coord[] | null {
  if (view.role !== 'guard' || !view.guard.leapReady) return null;
  if (!view.guard.leapReachable.some((c) => coordEquals(c, target))) return null;
  const open = new Set<number>();
  for (const t of view.visibleTiles) {
    if (t.type === 'open') open.add(coordKey(t.pos));
  }
  return leapPath(view.self.pos, target, distance, (c) => open.has(coordKey(c)));
}

/**
 * Minimum turns for the Guard to reach each tile from `from`, modelling the
 * Leap cooldown exactly. Each turn the Guard may walk one step in any
 * direction (Leap stays ready) or, when Leap is ready, travel `distance`
 * tiles in a straight line and spend `recoveryTurns` turns recovering
 * (during recovery only walking-style moves are possible, and any completed
 * turn counts down the cooldown). Waiting never reaches a tile faster, so
 * the search only expands moves. Returns -1 for unreachable tiles.
 */
export function guardTurnDistances(
  walkable: (c: Coord) => boolean,
  from: Coord,
  distance: number,
  recoveryTurns: number,
  startCooldown = 0,
): DistanceMap {
  // State = (tile, cooldown): cooldown 0 means Leap is ready this turn,
  // cooldown > 0 means that many recovery turns remain.
  const cdStates = Math.max(1, recoveryTurns + 1);
  const stateKey = (c: Coord, cd: number): number => coordKey(c) * cdStates + cd;

  const turns = new Map<number, number>(); // stateKey -> turn index reached
  const tileTurns = new Map<number, number>(); // coordKey -> earliest turn
  const queue: { c: Coord; cd: number; t: number }[] = [];

  if (walkable(from)) {
    const k = stateKey(from, startCooldown);
    turns.set(k, 0);
    queue.push({ c: from, cd: startCooldown, t: 0 });
    tileTurns.set(coordKey(from), 0);
  }

  for (let head = 0; head < queue.length; head++) {
    const { c, cd, t } = queue[head]!;
    const nextCdWalk = cd > 0 ? cd - 1 : 0;

    // Walk one step: always legal, keeps (or restores) Leap readiness.
    for (const n of walkableNeighboursFrom(walkable, c)) {
      const nk = stateKey(n, nextCdWalk);
      if (turns.has(nk)) continue;
      turns.set(nk, t + 1);
      queue.push({ c: n, cd: nextCdWalk, t: t + 1 });
      const tk = coordKey(n);
      if (!tileTurns.has(tk)) tileTurns.set(tk, t + 1);
    }

    // Leap: only while Leap is ready; lands in recovery for `recoveryTurns`.
    if (cd === 0) {
      for (const dest of leapDestinations(c, distance, walkable)) {
        const nk = stateKey(dest, recoveryTurns);
        if (turns.has(nk)) continue;
        turns.set(nk, t + 1);
        queue.push({ c: dest, cd: recoveryTurns, t: t + 1 });
        const tk = coordKey(dest);
        if (!tileTurns.has(tk)) tileTurns.set(tk, t + 1);
      }
    }
  }

  return {
    at(c: Coord): number {
      return tileTurns.get(coordKey(c)) ?? -1;
    },
  };
}

function walkableNeighboursFrom(walkable: (c: Coord) => boolean, c: Coord): Coord[] {
  return neighbours(c).filter(walkable);
}