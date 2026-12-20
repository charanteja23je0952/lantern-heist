import type { Action, MatchState, PlayerId, ReplayPayload, RoomPhase, View } from '@lantern-heist/engine';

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
  /** Online: seats that voted to advance past the finished round; empty array when nobody has voted. Null for local sessions. */
  getNextRoundVotes(): readonly PlayerId[] | null;
  /** Called whenever a new view, match state or replay arrives. Returns an unsubscribe function. */
  onUpdate(cb: () => void): () => void;
  /** Online only: connection state for the "reconnecting" notice. */
  isConnected(): boolean;
  /** Latest server error, if any. Local sessions have no transport errors. */
  getError(): string | null;
  /** Online room phase; null for local sessions. */
  getRoomPhase(): RoomPhase | null;
  /** Absolute server turn deadline; null while no turn is accepting actions. */
  getTurnDeadlineMs(): number | null;
  close(): void;
}
