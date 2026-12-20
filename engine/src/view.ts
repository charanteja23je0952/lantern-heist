
/**
 * Sanitised per-player view builder (Rules Spec v3.1, sections 6, 7, 10).
 *
 * Security boundary (V1-V7): constructs every view from an explicit allow-list so no
 * server-only fields (pick progress, alarm `real` flag, opponent resources, lock status,
 * past path, pending decoys, seed, mapId) can leak by accident.
 *
 * Pure TS: no DOM, no Node APIs, deterministic canonical ordering for byte-identical
 * non-interference checks (V5, AL8).
 */

import { DEFAULT_CONFIG, type GameConfig } from './config.js';
import { isWalkable, leapDestinations } from './pathing.js';
import {
  compareChestIds,
  compareCoords,
  manhattan,
  reachableTiles,
  reconstructClearedOnLastTurn,
  sectorOf,
} from './resolve.js';
import type {
  ChestId,
  ChestPin,
  Coord,
  Direction,
  GameState,
  GuardView,
  Role,
  ThiefView,
  View,
  VisibleAlarm,
  VisibleEvent,
  VisibleFootprint,
  VisibleOpponent,
  VisibleTile,
} from './types.js';

function visibleTilesFor(state: GameState, centre: Coord, radius: number): VisibleTile[] {
  const height = state.tiles.length;
  const out: VisibleTile[] = [];
  for (let y = 0; y < height; y++) {
    const row = state.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      if (Math.abs(x - centre.x) + Math.abs(y - centre.y) > radius) continue;
      const type = row[x];
      if (!type) continue;
      out.push({ pos: { x, y }, type });
    }
  }
  return out;
}

function footstepDirection(thiefPos: Coord, guardPos: Coord, visionRadius: number, config: GameConfig): Direction | null {
  if (config.footstepRadius <= 0) return null;
  const dist = manhattan(thiefPos, guardPos);
  // S7: within FOOTSTEP_RADIUS and strictly outside Thief's current vision.
  if (dist <= visionRadius || dist > config.footstepRadius) return null;
  const dx = guardPos.x - thiefPos.x;
  const dy = guardPos.y - thiefPos.y;
  // Larger axis gap; ties go vertical.
  if (Math.abs(dy) >= Math.abs(dx)) {
    return dy < 0 ? 'north' : 'south';
  }
  return dx < 0 ? 'west' : 'east';
}

function buildEvents(
  state: GameState,
  role: Role,
  config: GameConfig,
): VisibleEvent[] {
  if (state.history.length === 0) return [];
  const last = state.history[state.history.length - 1]!;
  const events: VisibleEvent[] = [];

  // 1. Own resolved action (A1: invalid becomes wait).
  events.push({
    kind: 'self_action',
    action: role === 'thief' ? last.thiefAction : last.guardAction,
  });

  // 2. Opponent lantern glow (S3).
  const opponentGlow = role === 'thief' ? last.guardGlow : last.thiefGlow;
  if (opponentGlow) {
    const pos = role === 'thief' ? last.guardTo : last.thiefTo;
    events.push({ kind: 'opponent_glow', pos: { x: pos.x, y: pos.y } });
  }

  // 3. Deduplicated alarm triggers in canonical chest order (AL3, AL8, V5).
  const triggered = new Set<ChestId>();
  for (const trig of last.alarmTriggers) triggered.add(trig.chest);
  for (const chest of [...triggered].sort(compareChestIds)) {
    events.push({ kind: 'alarm_trigger', chest });
  }

  // 4. Alarms cleared by Guard proximity on the last turn (AL6).
  for (const chest of reconstructClearedOnLastTurn(state, config)) {
    events.push({ kind: 'alarm_empty', chest });
  }

  return events;
}

/**
 * The ONLY function allowed to produce data for clients or bots (V1).
 */
