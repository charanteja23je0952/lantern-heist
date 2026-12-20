import { DEFAULT_CONFIG as C, isNextTo, leapPathForMove, pathForMove } from '@lantern-heist/engine';
import type { Action, ChestId, Coord, Sector, TileType, View } from '@lantern-heist/engine';
import { createBot } from '@lantern-heist/bots';
import type { Bot } from '@lantern-heist/bots';
import { getSettings, keepAwake, setSetting } from '../a11y';
import { icon } from '../icons';
import { intelFor } from '../intel';
import type { IntelEntry } from '../intel';
import type { GameSession } from '../net/session';
import { Board } from '../render/board';
import type { TrailStep } from '../render/board';
import { sfx } from '../sound';
import { $, toast } from '../ui';

export interface GameDeps {
  session: GameSession;
  /** Demo mode: a bot plays the human side, rounds advance by themselves. */
  demo: boolean;
  /** True while the help overlay is open: phase timers pause and keys are ignored. */
  isPaused(): boolean;
  onHelp(): void;
  onRoundEnd(): void;
  onQuit(): void;
}

type Phase = 'planning' | 'resolving' | 'waiting' | 'reveal' | 'done';
type Dir = 'north' | 'east' | 'south' | 'west';

const same = (a: Coord, b: Coord) => a.x === b.x && a.y === b.y;
const key = (p: Coord) => `${p.x},${p.y}`;
const DIRS: Record<Dir, Coord> = { north: { x: 0, y: -1 }, east: { x: 1, y: 0 }, south: { x: 0, y: 1 }, west: { x: -1, y: 0 } };
const KEY_DIR: Record<string, Dir> = {
  w: 'north', arrowup: 'north', s: 'south', arrowdown: 'south', a: 'west', arrowleft: 'west', d: 'east', arrowright: 'east',
};
const CHEST_KEYS: Record<string, ChestId> = { '1': 'A', '2': 'B', '3': 'C' };
const FRAME_MS = 30; // draw at most ~30 frames per second
const TICK_MS = 50;

function dirName(from: Coord, to: Coord): Dir {
  if (to.x > from.x) return 'east';
  if (to.x < from.x) return 'west';
  return to.y > from.y ? 'south' : 'north';
}

function describe(a: Action | null, from: Coord): string {
  if (!a) return 'Nothing selected';
  switch (a.type) {
    case 'move': {
      let prev = from;
      const names = a.path.map((p) => {
        const d = dirName(prev, p);
        prev = p;
        return d;
      });
      // A Guard path of exactly guardLeapDistance straight steps is a Leap.
      if (a.path.length === C.guardLeapDistance && names.length === C.guardLeapDistance) {
        return `Leap ${names[0]}`;
      }
      return `Move ${names.join(', then ')}`;
    }
    case 'pick': return `Pick the lock at chest ${a.chest}`;
    case 'lantern': return 'Lantern: you stay put and glow';
    case 'decoy': return `Decoy alarm at chest ${a.chest}`;
    case 'wait': return 'Wait this turn';
  }
}

