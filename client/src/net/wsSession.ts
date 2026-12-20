import type {
  Action,
  ClientMessage,
  MatchState,
  PlayerId,
  ReplayPayload,
  RoomErrorCode,
  RoomPlayerStatus,
  RoomPhase,
  ServerMessage,
  View,
} from '@lantern-heist/engine';
import type { GameSession } from './session';

/** Where the game server lives. Set VITE_WS_URL at build time, or open the page with ?ws=wss://host. */
export function serverUrl(): string | null {
  const fromQuery = new URLSearchParams(location.search).get('ws');
  const fromEnv = import.meta.env.VITE_WS_URL as string | undefined;
  return fromQuery || fromEnv || null;
}

const TOKEN_KEY = 'lh.roomSession.';
const reconnectable = (readyState: number) => readyState === WebSocket.CONNECTING || readyState === WebSocket.OPEN;

export type RoomConnectIntent = { readonly type: 'create_room' } | { readonly type: 'join'; readonly room: string };

export interface RoomSessionState {
  readonly roomCode: string | null;
  readonly playerId: PlayerId | null;
  readonly isHost: boolean | null;
  readonly status: RoomPhase | null;
  readonly hostPlayerId: PlayerId | null;
  readonly players: readonly RoomPlayerStatus[];
  readonly turnDeadlineMs: number | null;
  readonly graceRemainingMs: number | null;
  readonly connected: boolean;
  readonly matchStarted: boolean;
  readonly readyPending: boolean | null;
  readonly startPending: boolean;
  readonly error: { readonly code: RoomErrorCode | 'connection_failed'; readonly message: string } | null;
}

/** Online room and gameplay transport. Room lifecycle updates are distinct from gameplay views. */
export class WsSession implements GameSession {
  readonly mode = 'online' as const;
  private ws: WebSocket | null = null;
  private roomCode: string | null;
  private playerId: PlayerId | null = null;
  private isHost: boolean | null = null;
  private roomStatus: RoomPhase | null = null;
  private hostPlayerId: PlayerId | null = null;
  private players: readonly RoomPlayerStatus[] = [];
  private turnDeadlineMs: number | null = null;
  private graceRemainingMs: number | null = null;
  private matchStarted = false;
  private readyPending: boolean | null = null;
  private startPending = false;
  private error: RoomSessionState['error'] = null;
  private sessionToken: string | undefined;
  private view: View | null = null;
  private match: MatchState | null = null;
  private replay: ReplayPayload | null = null;
  private nextRoundVotes: readonly PlayerId[] = [];
  private rematchVotes: readonly PlayerId[] = [];
  private listeners = new Set<() => void>();
  private connected = false;
  private closed = false;
  private retry = 0;
  private reconnectTimer = 0;

  constructor(
    private readonly url: string,
    intent: RoomConnectIntent,
  ) {
    this.roomCode = intent.type === 'join' ? intent.room.trim().toUpperCase() : null;
    if (this.roomCode) {
      try {
        this.sessionToken = sessionStorage.getItem(`${TOKEN_KEY}${this.roomCode}`) ?? undefined;
      } catch {
        this.sessionToken = undefined;
      }
    }
    this.connect();
    document.addEventListener('visibilitychange', this.onVisible);
  }

  private onVisible = (): void => {
    if (document.visibilityState === 'visible' && !this.connected && !this.closed) this.connect();
  };