export function viewFor(state: GameState, role: Role, config: GameConfig = DEFAULT_CONFIG): View {
  const last = state.history.length > 0 ? state.history[state.history.length - 1]! : null;
  const selfPlayer = role === 'thief' ? state.players.thief : state.players.guard;
  const oppPlayer = role === 'thief' ? state.players.guard : state.players.thief;

  const selfGlow = last !== null && (role === 'thief' ? last.thiefGlow : last.guardGlow);
  const oppGlow = last !== null && (role === 'thief' ? last.guardGlow : last.thiefGlow);

  const selfVisionRadius = selfGlow
    ? role === 'thief'
      ? config.lanternThief
      : config.lanternGuard
    : config.visionBase;

  const inVision = manhattan(selfPlayer.pos, oppPlayer.pos) <= selfVisionRadius;
  const opponent: VisibleOpponent | null = inVision || oppGlow
    ? {
        pos: { x: oppPlayer.pos.x, y: oppPlayer.pos.y },
        revealedBy: oppGlow ? 'lantern' : 'vision',
        // The Thief may see whether the Guard's Leap is ready while the Guard
        // is visible; hidden Guards expose nothing (V-rules).
        ...(role === 'thief' ? { leapReady: state.guardLeapReady } : {}),
      }
    : null;

  const sortedAlarms = [...state.alarms].sort((a, b) => compareChestIds(a.chest, b.chest));
  // AL8: exact shape { chest, status, turnsLeft } with zero real/fake flag.
  const alarms: VisibleAlarm[] = sortedAlarms.map((a) => ({
    chest: a.chest,
    status: a.status,
    turnsLeft: a.turnsLeft,
  }));

  const chests: ChestPin[] = [...state.chests]
    .sort((a, b) => compareChestIds(a.id, b.id))
    .map((c) => ({ id: c.id, pos: { x: c.pos.x, y: c.pos.y } }));

  const base = {
    configVersion: state.configVersion,
    roundNumber: state.roundNumber,
    turn: state.turn,
    maxTurns: state.maxTurns,
    phase: state.phase,
    self: {
      id: selfPlayer.id,
      pos: { x: selfPlayer.pos.x, y: selfPlayer.pos.y },
      lanternsLeft: selfPlayer.lanternsLeft,
    },
    visibleTiles: visibleTilesFor(state, selfPlayer.pos, selfVisionRadius),
    chests,
    opponent,
    opponentConnected: oppPlayer.connected,
    alarms,
    events: buildEvents(state, role, config),
    reachable: reachableTiles(state, role, config),
    result: state.result,
  };

  const isPingTurn =
    last !== null &&
    state.earlyPingSent &&
    config.earlyPingTurn > 0 &&
    last.turn === config.earlyPingTurn;

  if (role === 'thief') {
    const view: ThiefView = {
      ...base,
      role: 'thief',
      thief: {
        decoysLeft: state.players.thief.decoysLeft,
        pickChest: state.pick ? state.pick.chest : null,
        pickProgress: state.pick ? state.pick.progress : 0,
        alarmLabels: sortedAlarms.map((a) => ({
          chest: a.chest,
          label: a.real ? 'real' : 'decoy',
        })),
        footstep: last !== null ? footstepDirection(selfPlayer.pos, oppPlayer.pos, selfVisionRadius, config) : null,
        heard: isPingTurn,
      },
    };
    return view;
  }

  // Guard view: only footprints inside current Guard vision (S6).
  const footprints: VisibleFootprint[] = [];
  if (config.footprintsOn && last !== null) {
    for (const fp of state.footprints) {
      if (fp.expiresAfterTurn <= last.turn) continue;
      if (manhattan(selfPlayer.pos, fp.pos) > selfVisionRadius) continue;
      const leftOnTurn = fp.expiresAfterTurn - config.footprintTurns;
      footprints.push({
        pos: { x: fp.pos.x, y: fp.pos.y },
        age: Math.max(0, last.turn - leftOnTurn),
      });
    }
    footprints.sort((a, b) => compareCoords(a.pos, b.pos));
  }

  const view: GuardView = {
    ...base,
    role: 'guard',
    guard: {
      earlyPing: isPingTurn ? sectorOf(state.players.thief.pos, config.gridSize) : null,
      footprints,
      leapReady: state.guardLeapReady,
      leapReachable: state.guardLeapReady
        ? leapDestinations(selfPlayer.pos, config.guardLeapDistance, (c) => isWalkable(state.tiles, c))
        : [],
    },
  };
  return view;
}
