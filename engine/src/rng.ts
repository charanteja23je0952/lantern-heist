/**
 * Seeded deterministic PRNG (Rules Spec M8: the same seed always gives the same map).
 *
 * Pure TS: no DOM, no Node APIs, and never Math.random(). The engine, the bots and the
 * simulator must all take their randomness from here so every game can be replayed.
 */

export interface Rng {
  /** The seed this generator was created from (numbers are stored as strings). */
  readonly seed: string;
  /** Float in [0, 1). */
  next(): number;
  /** Integer in [0, maxExclusive). Throws if maxExclusive is not an integer of at least 1. */
  int(maxExclusive: number): number;
  /** Integer in [min, maxInclusive]. */
  intRange(min: number, maxInclusive: number): number;
  /** True with the given probability (0 never, 1 always). */
  chance(probability: number): boolean;
  /** One random item. Throws on an empty list. */
  pick<T>(items: readonly T[]): T;
  /** A shuffled copy (Fisher-Yates). The input is not changed. */
  shuffle<T>(items: readonly T[]): T[];
  /**
   * A child generator for a named purpose, for example rng.fork('map') or rng.fork('bot-camper').
   * It depends only on the seed and the label, never on how many numbers were already drawn,
   * so adding a draw in one place cannot change the map or another stream.
   */
  fork(label: string): Rng;
}

/** Hash a string to an unsigned 32-bit integer (xmur3-style mixing). */
export function hashSeed(seed: string): number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/** mulberry32: a small, fast generator with good enough statistics for a game. */
function mulberry32(initial: number): () => number {
  let a = initial >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRng(seed: string | number): Rng {
  const key = String(seed);
  const nextFloat = mulberry32(hashSeed(key));

  const rng: Rng = {
    seed: key,
    next: nextFloat,
    int(maxExclusive: number): number {
      if (!Number.isInteger(maxExclusive) || maxExclusive < 1) {
        throw new RangeError(`int() needs an integer of at least 1, got ${maxExclusive}`);
      }
      return Math.floor(nextFloat() * maxExclusive);
    },
    intRange(min: number, maxInclusive: number): number {
      if (!Number.isInteger(min) || !Number.isInteger(maxInclusive) || maxInclusive < min) {
        throw new RangeError(`intRange() needs integers with max >= min, got ${min}..${maxInclusive}`);
      }
      return min + rng.int(maxInclusive - min + 1);
    },
    chance(probability: number): boolean {
      return nextFloat() < probability;
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new RangeError('pick() called on an empty list');
      return items[rng.int(items.length)] as T;
    },
    shuffle<T>(items: readonly T[]): T[] {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = rng.int(i + 1);
        const a = out[i] as T;
        const b = out[j] as T;
        out[i] = b;
        out[j] = a;
      }
      return out;
    },
    fork(label: string): Rng {
      return createRng(`${key}/${label}`);
    },
  };
  return rng;
}

/** Seed for one round of a match. Each round, including sudden death, gets its own seed (M8). */
export function roundSeed(matchSeed: string, roundNumber: number): string {
  return `${matchSeed}/round-${roundNumber}`;
}