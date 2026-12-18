/**
 * Bot interface & implementations (camper, responder, rusher, decoyBluffer).
 * Bots MUST depend only on `View` from `viewFor()`, never `GameState`.
 */

import { createRng, type Action, type View } from '@lantern-heist/engine';
import { createGuardBrain } from './guard.js';
import { FogMemory } from './memory.js';
import { createThiefBrain } from './thief.js';

export interface Bot {
  readonly id: string;
  chooseAction(view: View): Action;
}

function compose(
  id: string,
  seed: string,
  guardBrain: ReturnType<typeof createGuardBrain>,
  thiefBrain: ReturnType<typeof createThiefBrain>,
): Bot {
  const memory = new FogMemory();
  return {
    id,
    chooseAction(view: View): Action {
      const brain = view.role === 'guard' ? guardBrain : thiefBrain;
      return brain(view, memory) ?? { type: 'wait' };
    },
  };
}

/**
 * The camper Guard: holds the centre until an alarm rings, then walks to a
 * catch tile beside that chest. As a Thief (role-swapped rounds) it plays a
 * plain nearest-chest rush.
 */
export function createCamper(seed: string): Bot {
  const rng = createRng(seed);
  return compose(
    'camper',
    seed,
    createGuardBrain(rng.fork('guard'), 'wait'),
    createThiefBrain(rng.fork('thief'), 'seeded'),
  );
}

/**
 * The rusher Thief: beelines to a chest pick square and picks four turns in a
 * row. As a Guard (role-swapped rounds) it probes toward the nearest chest
 * even before any alarm rings.
 */
export function createRusher(seed: string): Bot {
  const rng = createRng(seed);
  return compose(
    'rusher',
    seed,
    createGuardBrain(rng.fork('guard'), 'probe'),
    createThiefBrain(rng.fork('thief'), 'nearest'),
  );
}

const REGISTRY: Readonly<Record<string, (seed: string) => Bot>> = {
  camper: createCamper,
  rusher: createRusher,
};

/** Instantiate a bot by id with its own seeded RNG stream. Throws on unknown ids. */
export function createBot(id: string, seed: string): Bot {
  const factory = REGISTRY[id];
  if (!factory) throw new Error(`createBot: unknown bot id '${id}'`);
  return factory(seed);
}

export { createLocalSession } from './localSession.js';
