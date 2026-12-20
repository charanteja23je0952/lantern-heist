import {
  isWalkable,
  neighbours,
  viewFor,
  type Action,
  type AlarmState,
  type ChestId,
  type ChestState,
  type Coord,
  type FootprintState,
  type GameState,
  type GuardView,
  type PendingDecoy,
  type PickProgress,
  type PlayerId,
  type RoundPhase,
  type RoundResult,
  type ThiefView,
  type TileType,
  type TurnRecord,
} from '@lantern-heist/engine';

export const key = (c: Coord): string => `${c.x},${c.y}`;

export const at = (list: readonly Coord[], c: Coord): boolean =>
  list.some((p) => p.x === c.x && p.y === c.y);

export interface ChestSpec {
  readonly id: ChestId;
  readonly pos: Coord;
}

export interface MakeStateOptions {
  readonly size?: number;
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
 * Minimal valid GameState on an open grid (default 15x15, matching
 * DEFAULT_CONFIG.gridSize). Chests default to three spread-out pins; pick
 * squares are recomputed from the final tiles.
 */
export function makeState(opts: MakeStateOptions = {}): GameState {
  const size = opts.size ?? 15;
  const chestSpecs: readonly ChestSpec[] = opts.chests ?? [
    { id: 'A', pos: { x: 11, y: 7 } },
    { id: 'B', pos: { x: 4, y: 4 } },
    { id: 'C', pos: { x: 4, y: 10 } },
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
        pos: { ...(opts.thiefPos ?? { x: 2, y: 2 }) },
        lanternsLeft: opts.thiefLanterns ?? 3,
        decoysLeft: opts.decoysLeft ?? 2,
        connected: true,
        timeoutStreak: 0,
      },
      guard: {
        id: opts.guardId ?? 'p2',
        role: 'guard',
        pos: { ...(opts.guardPos ?? { x: 7, y: 7 }) },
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
    thiefFrom: { x: 2, y: 2 },
    thiefTo: { x: 2, y: 2 },
    guardFrom: { x: 7, y: 7 },
    guardTo: { x: 7, y: 7 },
    thiefGlow: false,
    guardGlow: false,
    alarmTriggers: [],
    pickProgressAfter: 0,
    outcome: null,
    ...over,
  };
}

export function guardView(state: GameState): GuardView {
  return viewFor(state, 'guard') as GuardView;
}

export function thiefView(state: GameState): ThiefView {
  return viewFor(state, 'thief') as ThiefView;
}

/** End coordinate of a move action, or the start coord for non-moves. */
export function endPos(action: Action, from: Coord): Coord {
  return action.type === 'move' ? action.path[action.path.length - 1]! : from;
}
