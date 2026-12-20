/**
 * Pure, View-only exact Bayesian belief tracker over the board grid.
 *
 * Strictly consumes `View`, `FogMemory`, and `DEFAULT_CONFIG` — zero `GameState`
 * access and zero hidden-information leaks.
 *
 * Maintains fixed-size typed arrays over `gridSize * gridSize` tiles:
 * - `possible` (`Uint8Array`): hard support mask (1 = feasible, 0 = impossible)
 * - `belief` (`Float64Array`): soft probability distribution (sums to 1 when non-empty)
 *
 * Intended to be called once per turn via `update(view, memory)`. Automatically
 * resets when the round number changes or the turn counter rewinds.
 */

import {
  DEFAULT_CONFIG,
  leapDestinations,
  manhattan,
  sectorOf,
  type ChestId,
  type ChestPin,
  type Coord,
  type Direction,
  type GuardView,
  type Sector,
  type ThiefView,
  type View,
} from '@lantern-heist/engine';
import type { FogMemory } from './memory.js';

const STEPS_X = [0, 1, 0, -1] as const;
const STEPS_Y = [-1, 0, 1, 0] as const;

/**
 * Exact parity with `footstepDirection` in `engine/src/view.ts`:
 * - null when `footstepRadius <= 0` or distance is not in `(visionRadius, footstepRadius]`
 * - larger axis gap; vertical ties (`|dy| >= |dx|`).
 */
export function footstepDirection(
  thiefPos: Coord,
  guardPos: Coord,
  visionRadius: number,
  footstepRadius: number = DEFAULT_CONFIG.footstepRadius,
): Direction | null {
  if (footstepRadius <= 0) return null;
  const dist = manhattan(thiefPos, guardPos);
  if (dist <= visionRadius || dist > footstepRadius) return null;
  const dx = guardPos.x - thiefPos.x;
  const dy = guardPos.y - thiefPos.y;
  if (Math.abs(dy) >= Math.abs(dx)) {
    return dy < 0 ? 'north' : 'south';
  }
  return dx < 0 ? 'west' : 'east';
}

function selfVisionRadius(view: View): number {
  for (const event of view.events) {
    if (event.kind === 'self_action') {
      if (event.action.type !== 'lantern') return DEFAULT_CONFIG.visionBase;
      return view.role === 'thief' ? DEFAULT_CONFIG.lanternThief : DEFAULT_CONFIG.lanternGuard;
    }
  }
  return DEFAULT_CONFIG.visionBase;
}

export interface LastOpponentSighting {
  readonly pos: Coord;
  readonly turn: number;
}

export class BeliefState {
  readonly gridSize = DEFAULT_CONFIG.gridSize;
  readonly cellCount = DEFAULT_CONFIG.gridSize * DEFAULT_CONFIG.gridSize;

  /** Hard support mask: 1 = tile is currently consistent with all observations. */
  readonly possible = new Uint8Array(this.cellCount);
  /** Soft probability distribution over tiles; sums to 1.0 when support is non-empty. */
  readonly belief = new Float64Array(this.cellCount);

  private readonly nextPossible = new Uint8Array(this.cellCount);
  private readonly nextBelief = new Float64Array(this.cellCount);
  private readonly backupPossible = new Uint8Array(this.cellCount);
  private readonly backupBelief = new Float64Array(this.cellCount);
  private readonly walkableSnap = new Uint8Array(this.cellCount);
  private readonly distBuf = new Int16Array(this.cellCount);
  private readonly queueBuf = new Int32Array(this.cellCount);
  private readonly reachableList: number[] = [];

  private readonly provenFake = new Set<ChestId>();

  private initialized = false;
  private lastRound = -1;
  private lastTurn = 0;

  /**
   * Modelled Guard Leap readiness for the next simulated turn. The real
   * cooldown is hidden information; this alternates leap/recover turns as a
   * neutral 1.5x-pace model, and is overridden exactly whenever the Guard is
   * visible (VisibleOpponent.leapReady).
   */
  private guardLeapArmed = true;

  private _lastOpp: LastOpponentSighting | null = null;
  private _lastEarlyPing: Sector | null = null;
  private _heardTurn: number | null = null;

  /** Most recent direct opponent sighting (`vision` or `lantern`). */
  get lastOpp(): LastOpponentSighting | null {
    return this._lastOpp;
  }

  /** Most recent sector ping received by the Guard (persisted across turns). */
  get lastEarlyPing(): Sector | null {
    return this._lastEarlyPing;
  }

