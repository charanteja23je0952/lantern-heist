import {
  createMatch,
  createRound,
  nextRoundSeed,
  recordRoundResult,
  resolveTurn,
  rolesForRound,
  viewFor,
  type Action,
  type GameState,
  type PlayerId,
  type ReplayPayload,
  type Role,
  type ServerMessage,
} from '@lantern-heist/engine';
import { clearRoomTimers, sendMessage, type RoomState } from './rooms.js';

function roleOf(round: GameState, playerId: PlayerId): Role {
  return round.players.thief.id === playerId ? 'thief' : 'guard';
}

export function buildReplay(round: GameState): ReplayPayload | null {
  if (round.phase !== 'finished' || !round.result) return null;
  return {
    configVersion: round.configVersion,
    seed: round.seed,
    mapId: round.mapId,
    roundNumber: round.roundNumber,
    thiefId: round.players.thief.id,
    guardId: round.players.guard.id,
    tiles: round.tiles,
    chests: round.chests,
    turns: round.history,
    result: round.result,
  };
}

export function broadcast(room: RoomState, message: ServerMessage): void {
  sendMessage(room.seats.p1?.ws, message);
  sendMessage(room.seats.p2?.ws, message);
}

export function broadcastRoomStatus(room: RoomState): void {
  const message: ServerMessage =
    room.turnDeadlineMs !== null
      ? { type: 'room_status', room: room.room, status: room.status, turnDeadlineMs: room.turnDeadlineMs }
      : { type: 'room_status', room: room.room, status: room.status };
  broadcast(room, message);
}

export function sendViewToPlayer(room: RoomState, playerId: PlayerId): void {
  const round = room.round;
  const seat = room.seats[playerId];
  if (!round || !seat) return;
  const view = viewFor(round, roleOf(round, playerId), room.config);
  sendMessage(seat.ws, { type: 'view', view });
}

export function sendViewsToAll(room: RoomState): void {
  sendViewToPlayer(room, 'p1');
  sendViewToPlayer(room, 'p2');
}

export function startTurnTimer(room: RoomState): void {
  clearRoomTimers(room);
  if (!room.round || room.round.phase !== 'active' || room.status !== 'ready') return;

  const durationMs = Math.max(50, Math.round(room.config.turnSeconds * 1000));
  room.turnDeadlineMs = Date.now() + durationMs;
  broadcastRoomStatus(room);

  room.turnTimer = setTimeout(() => {
    room.turnTimer = null;
    resolveCurrentTurn(room, true);
  }, durationMs);
}

export function startMatchInRoom(room: RoomState): void {
  if (room.match) return;
  const match = createMatch({ seed: room.seed, matchId: `room-${room.room}-${room.seed}` });
  const roles = rolesForRound(match, 1);
  const round = createRound({
    seed: nextRoundSeed(match, 1),
    roundNumber: 1,
    config: room.config,
    thiefId: roles.thiefId,
    guardId: roles.guardId,
  });

  room.match = match;
  room.round = round;
  room.pendingActions = {};
  room.nextRoundVotes.clear();
  room.status = 'ready';
  room.lastActivityMs = Date.now();

  broadcast(room, { type: 'match', match });
  sendViewsToAll(room);
  startTurnTimer(room);
}

export function resolveCurrentTurn(room: RoomState, fromTimer: boolean): void {
  const round = room.round;
  if (!round || round.phase !== 'active') return;

  clearRoomTimers(room);

  const p1Action: Action = room.pendingActions.p1 ?? { type: 'wait' };
  const p2Action: Action = room.pendingActions.p2 ?? { type: 'wait' };
  if (fromTimer) {
    if (!room.pendingActions.p1 && room.seats.p1) room.seats.p1.afkStreak++;
    if (!room.pendingActions.p2 && room.seats.p2) room.seats.p2.afkStreak++;
  }
  room.pendingActions = {};
  room.lastActivityMs = Date.now();

  const thiefAction = round.players.thief.id === 'p1' ? p1Action : p2Action;
  const guardAction = round.players.guard.id === 'p1' ? p1Action : p2Action;

  const next = resolveTurn(round, thiefAction, guardAction, room.config);
  room.round = next;
  sendViewsToAll(room);

  if (next.phase === 'finished' && next.result && room.match) {
    room.match = recordRoundResult(room.match, next.result);
    if (room.match.status === 'finished') {
      room.status = 'closed';
    }
    broadcast(room, { type: 'match', match: room.match });
    const replay = buildReplay(next);
    if (replay) {
      broadcast(room, { type: 'replay', replay });
    }
    broadcastRoomStatus(room);
    return;
  }

  // Reveal pause before starting the next turn clock.
  broadcastRoomStatus(room);
  const revealMs = Math.max(0, Math.round(room.config.revealMs));
  room.revealTimer = setTimeout(() => {
    room.revealTimer = null;
    startTurnTimer(room);
  }, revealMs);
}

export function submitLock(room: RoomState, playerId: PlayerId, turn: number, action: Action): boolean {
  const round = room.round;
  if (!round || room.status !== 'ready' || round.phase !== 'active') return false;
  if (room.revealTimer !== null) return false;
  if (turn !== round.turn) return false;
  if (room.pendingActions[playerId] !== undefined) return false;

  const seat = room.seats[playerId];
  if (seat) seat.afkStreak = 0;

  room.pendingActions[playerId] = action;
  room.lastActivityMs = Date.now();

  if (room.pendingActions.p1 !== undefined && room.pendingActions.p2 !== undefined) {
    resolveCurrentTurn(room, false);
  }
  return true;
}

export function requestNextRound(room: RoomState, playerId: PlayerId): boolean {
  const match = room.match;
  const round = room.round;
  if (!match || !round || round.phase !== 'finished' || match.status === 'finished') return false;

  room.nextRoundVotes.add(playerId);
  room.lastActivityMs = Date.now();

  if (room.nextRoundVotes.size < 2) return true;

  const nextRoundNumber = match.currentRound;
  const roles = rolesForRound(match, nextRoundNumber);
  const prevLayout = round.mapId.split('/')[0];
  const nextRound = createRound({
    seed: nextRoundSeed(match, nextRoundNumber),
    roundNumber: nextRoundNumber,
    config: room.config,
    thiefId: roles.thiefId,
    guardId: roles.guardId,
    ...(prevLayout ? { excludeLayoutId: prevLayout } : {}),
  });

  room.round = nextRound;
  room.pendingActions = {};
  room.nextRoundVotes.clear();
  room.status = 'ready';

  broadcast(room, { type: 'match', match });
  sendViewsToAll(room);
  startTurnTimer(room);
  return true;
}
