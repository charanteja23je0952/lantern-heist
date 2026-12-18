
export * from './config.js';
export type * from './types.js';

import type {
  Action,
  CreateLocalSession,
  GameState,
  LocalSession,
  LocalSessionOptions,
  MatchState,
  Role,
  View,
} from './types.js';

import type { GameConfig } from './config.js';

/**
 * Options for creating a round.
 */
export interface CreateRoundOptions {
  readonly seed: string;
  readonly roundNumber?: number;
  readonly config?: GameConfig;
}

/**
 * Options for creating a match.
 */
export interface CreateMatchOptions {
  readonly seed: string;
  readonly matchId?: string;
}

/**
 * Creates a new game round.
 * Implementation will be added by A.
 */
export function createRound(_options: CreateRoundOptions): GameState {
  throw new Error('createRound is not implemented yet');
}

/**
 * Resolves both players' actions and returns the next state.
 */
export function resolveTurn(
  _state: GameState,
  _thiefAction: Action,
  _guardAction: Action,
): GameState {
  throw new Error('resolveTurn is not implemented yet');
}

/**
 * Produces a sanitised view for the specified player.
 */
export function viewFor(_state: GameState, _role: Role): View {
  throw new Error('viewFor is not implemented yet');
}

/**
 * Creates a new match.
 */
export function createMatch(_options: CreateMatchOptions): MatchState {
  throw new Error('createMatch is not implemented yet');
}

/**
 * Creates a local human-vs-bot session.
 */
export const createLocalSession: CreateLocalSession = (
  _options: LocalSessionOptions,
): LocalSession => {
  throw new Error('createLocalSession is not implemented yet');
};
