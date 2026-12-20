import {
  DEFAULT_CONFIG,
  coordEquals,
  guardDistanceInTurns,
  guardTurnDistances,
  leapPath,
  manhattan,
  type Action,
  type Coord,
  type GuardView,
  type Rng,
  type Sector,
  type View,
} from '@lantern-heist/engine';
import { BeliefState } from './belief.js';
import type { FogMemory } from './memory.js';
import { nearestPath, pathTo, prefixAction, randomAction, tilesNextTo } from './nav.js';

export type GuardBrain = (view: View, memory: FogMemory, belief?: BeliefState) => Action | null;

export interface GuardBrainOptions {
  readonly blunderRate?: number;
  /** Enable full BeliefState tracking (Hunter tier). */
  readonly useBelief?: boolean;
}

interface Planned {
  readonly action: Action;
  /** True when every thief square this plan cares about is already inside catchRadius. */
  readonly guaranteed: boolean;
}

/**
 * Catch candidates for `chestPos`: every walkable tile within catchRadius
 * (grid distance) of one of the chest's pick squares, scored by how many pick
 * squares it covers. Two pick squares of the same chest are always 2 apart, so
 * "next to the chest" alone is never close enough — and a corner tile covers
 * two pick squares at once, which matters because the Thief's exact square is
 * hidden.
 */
function catchCandidates(chestPos: Coord, memory: FogMemory): { tile: Coord; cover: number }[] {
  const size = DEFAULT_CONFIG.gridSize;
  const radius = DEFAULT_CONFIG.catchRadius;
  const pickSquares = tilesNextTo(chestPos, memory);
  const out: { tile: Coord; cover: number }[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = { x, y };
      if (!memory.walkable(c)) continue;
      const cover = pickSquares.reduce(
        (n, p) => n + (manhattan(c, p) <= radius ? 1 : 0),
        0,
      );
      if (cover > 0) out.push({ tile: c, cover });
    }
  }
  return out;
}

function coversAll(tile: Coord, squares: readonly Coord[]): boolean {
  const radius = DEFAULT_CONFIG.catchRadius;
  return squares.length > 0 && squares.every((square) => manhattan(tile, square) <= radius);
}

interface Spot {
  readonly tile: Coord;
  /** This turn's move path: [step] for a walk, [mid, dest] for a Leap. */
  readonly path: Coord[];
  readonly cover: number;
  readonly dist: number;
}

/** Legal end tiles this turn: walking destinations plus Leap landings when ready. */
function endTiles(view: GuardView, memory: FogMemory, self: Coord, speed: number, leapReady: boolean): Spot[] {
  const spots: Spot[] = [];
  for (const tile of [self, ...view.reachable]) {
    const path = coordEquals(tile, self) ? [] : pathTo(memory, self, tile);
    if (path === null || path.length > speed) continue;
    if (path.length === 0 && !coordEquals(tile, self)) continue;
    spots.push({ tile, path, cover: 0, dist: 0 });
  }
  if (leapReady) {
    for (const tile of view.guard.leapReachable) {
      const path = leapPath(self, tile, DEFAULT_CONFIG.guardLeapDistance, (c) => memory.walkable(c));
      if (path !== null) spots.push({ tile, path, cover: 0, dist: 0 });
    }
  }
  return spots;
}

function actionFor(path: readonly Coord[]): Action {
  return path.length > 0 ? { type: 'move', path: [...path] } : { type: 'wait' };
}

/**
 * Visible Thief: if any legal end tile catches at least one of the Thief's
 * next-turn squares, take a best one (most squares inside catchRadius, then
 * closest to the Thief, ties uniform). Otherwise walk toward them anyway —
 * a Thief three or more tiles away is still chased, not ignored.
 */
