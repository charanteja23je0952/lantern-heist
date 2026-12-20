
import { DEFAULT_CONFIG, type GameConfig } from './config.js';
import { generateMap } from './mapgen.js';
import { createRng, roundSeed } from './rng.js';
import type { GameState, MatchState, PlayerId, RoundResult } from './types.js';

export interface CreateRoundOptions {
  readonly seed: string;
  readonly roundNumber?: number;
  readonly config?: GameConfig;
  readonly thiefId?: PlayerId;
  readonly guardId?: PlayerId;
  /** Layout preset id from the previous round, so consecutive rounds do not reuse it (M3). */
  readonly excludeLayoutId?: string;
}

export interface CreateMatchOptions {
  readonly seed: string;
  readonly matchId?: string;
  /** Overrides the seeded coin flip (used to alternate starting roles on rematch). */
  readonly firstThiefId?: PlayerId;
}

const MAX_LAYOUT_RETRIES = 64;

export function otherPlayer(id: PlayerId): PlayerId {
  return id === 'p1' ? 'p2' : 'p1';
}

function layoutIdOf(mapId: string): string {
  return mapId.split('/')[0] ?? mapId;
}

/** Deterministic seed for a given round number (M8). */
export function nextRoundSeed(match: MatchState, roundNumber: number = match.currentRound): string {
  return roundSeed(match.seed, roundNumber);
}

/**
 * Role assignment per round (R2, R6):
 * - Round 1: seeded coin flip (firstThiefId)
 * - Round 2: roles swapped
 * - Round 3 (sudden death): independent seeded coin flip
 */
export function rolesForRound(
  match: MatchState,
  roundNumber: number = match.currentRound,
): { readonly thiefId: PlayerId; readonly guardId: PlayerId } {
  if (roundNumber === 1) {
    return { thiefId: match.firstThiefId, guardId: otherPlayer(match.firstThiefId) };
  }
  if (roundNumber === 2) {
    const thiefId = otherPlayer(match.firstThiefId);
    return { thiefId, guardId: match.firstThiefId };
  }
  const sdSeed = roundSeed(match.seed, roundNumber);
  const sdThief: PlayerId = createRng(sdSeed).fork('sudden-death-role').chance(0.5) ? 'p1' : 'p2';
  return { thiefId: sdThief, guardId: otherPlayer(sdThief) };
}

/**
 * Creates a fresh GameState for one round (M1-M9).
 * When `excludeLayoutId` is set, salts the seed deterministically until a different
 * layout preset is drawn, storing the accepted map's seed on GameState (M3, M8).
 */
export function createRound(options: CreateRoundOptions): GameState {
  const config = options.config ?? DEFAULT_CONFIG;
  const roundNumber = options.roundNumber ?? 1;
  const thiefId = options.thiefId ?? 'p1';
  const guardId = options.guardId ?? otherPlayer(thiefId);

  let map = generateMap(options.seed, config);
  if (options.excludeLayoutId) {
    for (let attempt = 1; attempt <= MAX_LAYOUT_RETRIES && layoutIdOf(map.mapId) === options.excludeLayoutId; attempt++) {
      map = generateMap(`${options.seed}/alt-${attempt}`, config);
    }
    // M3 is a hard rule: never silently reuse the previous round's layout preset.
    if (layoutIdOf(map.mapId) === options.excludeLayoutId) {
      throw new Error(
        `createRound: no layout other than '${options.excludeLayoutId}' after ${MAX_LAYOUT_RETRIES} attempts (M3)`,
      );
    }
  }

  return {
    configVersion: config.version,
    seed: map.seed,
    mapId: map.mapId,
    roundNumber,
    turn: 1,
    maxTurns: config.maxTurns,
    phase: 'active',
    tiles: map.tiles,
    chests: map.chests,
    players: {
      thief: {
        id: thiefId,
        role: 'thief',
        pos: { x: map.thiefStart.x, y: map.thiefStart.y },
        lanternsLeft: config.thiefLanterns,
        decoysLeft: config.decoys,
        connected: true,
        timeoutStreak: 0,
      },
      guard: {
        id: guardId,
        role: 'guard',
        pos: { x: map.guardStart.x, y: map.guardStart.y },
        lanternsLeft: config.guardLanterns,
        decoysLeft: 0,
        connected: true,
        timeoutStreak: 0,
      },
    },
    pick: null,
    alarms: [],
    pendingDecoys: [],
    footprints: [],
    earlyPingSent: false,
    guardLeapReady: true,
    history: [],
    result: null,
  };
}

