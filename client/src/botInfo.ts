/** The four opponents players can pick. Ids come from A's bots (bots/src/index.ts). */
export interface BotInfo {
  label: string;
  id: string;
  blurb: string;
}

export const BOTS: BotInfo[] = [
  { label: 'Rookie', id: 'camper', blurb: 'Rookie holds the centre and waits for an alarm.' },
  { label: 'Sprinter', id: 'rusher', blurb: 'Sprinter beelines for the nearest chest.' },
  { label: 'Hunter', id: 'responder', blurb: 'Hunter reads alarms and tracks you down.' },
  { label: 'Trickster', id: 'decoyBluffer', blurb: 'Trickster bluffs with decoys. Not every alarm is real.' },
];

export const RANDOM_BLURB = 'A surprise opponent each match.';

export function botLabel(id: string): string {
  return BOTS.find((b) => b.id === id)?.label ?? id;
}
