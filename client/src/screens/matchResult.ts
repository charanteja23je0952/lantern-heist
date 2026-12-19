import { botLabel } from '../botInfo';
import { icon } from '../icons';
import { outcomeText, reasonText, renderShareCard, shareOrDownload } from '../shareCard';
import { toast, $ } from '../ui';
import type { GameSession } from '../net/session';

export interface MatchResultDeps {
  session: GameSession;
  botId: string;
  onAgain(): void;
  onHome(): void;
}

export function mountMatchResult(root: HTMLElement, deps: MatchResultDeps): () => void {
  const view = deps.session.getView();
  const match = deps.session.getMatch();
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
  const card = renderShareCard(match, me, botLabel(deps.botId));
  card.className = 'share-prev';

  root.innerHTML = `
  <div class="page screen">
    <div class="kicker">Match complete</div>
    <h1 class="serif">${won ? 'You win the match.' : 'You lose the match.'}</h1>
    <p class="lede">${wins} of ${match.rounds.length} rounds won against ${botLabel(deps.botId)}. ${reasonText(match) ? reasonText(match) + '.' : ''}</p>
    <div class="rounds">${rows}</div>
    <div id="card" style="display:flex;justify-content:center"></div>
    <div class="stack">
      <button class="cta" id="share">${icon.share(18)} Share result</button>
      <button class="ghost" id="again">Play again</button>
      <button class="link" id="home" style="align-self:center">Back to home</button>
    </div>
  </div>`;
  $(root, '#card').appendChild(card);
  $(root, '#share').addEventListener('click', async () => {
    try {
      const r = await shareOrDownload(card);
      toast(r === 'shared' ? 'Shared' : 'Saved the share card');
    } catch {
      toast('Could not create the share card');
    }
  });
  $(root, '#again').addEventListener('click', deps.onAgain);
  $(root, '#home').addEventListener('click', deps.onHome);
  return () => undefined;
}
