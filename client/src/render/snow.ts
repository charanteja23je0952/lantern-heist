/** Cheap snow: positions are 0..1 so they do not depend on screen size. Capped under 100. */
export class Snow {
  private flakes: { x: number; y: number; v: number; r: number; d: number }[];

  constructor(count = 70) {
    const n = Math.min(count, 99);
    this.flakes = Array.from({ length: n }, () => ({
      x: Math.random(),
      y: Math.random(),
      v: 0.02 + Math.random() * 0.04,
      r: 0.8 + Math.random() * 1.6,
      d: Math.random() * Math.PI * 2,
    }));
  }

  update(dtSeconds: number): void {
    for (const f of this.flakes) {
      f.y += f.v * dtSeconds;
      f.x += Math.sin(f.d + f.y * 6) * 0.004 * dtSeconds * 10;
      if (f.y > 1) {
        f.y = -0.02;
        f.x = Math.random();
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.fillStyle = 'rgba(235, 242, 255, 0.55)';
    for (const f of this.flakes) {
      ctx.beginPath();
      ctx.arc(f.x * w, f.y * h, f.r * (w / 600), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
