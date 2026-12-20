import { randomBytes } from 'node:crypto';
import type { WebSocket } from 'ws';
import type {
  Action,
  ChestId,
  ClientMessage,
  Coord,
  GameConfig,
  GameState,
  MatchState,
  PlayerId,
  RoomErrorCode,
  RoomPhase,
  ServerMessage,
} from '@lantern-heist/engine';

export interface SeatState {
  readonly playerId: PlayerId;
  readonly sessionToken: string;
  ws: WebSocket | null;
  connected: boolean;
  ready: boolean;
  afkStreak: number;
  /** Total grace milliseconds consumed this round (T5 cap: graceTotalSeconds). */
  graceUsedMs: number;
  graceTimer: ReturnType<typeof setTimeout> | null;
  graceStartedMs: number | null;
  graceEndsAtMs: number | null;
}

export interface RoomState {
  readonly room: string;
  readonly hostPlayerId: PlayerId;
  readonly seed: string;
  readonly config: GameConfig;
  status: RoomPhase;
  seats: Partial<Record<PlayerId, SeatState>>;
  match: MatchState | null;
  round: GameState | null;
  pendingActions: Partial<Record<PlayerId, Action>>;
  turnDeadlineMs: number | null;
  /** Remaining turn time while the room is paused for a disconnect grace period. */
  pausedTurnRemainingMs: number | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  revealTimer: ReturnType<typeof setTimeout> | null;
  nextRoundVotes: Set<PlayerId>;
  /** Seats that agreed to play another match once the current one is finished. */
  rematchVotes: Set<PlayerId>;
  /** Matches started in this room; keeps rematch seeds and matchIds unique. */
  matchCount: number;
  readonly seedFactory: () => string;
  lastActivityMs: number;
}

export interface RoomOperationError {
  readonly kind: 'error';
  readonly code: RoomErrorCode;
  readonly message: string;
}

export type CreateRoomResult =
  | { readonly kind: 'created'; readonly room: RoomState; readonly seat: SeatState }
  | RoomOperationError;
export type JoinResult =
  | { readonly kind: 'joined'; readonly room: RoomState; readonly seat: SeatState; readonly isFull: boolean }
  | { readonly kind: 'reconnected'; readonly room: RoomState; readonly seat: SeatState }
  | RoomOperationError;

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
const MAX_ROOM_CODE_ATTEMPTS = 32;
const VALID_CHESTS = new Set<string>(['A', 'B', 'C']);

export function normalizeRoomCode(raw: string): string | null {
  if (raw.length > 64) return null;
  const code = raw.trim().toUpperCase();
  return ROOM_CODE_RE.test(code) ? code : null;
}

export function generateRoomCode(): string {
  return [...randomBytes(6)].map((byte) => ROOM_CODE_ALPHABET[byte & 31]!).join('');
}

export function updateLobbyStatus(room: RoomState): void {
  if (room.match || room.round || room.status === 'closed') return;
  const p1 = room.seats.p1;
  const p2 = room.seats.p2;
  if (!p1 || !p2) {
    room.status = 'waiting_for_opponent';
  } else if (p1.connected && p2.connected && p1.ready && p2.ready) {
    room.status = 'ready_to_start';
  } else {
    room.status = 'waiting_for_players';
  }
}

export function setRoomReady(room: RoomState, playerId: PlayerId, ready: boolean): RoomOperationError | null {
  if (room.status === 'closed') {
    return { kind: 'error', code: 'room_closed', message: 'This room is closed.' };
  }
  if (room.match || room.round || room.status === 'starting' || room.status === 'ready' || room.status === 'paused') {
    return { kind: 'error', code: 'match_already_started', message: 'Readiness cannot change after the match starts.' };
  }

  const seat = room.seats[playerId];
  if (!seat || !seat.connected || !seat.ws) {
    return { kind: 'error', code: 'room_not_ready', message: 'Your player seat is not connected.' };
  }
  seat.ready = ready;
  room.lastActivityMs = Date.now();
  updateLobbyStatus(room);
  return null;
}

function isCoord(value: unknown): value is Coord {
  if (typeof value !== 'object' || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c['x'] === 'number' &&
    Number.isInteger(c['x']) &&
    typeof c['y'] === 'number' &&
    Number.isInteger(c['y'])
  );
}

