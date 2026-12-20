import type { ReplayPayload } from '@lantern-heist/engine';
import { getSettings } from '../a11y';
import { icon } from '../icons';
import { drawReplay } from '../render/replay';
import { sfx } from '../sound';
import { outcomeText } from '../shareCard';
import { $ } from '../ui';
import type { GameSession } from '../net/session';

export interface RoundResultDeps {
  session: GameSession;
  /** Show the game screen. Online: only fires once the server confirms the next round. */
  onNextRound(): void;
  /** Show the match-result screen (the match is decided). */
  onMatchResult(): void;
  onHome(): void;
}

export function headline(role: 'thief' | 'guard', won: boolean, outcome: string): { title: string; detail: string } {
  if (role === 'thief') {
    if (won) return { title: 'A clean getaway.', detail: 'You cracked the lock before the Guard could stop you.' };
    return outcome === 'timeout'
      ? { title: 'Out of time.', detail: 'The night ended before any chest opened.' }
      : { title: 'Caught in the light.', detail: 'The Guard ended a turn next to you.' };
  }
  if (won) return outcome === 'timeout' ? { title: 'You held the line.', detail: 'No chest opened before time ran out.' } : { title: 'Got them.', detail: 'You ended your turn next to the Thief.' };
  return { title: 'They got away.', detail: 'The Thief finished picking a chest.' };
}

