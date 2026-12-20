import { isWalkable, neighbours } from '../src/pathing.js';
import type {
  AlarmState,
  ChestId,
  ChestState,
  Coord,
  FootprintState,
  GameState,
  PendingDecoy,
  PickProgress,
  PlayerId,
  RoundPhase,
  RoundResult,
  TileType,
  TurnRecord,
} from '../src/types.js';

export const key = (c: Coord): string => `${c.x},${c.y}`;

export const at = (list: readonly Coord[], c: Coord): boolean =>
  list.some((p) => p.x === c.x && p.y === c.y);

export interface ChestSpec {
  readonly id: ChestId;
  readonly pos: Coord;
}

export interface MakeStateOptions {
  readonly size?: number;
  /** Extra non-open tiles (rock) on top of the chest tiles. */
  readonly blocked?: readonly Coord[];
  readonly chests?: readonly ChestSpec[];
  readonly thiefPos?: Coord;
  readonly guardPos?: Coord;
  readonly thiefId?: PlayerId;
  readonly guardId?: PlayerId;
  readonly thiefLanterns?: number;
  readonly guardLanterns?: number;
  readonly decoysLeft?: number;
  readonly guardLeapReady?: boolean;
  readonly turn?: number;
  readonly maxTurns?: number;
  readonly phase?: RoundPhase;
  readonly roundNumber?: number;
  readonly pick?: PickProgress | null;
  readonly alarms?: readonly AlarmState[];
  readonly pendingDecoys?: readonly PendingDecoy[];
  readonly footprints?: readonly FootprintState[];
  readonly earlyPingSent?: boolean;
  readonly history?: readonly TurnRecord[];
  readonly result?: RoundResult | null;
  readonly seed?: string;
  readonly mapId?: string;
  readonly configVersion?: string;
}

/**
 * Builds a minimal valid GameState on an open grid (default 9x9) with three chests
 * at (6,4), (2,6) and (6,8). Pick squares are computed from the final tiles.
 */
export function makeState(opts: MakeStateOptions = {}): GameState {
  const size = opts.size ?? 9;
  const chestSpecs: readonly ChestSpec[] = opts.chests ?? [
    { id: 'A', pos: { x: 6, y: 4 } },
    { id: 'B', pos: { x: 2, y: 6 } },
    { id: 'C', pos: { x: 6, y: 8 } },
  ];
  const blocked = new Set((opts.blocked ?? []).map(key));
  const chestAt = new Map(chestSpecs.map((c) => [key(c.pos), c.id]));

  const tiles: TileType[][] = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x): TileType => {
      const k = `${x},${y}`;
      if (chestAt.has(k)) return 'chest';
      return blocked.has(k) ? 'rock' : 'open';
    }),
  );

  const chests: ChestState[] = chestSpecs.map((spec) => ({
    id: spec.id,
    pos: { ...spec.pos },
    pickSquares: neighbours(spec.pos).filter((n) => isWalkable(tiles, n)),
  }));

  return {
    configVersion: opts.configVersion ?? 'test',
    seed: opts.seed ?? 'test-seed',
    mapId: opts.mapId ?? 'test-layout/identity',
    roundNumber: opts.roundNumber ?? 1,
    turn: opts.turn ?? 1,
    maxTurns: opts.maxTurns ?? 30,
    phase: opts.phase ?? 'active',
    tiles,
    chests,
    players: {
      thief: {
        id: opts.thiefId ?? 'p1',
        role: 'thief',
        pos: { ...(opts.thiefPos ?? { x: 2, y: 4 }) },
        lanternsLeft: opts.thiefLanterns ?? 3,
        decoysLeft: opts.decoysLeft ?? 2,
        connected: true,
        timeoutStreak: 0,
      },
      guard: {
        id: opts.guardId ?? 'p2',
        role: 'guard',
        pos: { ...(opts.guardPos ?? { x: 4, y: 4 }) },
        lanternsLeft: opts.guardLanterns ?? 5,
        decoysLeft: 0,
        connected: true,
        timeoutStreak: 0,
      },
    },
    pick: opts.pick ?? null,
    alarms: opts.alarms ?? [],
    pendingDecoys: opts.pendingDecoys ?? [],
    footprints: opts.footprints ?? [],
    earlyPingSent: opts.earlyPingSent ?? false,
    guardLeapReady: opts.guardLeapReady ?? true,
    history: opts.history ?? [],
    result: opts.result ?? null,
  };
}

/** A synthetic TurnRecord for view/history tests. */
export function makeRecord(over: Partial<TurnRecord> = {}): TurnRecord {
  return {
    turn: 1,
    thiefAction: { type: 'wait' },
    guardAction: { type: 'wait' },
    thiefFrom: { x: 2, y: 4 },
    thiefTo: { x: 2, y: 4 },
    guardFrom: { x: 4, y: 4 },
    guardTo: { x: 4, y: 4 },
    thiefGlow: false,
    guardGlow: false,
    alarmTriggers: [],
    pickProgressAfter: 0,
    outcome: null,
    ...over,
  };
}
