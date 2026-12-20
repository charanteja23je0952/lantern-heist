import { DEFAULT_CONFIG } from '@lantern-heist/engine';
import type { Coord, ReplayPayload } from '@lantern-heist/engine';
import { bell, boots, chest, hero, pill, pine, rock } from './sprites';

const N = DEFAULT_CONFIG.gridSize;

/** Draws the reveal replay: both full paths, every alarm marked real or fake, lantern glows. `shown` = turns played so far. */
export function drawReplay(canvas: HTMLCanvasElement, replay: ReplayPayload, shown: number, timeMs: number, calm: boolean): void {
  const ctx = canvas.getContext('2d')!;
  const W = canvas.width;
  if (!W) return;
  const ppt = W / N;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, W);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, W, W, W * 0.03);
  ctx.clip();
  ctx.fillStyle = '#0a1122';
  ctx.fillRect(0, 0, W, W);
  ctx.scale(ppt, ppt);
  const px = (n: number) => n / ppt;

  ctx.strokeStyle = 'rgba(80,104,150,0.24)';
  ctx.lineWidth = px(1.2);
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    ctx.moveTo(i, 0);
    ctx.lineTo(i, N);
    ctx.moveTo(0, i);
    ctx.lineTo(N, i);
  }
  ctx.stroke();

  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const t = replay.tiles[y]?.[x];
      if (t === 'tree') pine(ctx, x + 0.5, y + 0.5, 0.85);
      else if (t === 'rock') rock(ctx, x + 0.5, y + 0.5, 0.85);
    }

  const turns = replay.turns.slice(0, shown);
  const first = replay.turns[0];
  const thiefPath: Coord[] = first ? [first.thiefFrom] : [];
  const guardPath: Coord[] = first ? [first.guardFrom] : [];
  for (const t of turns) {
    thiefPath.push(t.thiefTo);
    guardPath.push(t.guardTo);
  }

  const line = (path: Coord[], color: string, dash: number[]) => {
    if (path.length < 2) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = px(3.2);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash.map(px));
    ctx.beginPath();
    path.forEach((p, i) => (i ? ctx.lineTo(p.x + 0.5, p.y + 0.5) : ctx.moveTo(p.x + 0.5, p.y + 0.5)));
    ctx.stroke();
    ctx.setLineDash([]);
  };
  line(guardPath, 'rgba(238,95,106,0.9)', [9, 7]); // dashed, so it is not colour only
  line(thiefPath, 'rgba(244,201,93,0.95)', []);

  // Leap turns: a Guard move of guardLeapDistance straight steps gets a cyan
  // diamond on the midpoint tile so Leap is identifiable in replay.
  for (const t of turns) {
    const a = t.guardAction;
    if (a.type !== 'move' || a.path.length !== DEFAULT_CONFIG.guardLeapDistance) continue;
    const mid = a.path[0]!;
    const mx = mid.x + 0.5;
    const my = mid.y + 0.5;
    ctx.fillStyle = 'rgba(110,200,255,0.85)';
    ctx.strokeStyle = '#bfeaff';
    ctx.lineWidth = px(1.6);
    ctx.beginPath();
    ctx.moveTo(mx, my - 0.22);
    ctx.lineTo(mx + 0.22, my);
    ctx.lineTo(mx, my + 0.22);
    ctx.lineTo(mx - 0.22, my);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    pill(ctx, mx, my - 0.5, 'Leap', { size: 0.18, fg: '#d8f4ff', border: 'rgba(110,200,255,0.7)' });
  }
  for (const p of thiefPath) {
    ctx.fillStyle = '#f4c95d';
    ctx.beginPath();
    ctx.arc(p.x + 0.5, p.y + 0.5, 0.07, 0, Math.PI * 2);
    ctx.fill();
  }

  // lantern glows
  for (const t of turns) {
    for (const [on, p] of [[t.thiefGlow, t.thiefTo], [t.guardGlow, t.guardTo]] as const) {
      if (!on) continue;
      ctx.strokeStyle = 'rgba(255,214,140,0.7)';
      ctx.lineWidth = px(2);
      ctx.beginPath();
      ctx.arc(p.x + 0.5, p.y + 0.5, 0.55, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // chests and alarms (the reveal: real or fake)
  const opened = replay.result.chestOpened;
  for (const c of replay.chests) {
    chest(ctx, c.pos.x + 0.5, c.pos.y + 0.5);
    pill(ctx, c.pos.x + 0.5, c.pos.y + 1.34, c.id);
    if (shown >= replay.turns.length && opened === c.id) {
      ctx.strokeStyle = '#ffe08a';
      ctx.lineWidth = px(3);
      ctx.beginPath();
      ctx.arc(c.pos.x + 0.5, c.pos.y + 0.5, 0.62, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const seen = new Map<string, number>();
  for (const t of turns) {
    for (const a of t.alarmTriggers) {
      const c = replay.chests.find((x) => x.id === a.chest);
      if (!c) continue;
      const n = seen.get(a.chest) ?? 0;
      seen.set(a.chest, n + 1);
      const bx = c.pos.x + 0.5 + (n % 2 ? 0.75 : -0.75);
      const by = c.pos.y - 0.45 - Math.floor(n / 2) * 0.9;
      bell(ctx, bx, by, 0.7, a.real ? '#f4c95d' : '#8ea2c8');
      pill(ctx, bx, by + 0.46, `T${t.turn} ${a.real ? 'REAL' : 'FAKE'}`, {
        size: 0.18,
        fg: a.real ? '#ffe2a0' : '#bcd4ff',
        border: a.real ? 'rgba(244,201,93,0.7)' : 'rgba(142,162,200,0.7)',
      });
    }
  }

  // current positions
  const tp = thiefPath[thiefPath.length - 1];
  const gp = guardPath[guardPath.length - 1];
  if (gp) hero(ctx, gp.x + 0.5, gp.y + 0.5, 'guard');
  if (tp) hero(ctx, tp.x + 0.5, tp.y + 0.5, 'thief');
  if (shown >= replay.turns.length && replay.result.outcome === 'caught' && tp) {
    const r = calm ? 0.8 : 0.7 + 0.15 * Math.sin(timeMs / 300);
    ctx.strokeStyle = 'rgba(238,95,106,0.95)';
    ctx.lineWidth = px(3);
    ctx.beginPath();
    ctx.arc(tp.x + 0.5, tp.y + 0.5, r, 0, Math.PI * 2);
    ctx.stroke();
    pill(ctx, tp.x + 0.5, tp.y - 0.55, 'Caught', { fg: '#ffd7d7', border: 'rgba(238,95,106,0.8)' });
  }
  void boots;
  ctx.restore();
  ctx.strokeStyle = 'rgba(70,92,140,0.85)';
  ctx.lineWidth = Math.max(2, W * 0.004);
  ctx.beginPath();
  ctx.roundRect(1, 1, W - 2, W - 2, W * 0.03);
  ctx.stroke();
}