function pursueOpponent(view: GuardView, memory: FogMemory, rng: Rng, self: Coord, speed: number, leapReady: boolean): Planned | null {
  if (view.opponent === null) return null;
  const opp = view.opponent.pos;
  const thiefNext = [opp, ...tilesNextTo(opp, memory)];

  let bestCover = -1;
  let bestDist = Number.POSITIVE_INFINITY;
  const tied: Spot[] = [];
  for (const spot of endTiles(view, memory, self, speed, leapReady)) {
    const cover = thiefNext.reduce(
      (n, tile) => n + (manhattan(spot.tile, tile) <= DEFAULT_CONFIG.catchRadius ? 1 : 0),
      0,
    );
    const dist = manhattan(spot.tile, opp);
    if (cover > bestCover || (cover === bestCover && dist < bestDist)) {
      bestCover = cover;
      bestDist = dist;
      tied.length = 0;
      tied.push({ ...spot, cover, dist });
    } else if (cover === bestCover && dist === bestDist) {
      tied.push({ ...spot, cover, dist });
    }
  }

  if (bestCover > 0 && tied.length > 0) {
    const choice = rng.pick(tied);
    return {
      action: actionFor(choice.path),
      guaranteed: bestCover === thiefNext.length,
    };
  }

  const route = nearestPath(memory, self, thiefNext);
  if (route !== null && route.path.length > 0) {
    return { action: prefixAction(self, route.path, leapReady), guaranteed: false };
  }
  return null;
}

/**
 * Exact catch-probability maximization over `belief`'s hard support when
 * `opponent !== null` or `supportSize <= 6`.
 *
 * For each current hypothesis `u` in support with probability `b(u)`, the Thief
 * transitions uniformly over `{u} ∪ walkableNeighbours(u)`. Choosing the end
 * tile maximizing expected capture probability guarantees optimal intercepts
 * and mixes uniformly across tied optimal tiles (including far pick squares).
 */
function exactBeliefCatch(
  view: GuardView,
  memory: FogMemory,
  belief: BeliefState,
  rng: Rng,
  self: Coord,
  speed: number,
  leapReady: boolean,
): Planned | null {
  const support = belief.supportCoords();
  if (view.opponent === null && (support.length === 0 || support.length > 6)) return null;

  const hypotheses: { readonly pos: Coord; readonly prob: number; readonly nexts: Coord[] }[] = [];
  if (view.opponent !== null) {
    const opp = view.opponent.pos;
    hypotheses.push({ pos: opp, prob: 1, nexts: [opp, ...tilesNextTo(opp, memory)] });
  } else {
    for (const u of support) {
      const prob = belief.probAt(u);
      if (prob <= 0) continue;
      hypotheses.push({ pos: u, prob, nexts: [u, ...tilesNextTo(u, memory)] });
    }
  }
  if (hypotheses.length === 0) return null;

  const radius = DEFAULT_CONFIG.catchRadius;
  let bestProb = -1;
  let bestExpDist = Number.POSITIVE_INFINITY;
  const tied: Spot[] = [];
  const eps = 1e-9;

  for (const spot of endTiles(view, memory, self, speed, leapReady)) {
    let catchProb = 0;
    for (const h of hypotheses) {
      if (h.nexts.length === 0) continue;
      let hits = 0;
      for (const v of h.nexts) {
        if (manhattan(spot.tile, v) <= radius) hits++;
      }
      catchProb += h.prob * (hits / h.nexts.length);
    }

    const expDist =
      view.opponent !== null
        ? manhattan(spot.tile, view.opponent.pos)
        : belief.expectedDistTo(spot.tile);

    if (
      catchProb > bestProb + eps ||
      (Math.abs(catchProb - bestProb) <= eps && expDist < bestExpDist - eps)
    ) {
      bestProb = catchProb;
      bestExpDist = expDist;
      tied.length = 0;
      tied.push(spot);
    } else if (Math.abs(catchProb - bestProb) <= eps && Math.abs(expDist - bestExpDist) <= eps) {
      tied.push(spot);
    }
  }

  if (bestProb > eps && tied.length > 0) {
    const choice = rng.pick(tied);
    return {
      action: actionFor(choice.path),
      guaranteed: bestProb >= 1 - eps,
    };
  }

  // Visible opponent too far for immediate catch: always chase.
  if (view.opponent !== null) {
    const route = nearestPath(memory, self, [view.opponent.pos, ...tilesNextTo(view.opponent.pos, memory)]);
    if (route !== null && route.path.length > 0) {
      return { action: prefixAction(self, route.path, leapReady), guaranteed: false };
    }
  }

  return null;
}

