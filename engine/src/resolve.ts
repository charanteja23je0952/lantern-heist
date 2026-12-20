/**
 * Deterministic turn resolution (Rules Spec v3.1, sections 5, 7, 8).
 *
 * Pure TS: no DOM, no Node APIs, no mutation of input state, no wall-clock reads.
 * Resolution order:
 *   1. Collect & validate (invalid -> wait) (A1)
 *   2. Spend lantern / decoy uses (A5, A6)
 *   3. Move simultaneously; only final positions count (A2)
 *   4. Catch check (grid dist <= catchRadius ends round before pick/alarms)
 *   5. Pick & decoy triggers (A3, A4, A6, AL2-AL4); opening a chest wins
 *   6. Alarm upkeep & empty check (AL5-AL7)
 *   7. Traces (footprints if on, early ping flag) (S6, S8)
 *   8. Turn limit (timeout -> Guard wins) (R1, R4)
 */

import { DEFAULT_CONFIG, type GameConfig } from './config.js';
import { coordKey, isWalkable, neighbours } from './pathing.js';
import type {
  Action,
  AlarmState,
  ChestId,
  ChestState,
  Coord,
  FootprintState,
  GameState,
  PendingDecoy,
  PickProgress,
  Role,
  RoundOutcome,
  RoundResult,
  Sector,
  TurnRecord,
} from './types.js';

export const CHEST_ORDER: Readonly<Record<ChestId, number>> = { A: 0, B: 1, C: 2 };
const WAIT_ACTION: Action = { type: 'wait' };

export function manhattan(a: Coord, b: Coord): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function compareCoords(a: Coord, b: Coord): number {
  return a.y !== b.y ? a.y - b.y : a.x - b.x;
}

export function compareChestIds(a: ChestId, b: ChestId): number {
  return CHEST_ORDER[a] - CHEST_ORDER[b];
}

export function findChest(chests: readonly ChestState[], id: ChestId): ChestState | undefined {
  return chests.find((c) => c.id === id);
}

/** 3x3 row-major sectors (0 = top-left, 8 = bottom-right) (S8). */
export function sectorOf(pos: Coord, gridSize: number): Sector {
  const sx = Math.min(2, Math.max(0, Math.floor((pos.x * 3) / gridSize)));
  const sy = Math.min(2, Math.max(0, Math.floor((pos.y * 3) / gridSize)));
  return (sy * 3 + sx) as Sector;
}

function isIntCoord(value: unknown): value is Coord {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { x?: unknown; y?: unknown };
  return Number.isInteger(candidate.x) && Number.isInteger(candidate.y);
}

function isChestId(value: unknown): value is ChestId {
  return value === 'A' || value === 'B' || value === 'C';
}

function cloneCoord(c: Coord): Coord {
  return { x: c.x, y: c.y };
}

/**
 * Legal end tiles for a Move this turn, matching sanitizeAction exactly:
 * the Guard may stop after 1..guardSpeed steps, the Thief must use exactly
 * thiefSpeed steps (spec section 5). Paths may revisit tiles (A2), so reachability
 * is computed in per-step layers rather than as a shortest-distance BFS: a tile
 * only counts when a walk of an allowed length ends on it.
 */
export function reachableTiles(state: GameState, role: Role, config: GameConfig = DEFAULT_CONFIG): Coord[] {
  if (state.phase !== 'active') return [];
  const start = role === 'thief' ? state.players.thief.pos : state.players.guard.pos;
  const maxSteps = role === 'thief' ? config.thiefSpeed : config.guardSpeed;
  const minSteps = role === 'thief' ? config.thiefSpeed : 1;

  // `layer` holds every tile reachable in exactly `step` steps (the start tile
  // included, since a path may pass back through it).
  let layer = new Map<number, Coord>([[coordKey(start), start]]);
  const reachable = new Map<number, Coord>();
  for (let step = 1; step <= maxSteps; step++) {
    const next = new Map<number, Coord>();
    for (const pos of layer.values()) {
      for (const n of neighbours(pos)) {
        if (!isWalkable(state.tiles, n)) continue;
        next.set(coordKey(n), cloneCoord(n));
      }
    }
    layer = next;
    if (step >= minSteps) {
      for (const [key, c] of layer) reachable.set(key, c);
    }
  }

  // The start tile is never highlighted as a destination.
  reachable.delete(coordKey(start));
  return [...reachable.values()].sort(compareCoords);
}

