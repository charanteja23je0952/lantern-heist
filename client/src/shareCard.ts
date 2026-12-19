import type { MatchState, PlayerId } from '@lantern-heist/engine';
import { hero, pine } from './render/sprites';

const REASONS: Record<string, string> = {
  round_wins: 'Decided on rounds',
  faster_result: 'Decided on the faster result',
  pick_progress: 'Decided on pick progress',
  sudden_death: 'Decided in sudden death',
  forfeit: 'Decided by forfeit',
};
export const reasonText = (m: MatchState) => (m.decidedBy ? (REASONS[m.decidedBy] ?? '') : '');

function outcomeText(o: string, chest: string | null): string {
  if (o === 'chest_opened') return chest ? `Opened chest ${chest}` : 'Opened a chest';
  if (o === 'caught') return 'Caught';
  if (o === 'timeout') return 'Time ran out';
  return 'Forfeit';
}
export { outcomeText };

/** Cheap deterministic scatter in 0..1 (so the stars do not line up). */
const frac = (n: number): number => {
  const v = Math.sin(n) * 43758.5453;
  return v - Math.floor(v);
};

/** A 1080 x 1350 card for sharing a finished match. */
export function renderShareCard(match: MatchState, me: PlayerId, botName: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1350;
  const x = c.getContext('2d')!;
  const won = match.winnerId === me;

  const g = x.createLinearGradient(0, 0, 0, 1350);
  g.addColorStop(0, '#0b1429');
  g.addColorStop(1, '#16264a');
  x.fillStyle = g;
  x.fillRect(0, 0, 1080, 1350);
  for (let i = 0; i < 70; i++) {
    x.fillStyle = `rgba(225,235,255,${0.25 + ((i * 7) % 10) / 20})`;
    x.beginPath();
    x.arc(frac(i * 12.9898) * 1080, frac(i * 78.233 + 3.1) * 700, 1.5 + (i % 3), 0, Math.PI * 2);
    x.fill();
  }
  const lg = x.createRadialGradient(540, 430, 10, 540, 430, 420);
  lg.addColorStop(0, won ? 'rgba(255,200,100,0.55)' : 'rgba(150,180,255,0.35)');
  lg.addColorStop(1, 'rgba(255,200,100,0)');
  x.fillStyle = lg;
  x.fillRect(0, 0, 1080, 900);

  for (const [px, py, s] of [[120, 1180, 330], [260, 1230, 270], [900, 1190, 340], [780, 1250, 260]] as const) {
    x.save();
    x.translate(px, py - s * 0.3);
    x.scale(s, s);
    pine(x, 0, 0);
    x.restore();
  }
  x.save();
  x.translate(540, 470);
  x.scale(300, 300);
  hero(x, 0, 0, won ? 'thief' : 'guard');
  x.restore();

  x.textAlign = 'center';
  x.fillStyle = '#f2b04a';
  x.font = '700 34px Inter, system-ui, sans-serif';
  x.fillText('LANTERN HEIST', 540, 120);
  x.fillStyle = '#ffffff';
  x.font = '700 120px Fraunces, Georgia, serif';
  x.fillText(won ? 'Match won' : 'Match lost', 540, 780);
  x.fillStyle = '#b9c6de';
  x.font = '500 38px Inter, system-ui, sans-serif';
  x.fillText(`vs ${botName}${reasonText(match) ? ' · ' + reasonText(match) : ''}`, 540, 850);

  x.textAlign = 'left';
  let y = 930;
  for (const r of match.rounds) {
    const meThief = r.thiefId === me;
    const rw = r.winnerId === me;
    x.fillStyle = 'rgba(20,32,58,0.85)';
    x.beginPath();
    x.roundRect(140, y - 52, 800, 84, 20);
    x.fill();
    x.fillStyle = rw ? '#f2b04a' : '#8e9ab0';
    x.font = '700 30px Inter, system-ui, sans-serif';
    x.fillText(rw ? 'WON' : 'LOST', 170, y);
    x.fillStyle = '#e8edf7';
    x.font = '500 30px Inter, system-ui, sans-serif';
    x.fillText(`R${r.roundNumber} · ${meThief ? 'Thief' : 'Guard'} · ${outcomeText(r.outcome, r.chestOpened)} · ${r.turns} turns`, 290, y);
    y += 100;
  }
  return c;
}

export async function shareOrDownload(canvas: HTMLCanvasElement): Promise<'shared' | 'downloaded'> {
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) throw new Error('Could not make the image');
  const file = new File([blob], 'lantern-heist.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Lantern Heist' });
      return 'shared';
    } catch {
      /* cancelled, fall through to download */
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'lantern-heist.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return 'downloaded';
}
