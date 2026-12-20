import { createBot, createLocalSession } from '@lantern-heist/bots';
import type { Action, LocalSession, MatchState, ReplayPayload, Role, View } from '@lantern-heist/engine';
import type { GameSession } from './session';

/** Wraps A's vs-bot LocalSession (engine + bots) in the GameSession interface the screens use. */
export function createLocal(opts: { humanRole: Role; botId: string; seed?: string }, mode: 'local' | 'demo'): GameSession {
  const seed = opts.seed ?? `lantern-${Date.now()}`;
  return new LocalGameSession(createLocalSession({ humanRole: opts.humanRole, botId: opts.botId, seed }), mode, seed);
}

class LocalGameSession implements GameSession {
  private view: View;
  private listeners = new Set<() => void>();
  /** Demo mode only: a bot plays the human side too, from its own View. */
  private autoBot = createBot('responder', 'demo-human');

  constructor(
    private readonly inner: LocalSession,
    readonly mode: 'local' | 'demo',
    private readonly seed: string,
  ) {
    this.view = inner.getView();
  }

  getView(): View {
    return this.view;
  }
  getMatch(): MatchState {
    return this.inner.getMatchState();
  }
  getReplay(): ReplayPayload | null {
    return this.inner.getReplay();
  }
  /** Demo helper: the action the "human" bot would play now. Uses the View only. */
  autoAction(): Action {
    return this.autoBot.chooseAction(this.view);
  }
  lock(action: Action): void {
    this.view = this.inner.submitAction(action);
    this.emit();
  }
  nextRound(): void {
    this.view = this.inner.nextRound();
    this.emit();
  }
  getNextRoundVotes(): null {
    return null;
  }
  rematch(): void {
    // Local Play Again recreates the whole session in main.ts; nothing to send here.
  }
  getRematchVotes(): null {
    return null;
  }
  getRoomPlayers(): null {
    return null;
  }
  onUpdate(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  isConnected(): boolean {
    return true;
  }
  getError(): string | null {
    return null;
  }
  getRoomPhase(): null {
    return null;
  }
  getTurnDeadlineMs(): null {
    return null;
  }
  close(): void {
    this.listeners.clear();
  }
  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
  get matchSeed(): string {
    return this.seed;
  }
}

export type { LocalGameSession };
