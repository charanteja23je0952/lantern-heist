import {
  createForfeitResult,
  createMatch,
  createRound,
  nextRoundSeed,
  otherPlayer,
  recordRoundResult,
  resolveTurn,
  rolesForRound,
  viewFor,
  type Action,
  type GameState,
  type MatchState,
  type PlayerId,
  type ReplayPayload,
  type Role,
  type ServerMessage,
  type View,
} from '@lantern-heist/engine';
import {
  clearGraceTimers,
  clearRoomTimers,
  sendMessage,
  updateLobbyStatus,
  type RoomOperationError,
  type RoomState,
  type SeatState,
} from './rooms.js';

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

/**
 * MatchState as it may cross the wire. The seed deterministically regenerates the
 * full map — including tiles hidden by fog of war — so it stays server-side only.
 */
export function publicMatch(match: MatchState): MatchState {
  return { ...match, seed: '' };
}

function earliestGraceRemainingMs(room: RoomState): number | null {
  const now = Date.now();
  let earliest: number | null = null;
  for (const id of ['p1', 'p2'] as const) {
    const seat = room.seats[id];
    if (seat?.graceEndsAtMs != null) {
      const remaining = Math.max(0, seat.graceEndsAtMs - now);
      earliest = earliest === null ? remaining : Math.min(earliest, remaining);
    }
  }
  return earliest;
}

export function roomStatusMessage(room: RoomState): ServerMessage {
  const graceRemainingMs = room.status === 'paused' ? earliestGraceRemainingMs(room) : null;
  const players = (['p1', 'p2'] as const).flatMap((playerId) => {
    const seat = room.seats[playerId];
    return seat
      ? [{ playerId, isHost: room.hostPlayerId === playerId, connected: seat.connected, ready: seat.ready }]
      : [];
  });
  return {
    type: 'room_status',
    room: room.room,
    status: room.status,
    hostPlayerId: room.hostPlayerId,
    players,
    ...(room.turnDeadlineMs !== null ? { turnDeadlineMs: room.turnDeadlineMs } : {}),
    ...(graceRemainingMs !== null ? { graceRemainingMs } : {}),
    nextRoundVotes: [...room.nextRoundVotes],
    rematchVotes: [...room.rematchVotes],
  };
}

export function broadcastRoomStatus(room: RoomState): void {
  broadcast(room, roomStatusMessage(room));
}

export function sendViewToPlayer(room: RoomState, playerId: PlayerId): void {
  const round = room.round;
  const seat = room.seats[playerId];
  if (!round || !seat) return;
  const sanitized = viewFor(round, roleOf(round, playerId), room.config);
  const view: View = {
    ...sanitized,
    self: { ...sanitized.self, lockedIn: room.pendingActions[playerId] !== undefined },
  };
  sendMessage(seat.ws, { type: 'view', view });
}

export function sendViewsToAll(room: RoomState): void {
  sendViewToPlayer(room, 'p1');
  sendViewToPlayer(room, 'p2');
}

export function startTurnTimer(room: RoomState): void {
  clearRoomTimers(room);
  if (!room.round || room.round.phase !== 'active' || room.status !== 'ready') return;

  const durationMs =
    room.pausedTurnRemainingMs ?? Math.max(50, Math.round(room.config.turnSeconds * 1000));
  room.pausedTurnRemainingMs = null;
  room.turnDeadlineMs = Date.now() + durationMs;
  broadcastRoomStatus(room);

  room.turnTimer = setTimeout(() => {
    room.turnTimer = null;
    resolveCurrentTurn(room, true);
  }, durationMs);
}

