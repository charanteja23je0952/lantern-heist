import {
  DEFAULT_CONFIG,
  manhattan,
  type Action,
  type ChestId,
  type Rng,
  type ThiefView,
  type View,
} from '@lantern-heist/engine';
import type { FogMemory } from './memory.js';
import { nearestPath, pickTargetChest, randomAction, tilesNextTo } from './nav.js';

export type ThiefBrain = (view: View, memory: FogMemory) => Action | null;

/**
 * Rusher Thief: commit to one chest, walk the shortest remembered path to a
 * pick square, then Pick until the chest opens. No decoys, no lanterns by
 * design; ~10% of turns are random so it is not predictable.
 */
export function createThiefBrain(
  rng: Rng,
  chestMode: 'nearest' | 'seeded' = 'nearest',
  opts: { readonly allowLantern?: boolean; readonly decoy?: 'never' | 'bluff' } = {},
): ThiefBrain {
  let targetChest: ChestId | null = null;

  return (view, memory) => {
    memory.observe(view);
    if (view.role !== 'thief') return null;
    const thiefView = view as ThiefView;

    if (rng.chance(0.1)) return randomAction(view, memory, rng, opts.allowLantern ?? false);

    if (targetChest === null || !view.chests.some((c) => c.id === targetChest)) {
      targetChest = pickTargetChest(thiefView, memory, chestMode, rng).id;
    }
    const chest = view.chests.find((c) => c.id === targetChest);
    if (!chest) return { type: 'wait' };

    // Standing next to the target chest: keep picking (A3). This also continues
    // an in-progress pick, since Pick never moves the Thief.
    if (manhattan(view.self.pos, chest.pos) === 1) {
      return { type: 'pick', chest: chest.id };
    }

    // Decoy bluffer: while travelling, occasionally burn a decoy on a chest it
    // is not targeting (A6 still applies — the engine sanitizes violations).
    if (opts.decoy === 'bluff' && view.thief.decoysLeft > 0 && rng.chance(0.25)) {
      const bluffs = view.chests.filter(
        (c) =>
          c.id !== chest.id &&
          !(view.thief.pickChest === c.id && view.thief.pickProgress > 0),
      );
      if (bluffs.length > 0) return { type: 'decoy', chest: rng.pick(bluffs).id };
    }

    const best = nearestPath(memory, view.self.pos, tilesNextTo(chest.pos, memory));
    if (best === null) return { type: 'wait' };
    const step = best.path.slice(0, DEFAULT_CONFIG.thiefSpeed);
    return step.length > 0 ? { type: 'move', path: step } : { type: 'wait' };
  };
}