/**
 * Close to a ringing chest the Thief's square is hidden, so uncovered pick
 * squares are suspects. Moves that cover the same number of them (and take
 * the same number of steps) are tied and chosen uniformly — path search's
 * north-first step order must not decide.
 */
function closeCatch(
  view: GuardView,
  memory: FogMemory,
  rng: Rng,
  self: Coord,
  speed: number,
  chestPos: Coord,
  turnsLeft: number,
  leapReady: boolean,
  belief?: BeliefState,
): Planned | null {
  const picks = tilesNextTo(chestPos, memory);
  let suspects = picks.filter((square) => manhattan(self, square) > DEFAULT_CONFIG.catchRadius);

  // When BeliefState is active (AL6), restrict suspects to pick squares still in support.
  if (belief !== undefined) {
    const filtered = suspects.filter((square) => belief.probAt(square) > 0);
    if (filtered.length > 0) suspects = filtered;
  }

  if (picks.length > 0 && suspects.length === 0) {
    return { action: { type: 'wait' }, guaranteed: true };
  }

  // Every spot from endTiles is reachable this turn, so the alarm window only
  // matters when it is already closing (turnsLeft >= 1 for a ringing alarm).
  if (turnsLeft < 1) return null;
  let bestCover = -1;
  let bestLen = Number.POSITIVE_INFINITY;
  const tied: Spot[] = [];
  for (const spot of endTiles(view, memory, self, speed, leapReady)) {
    const cover = suspects.reduce(
      (n, square) => n + (manhattan(spot.tile, square) <= DEFAULT_CONFIG.catchRadius ? 1 : 0),
      0,
    );
    if (cover > bestCover || (cover === bestCover && spot.path.length < bestLen)) {
      bestCover = cover;
      bestLen = spot.path.length;
      tied.length = 0;
      tied.push({ ...spot, cover });
    } else if (cover === bestCover && spot.path.length === bestLen) {
      tied.push({ ...spot, cover });
    }
  }
  if (bestCover <= 0 || tied.length === 0) return null;

  const choice = rng.pick(tied);
  return {
    action: actionFor(choice.path),
    guaranteed: coversAll(choice.tile, suspects),
  };
}

interface TimedCatch {
  readonly action: Action;
  /** Where this turn's action leaves the Guard. */
  readonly end: Coord;
  /** Turns the full route needs (Leap-aware). */
  readonly turns: number;
}

/** Best catch tile reachable before the alarm expires, measured in Leap-aware turns. */
function timedCatch(
  memory: FogMemory,
  self: Coord,
  chestPos: Coord,
  turnsLeft: number,
  leapReady: boolean,
  startCooldown: number,
): TimedCatch | null {
  const turnMap = guardTurnDistances(
    (c) => memory.walkable(c),
    self,
    DEFAULT_CONFIG.guardLeapDistance,
    DEFAULT_CONFIG.guardLeapCooldownTurns,
    startCooldown,
  );

  let best: { tile: Coord; path: Coord[]; turns: number; cover: number } | null = null;
  for (const candidate of catchCandidates(chestPos, memory)) {
    const path = pathTo(memory, self, candidate.tile);
    if (path === null || path.length === 0) continue;
    const turns = turnMap.at(candidate.tile);
    if (turns < 0 || turns > turnsLeft) continue;
    if (
      best === null ||
      candidate.cover > best.cover ||
      (candidate.cover === best.cover && turns < best.turns)
    ) {
      best = { tile: candidate.tile, path, turns, cover: candidate.cover };
    }
  }
  if (best === null) return null;

  const action = prefixAction(self, best.path, leapReady);
  const end =
    action.type === 'move' ? action.path[action.path.length - 1]! : self;
  return { action, end, turns: best.turns };
}

