import { BOTS, RANDOM_BLURB } from '../botInfo';
import { getSettings, setSetting } from '../a11y';
import { icon } from '../icons';
import { mountHeroScene } from '../render/scene';
import { $ } from '../ui';

export interface HomeNav {
  start(role: 'thief' | 'guard', botId: string): void;
  demo(): void;
  playWithFriend(): void;
  help(): void;
}

export function mountHome(root: HTMLElement, nav: HomeNav): () => void {
  const s = getSettings();
  let role = s.role;
  let bot = s.bot; // a bot id, or 'random'

  root.innerHTML = `
  <div class="home screen">
    <div class="topline"><button class="link" id="help">${icon.help(18)} How to play</button></div>
    <canvas class="hero" id="hero" role="img" aria-label="A glowing lantern hanging in a snowy pine forest at night"></canvas>
    <div class="kicker">Lantern Heist</div>
    <h1 class="serif">Slip past the light,<br />or hunt by it.</h1>
    <p class="lede">One player slips between shadows. The other follows the alarms. Both move at once.</p>
    <div class="label">Play as</div>
    <div class="grid2" id="roles">
      <button class="opt" data-role="thief">${icon.lantern(20)} Thief</button>
      <button class="opt" data-role="guard">${icon.shield(20)} Guard</button>
    </div>
    <div class="label">Opponent</div>
    <div class="grid2" id="bots">
      ${BOTS.map((b) => `<button class="opt" data-bot="${b.id}">${b.label}</button>`).join('')}
      <button class="opt wide" data-bot="random" style="color:var(--muted)">${icon.shuffle(20)} Random</button>
    </div>
    <p class="hint" id="botHint"></p>
    <button class="cta" id="start">Start match</button>
    <div class="friend-entry">
      <div class="label">Or play online</div>
      <button class="ghost" id="friend">${icon.users(20)} Play With a Friend</button>
    </div>
    <button class="link" id="demo" style="align-self:center;margin-top:6px">${icon.play(16)} Watch a demo match</button>
    <p class="foot">15 × 15 grid · play against a bot</p>
  </div>`;

  const sync = () => {
    root.querySelectorAll<HTMLButtonElement>('[data-role]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.role === role)));
    root.querySelectorAll<HTMLButtonElement>('[data-bot]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bot === bot)));
    $(root, '#botHint').textContent = bot === 'random' ? RANDOM_BLURB : (BOTS.find((b) => b.id === bot)?.blurb ?? '');
  };
  sync();

  root.querySelectorAll<HTMLButtonElement>('[data-role]').forEach((b) =>
    b.addEventListener('click', () => {
      role = b.dataset.role as 'thief' | 'guard';
      setSetting('role', role);
      sync();
    }),
  );
  root.querySelectorAll<HTMLButtonElement>('[data-bot]').forEach((b) =>
    b.addEventListener('click', () => {
      bot = b.dataset.bot ?? 'responder';
      setSetting('bot', bot);
      sync();
    }),
  );
  $(root, '#start').addEventListener('click', () => {
    const id = bot === 'random' ? BOTS[Math.floor(Math.random() * BOTS.length)]!.id : bot;
    nav.start(role, id);
  });
  $(root, '#friend').addEventListener('click', () => nav.playWithFriend());
  $(root, '#demo').addEventListener('click', () => nav.demo());
  $(root, '#help').addEventListener('click', () => nav.help());

  const stop = mountHeroScene($(root, '#hero'), s.reduceMotion);
  return () => stop();
}
