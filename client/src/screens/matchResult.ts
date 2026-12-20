import { botLabel } from '../botInfo';
import { icon } from '../icons';
import { outcomeText, reasonText, renderShareCard, shareOrDownload } from '../shareCard';
import { toast, $ } from '../ui';
import type { GameSession } from '../net/session';

export interface MatchResultDeps {
  session: GameSession;
  botId: string;
  /** Local/demo: start a fresh local match. Online sessions never call this. */
  onAgain(): void;
  /** Online: the server confirmed a rematch — show the new game's first view. */
  onNewMatch(): void;
  onHome(): void;
}

export function mountMatchResult(root: HTMLElement, deps: MatchResultDeps): () => void {
  const { session } = deps;
  const view = session.getView();
  const match = session.getMatch();
  if (!view || !match) {
    root.innerHTML = '<div class="page screen"><p class="lede">No match to show.</p></div>';
    return () => undefined;
  }
  const me = view.self.id;
  const won = match.winnerId === me;
  const wins = match.rounds.filter((r) => r.winnerId === me).length;
  const rows = match.rounds
    .map((r) => {
      const rw = r.winnerId === me;
      return `<div class="rrow ${rw ? 'won' : 'lost'}"><b>${rw ? 'WON' : 'LOST'}</b><span>Round ${r.roundNumber} · ${r.thiefId === me ? 'Thief' : 'Guard'} · ${outcomeText(r.outcome, r.chestOpened)} · ${r.turns} turns</span></div>`;
    })
    .join('');
  const opponentName = session.mode === 'online' ? 'a friend' : botLabel(deps.botId);
  const card = renderShareCard(match, me, opponentName);
  card.className = 'share-prev';

  const online = session.mode === 'online';
  const firstMatchId = match.matchId;
  let voteSent = false;
  let voteError: string | null = null;
  let advanced = false;

  root.innerHTML = `
  <div class="page screen">
    <div class="kicker">Match complete</div>
    <h1 class="serif">${won ? 'You win the match.' : 'You lose the match.'}</h1>
    <p class="lede">${wins} of ${match.rounds.length} rounds won against ${opponentName}. ${reasonText(match) ? reasonText(match) + '.' : ''}</p>
    <div class="rounds">${rows}</div>
    <div id="card" style="display:flex;justify-content:center"></div>
    <div class="stack">
      <p class="tip hidden" id="rematchStatus" role="status"></p>
      <button class="cta" id="share">${icon.share(18)} Share result</button>
      <button class="ghost" id="again">Play again</button>
      <button class="link" id="home" style="align-self:center">Back to home</button>
    </div>
  </div>`;
  $(root, '#card').appendChild(card);

  const againBtn = $<HTMLButtonElement>(root, '#again');
  const rematchStatus = $(root, '#rematchStatus');

  function opponentConnected(): boolean {
    const players = session.getRoomPlayers();
    if (!players) return true;
    const opp = players.find((p) => p.playerId !== me);
    return opp?.connected ?? false;
  }

  function refreshChrome(): void {
    againBtn.textContent = voteSent ? 'Waiting for opponent…' : 'Play again';
    againBtn.disabled = voteSent;

    const votes = session.getRematchVotes();
    if (online && (voteSent || voteError)) {
      rematchStatus.classList.remove('hidden');
      if (voteError) {
        rematchStatus.textContent = voteError;
      } else {
        const oppVoted = votes?.includes(me === 'p1' ? 'p2' : 'p1') ?? false;
        const gone = !opponentConnected();
        rematchStatus.textContent = oppVoted
          ? 'Opponent voted — starting the next match…'
          : `You voted. Waiting for your opponent…${gone ? ' (they are disconnected and can rejoin)' : ''}`;
      }
    } else {
      rematchStatus.classList.add('hidden');
      rematchStatus.textContent = '';
    }
  }

  againBtn.addEventListener('click', () => {
    if (advanced || voteSent) return;
    if (!online) {
      advanced = true;
      deps.onAgain();
      return;
    }
    voteSent = true;
    voteError = null;
    session.rematch();
    refreshChrome();
  });
  $(root, '#share').addEventListener('click', async () => {
    try {
      const r = await shareOrDownload(card);
      toast(r === 'shared' ? 'Shared' : 'Saved the share card');
    } catch {
      toast('Could not create the share card');
    }
  });
  $(root, '#home').addEventListener('click', deps.onHome);

  // Online: stay here until the server confirms the rematch (fresh match + first view).
  const unsubscribe = session.onUpdate(() => {
    if (advanced) return;
    const nextMatch = session.getMatch();
    const nextView = session.getView();
    if (online && nextMatch && nextMatch.matchId !== firstMatchId && nextView && nextView.phase === 'active') {
      advanced = true;
      deps.onNewMatch();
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

  return () => unsubscribe();
}