export function mountGame(root: HTMLElement, deps: GameDeps): () => void {
  const { session } = deps;
  const first = session.getView();
  if (!first) {
    root.innerHTML = '<div class="page screen"><p class="lede">Waiting for the match to start…</p></div>';
    return () => undefined;
  }
  let view: View = first;

  // ---------------------------------------------------------------- DOM
  root.innerHTML = `
  <div class="game screen" id="g">
    <div class="g-head">
      <div>
        <div class="g-kicker">Lantern Heist</div>
        <h2 id="title"></h2>
        <div class="sub" id="sub"></div>
      </div>
      <div class="tools">
        <button class="iconbtn" id="snd"></button>
        <button class="iconbtn" id="zm"></button>
        <button class="iconbtn" id="hlp" aria-label="How to play">${icon.help(20)}</button>
      </div>
    </div>
    <div class="banner" id="banner" role="status" aria-live="polite"></div>
    <div class="online-status hidden" id="onlineStatus" role="status" aria-live="polite"></div>
    <div class="board-wrap board" id="bw"><canvas id="cv" role="img"></canvas></div>
    <div class="chips" id="chips"></div>
    <div class="actions" id="acts"></div>
    <div class="picker hidden" id="picker"></div>
    <p class="tip" id="tip"></p>
    <div class="keys" id="keys" aria-hidden="true"></div>
    <div class="intel"><h4>INTEL LOG</h4><ul id="intel" aria-live="polite"></ul></div>
    <div class="lockbar sticky"><div class="sel" id="sel"></div><button class="cta" id="lock">Lock in</button></div>
    <button class="link quit" id="quit"></button>
  </div>`;
  const canvas = $<HTMLCanvasElement>(root, '#cv');
  const board = new Board(canvas);

  // ---------------------------------------------------------------- state
  let phase: Phase = session.mode === 'online' ? 'waiting' : 'planning';
  let chosen: Action | null = null;
  let selected: Coord | null = null;
  let plannedPath: Coord[] = [];
  let keySteps: Coord[] = [];
  let decoyOpen = false;
  let lockedAction: Action | null = null;
  let actionSent = false;

  // clock (performance.now ms). Phase deadlines shift while the help overlay is open.
  let phaseEnd = 0; // end of the resolving or reveal phase
  let demoAt = 0;
  let demoStage = 0;
  let demoAction: Action | null = null;
  let lastTick = performance.now();
  let lastOnlineSeconds: number | null = null;

  // client memory (S5). Built only from Views.
  const memory = new Map<string, TileType>();
  let roundNo = view.roundNumber;
  let ghost: { pos: Coord; seenTurn: number } | null = null;
  let ping: { sector: Sector; turn: number } | null = null;
  const trail: { pos: Coord; angle: number; turn: number; n: number }[] = [];
  let trailN = 0;
  let intel: IntelEntry[] = [];
  let tween: { pts: Coord[]; start: number; dur: number } | null = null;

  const demoBot: Bot | null = deps.demo ? createBot('responder', `demo-human-${first.roundNumber}-${Date.now()}`) : null;
  const speedOf = () => (view.role === 'thief' ? C.thiefSpeed : C.guardSpeed);

  // ---------------------------------------------------------------- memory
  function resetMemory(): void {
    memory.clear();
    ghost = null;
    ping = null;
    trail.length = 0;
    intel = [];
    tween = null;
  }

  /** Fold a new View into the client's memory. `prev`/`action` are null for the very first View. */
  function absorb(prev: View | null, next: View, action: Action | null): void {
    if (next.roundNumber !== roundNo || (prev && next.turn < prev.turn)) {
      roundNo = next.roundNumber;
      resetMemory();
    }
    for (const t of next.visibleTiles) memory.set(key(t.pos), t.type);

    // the resolved turn this View describes (turn 1 has no resolution yet)
    const resolved = Math.max(1, next.turn - 1);
    if (next.opponent) ghost = { pos: next.opponent.pos, seenTurn: resolved };
    if (next.role === 'guard' && next.guard.earlyPing !== null) ping = { sector: next.guard.earlyPing, turn: next.turn };

    // own trail from my own submitted path, and the tween of my sprite
    if (prev && action && action.type === 'move' && !same(prev.self.pos, next.self.pos)) {
      const end = action.path[action.path.length - 1];
      const calm = getSettings().reduceMotion;
      if (end && same(end, next.self.pos)) {
        const pts = [prev.self.pos, ...action.path];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i]!;
          const b = pts[i + 1]!;
          trail.push({ pos: a, angle: Math.atan2(b.y - a.y, b.x - a.x), turn: prev.turn, n: trailN++ });
        }
        if (!calm) tween = { pts, start: performance.now(), dur: 200 * (pts.length - 1) };
      } else if (!calm) {
        tween = { pts: [prev.self.pos, next.self.pos], start: performance.now(), dur: 220 };
      }
    }
    while (trail.length && next.turn - trail[0]!.turn > 6) trail.shift();

    // intel log, newest first, stamped with the turn that was resolved
    if (prev) {
      const entries = intelFor(next).map((e) => ({ ...e, turn: resolved }));
      for (const e of entries.reverse()) intel.unshift(e);
      intel = intel.slice(0, 12);
    }
  }

  // ---------------------------------------------------------------- selection
  function clearSel(): void {
    chosen = null;
    selected = null;
    plannedPath = [];
    keySteps = [];
    decoyOpen = false;
  }

  function pickMove(target: Coord): boolean {
    // Guard Leap landings are chosen automatically on tap.
    const lp = leapPathForMove(view, target, C.guardLeapDistance);
    if (lp) {
      chosen = { type: 'move', path: lp };
      selected = target;
      plannedPath = lp;
      decoyOpen = false;
      return true;
    }
    const p = pathForMove(view, target, speedOf());
    if (!p) return false;
    chosen = { type: 'move', path: p };
    selected = target;
    plannedPath = p;
    decoyOpen = false;
    return true;
  }

  function chooseAction(a: Action): void {
    if (chosen && JSON.stringify(chosen) === JSON.stringify(a)) {
      clearSel();
      return;
    }
    clearSel();
    chosen = a;
    decoyOpen = a.type === 'decoy';
  }

  /** The chest the Thief stands next to (the one already being picked wins). */
  function adjacentChest(): ChestId | null {
    const v = view;
    if (v.role !== 'thief') return null;
    const near = v.chests.filter((c) => isNextTo(v.self.pos, c.pos));
    return (near.find((c) => c.id === v.thief.pickChest) ?? near[0])?.id ?? null;
  }

  function stepKey(dir: Dir): void {
    const d = DIRS[dir];
    let steps = [...keySteps];
    const last = steps[steps.length - 1];
    if (last && last.x === -d.x && last.y === -d.y) steps.pop();
    else if (last && (last.x !== d.x || last.y !== d.y)) {
      // A different direction starts a fresh one-tile step, never a corner turn.
      steps = [d];
    } else {
      // Same direction again: a second step is a Leap while it is ready.
      const max = view.role === 'guard' && view.guard.leapReady ? C.guardLeapDistance : speedOf();
      if (steps.length >= max) steps = [d];
      else steps.push(d);
    }
    let x = view.self.pos.x;
    let y = view.self.pos.y;
    for (const s of steps) {
      x += s.x;
      y += s.y;
    }
    if (steps.length === 0 || (x === view.self.pos.x && y === view.self.pos.y)) {
      if (chosen?.type === 'move') clearSel();
      keySteps = steps.length === 0 ? [] : steps;
      return;
    }
    if (!pickMove({ x, y })) {
      toast('You cannot go that way', 1200);
      return;
    }
    keySteps = steps;
  }

  // ---------------------------------------------------------------- turn flow
  function startPlanning(): void {
    phase = 'planning';
    clearSel();
    lockedAction = null;
    const now = performance.now();
    if (deps.demo) {
      demoAt = now + 1000 + Math.random() * 700;
      demoStage = 0;
      demoAction = null;
    }
    refresh();
  }

  function lockIn(action: Action): void {
    if (phase !== 'planning') return;
    phase = 'resolving';
    lockedAction = action;
    actionSent = false;
    phaseEnd = performance.now() + 400 + Math.random() * 400; // client-only cadence delay (UX handoff)
    sfx.lock();
    refresh();
  }

  function resolveNow(): void {
    const prev = view;
    const action = lockedAction ?? { type: 'wait' as const };
    if (session.mode === 'online') {
      if (actionSent) return;
      if (!session.isConnected()) {
        phase = 'planning';
        lockedAction = null;
        toast('Reconnecting. Your action was not sent.', 2400);
        refresh();
        return;
      }
      actionSent = true;
      session.lock(action);
      refresh();
      return;
    }
    try {
      session.lock(action);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not lock in', 2400);
      startPlanning();
      return;
    }
    const next = session.getView();
    if (!next || next === prev) {
      startPlanning();
      return;
    }
    view = next;
    absorb(prev, next, action);
    reactToEvents(next);
    const notable = next.events.some((e) => e.kind !== 'self_action');
    const finished = next.phase === 'finished';
    phase = 'reveal';
    phaseEnd = performance.now() + (finished || notable ? C.revealMs : 500);
    clearSel();
    refresh();
  }

  function reactToEvents(v: View): void {
    let flash = false;
    for (const e of v.events) {
      if (e.kind === 'alarm_trigger') {
        sfx.alarm();
        flash = true;
      } else if (e.kind === 'alarm_empty') sfx.empty();
      else if (e.kind === 'opponent_glow') sfx.lantern();
      else if (e.kind === 'self_action' && e.action.type === 'lantern') sfx.lantern();
    }
    updateBanner();
    if (flash) {
      const b = $(root, '#banner');
      b.classList.remove('flash');
      void b.offsetWidth;
      b.classList.add('flash');
    }
  }

  function tick(): void {
    const now = performance.now();
    const dt = now - lastTick;
    lastTick = now;
    if (deps.isPaused()) {
      // the help overlay is open: freeze phase deadlines
      phaseEnd += dt;
      demoAt += dt;
      return;
    }
    if (session.mode === 'online' && phase === 'planning') {
      const deadline = session.getTurnDeadlineMs();
      const secondsLeft = deadline === null ? null : Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      if (secondsLeft !== lastOnlineSeconds) updateOnlineStatus();
    }
    if (phase === 'planning') {
      if (deps.demo && now >= demoAt && demoBot) {
        if (demoStage === 0) {
          try {
            demoAction = demoBot.chooseAction(view);
          } catch {
            demoAction = { type: 'wait' };
          }
          if (demoAction.type === 'move') {
            const end = demoAction.path[demoAction.path.length - 1];
            chosen = demoAction;
            selected = end ?? null;
            plannedPath = [...demoAction.path];
          } else {
            chosen = demoAction;
            decoyOpen = demoAction.type === 'decoy';
          }
          demoStage = 1;
          demoAt = now + 500;
          refresh();
        } else if (demoAction) {
          lockIn(demoAction);
        }
      }
    } else if (phase === 'resolving') {
      if (session.mode === 'online') {
        if (now >= phaseEnd) resolveNow();
      } else if (now >= phaseEnd) resolveNow();
    } else if (phase === 'waiting') {
      if (
        session.mode === 'online' &&
        !view.self.lockedIn &&
        session.isConnected() &&
        session.getRoomPhase() === 'ready' &&
        session.getTurnDeadlineMs() !== null
      ) startPlanning();
    } else if (phase === 'reveal') {
      if (now >= phaseEnd) {
        if (view.phase === 'finished') {
          phase = 'done';
          deps.onRoundEnd();
        } else if (
          session.mode === 'online' &&
          (session.getRoomPhase() !== 'ready' || session.getTurnDeadlineMs() === null)
        ) {
          phase = 'waiting';
          refresh();
        } else startPlanning();
      }
    }
  }

  // ---------------------------------------------------------------- UI
  function chipText(id: ChestId): { text: string; cls: string } {
    const a = view.alarms.find((x) => x.chest === id);
    let text = `${id}: Quiet`;
    let cls = '';
    if (a && a.status === 'ringing') {
      const label = view.role === 'thief' ? view.thief.alarmLabels.find((l) => l.chest === id)?.label : undefined;
      text = label ? `${id}: ${label === 'real' ? 'Real' : 'Decoy'} ${a.turnsLeft}t` : `${id}: Alarm ${a.turnsLeft}t`;
      cls = 'ring';
    } else if (a) {
      text = `${id}: Empty`;
      cls = 'empty';
    }
    if (view.role === 'thief' && view.thief.pickChest === id && view.thief.pickProgress > 0) {
      text += ` · Pick ${view.thief.pickProgress}/${C.pickTurns}`;
    }
    return { text, cls };
  }

  function updateBanner(): void {
    const v = view;
    const b = $(root, '#banner');
    const ringing = v.alarms.filter((a) => a.status === 'ringing');
    const emptied = v.events.find((e) => e.kind === 'alarm_empty');
    const glow = v.events.find((e) => e.kind === 'opponent_glow');
    let cls = 'banner info';
    let ic: string = icon.eye(22);
    let title = '';
    let detail = '';
    const thief = v.role === 'thief';
    if (ringing.length > 0) {
      cls = 'banner alarm';
      ic = icon.bell(22);
      const one = ringing.length === 1 ? ringing[0]! : null;
      if (one) {
        const label = v.role === 'thief' ? v.thief.alarmLabels.find((l) => l.chest === one.chest)?.label : undefined;
        if (thief) {
          title = label === 'real' ? `Real alarm at chest ${one.chest}.` : `Decoy ringing at chest ${one.chest}.`;
          detail = label === 'real'
            ? `The Guard hears it too. It rings for ${one.turnsLeft} more turns.`
            : `It rings for ${one.turnsLeft} more turns. The Guard may walk into it.`;
        } else {
          title = `Alarm at chest ${one.chest}.`;
          detail = `It rings for ${one.turnsLeft} more turns. Stand within ${C.emptyRadius} tiles to find out if it is fake.`;
        }
      } else {
        title = `Alarms at ${ringing.map((a) => a.chest).join(' and ')}.`;
        detail = thief
          ? 'Check the chips below for which ones are real.'
          : `Real and fake look the same. Stand within ${C.emptyRadius} tiles of a chest to test it.`;
      }
    } else if (emptied && emptied.kind === 'alarm_empty') {
      title = thief ? `The Guard checked chest ${emptied.chest}.` : `Chest ${emptied.chest} is empty.`;
      detail = thief ? 'That alarm is cleared.' : 'It was a false alarm.';
    } else if (glow) {
      title = 'A lantern glowed nearby.';
      detail = 'Their exact tile was shown for this turn only.';
    } else if (v.role === 'thief' && v.thief.pickProgress > 0 && v.thief.pickChest) {
      title = `Picking chest ${v.thief.pickChest}: ${v.thief.pickProgress} of ${C.pickTurns}.`;
      detail = 'Pick again to keep going. Any other action starts you over.';
    } else if (v.role === 'thief' && v.thief.footstep) {
      title = `Footsteps from the ${v.thief.footstep}.`;
      detail = 'The Guard is close but out of sight.';
    } else {
      title = thief ? 'All quiet.' : 'All quiet. Hold your ground.';
      detail = thief ? `Reach a chest and pick it for ${C.pickTurns} turns.` : 'Listen for alarms. Fake ones can be tested up close.';
    }
    b.className = cls;
    b.innerHTML = `${ic}<div><b>${title}</b> <span>${detail}</span></div>`;
  }

  function updateOnlineStatus(): void {
    const onlineStatus = $(root, '#onlineStatus');
    onlineStatus.classList.toggle('hidden', session.mode !== 'online');
    if (session.mode !== 'online') {
      lastOnlineSeconds = null;
      return;
    }
    const deadline = session.getTurnDeadlineMs();
    const secondsLeft = deadline === null ? null : Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const roomPhase = session.getRoomPhase();
    const error = session.getError();
    if (!session.isConnected()) onlineStatus.textContent = 'Connection interrupted. Reconnecting…';
    else if (error) onlineStatus.textContent = error;
    else if (roomPhase === 'paused') onlineStatus.textContent = 'Match paused while a player reconnects.';
    else if (phase === 'resolving') onlineStatus.textContent = 'Submitting your action to the server…';
    else if (phase === 'waiting' && view.self.lockedIn) onlineStatus.textContent = 'Action locked. Waiting for the opponent…';
    else if (phase === 'waiting' || (roomPhase === 'ready' && deadline === null)) onlineStatus.textContent = 'Server resolving the turn…';
    else if (phase === 'reveal') onlineStatus.textContent = 'Turn resolved. Preparing the next turn…';
    else if (secondsLeft !== null) onlineStatus.textContent = `Your action is due in ${secondsLeft}s. Choose an action and Lock In.`;
    else onlineStatus.textContent = 'Waiting for the server to open the turn…';
    lastOnlineSeconds = secondsLeft;
    onlineStatus.classList.toggle('is-error', !session.isConnected() || Boolean(error));
  }

  function refresh(): void {
    const v = view;
    const thief = v.role === 'thief';
    const busy = phase !== 'planning';
    const sudden = v.roundNumber > C.roundsPerMatch;
    $(root, '#title').textContent = thief ? 'The Thief' : 'The Guard';
    $(root, '#sub').textContent = `${sudden ? 'Sudden death' : `Round ${v.roundNumber} of ${C.roundsPerMatch}`} · Turn ${v.turn} of ${v.maxTurns}`;
    canvas.setAttribute(
      'aria-label',
      `Game board, 15 by 15. You are the ${thief ? 'Thief' : 'Guard'} at column ${v.self.pos.x + 1}, row ${v.self.pos.y + 1}. ${v.reachable.length} tiles to move to.`,
    );
    $(root, '#bw').classList.toggle('busy', busy);

    // chips
    const leapChip =
      v.role === 'guard'
        ? `<span class="chip leap${v.guard.leapReady ? ' ready' : ''}">${v.guard.leapReady ? 'Leap: Ready' : 'Leap: Recovering'}</span>`
        : v.opponent?.leapReady !== undefined
          ? `<span class="chip leapfoe${v.opponent.leapReady ? ' ready' : ''}">Guard Leap: ${v.opponent.leapReady ? 'Ready' : 'Recovering'}</span>`
          : '';
    $(root, '#chips').innerHTML =
      v.chests
        .map((c) => {
          const t = chipText(c.id);
          const real = thief && t.text.includes('Real') ? ' real' : '';
          const decoy = thief && t.text.includes('Decoy') ? ' decoy' : '';
          return `<span class="chip ${t.cls}${real}${decoy}">${t.text}</span>`;
        })
        .join('') + leapChip;

    // actions
    const near = adjacentChest();
    const acts: string[] = [];
    const btn = (id: string, ic: string, label: string, pressed: boolean, disabled: boolean, badge?: number) =>
      `<button class="act" data-act="${id}" aria-pressed="${pressed}" ${disabled || busy || deps.demo ? 'disabled' : ''}>${ic}<span>${label}</span>${badge !== undefined ? `<span class="badge" aria-label="${badge} left">${badge}</span>` : ''}</button>`;
    acts.push(btn('lantern', icon.lantern(18), 'Lantern', chosen?.type === 'lantern', v.self.lanternsLeft <= 0, v.self.lanternsLeft));
    acts.push(btn('wait', icon.hourglass(18), 'Wait', chosen?.type === 'wait', false));
    if (v.role === 'thief') {
      acts.push(btn('pick', icon.lock(18), 'Pick lock', chosen?.type === 'pick', near === null));
      acts.push(btn('decoy', icon.bell(18), 'Decoy', chosen?.type === 'decoy' || decoyOpen, v.thief.decoysLeft <= 0, v.thief.decoysLeft));
    }
    $(root, '#acts').innerHTML = acts.join('');

    // decoy chest picker
    const picker = $(root, '#picker');
    picker.classList.toggle('hidden', !(v.role === 'thief' && decoyOpen));
    if (v.role === 'thief') {
      picker.innerHTML =
        `<span>Decoy at</span>` +
        v.chests
          .map((c) => {
            const blocked = v.thief.pickChest === c.id && v.thief.pickProgress > 0;
            const on = chosen?.type === 'decoy' && chosen.chest === c.id;
            return `<button class="opt" data-decoy="${c.id}" aria-pressed="${on}" ${blocked || busy ? 'disabled' : ''}>${c.id}</button>`;
          })
          .join('');
    }

    // hint
    let tip = 'Tap a lit tile to move, or choose an action.';
    if (deps.demo) tip = 'Demo: a bot is playing your side.';
    else if (phase === 'resolving') tip = 'Locked in. Waiting for the turn to resolve…';
    else if (phase === 'reveal') tip = 'Turn resolved. Look at the board.';
    else if (!thief && !v.guard.leapReady) tip = 'Leap is recovering. Walk, lantern or wait — it is ready again next turn.';
    else if (!thief && v.guard.leapReady) tip = 'Tap a lit tile to walk. Cyan diamonds Leap 2 tiles in a straight line — press a direction twice.';
    else if (thief && v.thief.pickProgress > 0) tip = `Keep picking chest ${v.thief.pickChest}. ${C.pickTurns - v.thief.pickProgress} more turns to open it.`;
    else if (near) tip = `You are next to chest ${near}. Pick the lock for ${C.pickTurns} turns in a row.`;
    $(root, '#tip').textContent = tip;
    $(root, '#keys').innerHTML = (thief ? ['WASD', 'Q', 'E', '1 2 3', 'Space', 'Enter'] : ['WASD', 'Q', 'Space', 'Enter']).map((k) => `<span>${k}</span>`).join('');

    // intel log
    const shown = intel.slice(0, 5);
    $(root, '#intel').innerHTML = shown.length
      ? shown.map((e) => `<li class="${e.kind}"><i></i><span>T${e.turn} · ${e.text}</span></li>`).join('')
      : '<li class="empty"><i></i><span>Nothing to report yet</span></li>';

    // selection summary and lock button
    const sel = $(root, '#sel');
    sel.textContent = describe(chosen, v.self.pos);
    sel.classList.toggle('ready', chosen !== null);
    const lock = $<HTMLButtonElement>(root, '#lock');
    const onlineReady = session.mode !== 'online' ||
      (session.isConnected() && session.getRoomPhase() === 'ready' && session.getTurnDeadlineMs() !== null && !v.self.lockedIn);
    lock.disabled = busy || deps.demo || !onlineReady;
    lock.textContent = phase === 'resolving'
      ? session.mode === 'online' ? 'Submitting…' : 'Resolving…'
      : phase === 'waiting' || phase === 'reveal' || phase === 'done'
        ? 'Locked in'
        : deps.demo
          ? 'Demo playing'
          : 'Lock in';

    updateOnlineStatus();
    updateBanner();
    syncTools();
  }

  function onSessionUpdate(): void {
    if (session.mode !== 'online') return;
    const error = session.getError();
    if (error && (phase === 'resolving' || (phase === 'waiting' && view.self.lockedIn))) {
      phase = 'planning';
      actionSent = false;
      lockedAction = null;
      clearSel();
      toast(error, 2600);
      refresh();
      return;
    }

    const next = session.getView();
    if (next && (next.turn > view.turn || next.roundNumber !== view.roundNumber || (next.phase === 'finished' && view.phase !== 'finished'))) {
      const prev = view;
      view = next;
      absorb(prev, next, lockedAction);
      reactToEvents(next);
      clearSel();
      actionSent = false;
      if (next.phase === 'finished') {
        phase = 'done';
        refresh();
        deps.onRoundEnd();
        return;
      }
      phase = 'reveal';
      phaseEnd = performance.now() + C.revealMs;
      refresh();
      return;
    }

    if (next && next.turn === view.turn && next.roundNumber === view.roundNumber && next.self.lockedIn) {
      view = next;
      phase = 'waiting';
      actionSent = true;
    }
    refresh();
  }

  function syncTools(): void {
    const s = getSettings();
    const snd = $(root, '#snd');
    snd.innerHTML = s.sound ? icon.soundOn(20) : icon.soundOff(20);
    snd.setAttribute('aria-label', s.sound ? 'Mute sound' : 'Turn sound on');
    snd.setAttribute('aria-pressed', String(!s.sound));
    const zm = $(root, '#zm');
    zm.innerHTML = icon.zoom(20);
    zm.setAttribute('aria-label', s.zoom ? 'Show the whole board' : 'Zoom in on you');
    zm.setAttribute('aria-pressed', String(s.zoom));
    $(root, '#quit').textContent = deps.demo ? 'Stop demo' : 'Quit match';
  }

  // ---------------------------------------------------------------- input
  const onCanvasClick = (e: MouseEvent): void => {
    if (phase !== 'planning' || deps.demo || view.phase !== 'active') return;
    const t = board.tileAt(e.clientX, e.clientY);
    if (!t || same(t, view.self.pos)) return;
    if (selected && same(selected, t)) clearSel();
    else if (!pickMove(t)) {
      toast('Tap a lit tile to move', 1200);
      return;
    }
    refresh();
  };
  canvas.addEventListener('click', onCanvasClick);

  $(root, '#acts').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
    if (!b || phase !== 'planning') return;
    const act = b.dataset.act;
    if (act === 'lantern') chooseAction({ type: 'lantern' });
    else if (act === 'wait') chooseAction({ type: 'wait' });
    else if (act === 'pick') {
      const c = adjacentChest();
      if (c) chooseAction({ type: 'pick', chest: c });
    } else if (act === 'decoy') {
      if (decoyOpen && chosen?.type !== 'decoy') decoyOpen = false;
      else if (decoyOpen) clearSel();
      else {
        clearSel();
        decoyOpen = true;
      }
    }
    refresh();
  });
  $(root, '#picker').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-decoy]');
    if (!b || phase !== 'planning') return;
    chooseAction({ type: 'decoy', chest: b.dataset.decoy as ChestId });
    refresh();
  });
  const doLock = (): void => {
    if (phase !== 'planning' || deps.demo) return;
    if (!chosen) {
      toast('Choose a move or an action first', 1600);
      return;
    }
    lockIn(chosen);
  };
  $(root, '#lock').addEventListener('click', doLock);
  $(root, '#quit').addEventListener('click', () => deps.onQuit());
  $(root, '#hlp').addEventListener('click', () => deps.onHelp());
  $(root, '#snd').addEventListener('click', () => {
    setSetting('sound', !getSettings().sound);
    syncTools();
  });
  $(root, '#zm').addEventListener('click', () => {
    setSetting('zoom', !getSettings().zoom);
    syncTools();
  });

  const onKey = (e: KeyboardEvent): void => {
    if (deps.isPaused() || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
    const k = e.key.toLowerCase();
    const handled = k in KEY_DIR || k in CHEST_KEYS || [' ', 'spacebar', 'enter', 'q', 'e', 'escape', 'backspace'].includes(k);
    if (!handled) return;
    if (phase !== 'planning' || deps.demo || view.phase !== 'active') return;
    // a focused button would also "click" on Space or Enter: take focus away first
    if (target && target.tagName === 'BUTTON') target.blur();
    e.preventDefault();
    if (e.repeat) return;
    const dir = KEY_DIR[k];
    if (dir) stepKey(dir);
    else if (k === 'q') {
      if (view.self.lanternsLeft > 0) chooseAction({ type: 'lantern' });
    } else if (k === 'e') {
      const c = adjacentChest();
      if (c) chooseAction({ type: 'pick', chest: c });
    } else if (k in CHEST_KEYS) {
      const id = CHEST_KEYS[k]!;
      if (view.role === 'thief' && view.thief.decoysLeft > 0 && !(view.thief.pickChest === id && view.thief.pickProgress > 0)) {
        chooseAction({ type: 'decoy', chest: id });
      }
    } else if (k === ' ' || k === 'spacebar') chooseAction({ type: 'wait' });
    else if (k === 'enter') {
      doLock();
      return;
    } else clearSel(); // Escape, Backspace
    refresh();
  };
  window.addEventListener('keydown', onKey);

  // ---------------------------------------------------------------- draw loop (capped at ~30 fps)
  let raf = 0;
  let lastDraw = 0;
  const loop = (t: number): void => {
    raf = requestAnimationFrame(loop);
    if (t - lastDraw < FRAME_MS || document.hidden) return;
    lastDraw = t;
    const s = getSettings();
    let sp = { x: view.self.pos.x, y: view.self.pos.y };
    if (tween) {
      const k = Math.min(1, (performance.now() - tween.start) / tween.dur);
      const segs = tween.pts.length - 1;
      const eased = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const f = eased * segs;
      const i = Math.min(segs - 1, Math.floor(f));
      const a = tween.pts[i]!;
      const b = tween.pts[i + 1]!;
      const u = f - i;
      sp = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      if (k >= 1) tween = null;
    }
    const steps: TrailStep[] = trail.map((st) => ({ pos: st.pos, angle: st.angle, age: view.turn - st.turn, n: st.n }));
    board.draw({
      view,
      memory,
      selected,
      plannedPath,
      ghost,
      ping: ping ? { sector: ping.sector, age: view.turn - ping.turn } : null,
      trail: steps,
      selfPos: sp,
      zoom: s.zoom,
      timeMs: t,
      reduceMotion: s.reduceMotion,
    });
  };

  // ---------------------------------------------------------------- start
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') void keepAwake(true);
  };
  document.addEventListener('visibilitychange', onVisible);
  void keepAwake(true);

  const unsubscribeSession = session.onUpdate(onSessionUpdate);
  absorb(null, view, null);
  if (view.phase === 'finished') {
    phase = 'done';
    queueMicrotask(() => deps.onRoundEnd());
  } else if (
    session.mode === 'online' &&
    (view.self.lockedIn || !session.isConnected() || session.getRoomPhase() !== 'ready' || session.getTurnDeadlineMs() === null)
  ) {
    phase = 'waiting';
    refresh();
  } else startPlanning();
  const interval = window.setInterval(tick, TICK_MS);
  raf = requestAnimationFrame(loop);

  return () => {
    phase = 'done';
    window.clearInterval(interval);
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVisible);
    unsubscribeSession();
    canvas.removeEventListener('click', onCanvasClick);
    board.destroy();
    void keepAwake(false);
  };
}