function isValidChest(value: unknown): value is ChestId {
  return typeof value === 'string' && VALID_CHESTS.has(value);
}

function parseAction(value: unknown): Action | null {
  if (typeof value !== 'object' || value === null) return null;
  const obj = value as Record<string, unknown>;
  switch (obj['type']) {
    case 'wait':
      return { type: 'wait' };
    case 'lantern':
      return { type: 'lantern' };
    case 'pick':
      return isValidChest(obj['chest']) ? { type: 'pick', chest: obj['chest'] } : null;
    case 'decoy':
      return isValidChest(obj['chest']) ? { type: 'decoy', chest: obj['chest'] } : null;
    case 'move': {
      const path = obj['path'];
      if (!Array.isArray(path) || path.length === 0 || path.length > 8) return null;
      if (!path.every(isCoord)) return null;
      return { type: 'move', path: path.map((c) => ({ x: c.x, y: c.y })) };
    }
    default:
      return null;
  }
}

export function parseClientMessage(raw: string): ClientMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;

  switch (obj['type']) {
    case 'join': {
      if (typeof obj['room'] !== 'string') return null;
      const token = obj['sessionToken'];
      if (token !== undefined && (typeof token !== 'string' || token.length === 0 || token.length > 128)) return null;
      return token !== undefined
        ? { type: 'join', room: obj['room'], sessionToken: token }
        : { type: 'join', room: obj['room'] };
    }
    case 'create_room':
      return { type: 'create_room' };
    case 'set_ready':
      return typeof obj['ready'] === 'boolean' ? { type: 'set_ready', ready: obj['ready'] } : null;
    case 'start_match':
      return { type: 'start_match' };
    case 'lock': {
      const turn = obj['turn'];
      if (typeof turn !== 'number' || !Number.isInteger(turn) || turn < 1) return null;
      const action = parseAction(obj['action']);
      if (!action) return null;
      return { type: 'lock', turn, action };
    }
    case 'next_round':
      return { type: 'next_round' };
    case 'rematch':
      return { type: 'rematch' };
    case 'leave':
      return { type: 'leave' };
    default:
      return null;
  }
}

export function sendMessage(ws: WebSocket | null | undefined, message: ServerMessage): void {
  if (!ws || ws.readyState !== 1 /* WebSocket.OPEN */) return;
  ws.send(JSON.stringify(message));
}

export function clearRoomTimers(room: RoomState): void {
  if (room.turnTimer !== null) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }
  if (room.revealTimer !== null) {
    clearTimeout(room.revealTimer);
    room.revealTimer = null;
  }
  room.turnDeadlineMs = null;
}

export function clearGraceTimers(room: RoomState): void {
  for (const id of ['p1', 'p2'] as const) {
    const seat = room.seats[id];
    if (!seat) continue;
    if (seat.graceTimer !== null) {
      clearTimeout(seat.graceTimer);
      seat.graceTimer = null;
    }
    seat.graceStartedMs = null;
    seat.graceEndsAtMs = null;
  }
}

export class RoomManager {
  private readonly rooms = new Map<string, RoomState>();
  private readonly socketToSeat = new Map<WebSocket, { readonly room: string; readonly playerId: PlayerId }>();
  private readonly tokenToSeat = new Map<string, { readonly room: string; readonly playerId: PlayerId }>();
  private readonly expiredCodes = new Map<string, number>();
  private readonly defaultConfig: GameConfig;
  private readonly seedFactory: () => string;
  private readonly roomCodeFactory: () => string;

  constructor(
    defaultConfig: GameConfig,
    seedFactory: () => string = () => randomBytes(8).toString('hex'),
    roomCodeFactory: () => string = generateRoomCode,
  ) {
    this.defaultConfig = defaultConfig;
    this.seedFactory = seedFactory;
    this.roomCodeFactory = roomCodeFactory;
  }

  get size(): number {
    return this.rooms.size;
  }

  get(code: string): RoomState | undefined {
    return this.rooms.get(code);
  }

