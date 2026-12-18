import {
  DEFAULT_CONFIG,
  manhattan,
  type Action,
  type Coord,
  type GuardView,
  type Rng,
  type View,
} from '@lantern-heist/engine';
import type { FogMemory } from './memory.js';
import { nearestPath, pathTo, randomAction, stepAlong, tilesNextTo } from './nav.js';

export type GuardBrain = (view: View, memory: FogMemory) => Action | null;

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

/**
 * Camper Guard: wait at the centre until an alarm rings, then walk the
 * shortest remembered path toward a catch tile next to that chest
 * (guardSpeed steps per turn). With two alarms up it goes for the nearer
 * one; a visible Thief within reach is intercepted first. ~10% random.
 *
 * `idle: 'probe'` makes the Guard drift toward the nearest chest when no
 * alarm is ringing instead of standing still. `idle: 'scan'` does the same
 * but periodically raises its lantern to reveal a wider area first.
 */
export function createGuardBrain(rng: Rng, idle: 'wait' | 'probe' | 'scan' = 'wait'): GuardBrain {
  return (view, memory) => {
    memory.observe(view);
    if (view.role !== 'guard') return null;
    const guardView = view as GuardView;

    if (rng.chance(0.1)) return randomAction(view, memory, rng, true);

    const self = view.self.pos;
    const speed = DEFAULT_CONFIG.guardSpeed;

    // 1. Visible opponent: if a catch tile is reachable this turn, take it.
    if (guardView.opponent !== null) {
      const opp = guardView.opponent.pos;
      const targets = [opp, ...tilesNextTo(opp, memory)];
      let best: { path: ReturnType<typeof pathTo> } | null = null;
      for (const target of targets) {
        if (!memory.walkable(target)) continue;
        const path = pathTo(memory, self, target);
        if (path !== null && path.length > 0 && path.length <= speed) {
          if (best === null || path.length < (best.path?.length ?? Infinity)) best = { path };
        }
      }
      if (best?.path) return { type: 'move', path: best.path };
    }

    // 2. Ringing alarms: head for the nearer chest's best catch tile. Within a
    // chest, prefer the tile covering the most pick squares, then the shortest
    // path; across chests, the nearer catch opportunity wins.
    const ringing = guardView.alarms.filter((a) => a.status === 'ringing');
    if (ringing.length > 0) {
      let bestRoute: { path: NonNullable<ReturnType<typeof pathTo>> } | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const alarm of ringing) {
        const chest = view.chests.find((c) => c.id === alarm.chest);
        if (!chest) continue;

        let chestBest: { path: NonNullable<ReturnType<typeof pathTo>>; cover: number; len: number } | null = null;
        for (const candidate of catchCandidates(chest.pos, memory)) {
          const path = pathTo(memory, self, candidate.tile);
          if (path === null || path.length === 0) continue;
          if (
            chestBest === null ||
            candidate.cover > chestBest.cover ||
            (candidate.cover === chestBest.cover && path.length < chestBest.len)
          ) {
            chestBest = { path, cover: candidate.cover, len: path.length };
          }
        }
        if (chestBest !== null && chestBest.len < bestDist) {
          bestDist = chestBest.len;
          bestRoute = { path: chestBest.path };
        }
      }
      if (bestRoute !== null) {
        const step = bestRoute.path.slice(0, speed);
        if (step.length > 0) return { type: 'move', path: step };
      }
      return { type: 'wait' };
    }

    // 3. Idle: hold position, probe toward the nearest chest, or scan with a
    // lantern first ('scan' persona spends lanterns to spot the Thief early).
    if (idle === 'scan' && view.self.lanternsLeft > 0 && rng.chance(0.35)) {
      return { type: 'lantern' };
    }
    if (idle !== 'wait') {
      let bestChest: { pos: { x: number; y: number } } | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const chest of view.chests) {
        const route = nearestPath(memory, self, tilesNextTo(chest.pos, memory));
        if (route !== null && route.path.length < bestDist) {
          bestDist = route.path.length;
          bestChest = chest;
        }
      }
      if (bestChest !== null) {
        const step = stepAlong(memory, self, bestChest.pos, speed);
        if (step !== null && step.length > 0) return { type: 'move', path: step };
      }
    }

    return { type: 'wait' };
  };
}