function respondToAlarms(
  view: GuardView,
  memory: FogMemory,
  rng: Rng,
  self: Coord,
  speed: number,
  leapReady: boolean,
  startCooldown: number,
  belief?: BeliefState,
): Planned | null {
  const ringing = view.alarms.filter(
    (alarm) => alarm.status === 'ringing' && !(belief !== undefined && belief.isProvenFake(alarm.chest)),
  );
  if (ringing.length === 0) return null;

  let best: { planned: Planned; len: number } | null = null;
  for (const alarm of ringing) {
    const chest = view.chests.find((pin) => pin.id === alarm.chest);
    if (!chest) continue;

    let planned: Planned | null = null;
    let len = Number.POSITIVE_INFINITY;
    if (manhattan(self, chest.pos) <= DEFAULT_CONFIG.emptyRadius) {
      planned = closeCatch(view, memory, rng, self, speed, chest.pos, alarm.turnsLeft, leapReady, belief);
      if (planned !== null) {
        len =
          planned.action.type === 'move'
            ? planned.action.path.length
            : 0;
      }
    }
    if (planned === null) {
      const route = timedCatch(memory, self, chest.pos, alarm.turnsLeft, leapReady, startCooldown);
      if (route === null) continue;
      const picks = tilesNextTo(chest.pos, memory);
      planned = {
        action: route.action,
        guaranteed: route.turns <= 1 && coversAll(route.end, picks),
      };
      len = route.turns;
    }
    if (best === null || len < best.len) best = { planned, len };
  }
  return best?.planned ?? null;
}

function sectorCentre(sector: Sector, gridSize: number): Coord {
  const sx = sector % 3;
  const sy = Math.floor(sector / 3);
  return {
    x: Math.floor(((sx + 0.5) * gridSize) / 3),
    y: Math.floor(((sy + 0.5) * gridSize) / 3),
  };
}

/**
 * Post-ping patrol when BeliefState is disabled (used by `probe` Guard):
 * move toward a weighted hub favoring the chest closest to `sector` while
 * staying central enough to cover the other chests.
 */
function pingSectorPatrolStep(
  view: GuardView,
  memory: FogMemory,
  sector: Sector,
  self: Coord,
  leapReady: boolean,
): Action | null {
  if (view.chests.length === 0) return null;
  const target = sectorCentre(sector, DEFAULT_CONFIG.gridSize);

  let pingedChest = view.chests[0]!;
  let bestDist = manhattan(pingedChest.pos, target);
  for (const chest of view.chests) {
    const d = manhattan(chest.pos, target);
    if (d < bestDist) {
      bestDist = d;
      pingedChest = chest;
    }
  }

  return hubStep(view, memory, pingedChest, self, leapReady);
}

/**
 * Weighted patrol hub favoring `pingedChest` while strongly penalizing any
 * tile that abandons another chest beyond catch reach.
 */
function hubStep(
  view: GuardView,
  memory: FogMemory,
  pingedChest: { readonly id: string; readonly pos: Coord },
  self: Coord,
  leapReady: boolean,
): Action | null {
  const maxReach = guardDistanceInTurns(DEFAULT_CONFIG, DEFAULT_CONFIG.pickTurns - 1);
  const size = DEFAULT_CONFIG.gridSize;
  let bestHub: Coord | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = { x, y };
      if (!memory.walkable(c)) continue;

      const dPing = manhattan(c, pingedChest.pos);
      let otherSum = 0;
      let worstOther = 0;
      for (const chest of view.chests) {
        if (chest.id === pingedChest.id) continue;
        const d = manhattan(c, chest.pos);
        otherSum += d;
        if (d > worstOther) worstOther = d;
      }

      // Strongly penalize hubs that abandon any other chest beyond catch reach.
      const abandonPenalty = worstOther > maxReach + 1 ? (worstOther - maxReach) * 10 : 0;
      const score = 1.6 * dPing + otherSum + abandonPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestHub = c;
      }
    }
  }

  if (bestHub === null || coordEquals(self, bestHub)) return null;
  const path = pathTo(memory, self, bestHub);
  if (path === null || path.length === 0) return null;
  return prefixAction(self, path, leapReady);
}

