import type { Action, MatchState, ReplayPayload, View } from '@lantern-heist/engine';

/** One interface for vs-bot, demo and online play, so the screens do not care which it is. */
export interface GameSession {
  readonly mode: 'local' | 'demo' | 'online';
  /** null until the first view arrives (online only). */
  getView(): View | null;
  getMatch(): MatchState | null;
  getReplay(): ReplayPayload | null;
  /** Lock In. Online sends it to the server. Local resolves the turn at once. */
  lock(action: Action): void;
  /** Local: start the next round. Online: vote to advance once both players are ready. */
  nextRound(): void;
  /** Called whenever a new view, match state or replay arrives. Returns an unsubscribe function. */
  onUpdate(cb: () => void): () => void;
  /** Online only: connection state for the "reconnecting" notice. */
  isConnected(): boolean;
  close(): void;
}