  /** Turn on which the Thief heard the Guard's early ping (persisted across turns). */
  get heardTurn(): number | null {
    return this._heardTurn;
  }

  /** Set of chest IDs whose alarm trigger was deduced to be fake from public constraints. */
  get provenFakeChests(): ReadonlySet<ChestId> {
    return this.provenFake;
  }

  /** Clear all belief state, history, and round/turn cursors. */
  reset(): void {
    this.possible.fill(0);
    this.belief.fill(0);
    this.nextPossible.fill(0);
    this.nextBelief.fill(0);
    this.backupPossible.fill(0);
    this.backupBelief.fill(0);
    this.walkableSnap.fill(1);
    this.provenFake.clear();
    this.initialized = false;
    this.lastRound = -1;
    this.lastTurn = 0;
    this.guardLeapArmed = true;
    this._lastOpp = null;
    this._lastEarlyPing = null;
    this._heardTurn = null;
  }

  /** Fold the latest `View` (with `FogMemory`) into the belief state. */
  update(view: View, memory: FogMemory): void {
    memory.observe(view);

    if (!this.initialized || view.roundNumber !== this.lastRound || view.turn < this.lastTurn) {
      this.reset();
    }

    this.snapshotWalkable(memory);

    const isFirst = !this.initialized;
    const dt = isFirst ? 0 : view.turn - this.lastTurn;

    if (view.role === 'guard') {
      this.updateGuard(view, isFirst, dt);
    } else {
      this.updateThief(view, isFirst, dt);
    }

    this.initialized = true;
    this.lastRound = view.roundNumber;
    this.lastTurn = view.turn;
  }

  /** All coordinates in hard support, in deterministic row-major order. */
  supportCoords(): Coord[] {
    const out: Coord[] = [];
    for (let i = 0; i < this.cellCount; i++) {
      if (this.possible[i] === 1) {
        out.push(this.coordOf(i));
      }
    }
    return out;
  }

  /** Soft probability mass at coordinate `c` (0 if out of bounds). */
  probAt(c: Coord): number {
    if (!this.inBounds(c.x, c.y)) return 0;
    return this.belief[this.idx(c.x, c.y)]!;
  }

  /** Expected Manhattan distance from the current belief distribution to `c`. */
  expectedDistTo(c: Coord): number {
    let totalProb = 0;
    let totalDist = 0;
    for (let i = 0; i < this.cellCount; i++) {
      const p = this.belief[i]!;
      if (p <= 0) continue;
      totalProb += p;
      totalDist += p * manhattan(this.coordOf(i), c);
    }
    if (totalProb <= 0) return Number.POSITIVE_INFINITY;
    return totalDist / totalProb;
  }