/** Creates a new two-round match with a seeded coin flip for Round 1 roles (R2). */
export function createMatch(options: CreateMatchOptions): MatchState {
  const firstThiefId: PlayerId =
    options.firstThiefId ?? (createRng(options.seed).fork('first-thief').chance(0.5) ? 'p1' : 'p2');
  return {
    matchId: options.matchId ?? `match-${options.seed}`,
    seed: options.seed,
    firstThiefId,
    status: 'in_progress',
    currentRound: 1,
    rounds: [],
    winnerId: null,
    decidedBy: null,
  };
}

/** Builds a RoundResult for an AFK / disconnect forfeit (R7, T8). */
export function createForfeitResult(state: GameState, forfeitingPlayerId: PlayerId): RoundResult {
  return {
    roundNumber: state.roundNumber,
    thiefId: state.players.thief.id,
    guardId: state.players.guard.id,
    outcome: 'forfeit',
    winnerId: otherPlayer(forfeitingPlayerId),
    turns: state.turn,
    thiefBestPickProgress: 0,
    chestOpened: null,
    seed: state.seed,
    configVersion: state.configVersion,
  };
}

/**
 * Records a finished RoundResult into MatchState and resolves R1-R7 tiebreaks.
 * Throws if the match is already finished.
 */
export function recordRoundResult(match: MatchState, result: RoundResult): MatchState {
  if (match.status === 'finished') {
    throw new Error(`recordRoundResult: match ${match.matchId} is already finished`);
  }

  const rounds = [...match.rounds, result];

  // R7: forfeit ends the match immediately with no tiebreak math.
  if (result.outcome === 'forfeit') {
    return {
      ...match,
      rounds,
      status: 'finished',
      winnerId: result.winnerId,
      decidedBy: 'forfeit',
    };
  }

  // After Round 1, always play Round 2 with swapped roles (R2).
  if (rounds.length === 1) {
    return {
      ...match,
      rounds,
      status: 'in_progress',
      currentRound: 2,
      winnerId: null,
      decidedBy: null,
    };
  }

  // After Round 2, check round wins (R3), then tiebreaks (R4, R5), else sudden death (R6).
  if (rounds.length === 2) {
    const r1 = rounds[0]!;
    const r2 = rounds[1]!;

    if (r1.winnerId !== r2.winnerId) {
      const bothThievesWon = r1.outcome === 'chest_opened' && r2.outcome === 'chest_opened';
      const bothGuardsWon =
        (r1.outcome === 'caught' || r1.outcome === 'timeout') &&
        (r2.outcome === 'caught' || r2.outcome === 'timeout');

      if (bothThievesWon) {
        // R4: fewer turns to open chest wins; R5: equal turns go straight to sudden death (R6).
        if (r1.turns !== r2.turns) {
          return {
            ...match,
            rounds,
            status: 'finished',
            winnerId: r1.turns < r2.turns ? r1.winnerId : r2.winnerId,
            decidedBy: 'faster_result',
          };
        }
        return {
          ...match,
          rounds,
          status: 'sudden_death',
          currentRound: 3,
          winnerId: null,
          decidedBy: null,
        };
      }

      if (bothGuardsWon) {
        // R4: fewer turns to catch wins (timeout and last-turn catch both count as maxTurns).
        if (r1.turns !== r2.turns) {
          return {
            ...match,
            rounds,
            status: 'finished',
            winnerId: r1.turns < r2.turns ? r1.winnerId : r2.winnerId,
            decidedBy: 'faster_result',
          };
        }
        // R5: lower Thief best pick progress allowed while playing Guard wins.
        if (r1.thiefBestPickProgress !== r2.thiefBestPickProgress) {
          return {
            ...match,
            rounds,
            status: 'finished',
            winnerId: r1.thiefBestPickProgress < r2.thiefBestPickProgress ? r1.winnerId : r2.winnerId,
            decidedBy: 'pick_progress',
          };
        }
        return {
          ...match,
          rounds,
          status: 'sudden_death',
          currentRound: 3,
          winnerId: null,
          decidedBy: null,
        };
      }

      // Defensive fallback if a synthetic test mixes outcomes in a 1-1 split.
      return {
        ...match,
        rounds,
        status: 'sudden_death',
        currentRound: 3,
        winnerId: null,
        decidedBy: null,
      };
    }

    return {
      ...match,
      rounds,
      status: 'finished',
      winnerId: r1.winnerId,
      decidedBy: 'round_wins',
    };
  }

  // After Round 3 (sudden death): round winner takes the match (R6).
  return {
    ...match,
    rounds,
    status: 'finished',
    winnerId: result.winnerId,
    decidedBy: 'sudden_death',
  };
}