  getSeatBySocket(ws: WebSocket): { readonly room: RoomState; readonly seat: SeatState } | null {
    const ref = this.socketToSeat.get(ws);
    if (!ref) return null;
    const room = this.rooms.get(ref.room);
    if (!room) return null;
    const seat = room.seats[ref.playerId];
    if (!seat) return null;
    return { room, seat };
  }

  create(ws: WebSocket): CreateRoomResult {
    if (this.socketToSeat.has(ws)) {
      return { kind: 'error', code: 'already_joined', message: 'This connection already belongs to a room.' };
    }

    for (let attempt = 0; attempt < MAX_ROOM_CODE_ATTEMPTS; attempt++) {
      const code = normalizeRoomCode(this.roomCodeFactory());
      if (!code || this.rooms.has(code)) continue;

      const room = this.makeRoom(code);
      const seat = this.makeSeat('p1', ws);
      room.seats.p1 = seat;
      this.rooms.set(code, room);
      this.bindSeat(room, seat, ws);
      this.expiredCodes.delete(code);
      return { kind: 'created', room, seat };
    }

    return {
      kind: 'error',
      code: 'room_code_unavailable',
      message: 'Could not generate an available room code. Please try again.',
    };
  }

  join(rawCode: string, ws: WebSocket, sessionToken?: string): JoinResult {
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      return { kind: 'error', code: 'invalid_room_code', message: 'Invalid room code. Enter the six-character invitation code.' };
    }

    const binding = this.socketToSeat.get(ws);
    if (binding) {
      const boundRoom = this.rooms.get(binding.room);
      const boundSeat = boundRoom?.seats[binding.playerId];
      if (binding.room === code && boundSeat && boundSeat.sessionToken === sessionToken) {
        return { kind: 'reconnected', room: boundRoom!, seat: boundSeat };
      }
      return { kind: 'error', code: 'already_joined', message: 'This connection already belongs to a room.' };
    }

    const room = this.rooms.get(code);
    if (!room) {
      const expiry = this.expiredCodes.get(code);
      if (expiry !== undefined && expiry > Date.now()) {
        return { kind: 'error', code: 'room_expired', message: 'This room has expired.' };
      }
      this.expiredCodes.delete(code);
      return { kind: 'error', code: 'room_not_found', message: 'No room exists with that invitation code.' };
    }

    // A finished ('closed') room still accepts reconnects from its existing seats so
    // they can agree on a rematch; brand-new joins are rejected below.
    if (sessionToken !== undefined) {
      const tokenRef = this.tokenToSeat.get(sessionToken);
      if (!tokenRef || tokenRef.room !== code) {
        return { kind: 'error', code: 'invalid_reconnect_token', message: 'Reconnect token is invalid for this room.' };
      }

      const existing = room.seats[tokenRef.playerId];
      if (!existing || existing.sessionToken !== sessionToken) {
        return { kind: 'error', code: 'invalid_reconnect_token', message: 'Reconnect token is no longer valid.' };
      }
      if (existing.ws && existing.ws !== ws) {
        this.socketToSeat.delete(existing.ws);
        try {
          existing.ws.close(4000, 'Replaced by reconnect');
        } catch {
          // Ignore a stale socket close failure.
        }
      }
      existing.ws = ws;
      existing.connected = true;
      this.socketToSeat.set(ws, { room: code, playerId: existing.playerId });
      room.lastActivityMs = Date.now();
      updateLobbyStatus(room);
      return { kind: 'reconnected', room, seat: existing };
    }

    if (room.status === 'closed') {
      return { kind: 'error', code: 'room_closed', message: 'This room is closed.' };
    }

    if (room.seats.p2) {
      return { kind: 'error', code: 'room_full', message: 'This room already has two players.' };
    }

