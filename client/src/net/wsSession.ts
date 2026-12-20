import type { Action, ClientMessage, MatchState, ReplayPayload, ServerMessage, View } from '@lantern-heist/engine';
import type { GameSession } from './session';

/** Where the game server lives. Set VITE_WS_URL at build time, or open the page with ?ws=wss://host. */
export function serverUrl(): string | null {
  const fromQuery = new URLSearchParams(location.search).get('ws');
  const fromEnv = import.meta.env.VITE_WS_URL as string | undefined;
  return fromQuery ?? fromEnv ?? null;
}

const TOKEN_KEY = 'lh.sessionToken';

/** Online play. Sends only {type:'lock'} when Lock In is pressed. Rejoins by itself if the phone sleeps. */
export class WsSession implements GameSession {
  readonly mode = 'online' as const;
  private ws: WebSocket | null = null;
  private view: View | null = null;
  private match: MatchState | null = null;
  private replay: ReplayPayload | null = null;
  private listeners = new Set<() => void>();
  private connected = false;
  private closed = false;
  private retry = 0;

  constructor(
    private readonly url: string,
    private readonly room: string,
  ) {
    this.connect();
    document.addEventListener('visibilitychange', this.onVisible);
  }

  private onVisible = (): void => {
    if (document.visibilityState === 'visible' && !this.connected && !this.closed) this.connect();
  };

  private connect(): void {
    if (this.closed || (this.ws && this.ws.readyState <= WebSocket.OPEN)) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.retry = 0;
      let token: string | undefined;
      try {
        token = sessionStorage.getItem(TOKEN_KEY) ?? undefined;
      } catch {
        token = undefined;
      }
      const msg: ClientMessage = { type: 'join', room: this.room, ...(token ? { sessionToken: token } : {}) };
      ws.send(JSON.stringify(msg));
      this.emit();
    };
    ws.onmessage = (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      if (msg.type === 'room_created' || msg.type === 'room_joined' || msg.type === 'room_reconnected') {
        try {
          sessionStorage.setItem(TOKEN_KEY, msg.sessionToken);
        } catch {
          // Reconnect remains best-effort when session storage is unavailable.
        }
      } else if (msg.type === 'view') this.view = msg.view;
      else if (msg.type === 'match') this.match = msg.match;
      else if (msg.type === 'replay') this.replay = msg.replay;
      this.emit();
    };
    ws.onclose = () => {
      this.connected = false;
      this.emit();
      if (this.closed) return;
      const wait = Math.min(1000 * 2 ** this.retry, 8000);
      this.retry += 1;
      window.setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => ws.close();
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
    if (!this.view || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const msg: ClientMessage = { type: 'lock', turn: this.view.turn, action };
    this.ws.send(JSON.stringify(msg));
  }
  nextRound(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const msg: ClientMessage = { type: 'next_round' };
    this.ws.send(JSON.stringify(msg));
  }
  onUpdate(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  isConnected(): boolean {
    return this.connected;
  }
  close(): void {
    this.closed = true;
    document.removeEventListener('visibilitychange', this.onVisible);
    this.listeners.clear();
    this.ws?.close();
  }
  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}
