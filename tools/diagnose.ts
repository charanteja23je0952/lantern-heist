/**
 * Temporary balance diagnostic script (strictly read-only metrics on GameState).
 * Bots only ever see viewFor().
 */
import {
  createRound,
  isWalkable,
  makeConfig,
  manhattan,
  neighbours,
  resolveTurn,
  viewFor,
  type ChestId,
  type Coord,
  type GameConfig,
  type GameState,
  type TurnRecord,
} from '@lantern-heist/engine';
import { createBot } from '@lantern-heist/bots';

const SEED = 'sim-v31';
const ROUNDS = 1000;

interface LossBreakdown {
  rounds: number;
  thiefWins: number;
  guardWins: number;
  caughtPrePick: number;
  caughtNearPick: number;
  caughtFarPick: number;
  caughtFarPickOtherBlocked: number;
  caughtAfterAbort: number;
  caughtOther: number;
  timeout: number;
  // Far-pick subset (never aborted before resolution)
  farNoAbortTotal: number;
  farNoAbortCaught: number;
  farNoAbortOtherOpenTotal: number;
  farNoAbortOtherOpenCaught: number;
  farNoAbortOtherBlockedTotal: number;
  farNoAbortOtherBlockedCaught: number;
  farNoAbortBlindTotal: number;
  farNoAbortBlindCaught: number;
  farNoAbortSeenTotal: number;
  farNoAbortSeenCaught: number;
}

function emptyBreakdown(): LossBreakdown {
  return {
    rounds: 0,
    thiefWins: 0,
    guardWins: 0,
    caughtPrePick: 0,
    caughtNearPick: 0,
    caughtFarPick: 0,
    caughtFarPickOtherBlocked: 0,
    caughtAfterAbort: 0,
    caughtOther: 0,
    timeout: 0,
    farNoAbortTotal: 0,
    farNoAbortCaught: 0,
    farNoAbortOtherOpenTotal: 0,
    farNoAbortOtherOpenCaught: 0,
    farNoAbortOtherBlockedTotal: 0,
    farNoAbortOtherBlockedCaught: 0,
    farNoAbortBlindTotal: 0,
    farNoAbortBlindCaught: 0,
    farNoAbortSeenTotal: 0,
    farNoAbortSeenCaught: 0,
  };
}

function layoutOf(mapId: string): string {
  return mapId.split('/')[0] ?? mapId;
}

function isOtherFarBlocked(state: GameState, chestPos: Coord, pickPos: Coord, centre: Coord): boolean {
  const chestDist = manhattan(centre, chestPos);
  const farSquares = neighbours(chestPos).filter((n) => manhattan(centre, n) > chestDist);
  const others = farSquares.filter((n) => !(n.x === pickPos.x && n.y === pickPos.y));
  return others.length > 0 && others.every((n) => !isWalkable(state.tiles, n));
}

