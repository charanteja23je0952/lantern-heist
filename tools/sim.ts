/**
 * Deterministic seeded bot-vs-bot balance harness.
 *
 * Runs full seeded 2-round matches (`createMatch`, `rolesForRound`,
 * `nextRoundSeed`, `createRound`, `resolveTurn`, `viewFor`,
 * `recordRoundResult`, with `excludeLayoutId` per M3) covering every pairing
 * of the selected bots (`>= rounds` per ordered Guard-vs-Thief pairing by
 * default).
 *
 * Security rule (V1): bots MUST only ever receive `viewFor(state, role)`.
 * The harness inspects `GameState` strictly for metrics (M9 obstacle count,
 * turn history, outcomes).
 *
 * Usage:
 *   npm run sim -- --rounds 100
 *   npm run sim -- --rounds 1000 --seed sim-v31 --steady-pick \
 *     --bots camper,rusher,responder,decoyBluffer,scout \
 *     --out docs/balance/latest.md
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_CONFIG,
  createMatch,
  createRound,
  makeConfig,
  nextRoundSeed,
  recordRoundResult,
  resolveTurn,
  rolesForRound,
  viewFor,
  type Action,
  type GameConfig,
  type GameState,
  type MatchDecidedBy,
  type MatchState,
  type Role,
  type RoundOutcome,
  type TurnRecord,
  type View,
} from '@lantern-heist/engine';
import { createBot, type Bot, type BotTuning } from '@lantern-heist/bots';

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const DEFAULT_BOTS = ['camper', 'rusher', 'responder', 'decoyBluffer', 'scout'] as const;
const LAYOUT_ORDER = ['triangle', 'wings', 'pinwheel', 'spread', 'close'] as const;

interface CliOptions {
  rounds: number;
  seed: string;
  steadyPick: boolean;
  bots: string[];
  out: string | null;
  csv: boolean;
  excludeClose: boolean;
  pairings: string[] | null;
  overrides: Record<string, number | boolean>;
}

const VALID_OVERRIDE_KEYS = new Set(Object.keys(DEFAULT_CONFIG));

function parseOverrideValue(name: string, raw: unknown): number | boolean {
  if (!VALID_OVERRIDE_KEYS.has(name) || name === 'alarmTurns' || name === 'version') {
    throw new Error(`config override: invalid or derived key '${name}'`);
  }
  const defaultValue = (DEFAULT_CONFIG as Record<string, unknown>)[name];
  if (typeof defaultValue === 'boolean') {
    if (typeof raw === 'boolean') return raw;
    if (raw === 'true' || raw === 'false') return raw === 'true';
    throw new Error(`config override ${name}=${String(raw)}: expected boolean`);
  }
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) {
    throw new Error(`config override ${name}=${String(raw)}: expected finite number`);
  }
  return num;
}

function parseArgs(argv: readonly string[]): CliOptions {
  const opts: CliOptions = {
    rounds: 1000,
    seed: 'sim-v31',
    steadyPick: false,
    bots: [...DEFAULT_BOTS],
    out: null,
    csv: false,
    excludeClose: false,
    pairings: null,
    overrides: {},
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const next = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`missing value for ${arg}`);
      return v;
    };
    if (arg === '--rounds') opts.rounds = Number(next());
    else if (arg === '--seed' || arg === '--prefix') opts.seed = next();
    else if (arg === '--bots') {
      const list = next()
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      if (list.length < 2) throw new Error('--bots requires at least 2 comma-separated bot IDs');
      opts.bots = list;
    } else if (arg === '--pairings') {
      const list = next()
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      if (list.length === 0) throw new Error('--pairings requires at least one guard:thief pair');
      opts.pairings = list;
    } else if (arg === '--exclude-close') opts.excludeClose = true;
    else if (arg === '--out') opts.out = next();
    else if (arg === '--csv') opts.csv = true;
    else if (arg === '--steady-pick') opts.steadyPick = true;
    else if (arg === '--no-steady-pick') opts.steadyPick = false;
    else if (arg === '--config-json') {
      const rawJson = next();
      const parsed: unknown = JSON.parse(rawJson);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('--config-json expects a JSON object');
      }
      for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
        if (key === 'alarmTurns' || key === 'version') continue;
        opts.overrides[key] = parseOverrideValue(key, val);
      }
    } else if (arg === '--set') {
      const assignment = next();
      const eq = assignment.indexOf('=');
      if (eq <= 0) throw new Error('--set expects name=value');
      const name = assignment.slice(0, eq);
      const raw = assignment.slice(eq + 1);
      opts.overrides[name] = parseOverrideValue(name, raw);
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'usage: sim.ts [--rounds N] [--seed S] [--steady-pick|--no-steady-pick] ' +
          '[--bots a,b,c] [--pairings g:t,g:t] [--exclude-close] [--config-json JSON] ' +
          '[--out path.md] [--csv] [--set name=value]',
      );
      process.exit(0);
    } else {
      throw new Error(`unknown argument '${arg}'`);
    }
  }

  if (!Number.isInteger(opts.rounds) || opts.rounds < 1) {
    throw new Error('--rounds must be a positive integer');
  }
  return opts;
}

// ---------------------------------------------------------------------------
// Playback (bots see ONLY viewFor())
// ---------------------------------------------------------------------------

interface RoundRecord {
  readonly pairing: string;
  readonly guardBot: string;
  readonly thiefBot: string;
  readonly matchSeed: string;
  readonly roundSeed: string;
  readonly roundNumber: number;
  readonly mapId: string;
  readonly layoutId: string;
  readonly obstacleFree: boolean;
  readonly outcome: RoundOutcome;
  readonly winnerRole: Role;
  readonly turns: number;
  readonly firstAlarmTurn: number | null;
  readonly catchWithin3: boolean;
  readonly thiefLanterns: number;
  readonly guardLanterns: number;
  readonly thiefDecoys: number;
  readonly guardLearnedNothingBeforePing: boolean;
  readonly firstInfoTurn: number | null;
}

interface MatchRecord {
  readonly pairKey: string;
  readonly seed: string;
  readonly decidedBy: MatchDecidedBy;
  readonly roundsPlayed: number;
  readonly reachedSuddenDeath: boolean;
}

function layoutIdOf(mapId: string): string {
  return mapId.split('/')[0] ?? mapId;
}

function isObstacleFree(tiles: GameState['tiles']): boolean {
  for (const row of tiles) {
    for (const tile of row) {
      if (tile === 'rock' || tile === 'tree') return false;
    }
  }
  return true;
}

function firstAlarmTurn(history: readonly TurnRecord[]): number | null {
  for (const rec of history) {
    if (rec.alarmTriggers.length > 0) return rec.turn;
  }
  return null;
}

function resourceUse(history: readonly TurnRecord[]): {
  thiefLanterns: number;
  guardLanterns: number;
  thiefDecoys: number;
} {
  let thiefLanterns = 0;
  let guardLanterns = 0;
  let thiefDecoys = 0;
  for (const rec of history) {
    if (rec.thiefAction.type === 'lantern') thiefLanterns++;
    if (rec.thiefAction.type === 'decoy') thiefDecoys++;
    if (rec.guardAction.type === 'lantern') guardLanterns++;
  }
  return { thiefLanterns, guardLanterns, thiefDecoys };
}

function runTurns(
  initial: GameState,
  thiefBot: Bot,
  guardBot: Bot,
  config: GameConfig,
): { state: GameState; guardLearnedNothingBeforePing: boolean; firstInfoTurn: number | null } {
  let state = initial;
  let guardLearnedBeforePing = false;
  let firstInfoTurn: number | null = null;
  const pingHorizon = config.earlyPingTurn > 0 ? config.earlyPingTurn : Number.POSITIVE_INFINITY;

  while (state.phase === 'active') {
    const thiefView: View = viewFor(state, 'thief', config);
    const guardView: View = viewFor(state, 'guard', config);

    const hasInfo =
      guardView.opponent !== null ||
      guardView.alarms.length > 0 ||
      (guardView.role === 'guard' && guardView.guard.earlyPing !== null);
    if (firstInfoTurn === null && hasInfo) {
      firstInfoTurn = state.turn;
    }

    if (state.turn < pingHorizon && (guardView.opponent !== null || guardView.alarms.length > 0)) {
      guardLearnedBeforePing = true;
    }

    const thiefAction: Action = thiefBot.chooseAction(thiefView);
    const guardAction: Action = guardBot.chooseAction(guardView);
    state = resolveTurn(state, thiefAction, guardAction, config);
  }

  return { state, guardLearnedNothingBeforePing: !guardLearnedBeforePing, firstInfoTurn };
}

/**
 * Plays a full seeded 2-round match (plus sudden death if tied 1-1) between
 * `botA` (`p1`) and `botB` (`p2`). Both bots receive fresh instances per round
 * and only ever see `viewFor()`.
 */
