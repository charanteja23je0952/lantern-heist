import type { Coord, Sector, View } from '@lantern-heist/engine';

export interface IntelEntry {
  turn: number;
  text: string;
  kind: 'alarm' | 'seen' | 'empty' | 'foot' | 'info';
}

const SECTOR_NAMES = ['top-left', 'top', 'top-right', 'left', 'centre', 'right', 'bottom-left', 'bottom', 'bottom-right'];
export const sectorName = (s: Sector) => SECTOR_NAMES[s] ?? 'somewhere';

const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
export function compass(from: Coord, to: Coord): string {
  const deg = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  return COMPASS[((Math.round(deg / 45) % 8) + 8) % 8] ?? 'nearby';
}

/** What this player learned from the last resolution. Built only from the View, so it can never leak. */
export function intelFor(v: View): IntelEntry[] {
  const out: IntelEntry[] = [];
  const turn = v.turn;
  for (const e of v.events) {
    if (e.kind === 'alarm_trigger') {
      const label = v.role === 'thief' ? v.thief.alarmLabels.find((l) => l.chest === e.chest)?.label : undefined;
      out.push({ turn, kind: 'alarm', text: label ? `Alarm at ${e.chest} (${label === 'real' ? 'real' : 'decoy'})` : `Alarm ringing at ${e.chest}` });
    } else if (e.kind === 'alarm_empty') {
      out.push({ turn, kind: 'empty', text: v.role === 'guard' ? `Chest ${e.chest} is empty. False alarm` : `Guard checked chest ${e.chest}` });
    } else if (e.kind === 'opponent_glow') {
      out.push({ turn, kind: 'seen', text: `Lantern glow ${compass(v.self.pos, e.pos)} of you` });
    }
  }
  if (v.opponent && v.opponent.revealedBy === 'vision') {
    out.push({ turn, kind: 'seen', text: `${v.role === 'guard' ? 'Ghost' : 'Guard'} spotted ${compass(v.self.pos, v.opponent.pos)}` });
  }
  if (v.role === 'thief') {
    if (v.thief.footstep) out.push({ turn, kind: 'foot', text: `Footsteps from the ${v.thief.footstep}` });
    if (v.thief.heard) out.push({ turn, kind: 'info', text: 'You were heard. The Guard knows your sector' });
  } else if (v.guard.earlyPing !== null) {
    out.push({ turn, kind: 'info', text: `Ping: Thief heard in the ${sectorName(v.guard.earlyPing)}` });
  }
  return out;
}