/**
 * Post-ping patrol: lean toward the chest most likely to be targeted by the
 * pinged Thief (minimum expected distance from `belief`), while staying within
 * catch reach of the other chests so none are abandoned.
 */
function pingPatrolStep(
  view: GuardView,
  memory: FogMemory,
  belief: BeliefState,
  self: Coord,
  leapReady: boolean,
): Action | null {
  if (view.chests.length === 0 || belief.lastEarlyPing === null) return null;

  let pingedChest = view.chests[0]!;
  let bestExp = belief.expectedDistTo(pingedChest.pos);
  for (const chest of view.chests) {
    const d = belief.expectedDistTo(chest.pos);
    if (d < bestExp) {
      bestExp = d;
      pingedChest = chest;
    }
  }

  return hubStep(view, memory, pingedChest, self, leapReady);
}

/**
 * Stay within Manhattan distance 1 of `(centre, centre)` before `earlyPing`
 * or an alarm rings, leaning one tile toward the nearest chest when at centre.
 * If pushed outside radius 1, step back toward centre.
 */
function centreProbeStep(
  view: GuardView,
  memory: FogMemory,
  self: Coord,
  speed: number,
  leapReady: boolean,
): Action | null {
  const centre: Coord = { x: DEFAULT_CONFIG.centre, y: DEFAULT_CONFIG.centre };

  if (manhattan(self, centre) > 1) {
    const back = pathTo(memory, self, centre);
    if (back !== null && back.length > 0) return prefixAction(self, back, leapReady);
    return null;
  }

  // Pick nearest chest pick-square path to choose which side of centre to lean toward.
  let bestChestPos: Coord | null = null;
  let bestChestLen = Number.POSITIVE_INFINITY;
  for (const chest of view.chests) {
    const route = nearestPath(memory, centre, tilesNextTo(chest.pos, memory));
    if (route !== null && route.path.length < bestChestLen) {
      bestChestLen = route.path.length;
      bestChestPos = chest.pos;
    }
  }
  if (bestChestPos === null) return null;

  if (coordEquals(self, centre)) {
    const route = nearestPath(memory, self, tilesNextTo(bestChestPos, memory));
    if (route === null || route.path.length === 0) return null;
    const step = route.path[0]!;
    if (manhattan(step, centre) <= 1) return prefixAction(self, [step], leapReady);
    return null;
  }

  // Already on a radius-1 tile: hold unless another radius-1 tile is strictly closer to the chest.
  let bestTile: Coord = self;
  let bestDist = manhattan(self, bestChestPos);
  for (const spot of endTiles(view, memory, self, speed, leapReady)) {
    if (manhattan(spot.tile, centre) > 1) continue;
    const d = manhattan(spot.tile, bestChestPos);
    if (d < bestDist) {
      bestDist = d;
      bestTile = spot.tile;
    }
  }
  if (coordEquals(bestTile, self)) return null;
  const path = pathTo(memory, self, bestTile);
  if (path === null || path.length === 0) return null;
  return prefixAction(self, path, leapReady);
}

/**
 * Camper Guard: wait at the centre until an alarm rings, then walk the
 * shortest remembered path toward a catch tile next to that chest
 * (guardSpeed steps per turn). With two alarms up it goes for the nearer
 * one; a visible Thief is intercepted or chased first.
 *
 * `idle: 'probe'` drifts toward the nearest chest when no alarm is ringing.
 * `idle: 'scan'` does the same but raises its lantern once the Thief could
 * plausibly be in range (not on turns 1–4, while the Guard is still at centre
 * and the Thief has not had time to arrive).
 *
 * `useBelief: true` (Hunter tier / `responder`) tracks an exact `BeliefState`
 * to reject provably-fake alarms, patrol toward the early-pinged chest without
 * abandoning the others, time lanterns strategically, and maximize exact catch
 * probability when support is small or the Thief is visible.
 *
 * `blunderRate` (default 0) occasionally replaces the chosen action. A move
 * that already covers every square the Thief can reach is never replaced.
 */
