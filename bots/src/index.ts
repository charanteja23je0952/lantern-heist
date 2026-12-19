/**
 * Bot interface & implementations (camper, rusher, responder, decoyBluffer, scout).
 * Bots MUST depend only on `View` from `viewFor()`, never `GameState`.
 */

import { createRng, type Action, type Rng, type View } from '@lantern-heist/engine';
import { BeliefState } from './belief.js';
import { createGuardBrain, type GuardBrain } from './guard.js';
import { FogMemory } from './memory.js';
import { createThiefBrain, type ThiefBrain } from './thief.js';

export interface Bot {
  readonly id: string;
  chooseAction(view: View): Action;
}

/** Optional behaviour tweaks for balance sweeps (sim --steady-pick etc.). */
export interface BotTuning {
  /** Thief: no random actions while a pick is in progress. */
  readonly steadyPick?: boolean;
  /**
   * Chance of replacing a non-forced action with a random legal one.
   * Defaults to 0. Never overrides a guaranteed catch or, when `steadyPick`
   * is set, a pick the Thief is standing on.
   */
  readonly blunderRate?: number;
}

function compose(
  id: string,
  seed: string,
  makeGuard: (rng: Rng) => GuardBrain,
  makeThief: (rng: Rng) => ThiefBrain,
): Bot {
  const baseRng = createRng(seed);
  const memory = new FogMemory();
  const belief = new BeliefState();
  let lastRound = -1;
  let lastTurn = 0;
  let guardBrain = makeGuard(baseRng.fork('guard'));
  let thiefBrain = makeThief(baseRng.fork('thief'));

  return {
    id,
    chooseAction(view: View): Action {
      if (lastRound !== -1 && (view.roundNumber !== lastRound || view.turn < lastTurn)) {
        memory.reset();
        belief.reset();
        const roundRng = baseRng.fork(`r${view.roundNumber}-t${view.turn}`);
        guardBrain = makeGuard(roundRng.fork('guard'));
        thiefBrain = makeThief(roundRng.fork('thief'));
      }
      lastRound = view.roundNumber;
      lastTurn = view.turn;

      const brain = view.role === 'guard' ? guardBrain : thiefBrain;
      return brain(view, memory, belief) ?? { type: 'wait' };
    },
  };
}

/**
 * Rookie tier — the camper Guard: holds the centre until an alarm rings,
 * ignores `earlyPing`, and plays with a ~0.08 blunder rate (never skipping a
 * lethal guaranteed capture). As a Thief it plays a plain seeded rush.
 */
export function createCamper(seed: string, tuning?: BotTuning): Bot {
  return compose(
    'camper',
    seed,
    (rng) =>
      createGuardBrain(rng, 'wait', {
        blunderRate: tuning?.blunderRate ?? 0.08,
        useBelief: false,
      }),
    (rng) =>
      createThiefBrain(rng, 'seeded', {
        steadyPick: tuning?.steadyPick,
        blunderRate: tuning?.blunderRate,
        useBelief: false,
      }),
  );
}

/**
 * Baseline rusher Thief: beelines to the nearest chest pick square using
 * `BeliefState` for footstep-aware EV picking. As a Guard it probes toward
 * the nearest chest even before any alarm rings.
 */
export function createRusher(seed: string, tuning?: BotTuning): Bot {
  return compose(
    'rusher',
    seed,
    (rng) =>
      createGuardBrain(rng, 'probe', {
        blunderRate: tuning?.blunderRate,
        useBelief: false,
      }),
    (rng) =>
      createThiefBrain(rng, 'nearest', {
        steadyPick: tuning?.steadyPick,
        blunderRate: tuning?.blunderRate,
        useBelief: true,
      }),
  );
}

/**
 * Hunter tier — the responder Guard: full `BeliefState` tracking with smart
 * `earlyPing` patrol, provably-fake alarm rejection, strategic lantern timing,
 * and exact catch-probability maximization over small supports / visible Thief.
 * As a Thief it plays a belief-aware nearest-chest rush.
 */
export function createResponder(seed: string, tuning?: BotTuning): Bot {
  return compose(
    'responder',
    seed,
    (rng) =>
      createGuardBrain(rng, 'scan', {
        blunderRate: tuning?.blunderRate,
        useBelief: true,
      }),
    (rng) =>
      createThiefBrain(rng, 'nearest', {
        steadyPick: tuning?.steadyPick,
        blunderRate: tuning?.blunderRate,
        useBelief: true,
      }),
  );
}

/**
 * Bluffer tier — the decoy-bluffer Thief: uses `BeliefState` to score bluff
 * chests (`distToTarget - 0.5 * expectedDistGuardToBluff`), avoids targets
 * within `emptyRadius` of Guard belief, triggers 1 decoy at distance 1–2,
 * reacts to `alarm_empty` / `footstep` / `heard` (Turn 5 pivot), and uses
 * smart picking EV. As a Guard it camps like the camper.
 */
export function createDecoyBluffer(seed: string, tuning?: BotTuning): Bot {
  return compose(
    'decoyBluffer',
    seed,
    (rng) =>
      createGuardBrain(rng, 'wait', {
        blunderRate: tuning?.blunderRate,
        useBelief: false,
      }),
    (rng) =>
      createThiefBrain(rng, 'seeded', {
        decoy: 'bluff',
        steadyPick: tuning?.steadyPick,
        blunderRate: tuning?.blunderRate,
        useBelief: true,
      }),
  );
}

/**
 * The scout Thief: belief-aware nearest-chest rush that raises its lantern
 * once from turn 4 when the Guard is still hidden and uncertain (never on
 * Turn 1). As a Guard it probes like the rusher.
 */
export function createScout(seed: string, tuning?: BotTuning): Bot {
  return compose(
    'scout',
    seed,
    (rng) =>
      createGuardBrain(rng, 'probe', {
        blunderRate: tuning?.blunderRate,
        useBelief: false,
      }),
    (rng) =>
      createThiefBrain(rng, 'nearest', {
        scoutLight: true,
        steadyPick: tuning?.steadyPick,
        blunderRate: tuning?.blunderRate,
        useBelief: true,
      }),
  );
}

const REGISTRY: Readonly<Record<string, (seed: string, tuning?: BotTuning) => Bot>> = {
  camper: createCamper,
  rusher: createRusher,
  responder: createResponder,
  decoyBluffer: createDecoyBluffer,
  scout: createScout,
};

/** Instantiate a bot by id with its own seeded RNG stream. Throws on unknown ids. */
export function createBot(id: string, seed: string, tuning?: BotTuning): Bot {
  const factory = REGISTRY[id];
  if (!factory) throw new Error(`createBot: unknown bot id '${id}'`);
  return factory(seed, tuning);
}

export { createLocalSession } from './localSession.js';