function runDiagnostic(
  label: string,
  guardId: string,
  thiefId: string,
  config: GameConfig,
): {
  close: LossBreakdown;
  nonClose: LossBreakdown;
  wingsD5: { rounds: number; guardWins: number; turnsSum: number };
  wingsD6: { rounds: number; guardWins: number; turnsSum: number };
  avgDecoys: number;
  avgTurns: number;
  guardWinPct: number;
  scoutCheck: { heardTurns: number; pivotedDecoyTurns: number };
} {
  const centre: Coord = { x: config.centre, y: config.centre };
  const close = emptyBreakdown();
  const nonClose = emptyBreakdown();
  const wingsD5 = { rounds: 0, guardWins: 0, turnsSum: 0 };
  const wingsD6 = { rounds: 0, guardWins: 0, turnsSum: 0 };
  let totalDecoys = 0;
  let totalTurns = 0;
  let totalGuardWins = 0;
  let heardTurns = 0;
  let pivotedDecoyTurns = 0;

  for (let i = 0; i < ROUNDS; i++) {
    const seed = `${SEED}-diag-${i}`;
    let state = createRound({ seed, roundNumber: 1, thiefId: 'p1', guardId: 'p2', config });
    const guardBot = createBot(guardId, `${seed}/g-${guardId}`, { steadyPick: true });
    const thiefBot = createBot(thiefId, `${seed}/t-${thiefId}`, { steadyPick: true });

    let guardSawThief = false;
    while (state.phase === 'active') {
      const gv = viewFor(state, 'guard', config);
      const tv = viewFor(state, 'thief', config);
      if (gv.opponent !== null) guardSawThief = true;
      if (tv.role === 'thief' && tv.thief.heard) heardTurns++;
      const ga = guardBot.chooseAction(gv);
      const ta = thiefBot.chooseAction(tv);
      if (tv.role === 'thief' && tv.thief.heard && ta.type === 'decoy') pivotedDecoyTurns++;
      state = resolveTurn(state, ta, ga, config);
    }

    const res = state.result!;
    const guardWon = res.winnerId === state.players.guard.id;
    if (guardWon) totalGuardWins++;
    totalTurns += res.turns;

    const hist = state.history;
    let decoys = 0;
    let everRealAlarm = false;
    let everAbortedRealPick = false;
    let firstPickedChest: ChestId | null = null;
    let pickedFarPos: Coord | null = null;
    let pickedFarChestPos: Coord | null = null;
    let abortedBeforeEnd = false;
    let sawThiefBeforeCatch = guardSawThief;
    if (hist.some((r) => r.thiefGlow || manhattan(r.guardTo, r.thiefTo) <= config.visionBase)) {
      sawThiefBeforeCatch = true;
    }

    let prevWasPick = false;
    for (const rec of hist) {
      if (rec.thiefAction.type === 'decoy') decoys++;
      if (rec.alarmTriggers.some((t) => t.real) || rec.thiefAction.type === 'pick') {
        everRealAlarm = true;
      }
      if (rec.thiefAction.type === 'pick') {
        if (firstPickedChest === null) firstPickedChest = rec.thiefAction.chest;
        const ch = state.chests.find((c) => c.id === rec.thiefAction.chest);
        if (ch && manhattan(centre, rec.thiefFrom) > manhattan(centre, ch.pos)) {
          pickedFarPos = rec.thiefFrom;
          pickedFarChestPos = ch.pos;
        }
      }
      if (prevWasPick && rec.thiefAction.type !== 'pick') {
        everAbortedRealPick = true;
        abortedBeforeEnd = true;
      }
      prevWasPick = rec.thiefAction.type === 'pick';
    }
    totalDecoys += decoys;

    const isClose = layoutOf(state.mapId) === 'close';
    const b = isClose ? close : nonClose;
    b.rounds++;
    if (guardWon) b.guardWins++;
    else b.thiefWins++;

    // Wings d=5 vs d=6 chest check
    if (layoutOf(state.mapId) === 'wings' && firstPickedChest !== null) {
      const ch = state.chests.find((c) => c.id === firstPickedChest);
      if (ch) {
        const d = manhattan(ch.pos, centre);
        if (d === 5) {
          wingsD5.rounds++;
          if (guardWon) wingsD5.guardWins++;
          wingsD5.turnsSum += res.turns;
        } else if (d === 6) {
          wingsD6.rounds++;
          if (guardWon) wingsD6.guardWins++;
          wingsD6.turnsSum += res.turns;
        }
      }
    }

    // Far pick without aborting
    if (pickedFarPos !== null && pickedFarChestPos !== null && !abortedBeforeEnd) {
      b.farNoAbortTotal++;
      if (res.outcome === 'caught') b.farNoAbortCaught++;
      const otherBlocked = isOtherFarBlocked(state, pickedFarChestPos, pickedFarPos, centre);
      if (otherBlocked) {
        b.farNoAbortOtherBlockedTotal++;
        if (res.outcome === 'caught') b.farNoAbortOtherBlockedCaught++;
      } else {
        b.farNoAbortOtherOpenTotal++;
        if (res.outcome === 'caught') b.farNoAbortOtherOpenCaught++;
      }
      if (sawThiefBeforeCatch) {
        b.farNoAbortSeenTotal++;
        if (res.outcome === 'caught') b.farNoAbortSeenCaught++;
      } else {
        b.farNoAbortBlindTotal++;
        if (res.outcome === 'caught') b.farNoAbortBlindCaught++;
      }
    }

    // Loss breakdown
    if (guardWon) {
      const last: TurnRecord = hist[hist.length - 1]!;
      if (res.outcome === 'timeout') {
        b.timeout++;
      } else if (res.outcome === 'caught') {
        if (!everRealAlarm && last.pickProgressAfter === 0) {
          b.caughtPrePick++;
        } else if (everAbortedRealPick) {
          b.caughtAfterAbort++;
        } else if (last.thiefAction.type === 'pick') {
          const ch = state.chests.find((c) => c.id === last.thiefAction.chest);
          if (ch) {
            if (manhattan(centre, last.thiefTo) <= manhattan(centre, ch.pos)) {
              b.caughtNearPick++;
            } else {
              b.caughtFarPick++;
              if (isOtherFarBlocked(state, ch.pos, last.thiefTo, centre)) {
                b.caughtFarPickOtherBlocked++;
              }
            }
          } else {
            b.caughtOther++;
          }
        } else {
          b.caughtOther++;
        }
      }
    }
  }

  console.log(`\n=== ${label} (${ROUNDS} rounds, Guard win ${pct(totalGuardWins, ROUNDS)}%, avgTurns ${(totalTurns / ROUNDS).toFixed(2)}, avgDecoys ${(totalDecoys / ROUNDS).toFixed(2)}) ===`);
  printBreakdown('  close', close);
  printBreakdown('  non-close', nonClose);
  console.log(
    `  non-close FAR pick (no abort) catch %: ${nonClose.farNoAbortCaught}/${nonClose.farNoAbortTotal} (${pct(nonClose.farNoAbortCaught, nonClose.farNoAbortTotal)}%)` +
      ` | other-open: ${nonClose.farNoAbortOtherOpenCaught}/${nonClose.farNoAbortOtherOpenTotal} (${pct(nonClose.farNoAbortOtherOpenCaught, nonClose.farNoAbortOtherOpenTotal)}%)` +
      ` | other-blocked: ${nonClose.farNoAbortOtherBlockedCaught}/${nonClose.farNoAbortOtherBlockedTotal} (${pct(nonClose.farNoAbortOtherBlockedCaught, nonClose.farNoAbortOtherBlockedTotal)}%)`,
  );
  console.log(
    `    split by guard direct reveal: blind ${nonClose.farNoAbortBlindCaught}/${nonClose.farNoAbortBlindTotal} (${pct(nonClose.farNoAbortBlindCaught, nonClose.farNoAbortBlindTotal)}%)` +
      ` | seen/glow ${nonClose.farNoAbortSeenCaught}/${nonClose.farNoAbortSeenTotal} (${pct(nonClose.farNoAbortSeenCaught, nonClose.farNoAbortSeenTotal)}%)`,
  );
  console.log(
    `  wings d=5 [1,4]: ${wingsD5.guardWins}/${wingsD5.rounds} Guard win (${pct(wingsD5.guardWins, wingsD5.rounds)}%, avgT ${wingsD5.rounds ? (wingsD5.turnsSum / wingsD5.rounds).toFixed(1) : '-'})` +
      ` | wings d=6: ${wingsD6.guardWins}/${wingsD6.rounds} Guard win (${pct(wingsD6.guardWins, wingsD6.rounds)}%, avgT ${wingsD6.rounds ? (wingsD6.turnsSum / wingsD6.rounds).toFixed(1) : '-'})`,
  );

  return {
    close,
    nonClose,
    wingsD5,
    wingsD6,
    avgDecoys: totalDecoys / ROUNDS,
    avgTurns: totalTurns / ROUNDS,
    guardWinPct: (100 * totalGuardWins) / ROUNDS,
    scoutCheck: { heardTurns, pivotedDecoyTurns },
  };
}