  private connect(): void {
    if (this.closed || (this.ws && reconnectable(this.ws.readyState))) return;
    window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = 0;

    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.failConnection('Could not connect to the room server. Check the server address and try again.');
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.closed) return ws.close();
      this.connected = true;
      this.retry = 0;
      this.error = null;
      const message: ClientMessage = this.roomCode
        ? { type: 'join', room: this.roomCode, ...(this.sessionToken ? { sessionToken: this.sessionToken } : {}) }
        : { type: 'create_room' };
      ws.send(JSON.stringify(message));
      this.emit();
    };

    ws.onmessage = (event) => {
      if (this.closed || this.ws !== ws) return;
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }

      if (message.type === 'room_created' || message.type === 'room_joined' || message.type === 'room_reconnected') {
        this.roomCode = message.room;
        this.playerId = message.playerId;
        this.isHost = message.isHost;
        this.sessionToken = message.sessionToken;
        this.error = null;
        this.readyPending = null;
        this.startPending = false;
        try {
          sessionStorage.setItem(`${TOKEN_KEY}${message.room}`, message.sessionToken);
        } catch {
          // Reconnect is best-effort when session storage is unavailable.
        }
      } else if (message.type === 'room_status') {
        if (message.room === this.roomCode) {
          this.roomStatus = message.status;
          this.hostPlayerId = message.hostPlayerId;
          this.players = message.players;
          this.turnDeadlineMs = message.turnDeadlineMs ?? null;
          this.graceRemainingMs = message.graceRemainingMs ?? null;
          this.nextRoundVotes = message.nextRoundVotes ?? [];
          this.rematchVotes = message.rematchVotes ?? [];
          this.error = null;
          if (this.readyPending !== null) {
            const ownStatus = this.players.find((player) => player.playerId === this.playerId);
            if (ownStatus?.ready === this.readyPending) this.readyPending = null;
          }
          if (message.status === 'ready' || message.status === 'closed') this.startPending = false;
        }
      } else if (message.type === 'view') this.view = message.view;
      else if (message.type === 'match') {
        this.match = message.match;
        this.matchStarted = true;
        this.startPending = false;
      } else if (message.type === 'replay') this.replay = message.replay;
      else if (message.type === 'error') {
        this.error = { code: message.code, message: message.message };
        this.readyPending = null;
        this.startPending = false;
      }
      this.emit();
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.connected = false;
      if (this.closed) return;
      if (this.roomCode && this.sessionToken) {
        const wait = Math.min(1000 * 2 ** this.retry, 8000);
        this.retry += 1;
        this.reconnectTimer = window.setTimeout(() => this.connect(), wait);
      } else {
        this.error = {
          code: 'connection_failed',
          message: 'Connection closed before the room was confirmed. Try the request again.',
        };
      }
      this.emit();
    };
    ws.onerror = () => ws.close();
  }

  private failConnection(message: string): void {
    this.connected = false;
    this.error = { code: 'connection_failed', message };
    this.emit();
  }

  getRoomState(): RoomSessionState {
    return {
      roomCode: this.roomCode,
      playerId: this.playerId,
      isHost: this.isHost,
      status: this.roomStatus,
      hostPlayerId: this.hostPlayerId,
      players: this.players,
      turnDeadlineMs: this.turnDeadlineMs,
      graceRemainingMs: this.graceRemainingMs,
      connected: this.connected,
      matchStarted: this.matchStarted,
      readyPending: this.readyPending,
      startPending: this.startPending,
      error: this.error,
    };
  }

  getError(): string | null {
    return this.error?.message ?? null;
  }
  getRoomPhase(): RoomPhase | null {
    return this.roomStatus;
  }
  getTurnDeadlineMs(): number | null {
    return this.turnDeadlineMs;
  }

  getView(): View | null {
    return this.view;
  }
  getMatch(): MatchState | null {
    return this.match;
  }
  getReplay(): ReplayPayload | null {
    return this.replay;
  }
  lock(action: Action): void {
    if (!this.view || this.view.self.lockedIn || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.error = null;
    const message: ClientMessage = { type: 'lock', turn: this.view.turn, action };
    this.ws.send(JSON.stringify(message));
  }
  nextRound(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const message: ClientMessage = { type: 'next_round' };
    this.ws.send(JSON.stringify(message));
  }
  getNextRoundVotes(): readonly PlayerId[] {
    return this.nextRoundVotes;
  }
  rematch(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const message: ClientMessage = { type: 'rematch' };
    this.ws.send(JSON.stringify(message));
  }
  getRematchVotes(): readonly PlayerId[] {
    return this.rematchVotes;
  }
  getRoomPlayers(): readonly RoomPlayerStatus[] {
    return this.players;
  }
  setReady(ready: boolean): void {
    if (!this.playerId || this.readyPending !== null || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.error = null;
    this.readyPending = ready;
    const message: ClientMessage = { type: 'set_ready', ready };
    this.ws.send(JSON.stringify(message));
    this.emit();
  }
  startMatch(): void {
    if (!this.isHost || this.startPending || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.error = null;
    this.startPending = true;
    const message: ClientMessage = { type: 'start_match' };
    this.ws.send(JSON.stringify(message));
    this.emit();
  }
  onUpdate(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }
  isConnected(): boolean {
    return this.connected;
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = 0;
    document.removeEventListener('visibilitychange', this.onVisible);
    if (this.ws?.readyState === WebSocket.OPEN && this.playerId !== null) {
      const message: ClientMessage = { type: 'leave' };
      this.ws.send(JSON.stringify(message));
    }
    this.ws?.close();
    this.listeners.clear();
  }
  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}