function playMatch(
  matchSeed: string,
  botA: string,
  botB: string,
  config: GameConfig,
  tuning?: BotTuning,
): { matchRecord: MatchRecord; roundRecords: RoundRecord[] } {
  let match: MatchState = createMatch({ seed: matchSeed });
  let prevLayoutId: string | undefined;
  const roundRecords: RoundRecord[] = [];
  const pairKey = `${botA} vs ${botB}`;

  while (match.status !== 'finished') {
    const roles = rolesForRound(match, match.currentRound);
    const rSeed = nextRoundSeed(match, match.currentRound);

    const p1Bot = createBot(botA, `${rSeed}/p1-${botA}`, tuning);
    const p2Bot = createBot(botB, `${rSeed}/p2-${botB}`, tuning);
    const thiefId = roles.thiefId === 'p1' ? botA : botB;
    const guardId = roles.guardId === 'p1' ? botA : botB;
    const thiefBot = roles.thiefId === 'p1' ? p1Bot : p2Bot;
    const guardBot = roles.guardId === 'p1' ? p1Bot : p2Bot;

    const initial = createRound({
      seed: rSeed,
      roundNumber: match.currentRound,
      thiefId: roles.thiefId,
      guardId: roles.guardId,
      config,
      excludeLayoutId: prevLayoutId,
    });
    const obstacleFree = isObstacleFree(initial.tiles);

    const played = runTurns(initial, thiefBot, guardBot, config);
    const state = played.state;
    const result = state.result;
    if (result === null) throw new Error(`match ${matchSeed}: round ${match.currentRound} ended without result`);
    if (result.turns > config.maxTurns) {
      throw new Error(`match ${matchSeed}: round ${match.currentRound} exceeded maxTurns (${config.maxTurns})`);
    }

    const alarmTurn = firstAlarmTurn(state.history);
    const use = resourceUse(state.history);
    const winnerRole: Role = result.winnerId === state.players.thief.id ? 'thief' : 'guard';

    roundRecords.push({
      pairing: `guard=${guardId} thief=${thiefId}`,
      guardBot: guardId,
      thiefBot: thiefId,
      matchSeed,
      roundSeed: rSeed,
      roundNumber: match.currentRound,
      mapId: state.mapId,
      layoutId: layoutIdOf(state.mapId),
      obstacleFree,
      outcome: result.outcome,
      winnerRole,
      turns: result.turns,
      firstAlarmTurn: alarmTurn,
      catchWithin3: result.outcome === 'caught' && alarmTurn !== null && result.turns - alarmTurn <= 3,
      thiefLanterns: use.thiefLanterns,
      guardLanterns: use.guardLanterns,
      thiefDecoys: use.thiefDecoys,
      guardLearnedNothingBeforePing: played.guardLearnedNothingBeforePing,
      firstInfoTurn: played.firstInfoTurn,
    });

    prevLayoutId = layoutIdOf(state.mapId);
    match = recordRoundResult(match, result);
  }

  return {
    matchRecord: {
      pairKey,
      seed: matchSeed,
      decidedBy: match.decidedBy ?? 'round_wins',
      roundsPlayed: match.rounds.length,
      reachedSuddenDeath: match.decidedBy === 'sudden_death',
    },
    roundRecords,
  };
}