/**
 * Validates an untrusted action against the current state (A1-A6).
 * Returns a clean, cloned valid action, or `{ type: 'wait' }` if invalid.
 */
export function sanitizeAction(
  state: GameState,
  role: Role,
  rawAction: unknown,
  config: GameConfig = DEFAULT_CONFIG,
): Action {
  if (typeof rawAction !== 'object' || rawAction === null) return WAIT_ACTION;
  const candidate = rawAction as Record<string, unknown>;
  const player = role === 'thief' ? state.players.thief : state.players.guard;

  switch (candidate.type) {
    case 'wait':
      return WAIT_ACTION;

    case 'lantern':
      return player.lanternsLeft > 0 ? { type: 'lantern' } : WAIT_ACTION;

    case 'move': {
      const path = candidate.path;
      if (!Array.isArray(path)) return WAIT_ACTION;

      // A Guard path longer than walking range is a Leap only when it is
      // exactly guardLeapDistance steps; it must be a straight orthogonal
      // line and Leap must be ready.
      const isLeap =
        role === 'guard' &&
        config.guardLeapDistance > config.guardSpeed &&
        path.length === config.guardLeapDistance;
      const maxSteps = role === 'thief' ? config.thiefSpeed : isLeap ? config.guardLeapDistance : config.guardSpeed;
      // Thief must take exactly thiefSpeed steps; Guard walks 1..guardSpeed steps.
      const minSteps = role === 'thief' ? config.thiefSpeed : 1;
      if (path.length < minSteps || path.length > maxSteps) return WAIT_ACTION;
      if (isLeap && !state.guardLeapReady) return WAIT_ACTION;

      let prev = player.pos;
      let stepX = 0;
      let stepY = 0;
      const cleanPath: Coord[] = [];
      for (let i = 0; i < path.length; i++) {
        const step = path[i];
        if (!isIntCoord(step)) return WAIT_ACTION;
        if (!isWalkable(state.tiles, step)) return WAIT_ACTION;
        const dx = step.x - prev.x;
        const dy = step.y - prev.y;
        if (Math.abs(dx) + Math.abs(dy) !== 1) return WAIT_ACTION;
        if (isLeap) {
          if (i === 0) {
            stepX = dx;
            stepY = dy;
          } else if (dx !== stepX || dy !== stepY) return WAIT_ACTION;
        }
        const cloned = cloneCoord(step);
        cleanPath.push(cloned);
        prev = cloned;
      }
      return { type: 'move', path: cleanPath };
    }

    case 'pick': {
      if (role !== 'thief') return WAIT_ACTION;
      if (!isChestId(candidate.chest)) return WAIT_ACTION;
      const chest = findChest(state.chests, candidate.chest);
      if (!chest) return WAIT_ACTION;
      return manhattan(player.pos, chest.pos) === 1 ? { type: 'pick', chest: candidate.chest } : WAIT_ACTION;
    }

    case 'decoy': {
      if (role !== 'thief') return WAIT_ACTION;
      if (player.decoysLeft <= 0) return WAIT_ACTION;
      if (!isChestId(candidate.chest)) return WAIT_ACTION;
      const chest = findChest(state.chests, candidate.chest);
      if (!chest) return WAIT_ACTION;
      // A6: cannot place a decoy at a chest where the Thief currently has pick progress.
      if (state.pick !== null && state.pick.chest === candidate.chest && state.pick.progress > 0) {
        return WAIT_ACTION;
      }
      return { type: 'decoy', chest: candidate.chest };
    }

    default:
      return WAIT_ACTION;
  }
}

/** Highest pick progress recorded in history, clamped to 0..(pickTurns - 1) for R5. */
export function bestPickProgress(history: readonly TurnRecord[], config: GameConfig = DEFAULT_CONFIG): number {
  let best = 0;
  for (const record of history) {
    if (record.pickProgressAfter > best) best = record.pickProgressAfter;
  }
  return Math.min(best, Math.max(0, config.pickTurns - 1));
}

/**
 * Reconstructs which chests switched from 'ringing' to 'empty' on the most recent turn (AL6).
 * Derived solely from authoritative history so GameState stays unchanged.
 */