  /**
   * True when at least one currently possible tile can reach some walkable tile
   * within Manhattan distance `radius` of `target` in at most `steps` walkable steps.
   */
  canReachWithin(target: Coord, radius: number, steps: number): boolean {
    if (steps < 0 || radius < 0) return false;
    const dist = this.distBuf;
    const queue = this.queueBuf;
    dist.fill(-1);
    let head = 0;
    let tail = 0;

    const minX = Math.max(0, target.x - radius);
    const maxX = Math.min(this.gridSize - 1, target.x + radius);
    const minY = Math.max(0, target.y - radius);
    const maxY = Math.min(this.gridSize - 1, target.y + radius);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (Math.abs(x - target.x) + Math.abs(y - target.y) > radius) continue;
        const i = this.idx(x, y);
        if (this.walkableSnap[i] === 0) continue;
        if (this.possible[i] === 1) return true;
        dist[i] = 0;
        queue[tail++] = i;
      }
    }

    if (steps === 0) return false;

    while (head < tail) {
      const cur = queue[head++]!;
      const d = dist[cur]!;
      if (d >= steps) continue;
      const cx = cur % this.gridSize;
      const cy = (cur - cx) / this.gridSize;
      for (let k = 0; k < 4; k++) {
        const nx = cx + STEPS_X[k]!;
        const ny = cy + STEPS_Y[k]!;
        if (!this.inBounds(nx, ny)) continue;
        const ni = this.idx(nx, ny);
        if (dist[ni] !== -1 || this.walkableSnap[ni] === 0) continue;
        if (this.possible[ni] === 1) return true;
        dist[ni] = d + 1;
        queue[tail++] = ni;
      }
    }

    return false;
  }

  /** True if `chestId` has been deduced to be a fake alarm from public constraints. */
  isProvenFake(chestId: ChestId): boolean {
    return this.provenFake.has(chestId);
  }

  // ---------------------------------------------------------------------------
  // Guard update
  // ---------------------------------------------------------------------------

  private updateGuard(view: GuardView, isFirst: boolean, dt: number): void {
    if (isFirst) {
      if (view.turn === 1) {
        this.initGuardTurn1(view.chests);
      } else {
        this.initUniformWalkable();
      }
    } else if (dt > 0) {
      for (let s = 0; s < dt; s++) {
        this.diffuse(DEFAULT_CONFIG.thiefSpeed);
      }
    }

    const guardPos = view.self.pos;
    if (view.guard.earlyPing !== null) {
      this._lastEarlyPing = view.guard.earlyPing;
    }

    // Save unpruned transition distribution for non-NaN / non-empty recovery.
    this.saveBackup();
    let recoveredFromEmpty = false;

    if (view.opponent !== null) {
      const opp = view.opponent.pos;
      this._lastOpp = { pos: { x: opp.x, y: opp.y }, turn: view.turn };
      if (this.inBounds(opp.x, opp.y)) {
        this.setPointMass(opp);
      }
    } else {
      // Active round: Thief cannot be inside catchRadius.
      if (view.phase === 'active') {
        for (let i = 0; i < this.cellCount; i++) {
          if (this.possible[i] === 0) continue;
          if (manhattan(guardPos, this.coordOf(i)) <= DEFAULT_CONFIG.catchRadius) {
            this.possible[i] = 0;
            this.belief[i] = 0;
          }
        }
      }

      // Not seen: zero every tile currently in view.
      for (const tile of view.visibleTiles) {
        if (!this.inBounds(tile.pos.x, tile.pos.y)) continue;
        const i = this.idx(tile.pos.x, tile.pos.y);
        this.possible[i] = 0;
        this.belief[i] = 0;
      }

      // Early sector ping (S8): on the ping turn, restrict to reported sector.
      if (view.guard.earlyPing !== null) {
        const pingSector = view.guard.earlyPing;
        for (let i = 0; i < this.cellCount; i++) {
          if (this.possible[i] === 0) continue;
          if (sectorOf(this.coordOf(i), this.gridSize) !== pingSector) {
            this.possible[i] = 0;
            this.belief[i] = 0;
          }
        }
      }

      // Visible footprints (S6): within BFS distance age * thiefSpeed of each footprint.
      for (const fp of view.guard.footprints) {
        const maxDist = Math.max(0, fp.age * DEFAULT_CONFIG.thiefSpeed);
        this.computeBfsFrom(fp.pos, maxDist);
        for (let i = 0; i < this.cellCount; i++) {
          if (this.possible[i] === 0) continue;
          const d = this.distBuf[i]!;
          if (d < 0 || d > maxDist) {
            this.possible[i] = 0;
            this.belief[i] = 0;
          }
        }
      }

      // AL6: ringing alarm while Guard is within emptyRadius proves the Thief is
      // actively picking that chest on a valid pick square outside catchRadius.
      for (const alarm of view.alarms) {
        if (alarm.status !== 'ringing') continue;
        const chest = view.chests.find((c) => c.id === alarm.chest);
        if (!chest) continue;
        if (manhattan(guardPos, chest.pos) > DEFAULT_CONFIG.emptyRadius) continue;

        this.provenFake.delete(chest.id);
        for (let i = 0; i < this.cellCount; i++) {
          if (this.possible[i] === 0) continue;
          const u = this.coordOf(i);
          const isPickSquare = manhattan(u, chest.pos) === 1 && this.walkableSnap[i] === 1;
          const outsideCatch =
            view.phase !== 'active' || manhattan(guardPos, u) > DEFAULT_CONFIG.catchRadius;
          if (!isPickSquare || !outsideCatch) {
            this.possible[i] = 0;
            this.belief[i] = 0;
          }
        }
      }
    }

    let support = this.normalize();
    if (support === 0) {
      this.restoreBackup();
      support = this.normalize();
      recoveredFromEmpty = true;
      if (support === 0) {
        this.initUniformWalkable();
      }
    }

    // Deduce provably fake alarms only from a consistent, non-empty support.
    if (!recoveredFromEmpty && support > 0) {
      for (const event of view.events) {
        if (event.kind !== 'alarm_trigger') continue;
        const chest = view.chests.find((c) => c.id === event.chest);
        if (!chest) continue;
        let anyAdjacent = false;
        for (let i = 0; i < this.cellCount; i++) {
          if (this.possible[i] === 1 && manhattan(this.coordOf(i), chest.pos) === 1) {
            anyAdjacent = true;
            break;
          }
        }
        if (anyAdjacent) {
          this.provenFake.delete(event.chest);
        } else {
          this.provenFake.add(event.chest);
        }
      }
    }
  }

  private initGuardTurn1(chests: readonly ChestPin[]): void {
    this.possible.fill(0);
    this.belief.fill(0);

    // Precompute multi-source BFS distance to each chest's remembered pick squares.
    const chestDists: Int16Array[] = chests.map((chest) => {
      const d = new Int16Array(this.cellCount);
      d.fill(-1);
      const q = this.queueBuf;
      let head = 0;
      let tail = 0;
      for (let k = 0; k < 4; k++) {
        const nx = chest.pos.x + STEPS_X[k]!;
        const ny = chest.pos.y + STEPS_Y[k]!;
        if (!this.inBounds(nx, ny)) continue;
        const ni = this.idx(nx, ny);
        if (this.walkableSnap[ni] === 0 || d[ni] !== -1) continue;
        d[ni] = 0;
        q[tail++] = ni;
      }
      while (head < tail) {
        const cur = q[head++]!;
        const cd = d[cur]!;
        const cx = cur % this.gridSize;
        const cy = (cur - cx) / this.gridSize;
        for (let k = 0; k < 4; k++) {
          const nx = cx + STEPS_X[k]!;
          const ny = cy + STEPS_Y[k]!;
          if (!this.inBounds(nx, ny)) continue;
          const ni = this.idx(nx, ny);
          if (d[ni] !== -1 || this.walkableSnap[ni] === 0) continue;
          d[ni] = cd + 1;
          q[tail++] = ni;
        }
      }
      return d;
    });

    const minDist = DEFAULT_CONFIG.thiefStartMin;
    const size = this.gridSize;
    let count = 0;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (x !== 0 && y !== 0 && x !== size - 1 && y !== size - 1) continue;
        const i = this.idx(x, y);
        if (this.walkableSnap[i] === 0) continue;
        let ok = true;
        for (const dists of chestDists) {
          const d = dists[i]!;
          if (d < minDist) {
            ok = false;
            break;
          }
        }
        if (ok) {
          this.possible[i] = 1;
          this.belief[i] = 1;
          count++;
        }
      }
    }

    // Fallback for tiny/synthetic maps where no edge tile meets thiefStartMin.
    if (count === 0) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (x !== 0 && y !== 0 && x !== size - 1 && y !== size - 1) continue;
          const i = this.idx(x, y);
          if (this.walkableSnap[i] === 0) continue;
          this.possible[i] = 1;
          this.belief[i] = 1;
          count++;
        }
      }
    }

    if (count === 0) {
      this.initUniformWalkable();
      return;
    }

    this.normalize();
  }

  // ---------------------------------------------------------------------------
  // Thief update
  // ---------------------------------------------------------------------------

  private updateThief(view: ThiefView, isFirst: boolean, dt: number): void {
    if (isFirst) {
      if (view.turn === 1) {
        this.setPointMass({ x: DEFAULT_CONFIG.centre, y: DEFAULT_CONFIG.centre });
      } else {
        this.initUniformWalkable();
      }
    } else if (dt > 0) {
      for (let s = 0; s < dt; s++) {
        // When the Guard is visible its Leap readiness is known exactly; a
        // recovering Guard is certainly ready again next turn. Otherwise keep
        // the alternating neutral model.
        const known = s === 0 ? view.opponent?.leapReady : undefined;
        const armed = known ?? this.guardLeapArmed;
        this.diffuseGuard(armed);
        this.guardLeapArmed = known === false ? true : !armed;
      }
    }

    if (view.thief.heard) {
      this._heardTurn = view.turn;
    }

    const selfPos = view.self.pos;
    const visionRadius = selfVisionRadius(view);

    // Save unpruned transition distribution for non-NaN / non-empty recovery.
    this.saveBackup();

    if (view.opponent !== null) {
      const opp = view.opponent.pos;
      this._lastOpp = { pos: { x: opp.x, y: opp.y }, turn: view.turn };
      if (this.inBounds(opp.x, opp.y)) {
        this.setPointMass(opp);
      }
    } else {
      // Not seen: zero every tile currently in view.
      for (const tile of view.visibleTiles) {
        if (!this.inBounds(tile.pos.x, tile.pos.y)) continue;
        const i = this.idx(tile.pos.x, tile.pos.y);
        this.possible[i] = 0;
        this.belief[i] = 0;
      }

      const footstep = view.thief.footstep;
      const footstepRadius = DEFAULT_CONFIG.footstepRadius;

      if (footstep === null && footstepRadius > 0) {
        // Silence means the Guard is strictly outside footstepRadius.
        for (let i = 0; i < this.cellCount; i++) {
          if (this.possible[i] === 0) continue;
          if (manhattan(selfPos, this.coordOf(i)) <= footstepRadius) {
            this.possible[i] = 0;
            this.belief[i] = 0;
          }
        }
      } else if (footstep !== null) {
        // Footstep heard: keep only tiles in (visionRadius, footstepRadius] matching exact direction.
        for (let i = 0; i < this.cellCount; i++) {
          if (this.possible[i] === 0) continue;
          const dir = footstepDirection(selfPos, this.coordOf(i), visionRadius, footstepRadius);
          if (dir !== footstep) {
            this.possible[i] = 0;
            this.belief[i] = 0;
          }
        }
      }
    }

    // AL6: alarm_empty proves the Guard ended the turn within emptyRadius of that chest.
    for (const event of view.events) {
      if (event.kind !== 'alarm_empty') continue;
      const chest = view.chests.find((c) => c.id === event.chest);
      if (!chest) continue;
      for (let i = 0; i < this.cellCount; i++) {
        if (this.possible[i] === 0) continue;
        if (manhattan(this.coordOf(i), chest.pos) > DEFAULT_CONFIG.emptyRadius) {
          this.possible[i] = 0;
          this.belief[i] = 0;
        }
      }
    }

    let support = this.normalize();
    if (support === 0) {
      this.restoreBackup();
      support = this.normalize();
      if (support === 0) {
        this.initUniformWalkable();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Transition & array helpers
  // ---------------------------------------------------------------------------

  /**
   * One Guard turn of diffusion: the Guard may wait, walk one orthogonal step,
   * or — when `armed` — Leap guardLeapDistance tiles in a straight line.
   * Leap landings are only included on armed turns, matching the cooldown.
   */
  private diffuseGuard(armed: boolean): void {
    this.nextPossible.fill(0);
    this.nextBelief.fill(0);
    const g = this.gridSize;

    for (let u = 0; u < this.cellCount; u++) {
      if (this.possible[u] === 0) continue;
      const mass = this.belief[u]!;
      const ux = u % g;
      const uy = (u - ux) / g;
      const here = { x: ux, y: uy };
      const walkable = (c: Coord): boolean =>
        this.inBounds(c.x, c.y) && this.walkableSnap[this.idx(c.x, c.y)] === 1;

      const dests: number[] = [];
      if (walkable(here)) dests.push(u);
      for (let k = 0; k < 4; k++) {
        const nx = ux + STEPS_X[k]!;
        const ny = uy + STEPS_Y[k]!;
        if (!this.inBounds(nx, ny)) continue;
        const ni = this.idx(nx, ny);
        if (this.walkableSnap[ni] === 1) dests.push(ni);
      }
      if (armed) {
        for (const d of leapDestinations(here, DEFAULT_CONFIG.guardLeapDistance, walkable)) {
          dests.push(this.idx(d.x, d.y));
        }
      }

      const count = dests.length;
      if (count === 0) continue;
      const share = mass / count;
      for (let j = 0; j < count; j++) {
        const v = dests[j]!;
        this.nextPossible[v] = 1;
        this.nextBelief[v] = this.nextBelief[v]! + share;
      }
    }

    this.possible.set(this.nextPossible);
    this.belief.set(this.nextBelief);
    this.normalize();
  }

  private diffuse(maxSteps: number): void {
    this.nextPossible.fill(0);
    this.nextBelief.fill(0);

    for (let u = 0; u < this.cellCount; u++) {
      if (this.possible[u] === 0) continue;
      const mass = this.belief[u]!;
      const ux = u % this.gridSize;
      const uy = (u - ux) / this.gridSize;

      const dests = this.collectReachable(ux, uy, maxSteps);
      const count = dests.length;
      if (count === 0) continue;
      const share = mass / count;
      for (let j = 0; j < count; j++) {
        const v = dests[j]!;
        this.nextPossible[v] = 1;
        this.nextBelief[v] = this.nextBelief[v]! + share;
      }
    }

    this.possible.set(this.nextPossible);
    this.belief.set(this.nextBelief);
    this.normalize();
  }

  private collectReachable(sx: number, sy: number, maxSteps: number): number[] {
    const out = this.reachableList;
    out.length = 0;
    const dist = this.distBuf;
    const queue = this.queueBuf;
    dist.fill(-1);

    const start = this.idx(sx, sy);
    dist[start] = 0;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;

    if (this.walkableSnap[start] === 1) {
      out.push(start);
    }

    while (head < tail) {
      const cur = queue[head++]!;
      const d = dist[cur]!;
      if (d >= maxSteps) continue;
      const cx = cur % this.gridSize;
      const cy = (cur - cx) / this.gridSize;
      for (let k = 0; k < 4; k++) {
        const nx = cx + STEPS_X[k]!;
        const ny = cy + STEPS_Y[k]!;
        if (!this.inBounds(nx, ny)) continue;
        const ni = this.idx(nx, ny);
        if (dist[ni] !== -1 || this.walkableSnap[ni] === 0) continue;
        dist[ni] = d + 1;
        queue[tail++] = ni;
        out.push(ni);
      }
    }

    return out;
  }

  private computeBfsFrom(start: Coord, maxSteps: number): void {
    const dist = this.distBuf;
    const queue = this.queueBuf;
    dist.fill(-1);
    if (!this.inBounds(start.x, start.y)) return;

    const si = this.idx(start.x, start.y);
    dist[si] = 0;
    let head = 0;
    let tail = 0;
    queue[tail++] = si;

    while (head < tail) {
      const cur = queue[head++]!;
      const d = dist[cur]!;
      if (d >= maxSteps) continue;
      const cx = cur % this.gridSize;
      const cy = (cur - cx) / this.gridSize;
      for (let k = 0; k < 4; k++) {
        const nx = cx + STEPS_X[k]!;
        const ny = cy + STEPS_Y[k]!;
        if (!this.inBounds(nx, ny)) continue;
        const ni = this.idx(nx, ny);
        if (dist[ni] !== -1 || this.walkableSnap[ni] === 0) continue;
        dist[ni] = d + 1;
        queue[tail++] = ni;
      }
    }
  }

  private snapshotWalkable(memory: FogMemory): void {
    const size = this.gridSize;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        this.walkableSnap[this.idx(x, y)] = memory.walkable({ x, y }) ? 1 : 0;
      }
    }
  }

  private initUniformWalkable(): void {
    let count = 0;
    for (let i = 0; i < this.cellCount; i++) {
      if (this.walkableSnap[i] === 1) {
        this.possible[i] = 1;
        this.belief[i] = 1;
        count++;
      } else {
        this.possible[i] = 0;
        this.belief[i] = 0;
      }
    }
    if (count > 0) {
      this.normalize();
    }
  }

  private setPointMass(pos: Coord): void {
    this.possible.fill(0);
    this.belief.fill(0);
    if (!this.inBounds(pos.x, pos.y)) return;
    const i = this.idx(pos.x, pos.y);
    this.possible[i] = 1;
    this.belief[i] = 1;
  }

  private saveBackup(): void {
    this.backupPossible.set(this.possible);
    this.backupBelief.set(this.belief);
  }

  private restoreBackup(): void {
    this.possible.set(this.backupPossible);
    this.belief.set(this.backupBelief);
  }

  private normalize(): number {
    let support = 0;
    let sum = 0;
    for (let i = 0; i < this.cellCount; i++) {
      if (this.possible[i] === 0) {
        this.belief[i] = 0;
        continue;
      }
      const b = this.belief[i]!;
      if (!Number.isFinite(b) || b < 0) {
        this.belief[i] = 0;
      } else {
        sum += b;
      }
      support++;
    }

    if (support === 0) return 0;

    if (sum > 0) {
      const inv = 1 / sum;
      for (let i = 0; i < this.cellCount; i++) {
        if (this.possible[i] === 1) {
          this.belief[i] = this.belief[i]! * inv;
        }
      }
    } else {
      const uniform = 1 / support;
      for (let i = 0; i < this.cellCount; i++) {
        this.belief[i] = this.possible[i] === 1 ? uniform : 0;
      }
    }

    return support;
  }

  private inBounds(x: number, y: number): boolean {
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < this.gridSize && y < this.gridSize;
  }

  private idx(x: number, y: number): number {
    return y * this.gridSize + x;
  }

  private coordOf(i: number): Coord {
    const x = i % this.gridSize;
    return { x, y: (i - x) / this.gridSize };
  }
}