function pct(a: number, b: number): string {
  return b === 0 ? '-' : ((100 * a) / b).toFixed(1);
}

function printBreakdown(tag: string, b: LossBreakdown): void {
  const totalLosses = b.guardWins;
  console.log(
    `${tag}: ${b.rounds}r | Guard wins ${b.guardWins} (${pct(b.guardWins, b.rounds)}%) | Thief wins ${b.thiefWins}`,
  );
  console.log(
    `    pre-pick catch:   ${b.caughtPrePick} (${pct(b.caughtPrePick, totalLosses)}% of losses)`,
  );
  console.log(
    `    near-pick catch:  ${b.caughtNearPick} (${pct(b.caughtNearPick, totalLosses)}% of losses)`,
  );
  console.log(
    `    far-pick catch:   ${b.caughtFarPick} (${pct(b.caughtFarPick, totalLosses)}% of losses; other far blocked: ${b.caughtFarPickOtherBlocked})`,
  );
  console.log(
    `    after-abort catch:${b.caughtAfterAbort} (${pct(b.caughtAfterAbort, totalLosses)}% of losses)`,
  );
  console.log(
    `    timeout:          ${b.timeout} (${pct(b.timeout, totalLosses)}% of losses)` +
      (b.caughtOther > 0 ? ` | other: ${b.caughtOther}` : ''),
  );
}

