import { DEFAULT_CONFIG } from '@lantern-heist/engine';
import type { Action, ChestId, Coord, View } from '@lantern-heist/engine';
import { draw, tileAt } from './render/draw';
import { pathTo } from './input/path';

import thiefStart from '../../fixtures/thief-start.json';
import guardStart from '../../fixtures/guard-start.json';
import guardAlarm from '../../fixtures/guard-alarm.json';
import thiefLantern from '../../fixtures/thief-lantern.json';
import guardEmpty from '../../fixtures/guard-empty-alarm.json';

// JSON imports are widened to `string`, so go through unknown. The fixtures are written to match View.
const FIXTURES: Record<string, View> = {
  'Thief: start': thiefStart as unknown as View,
  'Guard: start': guardStart as unknown as View,
  'Guard: alarm ringing': guardAlarm as unknown as View,
  'Thief: lantern turn': thiefLantern as unknown as View,
  'Guard: empty alarm': guardEmpty as unknown as View,
};

const app = document.getElementById('app')!;
app.innerHTML = `
  <select id="fixture" aria-label="Fixture"></select>
  <div id="banner"></div>
  <canvas id="board" width="600" height="600"></canvas>
  <div id="hud"><span id="timer"></span><span id="resources"></span></div>
  <div id="goal"></div>
  <div id="actions"></div>
  <div id="status"></div>
`;

const select = document.getElementById('fixture') as HTMLSelectElement;
const canvas = document.getElementById('board') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const banner = document.getElementById('banner')!;
const timer = document.getElementById('timer')!;
const resources = document.getElementById('resources')!;
const goal = document.getElementById('goal')!;
const actions = document.getElementById('actions')!;
const status = document.getElementById('status')!;

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let view: View = Object.values(FIXTURES)[0]!;
let selected: Coord | null = null;
let chosen: Action | null = null;

for (const name of Object.keys(FIXTURES)) {
  const o = document.createElement('option');
  o.value = name;
  o.textContent = name;
  select.appendChild(o);
}
select.addEventListener('change', () => {
  view = FIXTURES[select.value]!;
  selected = null;
  chosen = null;
  renderUi();
});

function bannerText(v: View): { text: string; alarm: boolean } {
  // Same text for real and fake alarms. That is the whole point of the game.
  const ringing = v.alarms.find((a) => a.status === 'ringing');
  if (v.role === 'guard' && ringing) {
    return { text: `Chest ${ringing.chest} is being opened  (${ringing.turnsLeft} turns left)`, alarm: true };
  }
  const empty = v.alarms.find((a) => a.status === 'empty');
  if (v.role === 'guard' && empty) return { text: `Chest ${empty.chest}: Empty`, alarm: false };
  return { text: v.role === 'thief' ? 'Stay hidden.' : 'Listen for alarms.', alarm: false };
}

function button(label: string, onClick: () => void, pressed = false, disabled = false): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  b.setAttribute('aria-pressed', String(pressed));
  b.disabled = disabled;
  b.addEventListener('click', onClick);
  return b;
}

function choose(a: Action): void {
  chosen = a;
  if (a.type !== 'move') selected = null;
  renderUi();
}

function renderUi(): void {
  const b = bannerText(view);
  banner.textContent = b.text;
  banner.className = b.alarm ? 'alarm' : '';
  timer.textContent = `Turn ${view.turn}/${view.maxTurns}  |  ${DEFAULT_CONFIG.turnSeconds}s per turn`;

  const lanterns = `Lanterns: ${view.self.lanternsLeft}`;
  resources.textContent = view.role === 'thief' ? `${lanterns}  Decoys: ${view.thief.decoysLeft}` : lanterns;
  goal.textContent =
    view.role === 'thief'
      ? 'Goal: pick a chest lock for 4 turns in a row.'
      : 'Goal: end your turn next to the Thief.';

  actions.innerHTML = '';
  const nextToChest = view.chests.find(
    (c) => Math.abs(c.pos.x - view.self.pos.x) + Math.abs(c.pos.y - view.self.pos.y) === 1,
  );
  if (view.role === 'thief') {
    actions.append(
      button('Pick lock', () => nextToChest && choose({ type: 'pick', chest: nextToChest.id }), chosen?.type === 'pick', !nextToChest),
    );
  }
  actions.append(
    button('Lantern', () => choose({ type: 'lantern' }), chosen?.type === 'lantern', view.self.lanternsLeft <= 0),
  );
  if (view.role === 'thief') {
    for (const c of view.chests) {
      actions.append(
        button(
          `Decoy ${c.id}`,
          () => choose({ type: 'decoy', chest: c.id as ChestId }),
          chosen?.type === 'decoy' && chosen.chest === c.id,
          view.thief.decoysLeft <= 0,
        ),
      );
    }
  }
  actions.append(button('Wait', () => choose({ type: 'wait' }), chosen?.type === 'wait'));
  const lock = button('Lock In', () => {
    status.textContent = chosen
      ? `Locked in (fixture mode, nothing is sent):\n${JSON.stringify(chosen)}`
      : 'Pick an action first. Tap a highlighted tile to move.';
  });
  lock.id = 'lock';
  actions.append(lock);

  status.textContent = chosen ? `Chosen: ${JSON.stringify(chosen)}` : 'Tap a highlighted tile to move, or use a button.';
}

canvas.addEventListener('click', (e) => {
  const t = tileAt(canvas, e.clientX, e.clientY);
  const path = pathTo(view, t);
  if (!path) return;
  selected = t;
  chosen = { type: 'move', path };
  renderUi();
});

function frame(ms: number): void {
  draw(ctx, { view, selected, timeMs: ms, reduceMotion });
  requestAnimationFrame(frame);
}

renderUi();
requestAnimationFrame(frame);