export function reconstructClearedOnLastTurn(state: GameState, config: GameConfig = DEFAULT_CONFIG): ChestId[] {
  if (state.history.length === 0) return [];
  const lastRecord = state.history[state.history.length - 1]!;
  if (lastRecord.outcome === 'caught' || lastRecord.outcome === 'chest_opened') return [];

  const simAlarms = new Map<ChestId, { status: 'ringing' | 'empty'; turnsLeft: number }>();
  let simPick: PickProgress | null = null;
  const cleared = new Set<ChestId>();

  for (const rec of state.history) {
    if (rec.outcome === 'caught') break;

    if (rec.pickProgressAfter > 0 && rec.thiefAction.type === 'pick') {
      simPick = { chest: rec.thiefAction.chest, progress: rec.pickProgressAfter };
    } else {
      simPick = null;
    }

    const triggered = new Set<ChestId>();
    for (const trig of rec.alarmTriggers) {
      simAlarms.set(trig.chest, { status: 'ringing', turnsLeft: config.alarmTurns });
      triggered.add(trig.chest);
    }

    if (rec.outcome === 'chest_opened') break;

    const chestIds = [...simAlarms.keys()].sort(compareChestIds);
    for (const chestId of chestIds) {
      const alarm = simAlarms.get(chestId);
      if (!alarm) continue;

      if (!triggered.has(chestId)) {
        const nextLeft = alarm.turnsLeft - 1;
        if (nextLeft <= 0) {
          simAlarms.delete(chestId);
          continue;
        }
        alarm.turnsLeft = nextLeft;
      }

      if (alarm.status === 'ringing') {
        const chest = findChest(state.chests, chestId);
        const guardNear = chest !== undefined && manhattan(rec.guardTo, chest.pos) <= config.emptyRadius;
        const activelyPicked = simPick !== null && simPick.chest === chestId && simPick.progress > 0;
        if (guardNear && !activelyPicked) {
          alarm.status = 'empty';
          if (rec === lastRecord) cleared.add(chestId);
        }
      }
    }
  }

  return [...cleared].sort(compareChestIds);
}

function buildRoundResult(
  state: GameState,
  outcome: RoundOutcome,
  winnerId: GameState['players']['thief']['id'],
  turns: number,
  chestOpened: ChestId | null,
  history: readonly TurnRecord[],
  config: GameConfig,
): RoundResult {
  return {
    roundNumber: state.roundNumber,
    thiefId: state.players.thief.id,
    guardId: state.players.guard.id,
    outcome,
    winnerId,
    turns,
    thiefBestPickProgress: bestPickProgress(history, config),
    chestOpened,
    seed: state.seed,
    configVersion: state.configVersion,
  };
}

/**
 * Resolves one simultaneous turn and returns a brand-new GameState.
 * Throws if called on a round whose phase is already 'finished'.
 */