export function createGuardBrain(
  rng: Rng,
  idle: 'wait' | 'probe' | 'scan' = 'wait',
  opts: GuardBrainOptions = {},
): GuardBrain {
  const blunderRate = opts.blunderRate ?? 0;
  const useBelief = opts.useBelief === true;
  const ownBelief = new BeliefState();
  let lastRound = -1;
  let lastTurn = 0;
  let lastLanternTurn = -10;
  let lastEarlyPing: Sector | null = null;

  return (view, memory, sharedBelief) => {
    memory.observe(view);
    if (view.roundNumber !== lastRound || view.turn < lastTurn) {
      lastLanternTurn = -10;
      lastEarlyPing = null;
    }
    lastRound = view.roundNumber;
    lastTurn = view.turn;

    if (view.role !== 'guard') return null;
    const guardView = view;
    const self = view.self.pos;
    const speed = DEFAULT_CONFIG.guardSpeed;
    const leapReady = guardView.guard.leapReady;
    const startCooldown = leapReady ? 0 : DEFAULT_CONFIG.guardLeapCooldownTurns;
    if (guardView.guard.earlyPing !== null) {
      lastEarlyPing = guardView.guard.earlyPing;
    }

    let belief: BeliefState | undefined;
    if (useBelief) {
      belief = sharedBelief ?? ownBelief;
      belief.update(guardView, memory);
    }

    const chase =
      belief !== undefined
        ? exactBeliefCatch(guardView, memory, belief, rng, self, speed, leapReady)
        : pursueOpponent(guardView, memory, rng, self, speed, leapReady);

    const alarm =
      chase === null
        ? respondToAlarms(guardView, memory, rng, self, speed, leapReady, startCooldown, belief)
        : null;

    const validRingingClose =
      belief !== undefined &&
      guardView.alarms.some((a) => {
        if (a.status !== 'ringing' || belief.isProvenFake(a.chest)) return false;
        const chest = guardView.chests.find((c) => c.id === a.chest);
        return chest !== undefined && manhattan(self, chest.pos) <= DEFAULT_CONFIG.emptyRadius;
      });

    let planned: Planned;
    if (chase !== null) {
      planned = chase;
    } else if (
      belief !== undefined &&
      idle === 'scan' &&
      alarm === null &&
      guardView.opponent === null &&
      guardView.self.lanternsLeft > 0 &&
      !validRingingClose &&
      (guardView.turn >= 5 || belief.lastEarlyPing !== null) &&
      (guardView.guard.earlyPing !== null || guardView.turn - lastLanternTurn >= 3) &&
      belief.canReachWithin(self, DEFAULT_CONFIG.lanternGuard, 0)
    ) {
      lastLanternTurn = guardView.turn;
      planned = { action: { type: 'lantern' }, guaranteed: false };
    } else if (alarm !== null) {
      planned = alarm;
    } else if (idle === 'scan' && belief === undefined && view.turn >= 5 && view.self.lanternsLeft > 0 && rng.chance(0.35)) {
      lastLanternTurn = view.turn;
      planned = { action: { type: 'lantern' }, guaranteed: false };
    } else if (belief !== undefined && belief.lastEarlyPing !== null) {
      const patrol = pingPatrolStep(guardView, memory, belief, self, leapReady);
      if (patrol !== null) {
        planned = { action: patrol, guaranteed: false };
      } else {
        const step = centreProbeStep(guardView, memory, self, speed, leapReady);
        planned =
          step !== null
            ? { action: step, guaranteed: false }
            : { action: { type: 'wait' }, guaranteed: false };
      }
    } else if (idle !== 'wait') {
      const step =
        lastEarlyPing !== null
          ? pingSectorPatrolStep(guardView, memory, lastEarlyPing, self, leapReady)
          : centreProbeStep(guardView, memory, self, speed, leapReady);
      planned = step !== null
        ? { action: step, guaranteed: false }
        : { action: { type: 'wait' }, guaranteed: false };
    } else {
      planned = { action: { type: 'wait' }, guaranteed: false };
    }

    if (!planned.guaranteed && blunderRate > 0 && rng.chance(blunderRate)) {
      return randomAction(view, memory, rng, true);
    }
    return planned.action;
  };
}
