import { DEFAULT_CONFIG } from '@lantern-heist/engine';
import type { Coord, View } from '@lantern-heist/engine';

const N = DEFAULT_CONFIG.gridSize;

const COLORS = {
  bg: '#05080f',
  seen: '#16213a',
  rock: '#5b6577',
  tree: '#1f4d3a',
  chest: '#f4c95d',
  self: '#e6ecf5',
  opponent: '#ff6b6b',
  reach: 'rgba(244, 201, 93, 0.28)',
  reachLine: '#f4c95d',
};

/** Radius of the light around the player this turn (S1). Display only. */
export function lightRadius(view: View): number {
  const usedLantern = view.events.some((e) => e.kind === 'self_action' && e.action.type === 'lantern');
  if (!usedLantern) return DEFAULT_CONFIG.visionBase;
  return view.role === 'thief' ? DEFAULT_CONFIG.lanternThief : DEFAULT_CONFIG.lanternGuard;
}

export interface DrawOptions {
  view: View;
  /** Tile the player picked to move to, if any. */
  selected: Coord | null;
  /** Animation clock in ms (for the slow lantern pulse; < 3 pulses per second). */
  timeMs: number;
  reduceMotion: boolean;
  /** Previously explored terrain, retained locally for fog-of-war memory (S5). */
  rememberedTiles?: readonly { pos: Coord; type: 'open' | 'rock' | 'tree' | 'chest' }[];
}

export function tileSizeFor(canvas: HTMLCanvasElement): number {
  return canvas.width / N;
}

export function draw(ctx: CanvasRenderingContext2D, opts: DrawOptions): void {
  const { view, selected, timeMs, reduceMotion } = opts;
  const known = new Map<string, { pos: Coord; type: 'open' | 'rock' | 'tree' | 'chest' }>();
  for (const tile of opts.rememberedTiles ?? []) known.set(`${tile.pos.x},${tile.pos.y}`, tile);
  for (const tile of view.visibleTiles) known.set(`${tile.pos.x},${tile.pos.y}`, tile);
  const size = ctx.canvas.width / N;
  const center = (p: Coord) => ({ x: p.x * size + size / 2, y: p.y * size + size / 2 });

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  // Previously explored tiles remain visible but dim (S5); current vision is brighter.
  const visible = new Set(view.visibleTiles.map(t => `${t.pos.x},${t.pos.y}`));
  for (const t of known.values()) {
    const x = t.pos.x * size;
    const y = t.pos.y * size;
    const isCurrent = visible.has(`${t.pos.x},${t.pos.y}`);
    ctx.fillStyle = isCurrent ? COLORS.seen : '#0d1525';
    ctx.fillRect(x, y, size, size);
    if (t.type === 'rock') {
      ctx.fillStyle = isCurrent ? COLORS.rock : '#303949';
      ctx.beginPath();
      ctx.moveTo(x + size * 0.2, y + size * 0.8);
      ctx.lineTo(x + size * 0.5, y + size * 0.2);
      ctx.lineTo(x + size * 0.8, y + size * 0.8);
      ctx.closePath();
      ctx.fill();
    } else if (t.type === 'tree') {
      ctx.fillStyle = isCurrent ? COLORS.tree : '#142c24';
      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, size * 0.32, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = isCurrent ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.025)';
    ctx.strokeRect(x, y, size, size);
  }

  // Reachable tiles (tap-to-move highlights)
  for (const r of view.reachable) {
    const x = r.x * size;
    const y = r.y * size;
    ctx.fillStyle = COLORS.reach;
    ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
  }
  if (selected) {
    ctx.strokeStyle = COLORS.reachLine;
    ctx.lineWidth = 3;
    ctx.strokeRect(selected.x * size + 2, selected.y * size + 2, size - 4, size - 4);
    ctx.lineWidth = 1;
  }

  // Chest pins are always known (S4). Alarm icon: ! = ringing, 0 = empty (icon, not just colour).
  for (const c of view.chests) {
    const p = center(c.pos);
    ctx.fillStyle = COLORS.chest;
    ctx.fillRect(p.x - size * 0.3, p.y - size * 0.22, size * 0.6, size * 0.44);
    ctx.fillStyle = '#1a1405';
    ctx.font = `bold ${Math.floor(size * 0.4)}px system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(c.id, p.x, p.y);
    const alarm = view.alarms.find((a) => a.chest === c.id);
    if (alarm) {
      ctx.fillStyle = alarm.status === 'ringing' ? '#ff6b6b' : '#8b97ab';
      ctx.beginPath();
      ctx.arc(p.x + size * 0.3, p.y - size * 0.3, size * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${Math.floor(size * 0.3)}px system-ui`;
      ctx.fillText(alarm.status === 'ringing' ? '!' : '0', p.x + size * 0.3, p.y - size * 0.3);
    }
  }

  // Light around you. Slow pulse (about 0.5 per second), off when reduce-motion is on.
  const me = center(view.self.pos);
  const radius = lightRadius(view);
  const pulse = reduceMotion ? 1 : 1 + 0.03 * Math.sin(timeMs / 1000 * Math.PI);
  const g = ctx.createRadialGradient(me.x, me.y, size * 0.5, me.x, me.y, (radius + 0.5) * size * pulse);
  g.addColorStop(0, 'rgba(255, 224, 150, 0.28)');
  g.addColorStop(1, 'rgba(255, 224, 150, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  // Opponent (diamond shape + label, so it is not colour only)
  if (view.opponent) {
    const o = center(view.opponent.pos);
    ctx.fillStyle = COLORS.opponent;
    ctx.beginPath();
    ctx.moveTo(o.x, o.y - size * 0.35);
    ctx.lineTo(o.x + size * 0.35, o.y);
    ctx.lineTo(o.x, o.y + size * 0.35);
    ctx.lineTo(o.x - size * 0.35, o.y);
    ctx.closePath();
    ctx.fill();
  }

  // You
  ctx.fillStyle = COLORS.self;
  ctx.beginPath();
  ctx.arc(me.x, me.y, size * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0b1220';
  ctx.font = `bold ${Math.floor(size * 0.34)}px system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(view.role === 'thief' ? 'T' : 'G', me.x, me.y + 1);
}

/** Convert a click or tap on the canvas into a grid tile. */
export function tileAt(canvas: HTMLCanvasElement, clientX: number, clientY: number): Coord {
  const rect = canvas.getBoundingClientRect();
  const x = Math.floor(((clientX - rect.left) / rect.width) * N);
  const y = Math.floor(((clientY - rect.top) / rect.height) * N);
  return { x, y };
}
