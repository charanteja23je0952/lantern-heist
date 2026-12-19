import { getSettings } from './a11y';

/** All sounds are synthesised in the browser, so there are no audio files to license. */
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!getSettings().sound) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.05, delay = 0): void {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

export const sfx = {
  lock: () => tone(520, 0.08, 'triangle'),
  lantern: () => {
    tone(660, 0.25, 'sine', 0.05);
    tone(990, 0.35, 'sine', 0.03, 0.05);
  },
  alarm: () => {
    tone(880, 0.15, 'square', 0.04);
    tone(660, 0.15, 'square', 0.04, 0.18);
  },
  empty: () => tone(240, 0.3, 'sine', 0.05),
  win: () => [523, 659, 784].forEach((f, i) => tone(f, 0.25, 'triangle', 0.06, i * 0.12)),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, 0.3, 'sine', 0.05, i * 0.14)),
};
