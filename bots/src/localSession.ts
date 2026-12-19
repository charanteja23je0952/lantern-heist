/**
 * Vs-bot local session (contract: engine/src/types.ts, LocalSession).
 *
 * Wires engine + bots together for the browser's local mode. The human is
 * always player 'p1' and the bot 'p2'; which of them is Thief each round comes
 * from the match's seeded role assignment (R2 coin flip, R6 sudden death).
 *
 * Hidden-information rule (V1): the bot only ever sees viewFor(state, botRole)
 * and chooses BEFORE the human's action is applied, so it cannot react to or
 * leak the human's move.
 */

import {
  createMatch,
  createRound,
  nextRoundSeed,
  otherPlayer,
  recordRoundResult,
  resolveTurn,
  rolesForRound,
  viewFor,
  type Action,
  type CreateLocalSession,
  type GameState,
  type LocalSession,
  type LocalSessionOptions,
  type MatchState,
  type ReplayPayload,
  type Role,
  type View,
} from '@lantern-heist/engine';
import { createBot, type Bot } from './index.js';

function layoutIdOf(mapId: string): string {
  return mapId.split('/')[0] ?? mapId;
}

export const createLocalSession: CreateLocalSession = (options: LocalSessionOptions): LocalSession => {
  const matchSeed = options.seed ?? `local-${Date.now()}`;

  // The match's seeded coin flip picks which player is Thief in round 1. The
  // human's chosen role decides which player id they take: p1 is always the
  // human, p2 always the bot.
  let match: MatchState = createMatch({ seed: matchSeed });
  let humanPlayerId = options.humanRole === 'thief' ? match.firstThiefId : otherPlayer(match.firstThiefId);

  let state: GameState;
  let bot: Bot;
  let humanRole: Role;
  let roundRecorded = false;

  const botRole = (): Role => (humanRole === 'thief' ? 'guard' : 'thief');

  function startRound(roundNumber: number, excludeLayoutId?: string): void {
    const roles = rolesForRound(match, roundNumber);
    const roundSeedStr = nextRoundSeed(match, roundNumber);
    state = createRound({
      seed: roundSeedStr,
      roundNumber,
      thiefId: roles.thiefId,
      guardId: roles.guardId,
      excludeLayoutId,
    });
    humanRole = roles.thiefId === humanPlayerId ? 'thief' : 'guard';
    // steadyPick: a human opponent does not randomly abandon a pick chain.
    bot = createBot(options.botId, `${roundSeedStr}/bot-${options.botId}`, { steadyPick: true });
    roundRecorded = false;
  }

  startRound(1);

  function view(): View {
    return viewFor(state, humanRole);
  }

  function noteRoundEnd(): void {
    if (state.phase === 'finished' && !roundRecorded && state.result !== null) {
      match = recordRoundResult(match, state.result);
      roundRecorded = true;
    }
  }

  return {
    getView(): View {
      return view();
    },

    submitAction(action: Action): View {
      if (state.phase !== 'active') return view();
      // The bot commits from its own view before the human's action exists.
      const botAction = bot.chooseAction(viewFor(state, botRole()));
      const thiefAction = botRole() === 'thief' ? botAction : action;
      const guardAction = botRole() === 'guard' ? botAction : action;
      state = resolveTurn(state, thiefAction, guardAction);
      noteRoundEnd();
      return view();
    },

    getReplay(): ReplayPayload | null {
      if (state.result === null) return null;
      return {
        configVersion: state.configVersion,
        seed: state.seed,
        mapId: state.mapId,
        roundNumber: state.roundNumber,
        thiefId: state.players.thief.id,
        guardId: state.players.guard.id,
        tiles: state.tiles,
        chests: state.chests,
        turns: state.history,
        result: state.result,
      };
    },

    getMatchState(): MatchState {
      return match;
    },

    nextRound(): View {
      if (match.status === 'finished') {
        throw new Error('createLocalSession: match is finished; call restart() instead');
      }
      startRound(match.currentRound, layoutIdOf(state.mapId));
      return view();
    },

    restart(seed?: string): View {
      match = createMatch({ seed: seed ?? matchSeed });
      humanPlayerId = options.humanRole === 'thief' ? match.firstThiefId : otherPlayer(match.firstThiefId);
      startRound(1);
      return view();
    },
  };
};
