import { DEFAULT_CONFIG as C } from '@lantern-heist/engine';
import { getSettings, setSetting } from '../a11y';
import type { Settings } from '../a11y';
import { icon } from '../icons';
import { $ } from '../ui';

export function mountHowTo(root: HTMLElement, onBack: () => void): () => void {
  root.innerHTML = `
  <div class="page howto screen">
    <button class="link" id="back" style="align-self:flex-start">${icon.back(18)} Back</button>
    <div class="kicker">How to play</div>
    <h1 class="serif">Two players, one fog.</h1>
    <p class="lede">The Thief tries to open a chest. The Guard tries to catch the Thief. You swap roles after each round.</p>
    <div class="cards">
      <div class="hcard"><div class="ic">${icon.lock(24)}</div><div><h3>Pick the lock</h3><p>Thief: stand next to a chest and pick for ${C.pickTurns} turns in a row. The first pick rings an alarm. Moving or waiting resets your progress.</p></div></div>
      <div class="hcard"><div class="ic">${icon.lantern(24)}</div><div><h3>Light shows you</h3><p>A lantern lets you see far (Thief ${C.lanternThief} tiles, Guard ${C.lanternGuard}), but your exact tile glows on your opponent's screen. You have few lanterns per round.</p></div></div>
      <div class="hcard"><div class="ic">${icon.shield(24)}</div><div><h3>Catch next to the Thief</h3><p>Both roles walk ${C.thiefSpeed} tile a turn. The Guard can also <b>Leap</b>: ${C.guardLeapDistance} tiles in one straight line, but not on consecutive turns — after a Leap you must spend a turn walking, lantern or waiting before it recharges. Leap cannot jump over rocks, trees or chests. End a turn on or next to the Thief to win. If ${C.maxTurns} turns pass, the Guard wins.</p></div></div>
    </div>
    <h2>Reading the board</h2>
    <div class="cards">
      <div class="hcard"><div class="ic">${icon.bell(24)}</div><div><h3>Alarms can be fake</h3><p>The Thief can place ${C.decoys} decoys. A fake alarm looks exactly like a real one. Get within ${C.emptyRadius} tiles of a chest (the dashed zone) to find out: a fake turns to Empty.</p></div></div>
      <div class="hcard"><div class="ic">${icon.eye(24)}</div><div><h3>Last seen</h3><p>The ghost marks where you last saw your opponent. The ring grows with how far they could have moved since.</p></div></div>
      <div class="hcard"><div class="ic">${icon.boots(24)}</div><div><h3>Footsteps</h3><p>Thief: when the Guard is within ${C.footstepRadius} tiles but out of sight, blue arrows pulse on that side. Your own steps stay in the snow for a few turns. On turn ${C.earlyPingTurn} the Guard gets a hint of the Thief's sector.</p></div></div>
    </div>
    <h2>Controls</h2>
    <p class="lede">Tap a lit tile to move — for the Guard, cyan diamonds are Leap landings — or use the buttons. Then press <b>Lock In</b>. Keyboard: WASD or arrows to move (press the same direction twice for a Leap), Q lantern, E pick lock, 1 2 3 decoy at A B C, Space wait, Enter lock in. Your opponent's choice is never shown to you.</p>
    <h2>Settings</h2>
    <div class="sets" id="sets"></div>
  </div>`;

  const rows: { key: keyof Pick<Settings, 'sound' | 'zoom' | 'reduceMotion'>; title: string; sub: string }[] = [
    { key: 'sound', title: 'Sound', sub: 'Soft effects for alarms and lanterns' },
    { key: 'zoom', title: 'Zoom camera', sub: 'Follow you on a 9 × 9 window. Chests show as edge arrows' },
    { key: 'reduceMotion', title: 'Reduce motion', sub: 'No snow, fog or pulsing' },
  ];
  const wrap = $(root, '#sets');
  const render = () => {
    const s = getSettings();
    wrap.innerHTML = rows
      .map((r) => `<div class="set"><div>${r.title}<small>${r.sub}</small></div><button class="switch" role="switch" aria-label="${r.title}" aria-checked="${s[r.key]}" data-k="${r.key}"></button></div>`)
      .join('');
    wrap.querySelectorAll<HTMLButtonElement>('.switch').forEach((b) =>
      b.addEventListener('click', () => {
        const k = b.dataset.k as (typeof rows)[number]['key'];
        setSetting(k, !getSettings()[k]);
        render();
      }),
    );
  };
  render();
  $(root, '#back').addEventListener('click', onBack);
  return () => undefined;
}
