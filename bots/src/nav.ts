import {
  DEFAULT_CONFIG,
  findPath,
  neighbours,
  type Action,
  type ChestPin,
  type Coord,
  type Rng,
  type View,
} from '@lantern-heist/engine';
import type { FogMemory } from './memory.js';

/** Full shortest path through remembered-open tiles, or null when unreachable. */
export function pathTo(memory: FogMemory, from: Coord, to: Coord): Coord[] | null {
  return findPath(from, to, (c) => memory.walkable(c));
}

/** First `steps` tiles of the shortest path, or null. */
export function stepAlong(memory: FogMemory, from: Coord, to: Coord, steps: number): Coord[] | null {
  const path = pathTo(memory, from, to);
  if (!path || path.length === 0) return null;
  return path.slice(0, steps);
}

/** Open (or unseen-as-open) tiles next to a chest: pick squares and catch tiles. */
export function tilesNextTo(pos: Coord, memory: FogMemory): Coord[] {
  return neighbours(pos).filter((c) => memory.walkable(c));
}

function byId(a: ChestPin, b: ChestPin): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The chest a Thief brain commits to. 'nearest' picks the chest whose pick
 * squares are closest by path distance; 'seeded' draws one at random so the
 * same seed always plays the same game.
 */
export function pickTargetChest(
  view: View & { role: 'thief' },
  memory: FogMemory,
  mode: 'nearest' | 'seeded',
  rng: Rng,
): ChestPin {
  const chests = [...view.chests].sort(byId);
  if (mode === 'seeded') return rng.pick(chests);

  let best: ChestPin | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const chest of chests) {
    let dist = Number.POSITIVE_INFINITY;
    for (const square of tilesNextTo(chest.pos, memory)) {
      const path = pathTo(memory, view.self.pos, square);
      if (path !== null && path.length < dist) dist = path.length;
    }
    if (dist < bestDist) {
      bestDist = dist;
      best = chest;
    }
  }
  return best ?? chests[0]!;
}

/**
 * Shortest full path to any of `targets`, ignoring distance. Used when the bot
 * must keep walking toward a goal several turns away.
 */
export function nearestPath(
  memory: FogMemory,
  from: Coord,
  targets: readonly Coord[],
): { readonly to: Coord; readonly path: Coord[] } | null {
  let best: { to: Coord; path: Coord[] } | null = null;
  for (const target of targets) {
    const path = pathTo(memory, from, target);
    if (path !== null && path.length > 0 && (best === null || path.length < best.path.length)) {
      best = { to: target, path };
    }
  }
  return best;
}

/** Legal-ish random action for the ~10% unpredictability rule. Never a decoy. */
export function randomAction(view: View, memory: FogMemory, rng: Rng, allowLantern: boolean): Action {
  const options: Action[] = [{ type: 'wait' }];
  if (allowLantern && view.self.lanternsLeft > 0) options.push({ type: 'lantern' });

  const speed = view.role === 'thief' ? DEFAULT_CONFIG.thiefSpeed : DEFAULT_CONFIG.guardSpeed;
  for (const target of rng.shuffle(view.reachable).slice(0, 4)) {
    const step = stepAlong(memory, view.self.pos, target, speed);
    if (step !== null && step.length > 0) {
      options.push({ type: 'move', path: step });
      break;
    }
  }
  return rng.pick(options);
}