// ---------------------------------------------------------------------------
// Aggregation & formatting
// ---------------------------------------------------------------------------

function pct(part: number, whole: number): number {
  return whole === 0 ? 0 : (100 * part) / whole;
}

function r1(n: number): number {
  return Math.round(n * 10) / 10;
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

interface PairingStats {
  readonly pairing: string;
  readonly guardBot: string;
  readonly thiefBot: string;
  readonly rounds: number;
  readonly guardWinPct: number;
  readonly thiefWinPct: number;
  readonly avgTurns: number;
  readonly timeoutPct: number;
  readonly avgFirstAlarmTurn: number | null;
  readonly catchWithin3Pct: number | null;
  readonly avgThiefDecoys: number;
  readonly avgThiefLanterns: number;
  readonly avgGuardLanterns: number;
  readonly blindBeforePingPct: number;
  readonly avgTurnFirstInfo: number | null;
  readonly status: 'PASS' | 'FLAG';
}

function aggregatePairing(guardBot: string, thiefBot: string, records: readonly RoundRecord[]): PairingStats {
  const n = records.length;
  const thiefWins = records.filter((r) => r.winnerRole === 'thief').length;
  const guardWins = n - thiefWins;
  const timeouts = records.filter((r) => r.outcome === 'timeout').length;
  const alarmed = records.filter((r) => r.firstAlarmTurn !== null);
  const caught = records.filter((r) => r.outcome === 'caught');
  const caughtWithin3 = records.filter((r) => r.catchWithin3).length;
  const blind = records.filter((r) => r.guardLearnedNothingBeforePing).length;
  const infoTurns = records.filter((r) => r.firstInfoTurn !== null);
  const sum = (f: (r: RoundRecord) => number): number => records.reduce((a, r) => a + f(r), 0);

  const thiefWinPct = r1(pct(thiefWins, n));
  const guardWinPct = r1(pct(guardWins, n));
  const inBar = thiefWinPct >= 25 && thiefWinPct <= 75;

  return {
    pairing: `guard=${guardBot} thief=${thiefBot}`,
    guardBot,
    thiefBot,
    rounds: n,
    guardWinPct,
    thiefWinPct,
    avgTurns: r1(sum((r) => r.turns) / n),
    timeoutPct: r1(pct(timeouts, n)),
    avgFirstAlarmTurn: alarmed.length === 0 ? null : r1(sum((r) => r.firstAlarmTurn ?? 0) / alarmed.length),
    catchWithin3Pct: caught.length === 0 ? null : r1(pct(caughtWithin3, caught.length)),
    avgThiefDecoys: r2(sum((r) => r.thiefDecoys) / n),
    avgThiefLanterns: r2(sum((r) => r.thiefLanterns) / n),
    avgGuardLanterns: r2(sum((r) => r.guardLanterns) / n),
    blindBeforePingPct: r1(pct(blind, n)),
    avgTurnFirstInfo:
      infoTurns.length === 0 ? null : r2(sum((r) => r.firstInfoTurn ?? 0) / infoTurns.length),
    status: inBar ? 'PASS' : 'FLAG',
  };
}

interface LayoutStats {
  readonly layoutId: string;
  readonly rounds: number;
  readonly guardWinPct: number;
  readonly thiefWinPct: number;
  readonly avgTurns: number;
  readonly timeoutPct: number;
  readonly obstacleFreePct: number;
}

function aggregateByLayout(records: readonly RoundRecord[]): LayoutStats[] {
  const groups = new Map<string, RoundRecord[]>();
  for (const r of records) {
    const list = groups.get(r.layoutId) ?? [];
    list.push(r);
    groups.set(r.layoutId, list);
  }
  const orderIndex = (id: string): number => {
    const idx = LAYOUT_ORDER.indexOf(id as (typeof LAYOUT_ORDER)[number]);
    return idx === -1 ? 99 : idx;
  };
  return [...groups.entries()]
    .map(([layoutId, recs]) => {
      const n = recs.length;
      const thiefWins = recs.filter((r) => r.winnerRole === 'thief').length;
      const timeouts = recs.filter((r) => r.outcome === 'timeout').length;
      const obsFree = recs.filter((r) => r.obstacleFree).length;
      return {
        layoutId,
        rounds: n,
        guardWinPct: r1(pct(n - thiefWins, n)),
        thiefWinPct: r1(pct(thiefWins, n)),
        avgTurns: r1(recs.reduce((a, r) => a + r.turns, 0) / n),
        timeoutPct: r1(pct(timeouts, n)),
        obstacleFreePct: r2(pct(obsFree, n)),
      };
    })
    .sort((a, b) => orderIndex(a.layoutId) - orderIndex(b.layoutId) || a.layoutId.localeCompare(b.layoutId));
}

function formatTable(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((row) => (row[i] ?? '').length)));
  const fmtRow = (cells: readonly string[]): string =>
    '| ' + cells.map((c, i) => c.padEnd(widths[i]!)).join(' | ') + ' |';
  const sep = '| ' + widths.map((w) => '-'.repeat(w)).join(' | ') + ' |';
  return [fmtRow(headers), sep, ...rows.map(fmtRow)].join('\n');
}

