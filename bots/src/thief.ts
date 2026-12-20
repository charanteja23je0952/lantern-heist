import {
  DEFAULT_CONFIG,
  leapDestinations,
  manhattan,
  type Action,
  type ChestId,
  type ChestPin,
  type Coord,
  type Rng,
  type ThiefView,
  type View,
} from '@lantern-heist/engine';
import { BeliefState } from './belief.js';
import type { FogMemory } from './memory.js';
import { nearestPath, pickTargetChest, randomAction, tilesNextTo } from './nav.js';

export type ThiefBrain = (view: View, memory: FogMemory, belief?: BeliefState) => Action | null;

export interface ThiefBrainOptions {
  readonly allowLantern?: boolean;
  readonly decoy?: 'never' | 'bluff';
  /** Skip random actions on a pick the Thief is in position to make. */
  readonly steadyPick?: boolean;
  /** Raise the lantern once, after the Guard can have left the centre. */
  readonly scoutLight?: boolean;
  readonly blunderRate?: number;
  /** Enable BeliefState-powered EV picking, evasion, and decoy scoring. */
  readonly useBelief?: boolean;
}

const STEPS_X = [0, 1, 0, -1] as const;
const STEPS_Y = [-1, 0, 1, 0] as const;

/**
 * Exact probability under `belief` that the Guard can end within `catchRadius`
 * of `pos` after one turn of movement: wait, walk one step, or — when
 * `leapReady` — Leap `guardLeapDistance` tiles in a straight line. Leap is
 * symmetric, so the tiles that can Leap onto a catch tile are exactly its
 * Leap destinations; a hidden Guard is assumed Leap-ready (conservative).
 */
export function guardCatchDanger(
  belief: BeliefState,
  pos: Coord,
  memory: FogMemory,
  leapReady = true,
): number {
  const size = belief.gridSize;
  const radius = DEFAULT_CONFIG.catchRadius;
  const leap = DEFAULT_CONFIG.guardLeapDistance;
  const dangerous = new Set<number>();

  const minX = Math.max(0, pos.x - radius);
  const maxX = Math.min(size - 1, pos.x + radius);
  const minY = Math.max(0, pos.y - radius);
  const maxY = Math.min(size - 1, pos.y + radius);

  // Guard end tiles within catchRadius of pos; invert one Guard turn to find
  // every start tile that can reach them: stay, walk in, or Leap in.
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (Math.abs(x - pos.x) + Math.abs(y - pos.y) > radius) continue;
      if (!memory.walkable({ x, y })) continue;
      const ci = y * size + x;
      dangerous.add(ci);
      for (let k = 0; k < 4; k++) {
        const nx = x + STEPS_X[k]!;
        const ny = y + STEPS_Y[k]!;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        if (memory.walkable({ x: nx, y: ny })) dangerous.add(ny * size + nx);
      }
      if (leapReady) {
        for (const d of leapDestinations({ x, y }, leap, (c) => memory.walkable(c))) {
          dangerous.add(d.y * size + d.x);
        }
      }
    }
  }

  let danger = 0;
  for (const i of dangerous) {
    if (belief.possible[i] === 1) danger += belief.belief[i]!;
  }
  return Math.min(1, Math.max(0, danger));
}

/**
 * A decoy only helps if it can pull the Guard off the chest we are opening.
 * Skip chests the Guard has already been told about, chests they are standing
 * on top of (by vision or belief), and chests they are already closer to than
 * our target.
 */
function decoyPullsGuard(
  view: ThiefView,
  bluff: ChestPin,
  target: Coord,
  belief?: BeliefState,
): boolean {
  if (view.alarms.some((alarm) => alarm.chest === bluff.id)) return false;
  if (view.opponent !== null) {
    const guard = view.opponent.pos;
    if (manhattan(guard, bluff.pos) <= DEFAULT_CONFIG.emptyRadius) return false;
    return manhattan(guard, bluff.pos) > manhattan(guard, target);
  }
  if (belief !== undefined) {
    const expDist = belief.expectedDistTo(bluff.pos);
    if (Number.isFinite(expDist) && expDist <= DEFAULT_CONFIG.emptyRadius) return false;
  }
  return true;
}

/**
 * Choose the bluff chest maximizing `distToTarget - 0.5 * expectedDistGuardToBluff`
 * (or pure farthest distance when belief is disabled).
 */