const cfgDefault = makeConfig();
const cfgPing0 = makeConfig({ earlyPingTurn: 0 });

const rRespResp = runDiagnostic('responder G vs responder T', 'responder', 'responder', cfgDefault);
const rRespBluff = runDiagnostic('responder G vs decoyBluffer T', 'responder', 'decoyBluffer', cfgDefault);

console.log('\n=== Check #3: camper G vs decoyBluffer T (earlyPingTurn: 5 vs 0) ===');
const cBluff5 = runDiagnostic('camper G vs decoyBluffer T (earlyPingTurn=5)', 'camper', 'decoyBluffer', cfgDefault);
const cBluff0 = runDiagnostic('camper G vs decoyBluffer T (earlyPingTurn=0)', 'camper', 'decoyBluffer', cfgPing0);

console.log('\n=== Summary Comparison ===');
console.log(
  `camper G vs decoyBluffer T | earlyPingTurn=5: Guard ${cBluff5.guardWinPct.toFixed(1)}%, avgDecoys ${cBluff5.avgDecoys.toFixed(2)}, avgTurns ${cBluff5.avgTurns.toFixed(2)}`,
);
console.log(
  `camper G vs decoyBluffer T | earlyPingTurn=0: Guard ${cBluff0.guardWinPct.toFixed(1)}%, avgDecoys ${cBluff0.avgDecoys.toFixed(2)}, avgTurns ${cBluff0.avgTurns.toFixed(2)}`,
);
console.log(
  `Combined wings (both responder matchups): d=5 Guard ${rRespResp.wingsD5.guardWins + rRespBluff.wingsD5.guardWins}/${rRespResp.wingsD5.rounds + rRespBluff.wingsD5.rounds} (${pct(rRespResp.wingsD5.guardWins + rRespBluff.wingsD5.guardWins, rRespResp.wingsD5.rounds + rRespBluff.wingsD5.rounds)}%)` +
    ` | d=6 Guard ${rRespResp.wingsD6.guardWins + rRespBluff.wingsD6.guardWins}/${rRespResp.wingsD6.rounds + rRespBluff.wingsD6.rounds} (${pct(rRespResp.wingsD6.guardWins + rRespBluff.wingsD6.guardWins, rRespResp.wingsD6.rounds + rRespBluff.wingsD6.rounds)}%)`,
);