function buildReport(
  opts: CliOptions,
  config: GameConfig,
  tuning: BotTuning | undefined,
  pairingStats: readonly PairingStats[],
  allRounds: readonly RoundRecord[],
  allMatches: readonly MatchRecord[],
  layoutStats: readonly LayoutStats[],
  elapsedSec: string,
  unfilteredRounds: readonly RoundRecord[],
): { markdown: string; verdict: 'PASS' | 'FAIL' } {
  const nRounds = allRounds.length;
  const totalThiefWins = allRounds.filter((r) => r.winnerRole === 'thief').length;
  const overallThiefPct = r1(pct(totalThiefWins, nRounds));
  const overallGuardPct = r1(pct(nRounds - totalThiefWins, nRounds));
  const overallAvgTurns = r1(allRounds.reduce((a, r) => a + r.turns, 0) / nRounds);
  const overallTimeoutPct = r1(pct(allRounds.filter((r) => r.outcome === 'timeout').length, nRounds));

  const nMatches = allMatches.length;
  const suddenDeathCount = allMatches.filter((m) => m.reachedSuddenDeath).length;
  const suddenDeathPct = r1(pct(suddenDeathCount, nMatches));

  const obsFreeCount = allRounds.filter((r) => r.obstacleFree).length;
  const obsFreePct = r2(pct(obsFreeCount, nRounds));

  const caughtRounds = allRounds.filter((r) => r.outcome === 'caught');
  const catchWithin3Pct =
    caughtRounds.length === 0
      ? 0
      : r1(pct(allRounds.filter((r) => r.catchWithin3).length, caughtRounds.length));
  const avgDecoys = r2(allRounds.reduce((a, r) => a + r.thiefDecoys, 0) / nRounds);
  const avgThiefLanterns = r2(allRounds.reduce((a, r) => a + r.thiefLanterns, 0) / nRounds);
  const avgGuardLanterns = r2(allRounds.reduce((a, r) => a + r.guardLanterns, 0) / nRounds);
  const blindBeforePingPct = r1(
    pct(allRounds.filter((r) => r.guardLearnedNothingBeforePing).length, nRounds),
  );
  const infoRounds = allRounds.filter((r) => r.firstInfoTurn !== null);
  const avgTurnFirstInfo =
    infoRounds.length === 0
      ? null
      : r2(infoRounds.reduce((a, r) => a + (r.firstInfoTurn ?? 0), 0) / infoRounds.length);

  const closeRounds = unfilteredRounds.filter((r) => r.layoutId === 'close');
  const nonCloseRounds = unfilteredRounds.filter((r) => r.layoutId !== 'close');
  const closeGuardPct =
    closeRounds.length === 0
      ? null
      : r1(pct(closeRounds.filter((r) => r.winnerRole === 'guard').length, closeRounds.length));
  const nonCloseGuardPct =
    nonCloseRounds.length === 0
      ? null
      : r1(pct(nonCloseRounds.filter((r) => r.winnerRole === 'guard').length, nonCloseRounds.length));

  const roleOk = overallThiefPct >= 40 && overallThiefPct <= 60;
  const pairingsOk = pairingStats.every((s) => s.status === 'PASS');
  const sdOk = suddenDeathPct < 20;
  const m9Ok = obsFreePct < 5;
  const verdict: 'PASS' | 'FAIL' = roleOk && pairingsOk && sdOk && m9Ok ? 'PASS' : 'FAIL';

  // Table A: Guard vs Thief win-rate matrix
  const matrixHeaders = ['Guard \\ Thief', ...opts.bots];
  const lookup = new Map(pairingStats.map((s) => [`${s.guardBot}|${s.thiefBot}`, s]));
  const matrixRows = opts.bots.map((g) => [
    g,
    ...opts.bots.map((t) => {
      const s = lookup.get(`${g}|${t}`);
      if (!s) return '-';
      const flag = s.status === 'FLAG' ? ' !' : '';
      return `G ${s.guardWinPct.toFixed(1)}% / T ${s.thiefWinPct.toFixed(1)}%${flag}`;
    }),
  ]);

  // Table A2: Detailed per-pairing breakdown
  const detailHeaders = [
    'Guard',
    'Thief',
    'Rounds',
    'Guard %',
    'Thief %',
    'Avg Turns',
    'Timeout %',
    'Catch<=3t %',
    'Decoys',
    'Lantern T/G',
    'Blind<Ping %',
    'FirstInfo t',
    'Bar',
  ];
  const detailRows = pairingStats.map((s) => [
    s.guardBot,
    s.thiefBot,
    String(s.rounds),
    s.guardWinPct.toFixed(1),
    s.thiefWinPct.toFixed(1),
    s.avgTurns.toFixed(1),
    s.timeoutPct.toFixed(1),
    s.catchWithin3Pct === null ? '-' : s.catchWithin3Pct.toFixed(1),
    s.avgThiefDecoys.toFixed(2),
    `${s.avgThiefLanterns.toFixed(2)}/${s.avgGuardLanterns.toFixed(2)}`,
    s.blindBeforePingPct.toFixed(1),
    s.avgTurnFirstInfo === null ? '-' : s.avgTurnFirstInfo.toFixed(2),
    s.status,
  ]);

  // Table C: Layout preset breakdown
  const layoutHeaders = ['Layout', 'Rounds', 'Guard %', 'Thief %', 'Avg Turns', 'Timeout %', 'M9 Fallback %', 'Note'];
  const layoutRows = layoutStats.map((l) => [
    l.layoutId,
    String(l.rounds),
    l.guardWinPct.toFixed(1),
    l.thiefWinPct.toFixed(1),
    l.avgTurns.toFixed(1),
    l.timeoutPct.toFixed(1),
    l.obstacleFreePct.toFixed(2),
    l.layoutId === 'close' && l.guardWinPct > 60
      ? 'Guard skew (check lanternGuard=6)'
      : Math.abs(l.guardWinPct - 50) > 10
        ? 'Skew >10pp'
        : 'OK',
  ]);

  // Table B+D+E: Overall summary metrics
  const summaryRows = [
    ['Overall Guard / Thief win %', `${overallGuardPct.toFixed(1)}% / ${overallThiefPct.toFixed(1)}%`, `40–60% (${roleOk ? 'PASS' : 'FAIL'})`],
    ['Worst pairing check', `${pairingStats.filter((s) => s.status === 'FLAG').length} flagged`, `25–75% (${pairingsOk ? 'PASS' : 'FAIL'})`],
    ['1-1 Sudden-death rate', `${suddenDeathPct.toFixed(1)}% (${suddenDeathCount}/${nMatches} matches)`, `< 20% (${sdOk ? 'PASS' : 'FAIL'})`],
    ['Average round length', `${overallAvgTurns.toFixed(1)} turns`, `max ${config.maxTurns}`],
    ['Timeout share', `${overallTimeoutPct.toFixed(1)}%`, 'info'],
    ['M9 obstacle-free fallback rate', `${obsFreePct.toFixed(2)}% (${obsFreeCount}/${nRounds} rounds)`, `< 5% (${m9Ok ? 'PASS' : 'FAIL'})`],
    ['Catch within 3t of 1st alarm', `${catchWithin3Pct.toFixed(1)}% of caught rounds`, 'info'],
    ['Mean decoys used / Thief round', avgDecoys.toFixed(2), `cap ${config.decoys}`],
    ['Mean Thief lanterns / round', avgThiefLanterns.toFixed(2), `cap ${config.thiefLanterns}`],
    ['Mean Guard lanterns / round', avgGuardLanterns.toFixed(2), `cap ${config.guardLanterns}`],
    [`Guard learned nothing before turn ${config.earlyPingTurn}`, `${blindBeforePingPct.toFixed(1)}%`, 'info'],
    ['avgTurnFirstInfo (opp/alarm/ping)', avgTurnFirstInfo === null ? '-' : `${avgTurnFirstInfo.toFixed(2)} turns`, 'info'],
    ['close vs non-close Guard win %', `${closeGuardPct === null ? '-' : closeGuardPct.toFixed(1) + '%'} / ${nonCloseGuardPct === null ? '-' : nonCloseGuardPct.toFixed(1) + '%'}`, 'check skew'],
  ];

  const focusStats = pairingStats.filter(
    (s) =>
      s.guardBot === 'responder' ||
      (s.guardBot === 'camper' && s.thiefBot === 'decoyBluffer'),
  );
  const focusBlock =
    focusStats.length > 0
      ? [
          '',
          '## Focus Summary (Hunter Guard & Key Matchups)',
          '',
          formatTable(
            ['Guard', 'Thief', 'Rounds', 'Guard %', 'Thief %', 'Avg Turns', 'Timeout %', 'FirstInfo t', 'Bar'],
            focusStats.map((s) => [
              s.guardBot,
              s.thiefBot,
              String(s.rounds),
              s.guardWinPct.toFixed(1),
              s.thiefWinPct.toFixed(1),
              s.avgTurns.toFixed(1),
              s.timeoutPct.toFixed(1),
              s.avgTurnFirstInfo === null ? '-' : s.avgTurnFirstInfo.toFixed(2),
              s.status,
            ]),
          ),
        ]
      : [];

  const closeLayout = layoutStats.find((l) => l.layoutId === 'close');
  const closeNote =
    closeLayout !== undefined
      ? closeLayout.guardWinPct > 60
        ? `\`close\` skews Guard (${closeLayout.guardWinPct.toFixed(1)}% Guard win rate with \`lanternGuard = ${config.lanternGuard}\`).`
        : `\`close\` is balanced (${closeLayout.guardWinPct.toFixed(1)}% Guard win rate with \`lanternGuard = ${config.lanternGuard}\`).`
      : 'No `close` layout rounds observed.';

  const lines = [
    `# Lantern Heist Balance Report`,
    '',
    `- **Verdict:** **${verdict}**`,
    `- **Config:** v${config.version}${Object.keys(opts.overrides).length > 0 ? ` overrides=${JSON.stringify(opts.overrides)}` : ''}`,
    `- **Seed:** \`${opts.seed}\``,
    `- **Bots:** \`${opts.bots.join(', ')}\``,
    `- **Tuning:** \`${JSON.stringify(tuning ?? {})}\``,
    `- **Matches / Rounds:** ${nMatches} matches, ${nRounds} rounds (${elapsedSec}s)${opts.excludeClose ? ' *(excluding `close` from summary/matrix)*' : ''}`,
    '',
    '## Summary & Pass Bars',
    '',
    formatTable(['Metric', 'Value', 'Target'], summaryRows),
    ...focusBlock,
    '',
    '## Guard vs Thief Win-Rate Matrix',
    '',
    '> `!` flags any pairing outside the 25–75% spec bar.',
    '',
    formatTable(matrixHeaders, matrixRows),
    '',
    '## Per-Pairing Details',
    '',
    formatTable(detailHeaders, detailRows),
    '',
    '## Win Rate by Layout Preset',
    '',
    closeNote,
    '',
    formatTable(layoutHeaders, layoutRows),
    '',
  ];

  return { markdown: lines.join('\n'), verdict };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function determinismCheck(config: GameConfig, seed: string): void {
  const run = (): string[] =>
    Array.from({ length: 6 }, (_, i) => {
      const m = playMatch(`${seed}-det-${i}`, 'responder', 'decoyBluffer', config);
      return m.roundRecords.map((r) => `${r.outcome}/${r.winnerRole}/${r.turns}/${r.mapId}`).join(';');
    });
  if (JSON.stringify(run()) !== JSON.stringify(run())) {
    throw new Error('determinism check failed: identical seeds produced different outcomes');
  }
}

function main(): void {
  const started = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  const config = makeConfig(opts.overrides);
  const tuning: BotTuning | undefined = opts.steadyPick ? { steadyPick: true } : undefined;

  determinismCheck(config, opts.seed);

  // Full 2-round matches for every bot pairing (i <= j).
  // For distinct pairs (a !== b), `opts.rounds` matches guarantees `>= opts.rounds`
  // rounds of (guard=a, thief=b) AND `>= opts.rounds` rounds of (guard=b, thief=a)
  // (plus any sudden-death round 3s). For mirror matches (a === a), `ceil(opts.rounds / 2)`
  // matches yields `>= opts.rounds` rounds.
  const allMatches: MatchRecord[] = [];
  const allRounds: RoundRecord[] = [];
  const byOrdered = new Map<string, RoundRecord[]>();

  const selectedSet =
    opts.pairings !== null ? new Set(opts.pairings.map((p) => p.replace(':', '|'))) : null;

  for (let i = 0; i < opts.bots.length; i++) {
    for (let j = i; j < opts.bots.length; j++) {
      const botA = opts.bots[i]!;
      const botB = opts.bots[j]!;
      if (
        selectedSet !== null &&
        !selectedSet.has(`${botA}|${botB}`) &&
        !selectedSet.has(`${botB}|${botA}`)
      ) {
        continue;
      }
      const matchCount = i === j ? Math.ceil(opts.rounds / 2) : opts.rounds;

      for (let m = 0; m < matchCount; m++) {
        const matchSeed = `${opts.seed}-${botA}-${botB}-${m}`;
        const { matchRecord, roundRecords } = playMatch(matchSeed, botA, botB, config, tuning);
        allMatches.push(matchRecord);
        for (const rec of roundRecords) {
          if (selectedSet !== null && !selectedSet.has(`${rec.guardBot}|${rec.thiefBot}`)) continue;
          allRounds.push(rec);
          const key = `${rec.guardBot}|${rec.thiefBot}`;
          const list = byOrdered.get(key) ?? [];
          list.push(rec);
          byOrdered.set(key, list);
        }
      }
    }
  }

  const reportRounds = opts.excludeClose
    ? allRounds.filter((r) => r.layoutId !== 'close')
    : allRounds;

  const pairingStats: PairingStats[] = [];
  for (const g of opts.bots) {
    for (const t of opts.bots) {
      if (selectedSet !== null && !selectedSet.has(`${g}|${t}`)) continue;
      const recs = reportRounds.filter((r) => r.guardBot === g && r.thiefBot === t);
      if (recs.length > 0) {
        pairingStats.push(aggregatePairing(g, t, recs));
      }
    }
  }

  const layoutStats = aggregateByLayout(allRounds);
  const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);
  const { markdown } = buildReport(
    opts,
    config,
    tuning,
    pairingStats,
    reportRounds,
    allMatches,
    layoutStats,
    elapsedSec,
    allRounds,
  );

  console.log(markdown);

  if (opts.out !== null) {
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const outPath = resolve(repoRoot, opts.out);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, markdown, 'utf8');
    console.log(`wrote ${outPath}`);
  }

  if (opts.csv) {
    const outDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'balance');
    mkdirSync(outDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const csvPath = join(outDir, `sim-${stamp}.csv`);
    const header =
      'pairing,guardBot,thiefBot,matchSeed,roundSeed,roundNumber,mapId,layoutId,obstacleFree,' +
      'outcome,winnerRole,turns,firstAlarmTurn,catchWithin3,thiefLanterns,guardLanterns,thiefDecoys,guardLearnedNothingBeforePing';
    const lines = allRounds.map((r) =>
      [
        r.pairing,
        r.guardBot,
        r.thiefBot,
        r.matchSeed,
        r.roundSeed,
        r.roundNumber,
        r.mapId,
        r.layoutId,
        r.obstacleFree,
        r.outcome,
        r.winnerRole,
        r.turns,
        r.firstAlarmTurn ?? '',
        r.catchWithin3,
        r.thiefLanterns,
        r.guardLanterns,
        r.thiefDecoys,
        r.guardLearnedNothingBeforePing,
      ].join(','),
    );
    writeFileSync(csvPath, [header, ...lines].join('\n') + '\n', 'utf8');
    console.log(`wrote ${csvPath} (${allRounds.length} rounds)`);
  }
}

main();
