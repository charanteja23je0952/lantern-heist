export * from './config.js';
export type * from './types.js';
export {
  createRound,
  createMatch,
  createForfeitResult,
  nextRoundSeed,
  otherPlayer,
  recordRoundResult,
  rolesForRound,
  type CreateMatchOptions,
  type CreateRoundOptions,
} from './match.js';
export {
  bestPickProgress,
  manhattan,
  reachableTiles,
  resolveTurn,
  sanitizeAction,
  sectorOf,
} from './resolve.js';
export { viewFor } from './view.js';
export {
  bfsDistances,
  coordEquals,
  coordKey,
  findPath,
  gridDistance,
  inBounds,
  isNextTo,
  isWalkable,
  neighbours,
  pathDistance,
  pathForMove,
  shortestPath,
  tileAt,
  walkableNeighbours,
} from './pathing.js';
export type { DistanceMap, TileGrid } from './pathing.js';
export { createRng, hashSeed, roundSeed } from './rng.js';
export type { Rng } from './rng.js';

import type { CreateLocalSession, LocalSession, LocalSessionOptions } from './types.js';

/**
 * Vs-bot local session wires engine + bots together; implement in client/src/net/localSession.ts
 * (or a separate adapter) to keep @lantern-heist/engine free of bot dependencies.
 */
export const createLocalSession: CreateLocalSession = (
  _options: LocalSessionOptions,
): LocalSession => {
  throw new Error('createLocalSession is not implemented yet');
};