function bestBluffChest(
  bluffs: readonly ChestPin[],
  target: Coord,
  belief?: BeliefState,
): ChestPin {
  let best = bluffs[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const candidate of bluffs) {
    const distToTarget = manhattan(candidate.pos, target);
    const guardExp =
      belief !== undefined && Number.isFinite(belief.expectedDistTo(candidate.pos))
        ? belief.expectedDistTo(candidate.pos)
        : 0;
    const score = belief !== undefined ? distToTarget - 0.5 * guardExp : distToTarget;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/** Pick the safest move maximizing expected distance from Guard belief (tie-break: lowest danger). */
function evadeAction(
  view: ThiefView,
  memory: FogMemory,
  belief: BeliefState,
  targetChestId: ChestId,
  rng: Rng,
): Action {
  const candidates: Coord[] = [...view.reachable];
  if (candidates.length === 0) return { type: 'wait' };

  let bestScore = Number.NEGATIVE_INFINITY;
  let tied: Coord[] = [];
  const eps = 1e-9;

  for (const dest of candidates) {
    if (manhattan(view.self.pos, dest) !== DEFAULT_CONFIG.thiefSpeed) continue;
    const expDist = belief.expectedDistTo(dest);
    const destDanger = guardCatchDanger(belief, dest, memory, view.opponent?.leapReady ?? true);

    // Light bonus toward keeping pressure on non-target chests when safe.
    let chestPull = 0;
    for (const chest of view.chests) {
      if (chest.id === targetChestId) continue;
      chestPull = Math.max(chestPull, -0.05 * manhattan(dest, chest.pos));
    }

    const score = expDist - 4 * destDanger + chestPull;
    if (score > bestScore + eps) {
      bestScore = score;
      tied = [dest];
    } else if (Math.abs(score - bestScore) <= eps) {
      tied.push(dest);
    }
  }

  if (tied.length === 0) return { type: 'wait' };
  const choice = rng.pick(tied);
  return { type: 'move', path: [choice] };
}

/**
 * Rusher Thief: commit to one chest, walk the shortest remembered path to a
 * pick square, then Pick until the chest opens. No decoys, no lanterns by
 * design.
 *
 * `decoy: 'bluff'` spends a single decoy on the best bluff chest once the
 * approach is 1 or 2 steps out — never two turns in a row, and never while
 * still 3 steps away.
 *
 * `scoutLight` raises the lantern once the Guard is no longer guaranteed to
 * be sitting on the centre tile: turn 4 or later, and only when neither vision
 * nor a footstep already gives them away.
 *
 * `useBelief: true` enables exact `BeliefState` tracking for dynamic target
 * re-evaluation, EV picking & evasion when the Guard poses capture danger,
 * and belief-weighted decoy selection.
 *
 * `blunderRate` (default 0) occasionally replaces the chosen action. With
 * `steadyPick`, a pick taken while standing next to the target is never replaced.
 */
export function createThiefBrain(
  rng: Rng,
  chestMode: 'nearest' | 'seeded' = 'nearest',
  opts: ThiefBrainOptions = {},
): ThiefBrain {
  const blunderRate = opts.blunderRate ?? 0;
  const useBelief = opts.useBelief === true;
  const ownBelief = new BeliefState();

  let lastRound = -1;
  let lastTurn = 0;
  let targetChest: ChestId | null = null;
  let initialDistToTarget: number | null = null;
  let lit = false;
  let decoyUsed = false;
  let pivotedOnHeard = false;

  function resetRoundState(): void {
    targetChest = null;
    initialDistToTarget = null;
    lit = false;
    decoyUsed = false;
    pivotedOnHeard = false;
  }

  return (view, memory, sharedBelief) => {
    memory.observe(view);
    if (view.roundNumber !== lastRound || view.turn < lastTurn) {
      resetRoundState();
    }
    lastRound = view.roundNumber;
    lastTurn = view.turn;

    if (view.role !== 'thief') return null;
    const thiefView = view;

    let belief: BeliefState | undefined;
    if (useBelief) {
      belief = sharedBelief ?? ownBelief;
      belief.update(thiefView, memory);
    }

    const supportSize = belief !== undefined ? belief.supportCoords().length : Number.POSITIVE_INFINITY;
    if (
      opts.scoutLight === true &&
      !lit &&
      view.turn >= 4 &&
      thiefView.opponent === null &&
      thiefView.thief.footstep === null &&
      thiefView.self.lanternsLeft > 0 &&
      supportSize > 1
    ) {
      lit = true;
      return { type: 'lantern' };
    }

    const action = committedAction(thiefView, memory, belief);
    const guaranteedPick = opts.steadyPick === true && action.type === 'pick';
    if (!guaranteedPick && blunderRate > 0 && rng.chance(blunderRate)) {
      return randomAction(view, memory, rng, opts.allowLantern ?? false);
    }
    return action;
  };

  function pickSafestChest(
    thiefView: ThiefView,
    memory: FogMemory,
    belief: BeliefState,
    excludeId?: ChestId,
  ): { chest: ChestPin; pathLen: number | null } | null {
    let best: { chest: ChestPin; pathLen: number | null; score: number } | null = null;
    for (const pin of thiefView.chests) {
      if (excludeId !== undefined && pin.id === excludeId) continue;
      const route = nearestPath(memory, thiefView.self.pos, tilesNextTo(pin.pos, memory));
      const adjacent = manhattan(thiefView.self.pos, pin.pos) === 1;
      const pathLen = adjacent ? 0 : (route?.path.length ?? null);
      if (pathLen === null) continue;
      const guardDist = belief.expectedDistTo(pin.pos);
      const score = (Number.isFinite(guardDist) ? guardDist : 0) - 0.8 * pathLen;
      if (best === null || score > best.score) {
        best = { chest: pin, pathLen, score };
      }
    }
    return best ? { chest: best.chest, pathLen: best.pathLen } : null;
  }

  function committedAction(
    thiefView: ThiefView,
    memory: FogMemory,
    belief?: BeliefState,
  ): Action {
    if (targetChest === null || !thiefView.chests.some((chest) => chest.id === targetChest)) {
      const picked = pickTargetChest(thiefView, memory, chestMode, rng);
      targetChest = picked.id;
      const initRoute = nearestPath(memory, thiefView.self.pos, tilesNextTo(picked.pos, memory));
      initialDistToTarget = initRoute?.path.length ?? (manhattan(thiefView.self.pos, picked.pos) === 1 ? 0 : null);
    }

    let chest = thiefView.chests.find((pin) => pin.id === targetChest);
    if (!chest) return { type: 'wait' };

    const activelyPicking =
      thiefView.thief.pickChest === chest.id && thiefView.thief.pickProgress > 0;

    // Dynamic target re-evaluation when using BeliefState and not locked into an active pick.
    if (belief !== undefined && !activelyPicking && thiefView.chests.length > 1) {
      const route = nearestPath(memory, thiefView.self.pos, tilesNextTo(chest.pos, memory));
      const curDist = manhattan(thiefView.self.pos, chest.pos) === 1 ? 0 : (route?.path.length ?? null);

      const obstacleDetour =
        initialDistToTarget !== null && (curDist === null || curDist - initialDistToTarget >= 3);
      const guardDistToTarget =
        thiefView.opponent !== null
          ? manhattan(thiefView.opponent.pos, chest.pos)
          : belief.expectedDistTo(chest.pos);
      const guardVeryClose =
        Number.isFinite(guardDistToTarget) && guardDistToTarget <= DEFAULT_CONFIG.emptyRadius + 1;
      const emptiedTarget = thiefView.events.some(
        (e) => e.kind === 'alarm_empty' && e.chest === chest!.id,
      );
      const heardPivot =
        opts.decoy === 'bluff' && thiefView.thief.heard && !pivotedOnHeard;

      if (obstacleDetour || guardVeryClose || emptiedTarget || heardPivot) {
        const alt = pickSafestChest(thiefView, memory, belief, chest.id);
        if (alt !== null) {
          const altGuardDist = belief.expectedDistTo(alt.chest.pos);
          const shouldSwitch =
            obstacleDetour ||
            emptiedTarget ||
            (guardVeryClose && altGuardDist > guardDistToTarget + 1) ||
            (heardPivot && altGuardDist >= guardDistToTarget);
          if (shouldSwitch) {
            targetChest = alt.chest.id;
            initialDistToTarget = alt.pathLen;
            chest = alt.chest;
          }
        }
        if (heardPivot) pivotedOnHeard = true;
      }
    }

    // Standing next to the target chest: evaluate EV before picking (A3).
    if (manhattan(thiefView.self.pos, chest.pos) === 1) {
      if (belief === undefined) {
        return { type: 'pick', chest: chest.id };
      }

      // Silence + no vision means Guard is outside footstepRadius (> guardSpeed + catchRadius).
      if (thiefView.thief.footstep === null && thiefView.opponent === null) {
        return { type: 'pick', chest: chest.id };
      }

      const danger = guardCatchDanger(belief, thiefView.self.pos, memory, thiefView.opponent?.leapReady ?? true);
      if (danger <= 0) {
        return { type: 'pick', chest: chest.id };
      }

      const pickProgress =
        thiefView.thief.pickChest === chest.id ? thiefView.thief.pickProgress : 0;

      if (pickProgress < DEFAULT_CONFIG.pickTurns - 1) {
        return evadeAction(thiefView, memory, belief, chest.id, rng);
      }

      // Final pick turn: mix between finishing and aborting, leaning toward finishing
      // near timeout or when danger <= 0.55.
      const finishProb =
        thiefView.turn >= thiefView.maxTurns - 6
          ? 0.85
          : danger <= 0.55
            ? 0.7
            : 0.25;
      if (rng.chance(finishProb)) {
        return { type: 'pick', chest: chest.id };
      }
      return evadeAction(thiefView, memory, belief, chest.id, rng);
    }

    const best = nearestPath(memory, thiefView.self.pos, tilesNextTo(chest.pos, memory));
    if (best === null) return { type: 'wait' };

    // One decoy, and only on the last two steps.
    if (
      opts.decoy === 'bluff' &&
      !decoyUsed &&
      thiefView.thief.decoysLeft > 0 &&
      best.path.length >= 1 &&
      best.path.length <= 2
    ) {
      const bluffs = thiefView.chests.filter(
        (pin) =>
          pin.id !== chest!.id &&
          !(thiefView.thief.pickChest === pin.id && thiefView.thief.pickProgress > 0) &&
          decoyPullsGuard(thiefView, pin, chest!.pos, belief),
      );
      if (bluffs.length > 0) {
        decoyUsed = true;
        return { type: 'decoy', chest: bestBluffChest(bluffs, chest.pos, belief).id };
      }
    }

    const step = best.path.slice(0, DEFAULT_CONFIG.thiefSpeed);
    return step.length > 0 ? { type: 'move', path: step } : { type: 'wait' };
  }
}