    const seat = this.makeSeat('p2', ws);
    room.seats.p2 = seat;
    this.bindSeat(room, seat, ws);
    room.lastActivityMs = Date.now();
    updateLobbyStatus(room);
    const isFull = Boolean(room.seats.p1 && room.seats.p2);
    return { kind: 'joined', room, seat, isFull };
  }

  private makeRoom(code: string): RoomState {
    return {
      room: code,
      hostPlayerId: 'p1',
      seed: this.seedFactory(),
      config: this.defaultConfig,
      status: 'waiting_for_opponent',
      seats: {},
      match: null,
      round: null,
      pendingActions: {},
      turnDeadlineMs: null,
      pausedTurnRemainingMs: null,
      turnTimer: null,
      revealTimer: null,
      nextRoundVotes: new Set(),
      rematchVotes: new Set(),
      matchCount: 0,
      seedFactory: this.seedFactory,
      lastActivityMs: Date.now(),
    };
  }

  private makeSeat(playerId: PlayerId, ws: WebSocket): SeatState {
    let sessionToken = randomBytes(16).toString('hex');
    while (this.tokenToSeat.has(sessionToken)) sessionToken = randomBytes(16).toString('hex');
    return {
      playerId,
      sessionToken,
      ws,
      connected: true,
      ready: false,
      afkStreak: 0,
      graceUsedMs: 0,
      graceTimer: null,
      graceStartedMs: null,
      graceEndsAtMs: null,
    };
  }

  private bindSeat(room: RoomState, seat: SeatState, ws: WebSocket): void {
    this.socketToSeat.set(ws, { room: room.room, playerId: seat.playerId });
    this.tokenToSeat.set(seat.sessionToken, { room: room.room, playerId: seat.playerId });
  }

  private removeRoom(code: string, room: RoomState, expiredAtMs: number): void {
    clearRoomTimers(room);
    clearGraceTimers(room);
    for (const playerId of ['p1', 'p2'] as const) {
      const seat = room.seats[playerId];
      if (!seat) continue;
      this.tokenToSeat.delete(seat.sessionToken);
      if (seat.ws) {
        this.socketToSeat.delete(seat.ws);
        try {
          seat.ws.close(1000, 'Room expired');
        } catch {
          // Ignore a stale socket close failure.
        }
      }
    }
    this.rooms.delete(code);
    this.expiredCodes.set(code, expiredAtMs);
  }

  detach(ws: WebSocket): { readonly room: RoomState; readonly seat: SeatState } | null {
    const ref = this.socketToSeat.get(ws);
    if (!ref) return null;
    this.socketToSeat.delete(ws);
    const room = this.rooms.get(ref.room);
    if (!room) return null;
    const seat = room.seats[ref.playerId];
    if (!seat) return null;
    if (seat.ws === ws) {
      seat.ws = null;
      seat.connected = false;
      updateLobbyStatus(room);
    }
    room.lastActivityMs = Date.now();
    return { room, seat };
  }

  releaseLobbySeat(ws: WebSocket): RoomState | null {
    const ref = this.socketToSeat.get(ws);
    if (!ref || ref.playerId !== 'p2') return null;
    const room = this.rooms.get(ref.room);
    const seat = room?.seats.p2;
    if (!room || !seat || seat.ws !== ws || room.match || room.round) return null;

    this.socketToSeat.delete(ws);
    this.tokenToSeat.delete(seat.sessionToken);
    seat.ws = null;
    seat.connected = false;
    delete room.seats.p2;
    room.lastActivityMs = Date.now();
    updateLobbyStatus(room);
    return room;
  }

  closeAll(): void {
    for (const room of this.rooms.values()) {
      clearRoomTimers(room);
      clearGraceTimers(room);
      for (const id of ['p1', 'p2'] as const) {
        const ws = room.seats[id]?.ws;
        if (ws) {
          try {
            ws.close();
          } catch {
            // ignore
          }
        }
      }
    }
    this.rooms.clear();
    this.socketToSeat.clear();
    this.tokenToSeat.clear();
    this.expiredCodes.clear();
  }

  reapIdle(nowMs: number, maxIdleMs: number): number {
    let removed = 0;
    for (const [code, expiry] of this.expiredCodes) {
      if (expiry <= nowMs) this.expiredCodes.delete(code);
    }
    for (const [code, room] of this.rooms.entries()) {
      const bothDisconnected = !room.seats.p1?.connected && !room.seats.p2?.connected;
      const stale = nowMs - room.lastActivityMs >= maxIdleMs;
      if ((room.status === 'closed' && stale) || (bothDisconnected && stale)) {
        this.removeRoom(code, room, nowMs + Math.max(60_000, maxIdleMs));
        removed++;
      }
    }
    return removed;
  }
}