export function resolveTurn(
  state: GameState,
  rawThiefAction: Action,
  rawGuardAction: Action,
  config: GameConfig = DEFAULT_CONFIG,
): GameState {
  if (state.phase !== 'active') {
    throw new Error(`resolveTurn: round ${state.roundNumber} is already finished`);
  }

  const turn = state.turn;

  // 1. Collect & validate (A1).
  const thiefAction = sanitizeAction(state, 'thief', rawThiefAction, config);
  const guardAction = sanitizeAction(state, 'guard', rawGuardAction, config);

  // 2. Spend resources (A5, A6).
  const thiefGlow = thiefAction.type === 'lantern';
  const guardGlow = guardAction.type === 'lantern';
  const thiefLanternsLeft = state.players.thief.lanternsLeft - (thiefGlow ? 1 : 0);
  const thiefDecoysLeft = state.players.thief.decoysLeft - (thiefAction.type === 'decoy' ? 1 : 0);
  const guardLanternsLeft = state.players.guard.lanternsLeft - (guardGlow ? 1 : 0);

  // 3. Move simultaneously; only final positions matter afterwards (A2).
  const thiefFrom = state.players.thief.pos;
  const guardFrom = state.players.guard.pos;
  const thiefTo =
    thiefAction.type === 'move' ? cloneCoord(thiefAction.path[thiefAction.path.length - 1]!) : cloneCoord(thiefFrom);
  const guardTo =
    guardAction.type === 'move'
      ? cloneCoord(guardAction.path[guardAction.path.length - 1]!)
      : cloneCoord(guardFrom);

  // A sanitized Guard move longer than walking range is a Leap: it was only
  // accepted when Leap was ready, straight and obstacle-free. Every other
  // action leaves Leap ready (walking, Lantern and Wait never consume it,
  // and any completed recovery turn restores it).
  const guardLeapt =
    guardAction.type === 'move' &&
    config.guardLeapDistance > config.guardSpeed &&
    guardAction.path.length === config.guardLeapDistance;
  const nextGuardLeapReady = !guardLeapt;

  const nextThiefPlayer = {
    ...state.players.thief,
    pos: thiefTo,
    lanternsLeft: thiefLanternsLeft,
    decoysLeft: thiefDecoysLeft,
  };
  const nextGuardPlayer = {
    ...state.players.guard,
    pos: guardTo,
    lanternsLeft: guardLanternsLeft,
  };

  // 4. Catch check (runs before pick progress, alarms, traces and timeout).
  if (manhattan(thiefTo, guardTo) <= config.catchRadius) {
    const record: TurnRecord = {
      turn,
      thiefAction,
      guardAction,
      thiefFrom: cloneCoord(thiefFrom),
      thiefTo,
      guardFrom: cloneCoord(guardFrom),
      guardTo,
      thiefGlow,
      guardGlow,
      alarmTriggers: [],
      pickProgressAfter: state.pick?.progress ?? 0,
      outcome: 'caught',
    };
    const nextHistory = [...state.history, record];
    return {
      ...state,
      turn,
      phase: 'finished',
      players: { thief: nextThiefPlayer, guard: nextGuardPlayer },
      guardLeapReady: nextGuardLeapReady,
      history: nextHistory,
      result: buildRoundResult(state, 'caught', state.players.guard.id, turn, null, nextHistory, config),
    };
  }

  // 5. Pick & decoy triggers (A3, A4, A6, AL2-AL4).
  const alarmMap = new Map<ChestId, AlarmState>();
  for (const existing of state.alarms) alarmMap.set(existing.chest, { ...existing });

  const triggeredThisTurn = new Set<ChestId>();
  const alarmTriggers: { chest: ChestId; real: boolean }[] = [];
  const nextPendingDecoys: PendingDecoy[] = [];

  const applyTrigger = (chest: ChestId, real: boolean): void => {
    alarmMap.set(chest, { chest, status: 'ringing', turnsLeft: config.alarmTurns, real });
    triggeredThisTurn.add(chest);
    alarmTriggers.push({ chest, real });
  };

  // Mature any previously scheduled decoys whose delay elapsed by this turn (AL2).
  for (const pending of state.pendingDecoys) {
    if (pending.startsAfterTurn <= turn) {
      applyTrigger(pending.chest, false);
    } else {
      nextPendingDecoys.push({ ...pending });
    }
  }

  // Apply Thief's action. Applying real pick after matured decoys lets an active real pick own `real: true`.
  let nextPick: PickProgress | null = null;
  if (thiefAction.type === 'pick') {
    if (state.pick !== null && state.pick.chest === thiefAction.chest) {
      nextPick = { chest: thiefAction.chest, progress: state.pick.progress + 1 };
    } else {
      nextPick = { chest: thiefAction.chest, progress: 1 };
      applyTrigger(thiefAction.chest, true);
    }
  } else if (thiefAction.type === 'decoy') {
    nextPick = null;
    const startsAfterTurn = turn + config.decoyDelay;
    if (startsAfterTurn <= turn) {
      applyTrigger(thiefAction.chest, false);
    } else {
      nextPendingDecoys.push({ chest: thiefAction.chest, startsAfterTurn });
    }
  } else {
    nextPick = null;
  }

  const pickProgressAfter = nextPick?.progress ?? 0;

  // Opening a chest on this turn beats turn-limit timeout (step 5 precedes step 8).
  if (nextPick !== null && nextPick.progress >= config.pickTurns) {
    const alarmsAfterWin = [...alarmMap.values()].sort((a, b) => compareChestIds(a.chest, b.chest));
    const record: TurnRecord = {
      turn,
      thiefAction,
      guardAction,
      thiefFrom: cloneCoord(thiefFrom),
      thiefTo,
      guardFrom: cloneCoord(guardFrom),
      guardTo,
      thiefGlow,
      guardGlow,
      alarmTriggers,
      pickProgressAfter,
      outcome: 'chest_opened',
    };
    const nextHistory = [...state.history, record];
    return {
      ...state,
      turn,
      phase: 'finished',
      players: { thief: nextThiefPlayer, guard: nextGuardPlayer },
      guardLeapReady: nextGuardLeapReady,
      pick: nextPick,
      alarms: alarmsAfterWin,
      pendingDecoys: nextPendingDecoys,
      history: nextHistory,
      result: buildRoundResult(
        state,
        'chest_opened',
        state.players.thief.id,
        turn,
        nextPick.chest,
        nextHistory,
        config,
      ),
    };
  }

  // 6. Alarm upkeep: decrement non-triggered alarms, drop expired, then run empty check (AL5-AL7).
  const nextAlarms: AlarmState[] = [];
  for (const chestId of [...alarmMap.keys()].sort(compareChestIds)) {
    const alarm = alarmMap.get(chestId)!;
    let turnsLeft = alarm.turnsLeft;
    if (!triggeredThisTurn.has(chestId)) {
      turnsLeft -= 1;
      if (turnsLeft <= 0) continue;
    }

    let status = alarm.status;
    if (status === 'ringing') {
      const chest = findChest(state.chests, chestId);
      const guardNear = chest !== undefined && manhattan(guardTo, chest.pos) <= config.emptyRadius;
      const activelyPicked = nextPick !== null && nextPick.chest === chestId && nextPick.progress > 0;
      if (guardNear && !activelyPicked) {
        status = 'empty';
      }
    }

    nextAlarms.push({ chest: chestId, status, turnsLeft, real: alarm.real });
  }

  // 7. Traces: footprints (S6) and early ping flag (S8). Footsteps (S7) are derived in viewFor.
  let nextFootprints: FootprintState[] = [];
  if (config.footprintsOn) {
    const byTile = new Map<number, FootprintState>();
    for (const fp of state.footprints) {
      if (fp.expiresAfterTurn > turn) {
        byTile.set(coordKey(fp.pos), { pos: cloneCoord(fp.pos), expiresAfterTurn: fp.expiresAfterTurn });
      }
    }
    if (thiefTo.x !== thiefFrom.x || thiefTo.y !== thiefFrom.y) {
      byTile.set(coordKey(thiefFrom), {
        pos: cloneCoord(thiefFrom),
        expiresAfterTurn: turn + config.footprintTurns,
      });
    }
    nextFootprints = [...byTile.values()].sort((a, b) => compareCoords(a.pos, b.pos));
  }

  const nextEarlyPingSent =
    state.earlyPingSent || (config.earlyPingTurn > 0 && turn === config.earlyPingTurn);

  // 8. Turn limit check (timeout -> Guard wins with turns = maxTurns).
  if (turn >= state.maxTurns) {
    const record: TurnRecord = {
      turn,
      thiefAction,
      guardAction,
      thiefFrom: cloneCoord(thiefFrom),
      thiefTo,
      guardFrom: cloneCoord(guardFrom),
      guardTo,
      thiefGlow,
      guardGlow,
      alarmTriggers,
      pickProgressAfter,
      outcome: 'timeout',
    };
    const nextHistory = [...state.history, record];
    return {
      ...state,
      turn,
      phase: 'finished',
      players: { thief: nextThiefPlayer, guard: nextGuardPlayer },
      guardLeapReady: nextGuardLeapReady,
      pick: nextPick,
      alarms: nextAlarms,
      pendingDecoys: nextPendingDecoys,
      footprints: nextFootprints,
      earlyPingSent: nextEarlyPingSent,
      history: nextHistory,
      result: buildRoundResult(
        state,
        'timeout',
        state.players.guard.id,
        state.maxTurns,
        null,
        nextHistory,
        config,
      ),
    };
  }

  // Round continues to next turn.
  const record: TurnRecord = {
    turn,
    thiefAction,
    guardAction,
    thiefFrom: cloneCoord(thiefFrom),
    thiefTo,
    guardFrom: cloneCoord(guardFrom),
    guardTo,
    thiefGlow,
    guardGlow,
    alarmTriggers,
    pickProgressAfter,
    outcome: null,
  };

  return {
    ...state,
    turn: turn + 1,
    phase: 'active',
    players: { thief: nextThiefPlayer, guard: nextGuardPlayer },
    guardLeapReady: nextGuardLeapReady,
    pick: nextPick,
    alarms: nextAlarms,
    pendingDecoys: nextPendingDecoys,
    footprints: nextFootprints,
    earlyPingSent: nextEarlyPingSent,
    history: [...state.history, record],
    result: null,
  };
}