export function startMatchInRoom(room: RoomState, playerId: PlayerId): RoomOperationError | null {
  if (room.status === 'closed') {
    return { kind: 'error', code: 'room_closed', message: 'This room is closed.' };
  }
  if (playerId !== room.hostPlayerId) {
    return { kind: 'error', code: 'not_host', message: 'Only the room host can start the match.' };
  }
  if (room.match || room.round || room.status === 'starting' || room.status === 'ready' || room.status === 'paused') {
    return { kind: 'error', code: 'match_already_started', message: 'The match has already started.' };
  }
  const p1 = room.seats.p1;
  const p2 = room.seats.p2;
  if (
    room.status !== 'ready_to_start' ||
    !p1 || !p2 ||
    !p1.connected || !p2.connected ||
    !p1.ready || !p2.ready
  ) {
    return { kind: 'error', code: 'room_not_ready', message: 'Both players must be connected and Ready before the host can start.' };
  }

  room.status = 'starting';
  room.matchCount = 1;
  const match = createMatch({ seed: room.seed, matchId: `room-${room.room}-match-${room.matchCount}` });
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
  room.rematchVotes.clear();
  room.status = 'ready';
  room.lastActivityMs = Date.now();
  resetSeatProgress(room);

  broadcast(room, { type: 'match', match: publicMatch(match) });
  sendViewsToAll(room);
  pauseForDisconnectedSeats(room);
  return null;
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
  // The paused remainder belonged to the turn that just resolved; the next turn
  // gets a fresh clock when the room resumes.
  room.pausedTurnRemainingMs = null;
  sendViewsToAll(room);

  if (next.phase === 'finished' && next.result && room.match) {
    room.match = recordRoundResult(room.match, next.result);
    if (room.match.status === 'finished') {
      room.status = 'closed';
    }
    broadcast(room, { type: 'match', match: publicMatch(room.match) });
    const replay = buildReplay(next);
    if (replay) {
      broadcast(room, { type: 'replay', replay });
    }
    broadcastRoomStatus(room);
    return;
  }

  // AFK forfeit (T8): afkLimit consecutive timeouts ends the match for that player.
  if (next.phase === 'active') {
    const afkSeat = (['p1', 'p2'] as const).find(
      (id) => (room.seats[id]?.afkStreak ?? 0) >= room.config.afkLimit,
    );
    if (afkSeat) {
      forfeitPlayer(room, afkSeat);
      return;
    }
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
  if (!round || round.phase !== 'active') return false;
  // 'paused' means a disconnect grace period froze the turn clock; locks still count.
  if (room.status !== 'ready' && room.status !== 'paused') return false;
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

export function requestNextRound(room: RoomState, playerId: PlayerId): RoomOperationError | null {
  const match = room.match;
  const round = room.round;
  if (!match || !round || round.phase !== 'finished' || match.status === 'finished') {
    return { kind: 'error', code: 'action_rejected', message: 'The next round is not available right now.' };
  }

  room.nextRoundVotes.add(playerId);
  room.lastActivityMs = Date.now();

  if (room.nextRoundVotes.size < 2) {
    broadcastRoomStatus(room);
    return null;
  }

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
  resetSeatProgress(room);

  broadcast(room, { type: 'match', match: publicMatch(match) });
  sendViewsToAll(room);
  pauseForDisconnectedSeats(room);
  return null;
}

/**
 * Records one player's wish to play another match. Once both seats have voted,
 * starts a fresh match in the same room: new seed, alternating starting roles,
 * and every piece of round/match state reset.
 */
export function requestRematch(room: RoomState, playerId: PlayerId): RoomOperationError | null {
  const match = room.match;
  if (!match || match.status !== 'finished' || room.status !== 'closed') {
    return { kind: 'error', code: 'action_rejected', message: 'A rematch is only available after the match ends.' };
  }

  room.rematchVotes.add(playerId);
  room.lastActivityMs = Date.now();

  if (room.rematchVotes.size < 2) {
    broadcastRoomStatus(room);
    return null;
  }

  startRematch(room);
  return null;
}

function startRematch(room: RoomState): void {
  const previous = room.match;
  if (!previous) return;
  room.matchCount += 1;
  const seed = `${room.seedFactory()}/match-${room.matchCount}`;
  const match = createMatch({
    seed,
    matchId: `room-${room.room}-match-${room.matchCount}`,
    // Alternate who starts as Thief compared with the previous match.
    firstThiefId: otherPlayer(previous.firstThiefId),
  });
  const roles = rolesForRound(match, 1);
  const round = createRound({
    seed: nextRoundSeed(match, 1),
    roundNumber: 1,
    config: room.config,
    thiefId: roles.thiefId,
    guardId: roles.guardId,
  });

  clearRoomTimers(room);
  clearGraceTimers(room);
  room.match = match;
  room.round = round;
  room.pendingActions = {};
  room.nextRoundVotes.clear();
  room.rematchVotes.clear();
  room.status = 'ready';
  room.lastActivityMs = Date.now();
  resetSeatProgress(room);

  broadcast(room, { type: 'match', match: publicMatch(match) });
  sendViewsToAll(room);
  pauseForDisconnectedSeats(room);
}

/** Starts grace for any seat that is already disconnected; otherwise starts the turn clock. */
function pauseForDisconnectedSeats(room: RoomState): void {
  for (const id of ['p1', 'p2'] as const) {
    const seat = room.seats[id];
    if (seat && !seat.connected) {
      onSeatDisconnected(room, seat);
    }
  }
  if (room.status === 'ready') {
    startTurnTimer(room);
  }
}

function resetSeatProgress(room: RoomState): void {
  for (const id of ['p1', 'p2'] as const) {
    const seat = room.seats[id];
    if (!seat) continue;
    seat.afkStreak = 0;
    seat.graceUsedMs = 0;
  }
}

function pauseTurnClock(room: RoomState): void {
  if (room.turnTimer !== null) {
    room.pausedTurnRemainingMs = room.turnDeadlineMs !== null
      ? Math.max(0, room.turnDeadlineMs - Date.now())
      : null;
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  room.turnDeadlineMs = null;
}

function anySeatInGrace(room: RoomState): boolean {
  return room.seats.p1?.graceTimer != null || room.seats.p2?.graceTimer != null;
}

/** Ends the round as a forfeit for `playerId` (R7) and closes the room. */
export function forfeitPlayer(room: RoomState, playerId: PlayerId): void {
  const round = room.round;
  if (!round || round.phase !== 'active') return;

  const result = createForfeitResult(round, playerId);
  const finished = { ...round, phase: 'finished' as const, result };
  room.round = finished;
  room.pendingActions = {};
  if (room.match) {
    room.match = recordRoundResult(room.match, result);
  }
  room.status = 'closed';
  room.lastActivityMs = Date.now();
  clearRoomTimers(room);
  clearGraceTimers(room);

  sendViewsToAll(room);
  if (room.match) {
    broadcast(room, { type: 'match', match: publicMatch(room.match) });
  }
  const replay = buildReplay(finished);
  if (replay) {
    broadcast(room, { type: 'replay', replay });
  }
  broadcastRoomStatus(room);
}

function expireGrace(room: RoomState, seat: SeatState): void {
  if (room.round?.phase === 'active') {
    forfeitPlayer(room, seat.playerId);
    return;
  }
  // Round already over: just release the pause if nobody else is in grace.
  if (!anySeatInGrace(room) && room.status === 'paused') {
    room.status = 'ready';
    startTurnTimer(room);
  }
  broadcastRoomStatus(room);
}

/**
 * Called when a seat's socket closes. During an active round the turn clock
 * pauses and a grace timer starts (T5): graceSeconds per disconnect, capped by
 * graceTotalSeconds per round. Expiry forfeits the disconnected player (R7).
 */
export function onSeatDisconnected(room: RoomState, seat: SeatState): void {
  const round = room.round;
  if (!round || round.phase !== 'active') {
    updateLobbyStatus(room);
    broadcastRoomStatus(room);
    return;
  }
  if (room.status !== 'ready' && room.status !== 'paused') return;
  if (seat.graceTimer !== null) return;

  pauseTurnClock(room);
  room.status = 'paused';

  const perDisconnectMs = Math.max(0, Math.round(room.config.graceSeconds * 1000));
  const totalRemainingMs = Math.max(0, Math.round(room.config.graceTotalSeconds * 1000) - seat.graceUsedMs);
  const graceMs = Math.min(perDisconnectMs, totalRemainingMs);
  if (graceMs <= 0) {
    forfeitPlayer(room, seat.playerId);
    return;
  }

  const now = Date.now();
  seat.graceStartedMs = now;
  seat.graceEndsAtMs = now + graceMs;
  seat.graceTimer = setTimeout(() => {
    seat.graceTimer = null;
    const usedMs = seat.graceEndsAtMs !== null && seat.graceStartedMs !== null
      ? seat.graceEndsAtMs - seat.graceStartedMs
      : 0;
    seat.graceUsedMs += usedMs;
    seat.graceStartedMs = null;
    seat.graceEndsAtMs = null;
    expireGrace(room, seat);
  }, graceMs);
  seat.graceTimer.unref?.();

  broadcastRoomStatus(room);
}

/**
 * Called when a seat rejoins with its sessionToken. Cancels the grace timer,
 * banks the consumed grace, and resumes the turn clock once nobody is in grace.
 */
export function onSeatReconnected(room: RoomState, seat: SeatState): void {
  if (seat.graceTimer !== null) {
    clearTimeout(seat.graceTimer);
    seat.graceTimer = null;
    if (seat.graceStartedMs !== null && seat.graceEndsAtMs !== null) {
      const grantedMs = seat.graceEndsAtMs - seat.graceStartedMs;
      const elapsedMs = Math.max(0, Date.now() - seat.graceStartedMs);
      seat.graceUsedMs += Math.min(grantedMs, elapsedMs);
    }
    seat.graceStartedMs = null;
    seat.graceEndsAtMs = null;
  }

  updateLobbyStatus(room);
  if (room.status === 'paused' && !anySeatInGrace(room)) {
    room.status = 'ready';
    startTurnTimer(room);
  }
  broadcastRoomStatus(room);
}
