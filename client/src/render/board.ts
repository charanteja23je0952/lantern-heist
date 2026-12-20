import { DEFAULT_CONFIG } from '@lantern-heist/engine';
import type { ChestId, Coord, Direction, Sector, TileType, View } from '@lantern-heist/engine';
import { Snow } from './snow';
import { bell, boots, chest, hero, pill, pine, rock } from './sprites';

const N = DEFAULT_CONFIG.gridSize;
const key = (p: Coord) => `${p.x},${p.y}`;
const DIR: Record<Direction, Coord> = { north: { x: 0, y: -1 }, east: { x: 1, y: 0 }, south: { x: 0, y: 1 }, west: { x: -1, y: 0 } };

/** Radius of the light around the player this turn (S1). Display only. */
export function lightRadius(view: View): number {
  const lantern = view.events.some((e) => e.kind === 'self_action' && e.action.type === 'lantern');
  if (!lantern) return DEFAULT_CONFIG.visionBase;
  return view.role === 'thief' ? DEFAULT_CONFIG.lanternThief : DEFAULT_CONFIG.lanternGuard;
}

export interface TrailStep {
  pos: Coord;
  /** Walking direction in radians (0 = east). */
  angle: number;
  /** Turns since you stood here. */
  age: number;
  n: number;
}

export interface BoardState {
  view: View;
  /** Terrain seen in earlier views (S5). The server never resends it. */
  memory: ReadonlyMap<string, TileType>;
  selected: Coord | null;
  plannedPath: readonly Coord[];
  ghost: { pos: Coord; seenTurn: number } | null;
  ping: { sector: Sector; age: number } | null;
  trail: readonly TrailStep[];
  /** Animated position of you, in tile units. */
  selfPos: { x: number; y: number };
  zoom: boolean;
  timeMs: number;
  reduceMotion: boolean;
}

