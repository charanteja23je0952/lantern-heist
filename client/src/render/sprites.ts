/**
 * Hand-drawn vector sprites. Everything is drawn in TILE units: one tile is a 1 x 1 square,
 * (cx, cy) is the centre. No image files, so there is nothing to license.
 */
export type Ctx = CanvasRenderingContext2D;

export function pine(ctx: Ctx, cx: number, cy: number, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#4b3527';
  ctx.fillRect(cx - 0.05, cy + 0.3, 0.1, 0.16);
  const tiers: [number, number, number][] = [
    [cy - 0.12, cy + 0.34, 0.37],
    [cy - 0.3, cy + 0.12, 0.29],
    [cy - 0.47, cy - 0.08, 0.2],
  ];
  for (const [top, base, hw] of tiers) {
    const g = ctx.createLinearGradient(cx - hw, top, cx + hw, base);
    g.addColorStop(0, '#26895f');
    g.addColorStop(1, '#14543b');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(cx + hw, base);
    ctx.lineTo(cx - hw, base);
    ctx.closePath();
    ctx.fill();
    // snow cap with a zigzag edge
    const ch = (base - top) * 0.46;
    const w = hw * 0.46;
    ctx.fillStyle = '#e6f1fa';
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(cx + w, top + ch * 0.92);
    ctx.lineTo(cx + w * 0.4, top + ch * 0.7);
    ctx.lineTo(cx, top + ch);
    ctx.lineTo(cx - w * 0.4, top + ch * 0.7);
    ctx.lineTo(cx - w, top + ch * 0.92);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function rock(ctx: Ctx, cx: number, cy: number, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createLinearGradient(cx - 0.4, cy - 0.2, cx + 0.4, cy + 0.3);
  g.addColorStop(0, '#9aa5ba');
  g.addColorStop(1, '#4d566b');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 0.3, 0.4, 0.48, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(8,12,24,0.22)';
  ctx.fillRect(cx + 0.02, cy - 0.3, 0.5, 0.7);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 0.035;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy + 0.3, 0.3, Math.PI * 1.08, Math.PI * 1.42);
  ctx.stroke();
  ctx.restore();
}

export function chest(ctx: Ctx, cx: number, cy: number, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  const left = cx - 0.36;
  const w = 0.72;
  const bodyTop = cy - 0.02;
  const wood = ctx.createLinearGradient(0, cy - 0.3, 0, cy + 0.32);
  wood.addColorStop(0, '#b4743f');
  wood.addColorStop(1, '#6d4122');
  // body
  ctx.fillStyle = wood;
  ctx.beginPath();
  ctx.roundRect(left, bodyTop, w, 0.34, 0.04);
  ctx.fill();
  // lid
  ctx.beginPath();
  ctx.moveTo(left, bodyTop);
  ctx.quadraticCurveTo(left + 0.02, cy - 0.32, cx, cy - 0.32);
  ctx.quadraticCurveTo(left + w - 0.02, cy - 0.32, left + w, bodyTop);
  ctx.closePath();
  ctx.fill();
  // planks
  ctx.strokeStyle = 'rgba(40,20,8,0.35)';
  ctx.lineWidth = 0.02;
  for (const y of [cy + 0.1, cy + 0.2]) {
    ctx.beginPath();
    ctx.moveTo(left + 0.03, y);
    ctx.lineTo(left + w - 0.03, y);
    ctx.stroke();
  }
  // gold bands
  ctx.fillStyle = '#e7b54f';
  for (const bx of [left + 0.07, left + w - 0.13]) ctx.fillRect(bx, cy - 0.3, 0.06, 0.62);
  ctx.fillRect(left, bodyTop - 0.02, w, 0.045);
  // lock
  ctx.fillStyle = '#f3c75e';
  ctx.beginPath();
  ctx.roundRect(cx - 0.065, cy - 0.04, 0.13, 0.15, 0.03);
  ctx.fill();
  ctx.fillStyle = '#4a2c10';
  ctx.beginPath();
  ctx.arc(cx, cy + 0.02, 0.022, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(cx - 0.008, cy + 0.02, 0.016, 0.05);
  // outline
  ctx.strokeStyle = 'rgba(30,14,4,0.55)';
  ctx.lineWidth = 0.025;
  ctx.beginPath();
  ctx.roundRect(left, bodyTop, w, 0.34, 0.04);
  ctx.stroke();
  ctx.restore();
}

/** A small rounded label ("A", "T6 · Last seen"). */
export function pill(ctx: Ctx, cx: number, cy: number, text: string, opts: { fg?: string; bg?: string; border?: string; size?: number } = {}): void {
  const size = opts.size ?? 0.24;
  ctx.save();
  ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
  const w = ctx.measureText(text).width + size * 1.1;
  const h = size * 1.55;
  ctx.fillStyle = opts.bg ?? 'rgba(18,28,48,0.92)';
  ctx.strokeStyle = opts.border ?? 'rgba(120,140,180,0.45)';
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2.6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = opts.fg ?? '#cdd7ea';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + size * 0.04);
  ctx.restore();
}

export type Cloak = 'thief' | 'guard' | 'ghost';

/** A hooded figure holding a lantern. */
export function hero(ctx: Ctx, cx: number, cy: number, kind: Cloak, alpha = 1, lantern = true): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  const pal =
    kind === 'guard'
      ? { a: '#d9494a', b: '#8e2a30', edge: '#ffd9cf' }
      : kind === 'thief'
        ? { a: '#eef2f9', b: '#aeb9cf', edge: '#ffffff' }
        : { a: 'rgba(150,185,235,0.5)', b: 'rgba(110,150,205,0.45)', edge: 'rgba(170,200,240,0.7)' };
  const g = ctx.createLinearGradient(cx - 0.25, cy - 0.2, cx + 0.25, cy + 0.4);
  g.addColorStop(0, pal.a);
  g.addColorStop(1, pal.b);
  // cloak
  ctx.fillStyle = g;
  ctx.strokeStyle = pal.edge;
  ctx.lineWidth = 0.025;
  ctx.beginPath();
  ctx.moveTo(cx - 0.26, cy + 0.4);
  ctx.quadraticCurveTo(cx - 0.31, cy - 0.02, cx - 0.14, cy - 0.15);
  ctx.lineTo(cx + 0.14, cy - 0.15);
  ctx.quadraticCurveTo(cx + 0.31, cy - 0.02, cx + 0.26, cy + 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // hood
  ctx.beginPath();
  ctx.arc(cx, cy - 0.22, 0.175, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // face
  ctx.fillStyle = kind === 'ghost' ? 'rgba(60,80,120,0.55)' : '#111827';
  ctx.beginPath();
  ctx.ellipse(cx, cy - 0.2, 0.095, 0.105, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = kind === 'ghost' ? '#cfe0ff' : kind === 'guard' ? '#ffd79a' : '#ffe9b0';
  ctx.fillRect(cx - 0.07, cy - 0.21, 0.045, 0.018);
  ctx.fillRect(cx + 0.025, cy - 0.21, 0.045, 0.018);
  if (lantern) {
    // lantern in hand
    ctx.fillStyle = '#4a3a22';
    ctx.fillRect(cx + 0.26, cy + 0.02, 0.012, 0.05);
    ctx.fillStyle = kind === 'ghost' ? 'rgba(255,214,130,0.6)' : '#ffc95e';
    ctx.shadowColor = 'rgba(255,190,80,0.9)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.roundRect(cx + 0.235, cy + 0.07, 0.065, 0.1, 0.02);
    ctx.fill();
  }
  ctx.restore();
}

/** An alarm bell inside a dark disc. */
export function bell(ctx: Ctx, cx: number, cy: number, scale = 1, color = '#ef6b70'): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#0b1224';
  ctx.strokeStyle = 'rgba(70,86,128,0.9)';
  ctx.lineWidth = 0.03;
  ctx.beginPath();
  ctx.arc(0, 0, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-0.17, 0.12);
  ctx.quadraticCurveTo(-0.17, -0.2, 0, -0.2);
  ctx.quadraticCurveTo(0.17, -0.2, 0.17, 0.12);
  ctx.lineTo(0.22, 0.16);
  ctx.lineTo(-0.22, 0.16);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0.22, 0.045, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-0.02, -0.26, 0.04, 0.06);
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.035;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(0, 0, 0.3, s > 0 ? -0.5 : Math.PI - 0.5 + 0.0, s > 0 ? 0.5 : Math.PI + 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

/** A pair of boot prints. `angle` is the walking direction in radians (0 = east). */
export function boots(ctx: Ctx, cx: number, cy: number, angle: number, alpha: number, color = '210,225,250', step = 0): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle + Math.PI / 2);
  ctx.fillStyle = `rgba(${color},${alpha})`;
  const side = step % 2 === 0 ? -1 : 1;
  for (const s of [side, -side]) {
    const dy = s === side ? -0.07 : 0.1;
    ctx.beginPath();
    ctx.ellipse(s * 0.09, dy - 0.03, 0.055, 0.085, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(s * 0.09, dy + 0.1, 0.04, 0.04, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
