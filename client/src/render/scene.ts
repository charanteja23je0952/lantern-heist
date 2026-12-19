import { pine } from './sprites';
import { Snow } from './snow';

/** The night-time hero picture on the home screen: moon, snowy hills, pines and a hanging lantern. */
export function mountHeroScene(canvas: HTMLCanvasElement, reduceMotion: boolean): () => void {
  const ctx = canvas.getContext('2d')!;
  const snow = new Snow(60);
  const stars = Array.from({ length: 46 }, (_, i) => ({
    x: ((i * 97) % 100) / 100,
    y: (((i * 53) % 60) / 100) * 0.9,
    r: 0.6 + ((i * 7) % 10) / 12,
    p: i * 1.7,
  }));
  let raf = 0;
  let last = 0;
  let stopped = false;

  const draw = (t: number) => {
    if (stopped) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (!cw) {
      raf = requestAnimationFrame(draw);
      return;
    }
    if (canvas.width !== Math.round(cw * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    const W = canvas.width;
    const H = canvas.height;
    const dt = last ? Math.min((t - last) / 1000, 0.1) : 0;
    last = t;

    // sky
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0d1730');
    sky.addColorStop(0.6, '#1a2b4c');
    sky.addColorStop(1, '#2a3f66');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    for (const s of stars) {
      const tw = reduceMotion ? 0.8 : 0.55 + 0.35 * Math.sin(t / 900 + s.p);
      ctx.fillStyle = `rgba(225,235,255,${tw})`;
      ctx.beginPath();
      ctx.arc(s.x * W, s.y * H, s.r * (W / 600) * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // crescent moon
    const mx = W * 0.84;
    const my = H * 0.24;
    const mr = H * 0.1;
    const mg = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 3);
    mg.addColorStop(0, 'rgba(230,238,255,0.28)');
    mg.addColorStop(1, 'rgba(230,238,255,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(mx - mr * 3, my - mr * 3, mr * 6, mr * 6);
    // crescent = outer disc minus an offset inner disc (a real cut-out, so the sky shows through)
    ctx.save();
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#e9eefc';
    ctx.beginPath();
    ctx.rect(mx - mr * 2, my - mr * 2, mr * 4, mr * 4);
    ctx.arc(mx + mr * 0.55, my - mr * 0.2, mr * 0.9, 0, Math.PI * 2);
    ctx.fill('evenodd');
    ctx.restore();

    // far hills
    const hill = (y0: number, amp: number, col0: string, col1: string, phase: number) => {
      const g = ctx.createLinearGradient(0, y0 - amp, 0, H);
      g.addColorStop(0, col0);
      g.addColorStop(1, col1);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += W / 40) ctx.lineTo(x, y0 - Math.sin(x / W * Math.PI * 1.6 + phase) * amp);
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();
    };
    hill(H * 0.66, H * 0.05, '#2a3d63', '#1a2a47', 0.4);

    // distant pines (dark silhouettes)
    ctx.save();
    ctx.globalAlpha = 0.55;
    for (const [fx, s] of [[0.08, 0.2], [0.16, 0.26], [0.3, 0.17], [0.62, 0.18], [0.72, 0.26], [0.9, 0.22], [0.97, 0.18]] as const) {
      ctx.save();
      ctx.translate(fx * W, H * 0.6);
      ctx.scale(H * s, H * s);
      pine(ctx, 0, 0, 0.6);
      ctx.restore();
    }
    ctx.restore();

    hill(H * 0.76, H * 0.07, '#cbd8ec', '#7e92b4', 2.3);

    // near pines
    for (const [fx, fy, s] of [[0.1, 0.8, 0.32], [0.22, 0.86, 0.3], [0.41, 0.78, 0.2], [0.68, 0.78, 0.2], [0.78, 0.86, 0.32], [0.92, 0.8, 0.36]] as const) {
      ctx.save();
      ctx.translate(fx * W, fy * H - H * s * 0.3);
      ctx.scale(H * s, H * s);
      pine(ctx, 0, 0);
      ctx.restore();
    }

    // hanging lantern with a gentle sway and flicker
    const sway = reduceMotion ? 0 : Math.sin(t / 1600) * 0.012;
    const lx = W * 0.5;
    const topY = 0;
    const ly = H * 0.42;
    ctx.save();
    ctx.translate(lx, topY);
    ctx.rotate(sway);
    ctx.strokeStyle = '#1a2236';
    ctx.lineWidth = Math.max(1.5, W * 0.003);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, ly - H * 0.09);
    ctx.stroke();
    const flick = reduceMotion ? 1 : 0.9 + 0.1 * Math.sin(t / 130) * Math.sin(t / 370);
    const gl = ctx.createRadialGradient(0, ly, 2, 0, ly, H * 0.46 * flick);
    gl.addColorStop(0, 'rgba(255,200,100,0.6)');
    gl.addColorStop(0.4, 'rgba(255,170,70,0.2)');
    gl.addColorStop(1, 'rgba(255,160,60,0)');
    ctx.fillStyle = gl;
    ctx.fillRect(-W, ly - H, W * 2, H * 2);
    const u = H * 0.012;
    ctx.fillStyle = '#242b3d';
    ctx.beginPath();
    ctx.arc(0, ly - H * 0.095, u * 2.6, Math.PI, 0);
    ctx.stroke();
    ctx.fillRect(-u * 4.4, ly - H * 0.075, u * 8.8, u * 1.8);
    ctx.fillStyle = '#ffd37a';
    ctx.beginPath();
    ctx.roundRect(-u * 3.6, ly - H * 0.055, u * 7.2, H * 0.1, u * 1.2);
    ctx.fill();
    ctx.fillStyle = '#fff3c9';
    ctx.beginPath();
    ctx.ellipse(0, ly, u * 1.3, u * 2.6 * flick, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#242b3d';
    ctx.lineWidth = u * 0.7;
    for (const x of [-u * 3.6, 0, u * 3.6]) {
      ctx.beginPath();
      ctx.moveTo(x, ly - H * 0.055);
      ctx.lineTo(x, ly + H * 0.045);
      ctx.stroke();
    }
    ctx.fillStyle = '#242b3d';
    ctx.fillRect(-u * 4.4, ly + H * 0.042, u * 8.8, u * 1.8);
    ctx.restore();

    if (!reduceMotion) {
      snow.update(dt);
      snow.draw(ctx);
    }
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
  };
}