export class Board {
  private ctx: CanvasRenderingContext2D;
  private snow = new Snow(26);
  private lastMs = 0;
  private ro: ResizeObserver;
  private ox = 0;
  private oy = 0;
  private w: number = N;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
  }

  destroy(): void {
    this.ro.disconnect();
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.round(this.canvas.clientWidth * dpr);
    if (size > 0 && this.canvas.width !== size) {
      this.canvas.width = size;
      this.canvas.height = size;
    }
  }

  /** Screen position to grid tile (null outside the board). */
  tileAt(clientX: number, clientY: number): Coord | null {
    const r = this.canvas.getBoundingClientRect();
    const x = Math.floor(this.ox + ((clientX - r.left) / r.width) * this.w);
    const y = Math.floor(this.oy + ((clientY - r.top) / r.height) * this.w);
    return x >= 0 && y >= 0 && x < N && y < N ? { x, y } : null;
  }

  draw(s: BoardState): void {
    const { ctx, canvas } = this;
    const W = canvas.width;
    if (!W) return;
    const t = s.timeMs;
    const calm = s.reduceMotion;
    const dt = this.lastMs ? Math.min((t - this.lastMs) / 1000, 0.1) : 0;
    this.lastMs = t;

    const w = s.zoom ? 9 : N;
    this.w = w;
    const ppt = W / w;
    this.ox = Math.max(0, Math.min(N - w, s.selfPos.x + 0.5 - w / 2));
    this.oy = Math.max(0, Math.min(N - w, s.selfPos.y + 0.5 - w / 2));
    const view = s.view;

    // ---- frame ----
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, W);
    const radius = W * 0.03;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, W, W, radius);
    ctx.clip();
    const bg = ctx.createLinearGradient(0, 0, 0, W);
    bg.addColorStop(0, '#0c1428');
    bg.addColorStop(1, '#09101f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, W);

    // ---- tile space: 1 unit = 1 tile ----
    ctx.save();
    ctx.scale(ppt, ppt);
    ctx.translate(-this.ox, -this.oy);
    const px = (n: number) => n / ppt; // screen pixels to tile units

    const vis = new Set(view.visibleTiles.map((v) => key(v.pos)));
    const me = s.selfPos;
    const mcx = me.x + 0.5;
    const mcy = me.y + 0.5;
    const lr = lightRadius(view);
    const lantern = lr > DEFAULT_CONFIG.visionBase;

    // lit tiles
    ctx.fillStyle = 'rgba(160,185,240,0.055)';
    for (const v of view.visibleTiles) ctx.fillRect(v.pos.x, v.pos.y, 1, 1);

    // warm glow around you
    const glowR = lr + 0.9;
    const g = ctx.createRadialGradient(mcx, mcy, 0.2, mcx, mcy, glowR);
    g.addColorStop(0, `rgba(255,196,100,${lantern ? 0.42 : 0.3})`);
    g.addColorStop(0.55, `rgba(255,180,90,${lantern ? 0.16 : 0.1})`);
    g.addColorStop(1, 'rgba(255,170,80,0)');
    ctx.fillStyle = g;
    ctx.fillRect(mcx - glowR, mcy - glowR, glowR * 2, glowR * 2);

    // grid
    ctx.strokeStyle = 'rgba(80,104,150,0.26)';
    ctx.lineWidth = px(1.2);
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      ctx.moveTo(i, 0);
      ctx.lineTo(i, N);
      ctx.moveTo(0, i);
      ctx.lineTo(N, i);
    }
    ctx.stroke();

    // vision edge (exact Manhattan shape)
    {
      const d = lr + 0.5;
      const pulse = lantern && !calm ? 0.45 + 0.2 * Math.sin(t / 420) : lantern ? 0.55 : 0.2;
      ctx.strokeStyle = `rgba(255,214,140,${pulse})`;
      ctx.lineWidth = px(lantern ? 2.2 : 1.4);
      ctx.beginPath();
      ctx.moveTo(mcx, mcy - d);
      ctx.lineTo(mcx + d, mcy);
      ctx.lineTo(mcx, mcy + d);
      ctx.lineTo(mcx - d, mcy);
      ctx.closePath();
      ctx.stroke();
    }

    // early ping wash (fades over a few turns)
    if (s.ping) {
      const a = Math.max(0, 1 - s.ping.age / 4);
      if (a > 0) {
        const sx = (s.ping.sector % 3) * 5;
        const sy = Math.floor(s.ping.sector / 3) * 5;
        ctx.fillStyle = `rgba(110,160,255,${0.17 * a})`;
        ctx.fillRect(sx, sy, 5, 5);
        ctx.strokeStyle = `rgba(140,185,255,${0.75 * a})`;
        ctx.lineWidth = px(2);
        ctx.setLineDash([px(8), px(6)]);
        ctx.strokeRect(sx + 0.04, sy + 0.04, 4.92, 4.92);
        ctx.setLineDash([]);
        pill(ctx, sx + 2.5, sy + 0.45, 'Thief heard here', { fg: '#cfe0ff', border: 'rgba(140,185,255,0.6)' });
      }
    }

    // alarm zones: dashed Manhattan ring of the empty radius (AL6)
    const R = DEFAULT_CONFIG.emptyRadius;
    for (const a of view.alarms) {
      const c = view.chests.find((x) => x.id === a.chest);
      if (!c) continue;
      const cells = new Set<string>();
      for (let dy = -R; dy <= R; dy++)
        for (let dx = -R; dx <= R; dx++) {
          const p = { x: c.pos.x + dx, y: c.pos.y + dy };
          if (Math.abs(dx) + Math.abs(dy) <= R && p.x >= 0 && p.y >= 0 && p.x < N && p.y < N) cells.add(key(p));
        }
      const ringing = a.status === 'ringing';
      ctx.fillStyle = ringing ? 'rgba(232,70,86,0.2)' : 'rgba(150,165,190,0.1)';
      for (const k of cells) {
        const [x, y] = k.split(',').map(Number) as [number, number];
        ctx.fillRect(x, y, 1, 1);
      }
      ctx.strokeStyle = ringing ? '#ee5f6a' : 'rgba(160,175,200,0.6)';
      ctx.lineWidth = px(2);
      ctx.setLineDash([px(7), px(5)]);
      ctx.beginPath();
      for (const k of cells) {
        const [x, y] = k.split(',').map(Number) as [number, number];
        if (!cells.has(key({ x, y: y - 1 }))) (ctx.moveTo(x, y), ctx.lineTo(x + 1, y));
        if (!cells.has(key({ x, y: y + 1 }))) (ctx.moveTo(x, y + 1), ctx.lineTo(x + 1, y + 1));
        if (!cells.has(key({ x: x - 1, y }))) (ctx.moveTo(x, y), ctx.lineTo(x, y + 1));
        if (!cells.has(key({ x: x + 1, y }))) (ctx.moveTo(x + 1, y), ctx.lineTo(x + 1, y + 1));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // terrain, back to front. Remembered terrain is dim, what you see now is bright.
    const terrain: { x: number; y: number; type: TileType; lit: boolean }[] = [];
    for (const [k, type] of s.memory) {
      if (type !== 'rock' && type !== 'tree') continue;
      const [x, y] = k.split(',').map(Number) as [number, number];
      terrain.push({ x, y, type, lit: vis.has(k) });
    }
    terrain.sort((a, b) => a.y - b.y);
    for (const o of terrain) {
      const alpha = o.lit ? 1 : 0.5;
      if (o.type === 'tree') pine(ctx, o.x + 0.5, o.y + 0.5, alpha);
      else rock(ctx, o.x + 0.5, o.y + 0.5, alpha);
    }

    // tiles you can move to
    const pulseA = calm ? 0.16 : 0.15 + 0.05 * Math.sin(t / 650);
    ctx.save();
    ctx.shadowColor = 'rgba(244,176,70,0.6)';
    ctx.shadowBlur = ppt * 0.2;
    for (const r of view.reachable) {
      const sel = s.selected && s.selected.x === r.x && s.selected.y === r.y;
      const onPath = s.plannedPath.some((p) => p.x === r.x && p.y === r.y);
      ctx.fillStyle = `rgba(244,176,70,${sel || onPath ? 0.42 : pulseA})`;
      ctx.strokeStyle = sel ? '#ffe2a0' : '#f4b04a';
      ctx.lineWidth = px(sel ? 3 : 2);
      ctx.beginPath();
      ctx.roundRect(r.x + 0.1, r.y + 0.1, 0.8, 0.8, 0.2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = sel ? '#fff1cc' : '#f4b04a';
      ctx.beginPath();
      ctx.arc(r.x + 0.5, r.y + 0.5, 0.085, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Guard Leap landing tiles: cyan trail with chevrons and a diamond marker
    if (view.role === 'guard' && view.guard.leapReady) {
      const cx = view.self.pos.x + 0.5;
      const cy = view.self.pos.y + 0.5;
      for (const r of view.guard.leapReachable) {
        const tx = r.x + 0.5;
        const ty = r.y + 0.5;
        const sel = s.selected !== null && s.selected.x === r.x && s.selected.y === r.y;
        const dx = tx - cx;
        const dy = ty - cy;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const pxn = -uy;
        const pyn = ux;
        const alpha = sel ? 0.9 : 0.55;

        ctx.strokeStyle = `rgba(110,200,255,${alpha})`;
        ctx.lineWidth = px(2);
        ctx.setLineDash([px(3), px(5)]);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.setLineDash([]);

        // two chevrons along the leap line
        ctx.strokeStyle = `rgba(160,230,255,${alpha})`;
        ctx.lineWidth = px(2.6);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const f of [0.38, 0.68]) {
          const bx = cx + dx * f;
          const by = cy + dy * f;
          ctx.beginPath();
          ctx.moveTo(bx - ux * 0.16 + pxn * 0.15, by - uy * 0.16 + pyn * 0.15);
          ctx.lineTo(bx + ux * 0.12, by + uy * 0.12);
          ctx.lineTo(bx - ux * 0.16 - pxn * 0.15, by - uy * 0.16 - pyn * 0.15);
          ctx.stroke();
        }

        // landing diamond
        ctx.fillStyle = `rgba(110,200,255,${sel ? 0.45 : 0.28})`;
        ctx.strokeStyle = sel ? '#e2f7ff' : '#6ec8ff';
        ctx.lineWidth = px(sel ? 3 : 2);
        ctx.beginPath();
        ctx.moveTo(tx, ty - 0.3);
        ctx.lineTo(tx + 0.3, ty);
        ctx.lineTo(tx, ty + 0.3);
        ctx.lineTo(tx - 0.3, ty);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // planned guard path (2 steps)
    if (s.plannedPath.length > 1) {
      ctx.strokeStyle = 'rgba(255,226,160,0.9)';
      ctx.lineWidth = px(3);
      ctx.lineCap = 'round';
      ctx.setLineDash([px(2), px(7)]);
      ctx.beginPath();
      ctx.moveTo(mcx, mcy);
      for (const p of s.plannedPath) ctx.lineTo(p.x + 0.5, p.y + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // footprints: your own trail in the snow, and (if the rules enable them) the Thief's prints
    for (const st of s.trail) {
      boots(ctx, st.pos.x + 0.5, st.pos.y + 0.5, st.angle, 0.42 * Math.max(0, 1 - st.age / 6), '215,228,252', st.n);
    }
    if (view.role === 'guard') {
      for (const f of view.guard.footprints) {
        boots(ctx, f.pos.x + 0.5, f.pos.y + 0.5, -Math.PI / 2, 0.75 * Math.max(0.15, 1 - f.age / (DEFAULT_CONFIG.footprintTurns + 1)), '150,205,255', f.pos.x + f.pos.y);
      }
    }

    // chest pins (always known), labels, alarm bells
    for (const c of view.chests) {
      const lit = vis.has(key(c.pos));
      chest(ctx, c.pos.x + 0.5, c.pos.y + 0.5, lit ? 1 : 0.8);
      pill(ctx, c.pos.x + 0.5, c.pos.y + 0.5 + 0.84, c.id);
    }
    for (const a of view.alarms) {
      const c = view.chests.find((x) => x.id === a.chest);
      if (!c) continue;
      const ringing = a.status === 'ringing';
      const by = c.pos.y >= 1 ? c.pos.y - 0.5 : c.pos.y + 1.5;
      const beat = ringing && !calm ? 1 + 0.06 * Math.sin(t / 380) : 1;
      bell(ctx, c.pos.x + 0.5, by, 0.95 * beat, ringing ? '#ef6b70' : '#8e9ab2');
      pill(ctx, c.pos.x + 0.98, by + 0.36, ringing ? `${a.turnsLeft}t` : 'Empty', {
        fg: ringing ? '#ffd0d3' : '#c4cde0',
        border: ringing ? 'rgba(239,107,112,0.7)' : 'rgba(150,165,190,0.5)',
        size: 0.2,
      });
      if (view.role === 'thief') {
        const label = view.thief.alarmLabels.find((l) => l.chest === a.chest)?.label;
        if (label) pill(ctx, c.pos.x + 0.5, by - 0.62, label === 'real' ? 'REAL' : 'DECOY', { size: 0.19, fg: label === 'real' ? '#ffe2a0' : '#bcd4ff', border: 'rgba(255,255,255,0.3)' });
      }
    }

    // Thief only: faint footstep ring and the directional pulse (S7)
    if (view.role === 'thief' && DEFAULT_CONFIG.footstepRadius > 0) {
      const d = DEFAULT_CONFIG.footstepRadius + 0.5;
      ctx.strokeStyle = 'rgba(150,200,255,0.2)';
      ctx.lineWidth = px(1.4);
      ctx.setLineDash([px(3), px(7)]);
      ctx.beginPath();
      ctx.moveTo(mcx, mcy - d);
      ctx.lineTo(mcx + d, mcy);
      ctx.lineTo(mcx, mcy + d);
      ctx.lineTo(mcx - d, mcy);
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      const fs = view.thief.footstep;
      if (fs) {
        const dir = DIR[fs];
        const phase = calm ? 0.4 : (t / 1100) % 1;
        const perp = { x: -dir.y, y: dir.x };
        ctx.strokeStyle = '#9fd0ff';
        ctx.lineWidth = px(3);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let k = 0; k < 3; k++) {
          const dist = 2.9 + k * 0.5 + phase * 0.5;
          ctx.globalAlpha = Math.max(0, 0.9 - k * 0.26 - phase * 0.35);
          const tip = { x: mcx + dir.x * dist, y: mcy + dir.y * dist };
          ctx.beginPath();
          ctx.moveTo(tip.x - dir.x * 0.3 + perp.x * 0.38, tip.y - dir.y * 0.3 + perp.y * 0.38);
          ctx.lineTo(tip.x, tip.y);
          ctx.lineTo(tip.x - dir.x * 0.3 - perp.x * 0.38, tip.y - dir.y * 0.3 - perp.y * 0.38);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        const bx = Math.max(0.8, Math.min(N - 0.8, mcx + dir.x * 3.0));
        const by2 = Math.max(0.8, Math.min(N - 0.8, mcy + dir.y * 3.0));
        boots(ctx, bx + perp.x * 0.5, by2 + perp.y * 0.5, Math.atan2(dir.y, dir.x), 0.9, '170,215,255', 0);
        pill(ctx, bx - perp.x * 0.1, by2 - perp.y * 0.1 - (dir.y === 0 ? 0.55 : 0), 'Footsteps', { fg: '#cfe6ff', border: 'rgba(150,200,255,0.55)', size: 0.2 });
      }
    }

    // last seen ghost, with a ring that grows as the opponent could have moved further
    const oppKind = view.role === 'thief' ? 'guard' : 'thief';
    if (!view.opponent && s.ghost) {
      const ago = Math.max(1, view.turn - s.ghost.seenTurn);
      // The Guard's effective pace is ~1.5 tiles/turn with Leap alternating.
      const speed =
        view.role === 'guard'
          ? DEFAULT_CONFIG.thiefSpeed
          : (DEFAULT_CONFIG.guardSpeed + DEFAULT_CONFIG.guardLeapDistance) / 2;
      const reach = Math.min(0.85 + speed * ago * 0.55, 3.4);
      const fade = Math.max(0.35, 1 - ago * 0.07);
      const gx = s.ghost.pos.x + 0.5;
      const gy = s.ghost.pos.y + 0.5;
      ctx.fillStyle = `rgba(120,160,225,${0.1 * fade})`;
      ctx.strokeStyle = `rgba(150,185,235,${0.75 * fade})`;
      ctx.lineWidth = px(2);
      ctx.setLineDash([px(8), px(6)]);
      ctx.beginPath();
      ctx.arc(gx, gy, reach, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      hero(ctx, gx, gy - 0.05, 'ghost', fade);
      pill(ctx, gx, gy + 0.72, `T${s.ghost.seenTurn} · Last seen`, { fg: '#cfe0ff', border: 'rgba(150,185,235,0.6)' });
    }

    // the opponent, when you can see them
    if (view.opponent) {
      const o = view.opponent;
      const ox = o.pos.x + 0.5;
      const oy = o.pos.y + 0.5;
      if (o.revealedBy === 'lantern') {
        const pr = calm ? 0.7 : 0.62 + 0.12 * Math.sin(t / 330);
        ctx.strokeStyle = 'rgba(255,214,140,0.9)';
        ctx.lineWidth = px(2.5);
        ctx.beginPath();
        ctx.arc(ox, oy, pr, 0, Math.PI * 2);
        ctx.stroke();
      }
      hero(ctx, ox, oy, oppKind);
      const foeLeap =
        oppKind === 'guard' && o.leapReady !== undefined
          ? o.leapReady
            ? ' · Leap ready'
            : ' · Leap recovering'
          : '';
      pill(ctx, ox, oy + 0.72, (oppKind === 'thief' ? 'Thief' : 'Guard') + foeLeap, {
        fg: '#ffd7d7',
        border: 'rgba(232,99,106,0.7)',
      });
    }

    // you, plus a faint preview of where you chose to go
    const pre = s.selected;
    if (pre && (pre.x !== Math.round(me.x) || pre.y !== Math.round(me.y))) hero(ctx, pre.x + 0.5, pre.y + 0.5, view.role, 0.28);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(mcx, mcy + 0.4, 0.26, 0.07, 0, 0, Math.PI * 2);
    ctx.fill();
    hero(ctx, mcx, mcy, view.role);

    // Leap status beside the Guard (text + colour, not colour alone)
    if (view.role === 'guard' && view.phase === 'active') {
      pill(ctx, mcx, mcy - 0.78, view.guard.leapReady ? 'LEAP READY' : 'LEAP · RECOVERING', {
        fg: view.guard.leapReady ? '#d8f4ff' : '#c9d4ea',
        border: view.guard.leapReady ? 'rgba(110,200,255,0.8)' : 'rgba(150,165,190,0.6)',
        size: 0.2,
      });
    }

    ctx.restore(); // leave tile space

    // ---- screen space: fog, snow, frame, edge arrows ----
    if (!calm) {
      const sprite = this.fogSprite();
      ctx.globalAlpha = 0.05;
      for (let i = 0; i < 4; i++) {
        const fx = ((t / (60000 + i * 14000) + i * 0.27) % 1.4) - 0.2;
        const fy = 0.18 + i * 0.22 + 0.03 * Math.sin(t / 5000 + i);
        ctx.drawImage(sprite, fx * W - W * 0.3, fy * W - W * 0.2, W * 0.6, W * 0.4);
      }
      ctx.globalAlpha = 1;
      this.snow.update(dt);
      this.snow.draw(ctx);
    }

    if (s.zoom) this.edgeArrows(view.chests, ppt, W);
    ctx.restore(); // leave rounded clip

    ctx.strokeStyle = 'rgba(70,92,140,0.85)';
    ctx.lineWidth = Math.max(2, W * 0.004);
    ctx.beginPath();
    ctx.roundRect(1, 1, W - 2, W - 2, radius);
    ctx.stroke();
  }

  private fog?: HTMLCanvasElement;
  private fogSprite(): HTMLCanvasElement {
    if (this.fog) return this.fog;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 160;
    const x = c.getContext('2d')!;
    const g = x.createRadialGradient(128, 80, 2, 128, 80, 78);
    g.addColorStop(0, 'rgba(210,225,255,1)');
    g.addColorStop(1, 'rgba(210,225,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 256, 160);
    this.fog = c;
    return c;
  }

  /** In zoom mode, chests outside the window show as arrows on the edge. */
  private edgeArrows(chests: View['chests'], ppt: number, W: number): void {
    const { ctx } = this;
    const m = Math.max(16, W * 0.04);
    for (const c of chests) {
      const sx = (c.pos.x + 0.5 - this.ox) * ppt;
      const sy = (c.pos.y + 0.5 - this.oy) * ppt;
      if (sx >= 0 && sx <= W && sy >= 0 && sy <= W) continue;
      const cx = Math.max(m, Math.min(W - m, sx));
      const cy = Math.max(m, Math.min(W - m, sy));
      const ang = Math.atan2(sy - W / 2, sx - W / 2);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = 'rgba(12,20,38,0.9)';
      ctx.strokeStyle = 'rgba(244,201,93,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, m * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.rotate(ang);
      ctx.fillStyle = '#f4c95d';
      ctx.beginPath();
      ctx.moveTo(m * 0.95, 0);
      ctx.lineTo(m * 0.45, -m * 0.3);
      ctx.lineTo(m * 0.45, m * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.rotate(-ang);
      ctx.fillStyle = '#f4e7c4';
      ctx.font = `700 ${m * 0.8}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.id as ChestId, 0, 1);
      ctx.restore();
    }
  }
}
