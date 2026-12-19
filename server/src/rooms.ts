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
  RoomPhase,
  ServerMessage,
} from '@lantern-heist/engine';

export interface SeatState {
  readonly playerId: PlayerId;
  readonly sessionToken: string;
  ws: WebSocket | null;
  connected: boolean;
  afkStreak: number;
  /** Total grace milliseconds consumed this round (T5 cap: graceTotalSeconds). */
  graceUsedMs: number;
  graceTimer: ReturnType<typeof setTimeout> | null;
  graceStartedMs: number | null;
  graceEndsAtMs: number | null;
}

export interface RoomState {
  readonly room: string;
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
  lastActivityMs: number;
}

export type JoinResult =
  | { readonly kind: 'joined'; readonly room: RoomState; readonly seat: SeatState; readonly isFull: boolean }
  | { readonly kind: 'rejoined'; readonly room: RoomState; readonly seat: SeatState }
  | { readonly kind: 'error'; readonly message: string };

const ROOM_CODE_RE = /^[A-Z0-9]{4,8}$/;
const VALID_CHESTS = new Set<string>(['A', 'B', 'C']);

export function normalizeRoomCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return ROOM_CODE_RE.test(code) ? code : null;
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
      if (token !== undefined && typeof token !== 'string') return null;
      return token !== undefined
        ? { type: 'join', room: obj['room'], sessionToken: token }
        : { type: 'join', room: obj['room'] };
    }
    case 'lock': {
      const turn = obj['turn'];
      if (typeof turn !== 'number' || !Number.isInteger(turn) || turn < 1) return null;
      const action = parseAction(obj['action']);
      if (!action) return null;
      return { type: 'lock', turn, action };
    }
    case 'next_round':
      return { type: 'next_round' };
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
  private readonly defaultConfig: GameConfig;
  private readonly seedFactory: () => string;

  constructor(defaultConfig: GameConfig, seedFactory: () => string = () => randomBytes(8).toString('hex')) {
    this.defaultConfig = defaultConfig;
    this.seedFactory = seedFactory;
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

  join(rawCode: string, ws: WebSocket, sessionToken?: string): JoinResult {
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      return { kind: 'error', message: 'Invalid room code. Use 4 to 8 letters or digits.' };
    }

    // Detach if the same socket was previously bound elsewhere.
    this.detach(ws);

    let room = this.rooms.get(code);
    if (!room) {
      room = {
        room: code,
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
        lastActivityMs: Date.now(),
      };
      this.rooms.set(code, room);
    }

    room.lastActivityMs = Date.now();

    // Check reconnect token first.
    if (sessionToken) {
      for (const playerId of ['p1', 'p2'] as const) {
        const existing = room.seats[playerId];
        if (existing && existing.sessionToken === sessionToken) {
          if (existing.ws && existing.ws !== ws) {
            this.socketToSeat.delete(existing.ws);
            try {
              existing.ws.close(4000, 'Replaced by reconnect');
            } catch {
              // ignore closing error on stale socket
            }
          }
          existing.ws = ws;
          existing.connected = true;
          this.socketToSeat.set(ws, { room: code, playerId });
          return { kind: 'rejoined', room, seat: existing };
        }
      }
    }

    if (room.status === 'closed') {
      return { kind: 'error', message: 'Room is closed.' };
    }

    const openSlot: PlayerId | null = !room.seats.p1 ? 'p1' : !room.seats.p2 ? 'p2' : null;
    if (!openSlot) {
      return { kind: 'error', message: 'Room is full.' };
    }

    const seat: SeatState = {
      playerId: openSlot,
      sessionToken: randomBytes(16).toString('hex'),
      ws,
      connected: true,
      afkStreak: 0,
      graceUsedMs: 0,
      graceTimer: null,
      graceStartedMs: null,
      graceEndsAtMs: null,
    };
    room.seats[openSlot] = seat;
    this.socketToSeat.set(ws, { room: code, playerId: openSlot });
    const isFull = Boolean(room.seats.p1 && room.seats.p2);
    return { kind: 'joined', room, seat, isFull };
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
    }
    room.lastActivityMs = Date.now();
    return { room, seat };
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
  }

  reapIdle(nowMs: number, maxIdleMs: number): number {
    let removed = 0;
    for (const [code, room] of this.rooms.entries()) {
      const bothDisconnected = !room.seats.p1?.connected && !room.seats.p2?.connected;
      const stale = nowMs - room.lastActivityMs >= maxIdleMs;
      if ((room.status === 'closed' && stale) || (bothDisconnected && stale)) {
        clearRoomTimers(room);
        clearGraceTimers(room);
        this.rooms.delete(code);
        removed++;
      }
    }
    return removed;
  }
}
