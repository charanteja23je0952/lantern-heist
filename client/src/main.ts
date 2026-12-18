import { DEFAULT_CONFIG } from '@lantern-heist/engine';
import type { Action, ChestId, Coord, View } from '@lantern-heist/engine';
import { createLocalSession } from '@lantern-heist/bots';
import type { LocalSession, ReplayPayload, Role } from '@lantern-heist/engine';
import { draw, tileAt } from './render/draw';
import { pathTo } from './input/path';

const app = document.getElementById('app')!;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let session: LocalSession | null = null;
let view: View | null = null;
let selected: Coord | null = null;
let chosen: Action | null = null;
let screen: 'home' | 'help' | 'game' | 'result' = 'home';
let helpReturnScreen: 'home' | 'game' = 'home';
let remainingMs = DEFAULT_CONFIG.turnSeconds * 1000;
let revealUntil = 0;
let replay: ReplayPayload | null = null;
let remembered = new Map<string, { pos: Coord; type: 'open' | 'rock' | 'tree' | 'chest' }>();
let lastRound = 0;
let lastTurn = 0;
let seed = `lantern-${Date.now()}`;

app.innerHTML = `
  <header class="topbar"><div class="brand"><span class="brand-mark">✦</span><div><strong>LANTERN HEIST</strong><small>WINTER FOG • STEALTH TACTICS</small></div></div><button id="helpBtn" class="quiet">How to play</button></header>
  <main>
    <section id="home" class="screen">
      <div class="eyebrow">A GAME OF HIDE, SEEK & MISDIRECTION</div><h1>Outthink the<br><em>darkness.</em></h1>
      <p class="lede">A simultaneous-turn stealth game. One player slips between the shadows. The other follows the alarms.</p>
      <div class="panel setup">
        <label for="role">Choose your role</label><select id="role"><option value="thief">Thief — sneak and crack a chest</option><option value="guard">Guard — track and catch the Thief</option></select>
        <label for="bot">Opponent strategy</label><select id="bot"><option value="camper">Camper</option><option value="rusher">Rusher</option><option value="responder">Responder</option><option value="decoyBluffer">Decoy bluffer</option></select>
        <button id="start" class="primary wide">Start local match <span>→</span></button>
      </div>
      <div class="feature-row"><div><b>15×15</b><small>GRID</small></div><div><b>8 SEC</b><small>PER TURN</small></div><div><b>VS BOT</b><small>LOCAL PLAY</small></div></div>
    </section>
    <section id="help" class="screen hidden">
      <button class="back" id="helpBack">← Back</button><div class="eyebrow">FIELD MANUAL</div><h1>How to <em>play.</em></h1>
      <div class="panel rules"><h3>Thief</h3><p>Reach a chest, stand next to it, then pick its lock for <b>${DEFAULT_CONFIG.pickTurns} consecutive turns</b>. Use decoys to create false alarms and lanterns to briefly expand your vision.</p><h3>Guard</h3><p>Listen for alarms, move quickly, and finish a turn on or next to the Thief to catch them. A lantern reveals a wider area for one turn.</p><h3>Every turn</h3><p>Choose one action, then press <b>Lock In</b>. Both sides act simultaneously. You have ${DEFAULT_CONFIG.turnSeconds} seconds to decide; a timeout submits Wait. Previously explored terrain stays dimly visible.</p><h3>Controls</h3><p>Tap a highlighted tile to move. Use the action buttons for Pick, Lantern, Decoy or Wait. Your opponent's hidden action and path are never shown.</p></div>
    </section>
    <section id="game" class="screen hidden">
      <div class="game-head"><div><div class="eyebrow" id="roundLabel">ROUND 1</div><h2 id="roleTitle">The Thief</h2></div><div class="timer"><strong id="timer">8.0</strong><small>SECONDS</small></div></div>
      <div id="banner" class="banner">Stay hidden.</div>
      <div class="board-wrap"><canvas id="board" width="750" height="750" aria-label="15 by 15 game board"></canvas></div>
      <div class="hud"><span id="turn">TURN 1 / 30</span><span id="resources"></span></div>
      <p id="goal" class="goal"></p>
      <div id="actions" class="actions"></div>
      <div class="lock-row"><span id="status" aria-live="polite">Tap a highlighted tile or choose an action.</span><button id="lock" class="primary">Lock In →</button></div>
    </section>
    <section id="result" class="screen hidden">
      <div class="eyebrow">ROUND COMPLETE</div><h1 id="resultTitle">The round is over.</h1><p id="resultText" class="lede"></p>
      <div class="panel result-panel"><h3>Replay data</h3><p id="replaySummary"></p><details><summary>Show turn-by-turn replay record</summary><pre id="replayData"></pre></details></div>
      <button id="next" class="primary wide">Continue →</button><button id="restart" class="secondary wide">New match</button>
    </section>
  </main>
  <footer>PLAY SMART. STAY IN THE LIGHT.</footer>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const screens = { home: $('home'), help: $('help'), game: $('game'), result: $('result') };
const canvas = $('board') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

function show(name: typeof screen): void {
  screen = name;
  Object.entries(screens).forEach(([key, el]) => el.classList.toggle('hidden', key !== name));
  $('helpBtn').classList.toggle('hidden', name === 'help');
}
function clearRoundUi(): void {
  selected = null; chosen = null; replay = null; remembered.clear();
}
function remember(v: View): void {
  for (const tile of v.visibleTiles) remembered.set(`${tile.pos.x},${tile.pos.y}`, tile);
}
function beginMatch(): void {
  const humanRole = ($('role') as HTMLSelectElement).value as Role;
  const botId = ($('bot') as HTMLSelectElement).value;
  session = createLocalSession({ humanRole, botId, seed });
  clearRoundUi();
  view = session.getView();
  lastRound = view.roundNumber;
  lastTurn = view.turn;
  remember(view);
  startTurnClock();
  show('game');
  render();
}
function startTurnClock(): void {
  remainingMs = DEFAULT_CONFIG.turnSeconds * 1000;
  revealUntil = 0;
}
function choose(action: Action): void {
  if (!view || view.phase !== 'active' || Date.now() < revealUntil) return;
  chosen = action;
  if (action.type !== 'move') selected = null;
  render();
}
function submit(): void {
  if (!session || !view || view.phase !== 'active' || Date.now() < revealUntil) return;
  const action = chosen ?? { type: 'wait' as const };
  try {
    const previousRound = view.roundNumber;
    const next = session.submitAction(action);
    view = next;
    chosen = null;
    selected = null;
    if (next.roundNumber !== previousRound) remembered.clear();
    remember(next);
    lastRound = next.roundNumber;
    lastTurn = next.turn;
    replay = session.getReplay();
    if (next.phase === 'finished') {
      showResult();
      return;
    }
    revealUntil = Date.now() + DEFAULT_CONFIG.revealMs;
    remainingMs = DEFAULT_CONFIG.turnSeconds * 1000;
    render();
    window.setTimeout(() => {
      if (screen === 'game' && view?.phase === 'active') render();
    }, DEFAULT_CONFIG.revealMs);
  } catch (error) {
    $('status').textContent = error instanceof Error ? error.message : 'Could not submit action.';
  }
}
function showResult(): void {
  if (!session || !view) return;
  replay = session.getReplay();
  const result = view.result;
  const match = session.getMatchState();
  const humanWon = result?.winnerId === view.self.id;
  $('resultTitle').textContent = humanWon ? 'A clean getaway.' : 'The Guard prevailed.';
  $('resultText').textContent = result
    ? `${result.outcome.replaceAll('_', ' ')} • ${result.turns} turns • Round ${result.roundNumber}. ${match.status === 'finished' ? 'The match is decided.' : 'The next round is ready.'}`
    : 'The round has ended.';
  const turns = replay?.turns ?? [];
  $('replaySummary').textContent = `${turns.length} turns recorded · map ${replay?.mapId ?? 'unavailable'} · seed ${replay?.seed ?? 'unavailable'}`;
  $('replayData').textContent = replay ? JSON.stringify(replay.turns, null, 2) : 'Replay is not available.';
  $('next').textContent = match.status === 'finished' ? 'Match complete' : 'Next round →';
  $('next').toggleAttribute('disabled', match.status === 'finished');
  $('next').classList.toggle('hidden', match.status === 'finished');
  show('result');
}
function nextRound(): void {
  if (!session) return;
  const match = session.getMatchState();
  if (match.status === 'finished') return;
  clearRoundUi();
  view = session.nextRound();
  remember(view);
  startTurnClock();
  show('game');
  render();
}
function render(): void {
  if (!view) return;
  remember(view);
  const v = view;
  const ringing = v.alarms.find(a => a.status === 'ringing');
  const empty = v.alarms.find(a => a.status === 'empty');
  const triggered = v.events.find(e => e.kind === 'alarm_trigger');
  const cleared = v.events.find(e => e.kind === 'alarm_empty');
  const banner = $('banner');
  banner.className = 'banner';
  if (v.role === 'guard' && ringing) {
    banner.textContent = `ALARM · Chest ${ringing.chest} · ${ringing.turnsLeft} turns remaining`;
    banner.classList.add('alarm');
  } else if (v.role === 'guard' && empty) banner.textContent = `CHEST ${empty.chest} · EMPTY`;
  else if (triggered) banner.textContent = `ALARM TRIGGERED · CHEST ${triggered.chest}`;
  else if (cleared) banner.textContent = `ALARM CLEARED · CHEST ${cleared.chest}`;
  else banner.textContent = v.role === 'thief' ? 'Stay hidden. Every move leaves a choice.' : 'Listen for alarms. Cover your ground.';
  $('roundLabel').textContent = `ROUND ${v.roundNumber} · ${v.phase.toUpperCase()}`;
  $('roleTitle').textContent = v.role === 'thief' ? 'The Thief' : 'The Guard';
  $('turn').textContent = `TURN ${v.turn} / ${v.maxTurns}`;
  $('resources').textContent = v.role === 'thief'
    ? `LANTERNS ${v.self.lanternsLeft} · DECOYS ${v.thief.decoysLeft}`
    : `LANTERNS ${v.self.lanternsLeft}`;
  $('goal').textContent = v.role === 'thief'
    ? `OPEN A CHEST · PICK FOR ${DEFAULT_CONFIG.pickTurns} CONSECUTIVE TURNS`
    : 'CATCH THE THIEF · FINISH ADJACENT OR ON THEIR TILE';
  const actions = $('actions');
  actions.innerHTML = '';
  const nextChest = v.role === 'thief' ? v.chests.find(c => Math.abs(c.pos.x-v.self.pos.x)+Math.abs(c.pos.y-v.self.pos.y)===1) : undefined;
  if (v.role === 'thief') {
    addAction('Pick lock', () => nextChest && choose({type:'pick',chest:nextChest.id}), chosen?.type==='pick', !nextChest);
  }
  addAction('Lantern', () => choose({type:'lantern'}), chosen?.type==='lantern', v.self.lanternsLeft<=0);
  if (v.role === 'thief') for (const chest of v.chests) {
    addAction(`Decoy ${chest.id}`, () => choose({type:'decoy',chest:chest.id as ChestId}), chosen?.type==='decoy' && chosen.chest===chest.id, v.thief.decoysLeft<=0);
  }
  addAction('Wait', () => choose({type:'wait'}), chosen?.type==='wait');
  const locked = Date.now() < revealUntil;
  $('lock').toggleAttribute('disabled', locked || v.phase !== 'active');
  $('lock').textContent = locked ? 'Resolving…' : 'Lock In →';
  $('status').textContent = locked ? 'Turn resolved. Review the board…' : chosen ? `Ready: ${chosen.type.toUpperCase()}` : 'Tap a highlighted tile to move, or choose an action.';
  canvas.style.opacity = locked ? '0.82' : '1';
  draw(ctx, { view: v, selected, timeMs: performance.now(), reduceMotion, rememberedTiles: [...remembered.values()] });
}
function addAction(label: string, handler: () => void, pressed = false, disabled = false): void {
  const b = document.createElement('button');
  b.textContent = label;
  b.className = `action${pressed ? ' selected' : ''}`;
  b.disabled = disabled || Date.now() < revealUntil;
  b.setAttribute('aria-pressed', String(pressed));
  b.addEventListener('click', handler);
  $('actions').appendChild(b);
}

canvas.addEventListener('click', e => {
  if (!view || Date.now() < revealUntil || view.phase !== 'active') return;
  const target = tileAt(canvas, e.clientX, e.clientY);
  const path = pathTo(view, target);
  if (!path) return;
  selected = target;
  chosen = {type:'move',path};
  render();
});
$('start').addEventListener('click', beginMatch);
$('helpBtn').addEventListener('click', () => { helpReturnScreen = screen === 'game' ? 'game' : 'home'; show('help'); });
$('helpBack').addEventListener('click', () => show(helpReturnScreen));
$('lock').addEventListener('click', submit);
$('next').addEventListener('click', nextRound);
$('restart').addEventListener('click', () => { seed = `lantern-${Date.now()}`; show('home'); });
window.setInterval(() => {
  if (screen !== 'game' || !view || view.phase !== 'active') return;
  if (Date.now() < revealUntil) {
    $('timer').textContent = '…';
    return;
  }
  remainingMs -= 100;
  $('timer').textContent = (Math.max(0, remainingMs) / 1000).toFixed(1);
  if (remainingMs <= 0) {
    chosen = {type:'wait'};
    submit();
  }
}, 100);

function frame(ms: number): void {
  if (screen === 'game' && view) draw(ctx, { view, selected, timeMs: ms, reduceMotion, rememberedTiles: [...remembered.values()] });
  requestAnimationFrame(frame);
}
show('home');
requestAnimationFrame(frame);