export function mountRoundResult(root: HTMLElement, deps: RoundResultDeps): () => void {
  const { session } = deps;
  const view = session.getView();
  const match = session.getMatch();
  const replay: ReplayPayload | null = session.getReplay();
  const result = view?.result ?? replay?.result ?? null;
  if (!view || !result) {
    root.innerHTML = '<div class="page screen"><p class="lede">No result to show.</p></div>';
    return () => undefined;
  }
  const won = result.winnerId === view.self.id;
  const h = headline(view.role, won, result.outcome);
  const sudden = result.roundNumber >= 3;
  const turnText =
    result.outcome === 'chest_opened'
      ? `${outcomeText(result.outcome, result.chestOpened)} on turn ${result.turns}.`
      : result.outcome === 'caught'
        ? `Caught on turn ${result.turns}.`
        : result.outcome === 'timeout'
          ? `${result.turns} turns, no chest opened.`
          : 'Forfeit.';
  const nextLabel = match?.status === 'finished' ? 'See match result' : match?.status === 'sudden_death' ? 'Play sudden death' : 'Next round';
  const selfId = view.self.id;
  const online = session.mode === 'online';
  let voteSent = false;
  let voteError: string | null = null;
  let advanced = false;

  root.innerHTML = `
  <div class="page screen">
    <div class="kicker">${sudden ? 'Sudden death' : `Round ${result.roundNumber} result`}</div>
    <h1 class="serif">${h.title}</h1>
    <p class="lede">${h.detail} ${turnText}</p>
    <div class="rcard">
      ${replay ? `<canvas id="rc" aria-label="Replay of the round showing both paths and which alarms were fake"></canvas>
      <div class="rctl"><button class="iconbtn" id="pp" aria-label="Play or pause">${icon.pause(18)}</button><input id="rng" type="range" min="0" max="${replay.turns.length}" value="0" aria-label="Replay turn" /><span class="t" id="rt"></span></div>
      <div class="legend"><span><i class="sw"></i> Thief path</span><span><i class="sw g"></i> Guard path</span><span>${icon.bell(16)} REAL / FAKE alarms revealed</span></div>`
        : '<p class="lede">Replay is not available for this round.</p>'}
    </div>
    <div class="stack">
      <p class="tip hidden" id="voteStatus" role="status"></p>
      <button class="cta" id="next"></button>
      <button class="link" id="home" style="align-self:center">Back to home</button>
    </div>
  </div>`;

  const nextBtn = $<HTMLButtonElement>(root, '#next');
  const voteStatus = $(root, '#voteStatus');

  function opponentConnected(): boolean {
    const players = session.getRoomPlayers();
    if (!players) return true;
    const opp = players.find((p) => p.playerId !== selfId);
    return opp?.connected ?? false;
  }

  function refreshChrome(): void {
    const matchDone = session.getMatch()?.status === 'finished';
    nextBtn.innerHTML = matchDone
      ? `See match result ${icon.arrowRight(18)}`
      : voteSent
        ? 'Waiting for opponent…'
        : `${nextLabel} ${icon.arrowRight(18)}`;
    nextBtn.disabled = voteSent;

    const votes = session.getNextRoundVotes();
    const gone = online && !opponentConnected();
    if (online && (voteSent || voteError || gone) && !matchDone) {
      voteStatus.classList.remove('hidden');
      if (voteError) {
        voteStatus.textContent = voteError;
      } else if (!voteSent) {
        voteStatus.textContent = 'Opponent disconnected — they can rejoin to continue.';
      } else {
        const oppVoted = votes?.includes(selfId === 'p1' ? 'p2' : 'p1') ?? false;
        voteStatus.textContent = oppVoted
          ? 'Opponent voted — starting the next round…'
          : `You voted. Waiting for your opponent…${gone ? ' (disconnected — they can rejoin)' : ''}`;
      }
    } else {
      voteStatus.classList.add('hidden');
      voteStatus.textContent = '';
    }
  }

  function advanceToGame(): void {
    advanced = true;
    deps.onNextRound();
  }

  function advanceToMatch(): void {
    advanced = true;
    deps.onMatchResult();
  }

  nextBtn.addEventListener('click', () => {
    if (advanced || voteSent) return;
    if (session.getMatch()?.status === 'finished') {
      advanceToMatch();
      return;
    }
    if (!online) {
      advanced = true;
      session.nextRound();
      deps.onNextRound();
      return;
    }
    voteSent = true;
    voteError = null;
    session.nextRound();
    refreshChrome();
  });
  $(root, '#home').addEventListener('click', deps.onHome);

  // Online: stay on this screen until the server confirms the next round (or rejects the vote).
  const unsubscribe = session.onUpdate(() => {
    if (advanced) return;
    if (session.getMatch()?.status === 'finished') {
      advanceToMatch();
      return;
    }
    const next = session.getView();
    if (online && next && next.phase === 'active' && next.roundNumber !== result.roundNumber) {
      advanceToGame();
      return;
    }
    if (voteSent) {
      const error = session.getError();
      if (error) {
        voteSent = false;
        voteError = error;
      }
    }
    refreshChrome();
  });
  refreshChrome();
  won ? sfx.win() : sfx.lose();

  let raf = 0;
  if (replay) {
    const canvas = $<HTMLCanvasElement>(root, '#rc');
    const rng = $<HTMLInputElement>(root, '#rng');
    const pp = $<HTMLButtonElement>(root, '#pp');
    const label = $(root, '#rt');
    const n = replay.turns.length;
    const calm = getSettings().reduceMotion;
    let shown = calm ? n : 0;
    let playing = !calm;
    let acc = 0;
    let last = 0;
    const set = (v: number) => {
      shown = Math.max(0, Math.min(n, v));
      rng.value = String(shown);
      label.textContent = `Turn ${shown} / ${n}`;
    };
    set(shown);
    rng.addEventListener('input', () => {
      playing = false;
      pp.innerHTML = icon.play(18);
      set(Number(rng.value));
    });
    pp.innerHTML = playing ? icon.pause(18) : icon.play(18);
    pp.addEventListener('click', () => {
      if (shown >= n) set(0);
      playing = !playing;
      pp.innerHTML = playing ? icon.pause(18) : icon.play(18);
    });
    const loop = (t: number) => {
      const dt = last ? t - last : 0;
      last = t;
      if (playing) {
        acc += dt;
        if (acc > 520) {
          acc = 0;
          if (shown < n) set(shown + 1);
          else {
            playing = false;
            pp.innerHTML = icon.play(18);
          }
        }
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = Math.round(canvas.clientWidth * dpr);
      if (size && canvas.width !== size) {
        canvas.width = size;
        canvas.height = size;
      }
      drawReplay(canvas, replay, shown, t, calm);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }
  return () => {
    unsubscribe();
    cancelAnimationFrame(raf);
  };
}
