/**
 * All Lantern Heist rules & balance constants (Rules Spec v3.1, section 3).
 *
 * Pure TS module: no DOM or Node-only APIs.
 * Change one constant at a time and bump CONFIG_VERSION on every change.
 */

export const CONFIG_VERSION = '3.2.0';

export const DEFAULT_CONFIG = {
  version: CONFIG_VERSION,

  // Board (grid distance = |dx| + |dy| everywhere; path distance = BFS around obstacles)
  gridSize: 15,
  /** The centre tile is (centre, centre). The Guard starts here (M5). */
  centre: 7,

  // Round & match timing
  maxTurns: 30, // the Guard wins on timeout (R1)
  turnSeconds: 8,
  revealMs: 1500, // pause after each resolution, no inputs (T3)
  roundsPerMatch: 2,

  // Objective
  pickTurns: 4, // consecutive Pick turns to open a chest
  /** Derived: always equals pickTurns (AL5). Build overrides with makeConfig(). */
  alarmTurns: 4,
  decoyDelay: 0, // turns before a decoy alarm starts ringing (AL2)
  catchRadius: 1, // grid distance at the end of a turn (same tile or next to)

  // Movement (squares per Move; guardSpeed is normal walking distance only —
  // the Guard's extra reach comes from Leap, not from walking speed)
  thiefSpeed: 1,
  guardSpeed: 1,
  /** Guard Leap: a straight-line move of this many tiles, then guardLeapCooldownTurns off. */
  guardLeapDistance: 2,
  guardLeapCooldownTurns: 1,

  // Senses
  visionBase: 2,
  lanternThief: 7,
  lanternGuard: 6,
  thiefLanterns: 3, // per round
  guardLanterns: 5, // per round
  decoys: 2, // per round, Thief only
  emptyRadius: 2, // Guard proximity that clears a fake or abandoned alarm (AL6)
  footstepRadius: 4, // Thief hears the Guard within this grid distance (0 = off) (S7)
  earlyPingTurn: 5, // Guard's sector ping (0 = off) (S8)
  footprintsOn: false, // optional feature (S6)
  footprintTurns: 3,

  // Map generation (M1-M9)
  chestCount: 3,
  chestDistMin: 5, // grid distance from the centre tile
  chestDistMax: 6,
  chestSpacing: 8, // minimum grid distance between chests
  minPickSquares: 3, // open tiles next to each chest
  thiefStartMin: 6, // min path distance from Thief start to the nearest pick square of every chest
  minThiefStarts: 10, // valid start tiles required on a map
  obstaclesMin: 12,
  obstaclesMax: 20,
  mapRetries: 50, // regenerate attempts before the obstacle-free fallback (M9)

  // Connection & AFK (server-enforced)
  graceSeconds: 30, // pause per disconnect (T5)
  graceTotalSeconds: 90, // total pause per round
  afkLimit: 3, // consecutive timeouts before forfeit (T8)
} as const;

/** Mutable-value shape so tools/sim.ts can sweep candidate balance settings. */
export type GameConfig = {
  -readonly [K in keyof typeof DEFAULT_CONFIG]: (typeof DEFAULT_CONFIG)[K] extends number
    ? number
    : (typeof DEFAULT_CONFIG)[K] extends boolean
      ? boolean
      : string;
};

/**
 * Most tiles the Guard can cover in `turns` turns with optimal Leap use:
 * Leap every other turn (leap, walk, leap…), e.g. 5 tiles in 3 turns by default.
 */
export function guardDistanceInTurns(
  config: Pick<GameConfig, 'guardSpeed' | 'guardLeapDistance'>,
  turns: number,
): number {
  if (turns <= 0) return 0;
  const pairs = Math.floor(turns / 2);
  const odd = turns % 2;
  return pairs * (config.guardSpeed + config.guardLeapDistance) + (odd === 1 ? config.guardLeapDistance : 0);
}

/**
 * Build a config from the defaults plus overrides.
 * alarmTurns is always derived from pickTurns. Any override marks the version as custom
 * so balance runs are never mistaken for the frozen defaults.
 */
export function makeConfig(overrides: Partial<Omit<GameConfig, 'alarmTurns' | 'version'>> = {}): GameConfig {
  const customised = Object.keys(overrides).length > 0;
  const merged: GameConfig = {
    ...DEFAULT_CONFIG,
    ...overrides,
    version: customised ? `${CONFIG_VERSION}+custom` : CONFIG_VERSION,
  };
  merged.alarmTurns = merged.pickTurns;
  validateConfig(merged);
  return merged;
}

/** Throws if a config breaks a spec invariant. */
export function validateConfig(config: GameConfig): void {
  const fail = (msg: string): never => {
    throw new Error(`Invalid config: ${msg}`);
  };
  if (config.alarmTurns !== config.pickTurns) fail('alarmTurns must equal pickTurns (AL5)');
  if (config.gridSize < 5 || config.centre !== Math.floor(config.gridSize / 2)) fail('centre must be the middle of the grid');
  if (config.pickTurns < 1) fail('pickTurns must be at least 1');
  if (config.thiefSpeed < 1 || config.guardSpeed < 1) fail('speeds must be at least 1');
  if (!Number.isInteger(config.guardLeapDistance) || config.guardLeapDistance < 2) {
    fail('guardLeapDistance must be an integer of at least 2');
  }
  if (config.guardLeapDistance <= config.guardSpeed) {
    fail('guardLeapDistance must exceed guardSpeed so a Leap is distinguishable from a walk');
  }
  // GameState.guardLeapReady is a boolean: it models exactly one recovery turn.
  if (config.guardLeapCooldownTurns !== 1) {
    fail('guardLeapCooldownTurns must be 1 (Leap readiness is a single-turn boolean)');
  }
  if (config.lanternThief <= config.visionBase || config.lanternGuard <= config.visionBase) {
    fail('lantern radius must exceed base vision');
  }
  if (config.chestDistMin > config.chestDistMax) fail('chestDistMin must not exceed chestDistMax');
  if (config.obstaclesMin > config.obstaclesMax) fail('obstaclesMin must not exceed obstaclesMax');
  if (config.chestCount < 1 || config.chestCount > 3) fail('chestCount must be 1 to 3 (ChestId has only A, B, C)');
  if (config.minPickSquares < 1 || config.minPickSquares > 4) fail('minPickSquares must be 1 to 4');
  if (config.decoyDelay < 0 || config.earlyPingTurn < 0 || config.footstepRadius < 0) fail('delays and radii cannot be negative');
  if (config.afkLimit < 1) fail('afkLimit must be at least 1');
}
