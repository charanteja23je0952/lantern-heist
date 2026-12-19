import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CONFIG,
  createRng,
  createRound,
  manhattan,
  resolveTurn,
  sanitizeAction,
  sectorOf,
  viewFor,
  type GuardView,
  type ThiefView,
} from '@lantern-heist/engine';
import { BeliefState } from '../src/belief.js';
import { createGuardBrain } from '../src/guard.js';
import { createBot } from '../src/index.js';
import { FogMemory } from '../src/memory.js';
import { createThiefBrain, guardCatchDanger } from '../src/thief.js';
import { guardView, makeRecord, makeState, thiefView } from './helpers.js';

const ALL_BOTS = ['camper', 'rusher', 'responder', 'decoyBluffer', 'scout'] as const;

function playRound(guardId: string, thiefId: string, seed: string): {
  guardWon: boolean;
  turns: number;
  outcome: string;
} {
  let state = createRound({
    seed,
    roundNumber: 1,
    thiefId: 'p1',
    guardId: 'p2',
  });
  const guard = createBot(guardId, `${seed}/g-${guardId}`);
  const thief = createBot(thiefId, `${seed}/t-${thiefId}`);

  while (state.phase === 'active') {
    const gv = viewFor(state, 'guard');
    const tv = viewFor(state, 'thief');
    const ga = guard.chooseAction(gv);
    const ta = thief.chooseAction(tv);

    // Every chosen action must be strictly legal (never silently turned into wait by sanitizeAction).
    assert.deepEqual(
      sanitizeAction(state, 'guard', ga),
      ga,
      `${guardId} guard emitted illegal action ${JSON.stringify(ga)} on turn ${state.turn} (seed=${seed})`,
    );
    assert.deepEqual(
      sanitizeAction(state, 'thief', ta),
      ta,
      `${thiefId} thief emitted illegal action ${JSON.stringify(ta)} on turn ${state.turn} (seed=${seed})`,
    );

    state = resolveTurn(state, ta, ga);
  }

  assert.ok(state.result !== null);
  return {
    guardWon: state.result.winnerId === state.result.guardId,
    turns: state.result.turns,
    outcome: state.result.outcome,
  };
}

test('all bot-vs-bot matchups complete with zero illegal moves', () => {
  let rounds = 0;
  for (const gId of ALL_BOTS) {
    for (const tId of ALL_BOTS) {
      const res = playRound(gId, tId, `int-${gId}-${tId}`);
      assert.ok(Number.isFinite(res.turns) && res.turns >= 1 && res.turns <= DEFAULT_CONFIG.maxTurns);
      rounds++;
    }
  }
  assert.equal(rounds, 25);
});

test('responder achieves strong win-rate gain over camper as Guard', () => {
  const N = 60;
  let camperWins = 0;
  let responderWins = 0;

  for (let i = 0; i < N; i++) {
    const seed = `bench-${i}`;
    const thiefId = i % 2 === 0 ? 'rusher' : 'decoyBluffer';
    if (playRound('camper', thiefId, seed).guardWon) camperWins++;
    if (playRound('responder', thiefId, seed).guardWon) responderWins++;
  }

  assert.ok(
    responderWins > camperWins,
    `expected responder (${responderWins}/${N}) to outperform camper (${camperWins}/${N}) as Guard`,
  );
  assert.ok(
    responderWins - camperWins >= 5,
    `expected strong win-rate gain: responder=${responderWins}/${N}, camper=${camperWins}/${N}`,
  );
});

test('responder rejects decoy alarm ruled out by earlyPing sector', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();
  const brain = createGuardBrain(createRng('fake-reject'), 'scan', { useBelief: true });

  // Chest A at (11,7) [sector 5], Chest B at (2,2) [sector 0], Chest C at (2,12) [sector 6].
  // Guard at (7,7). Turn 5 earlyPing says Thief is in sector 0 (near Chest B)!
  // Simultaneously, alarm_trigger fires at Chest A (sector 5) — impossible for Thief in sector 0!
  const chests = [
    { id: 'A' as const, pos: { x: 11, y: 7 } },
    { id: 'B' as const, pos: { x: 2, y: 2 } },
    { id: 'C' as const, pos: { x: 2, y: 12 } },
  ];
  const state = makeState({
    turn: 6,
    guardPos: { x: 7, y: 7 },
    thiefPos: { x: 1, y: 1 }, // sector 0
    chests,
    alarms: [{ chest: 'A', status: 'ringing', turnsLeft: 4, real: false }],
    earlyPingSent: true,
    history: [
      makeRecord({
        turn: 5,
        thiefTo: { x: 1, y: 1 },
        guardTo: { x: 7, y: 7 },
        alarmTriggers: [{ chest: 'A', real: false }],
      }),
    ],
  });
  const view: GuardView = guardView(state);
  assert.equal(view.guard.earlyPing, 0);
  assert.equal(sectorOf({ x: 11, y: 7 }, DEFAULT_CONFIG.gridSize), 5);

  // Confirm responder moves WEST toward sector 0 / Chest B (or lights lantern), NOT east toward fake Chest A.
  const action = brain(view, memory, belief);
  assert.equal(belief.isProvenFake('A'), true, 'Chest A alarm must be deduced as provably fake');
  assert.ok(action !== null);
  if (action.type === 'move') {
    const end = action.path[action.path.length - 1]!;
    assert.ok(
      end.x < 7,
      `responder must not chase fake Chest A (11,7); ended at (${end.x},${end.y})`,
    );
  }
});

test('responder mixes uniformly across tied optimal far pick squares under AL6', () => {
  // Chest A at (11,7), Guard at (9,7) -> manhattan = 2 <= emptyRadius (2).
  // Visible pick square (10,7) is empty. Far pick squares (11,6), (11,8), (12,7) are hidden.
  // Wait: put Guard at (10,6) -> pick squares (10,7) & (11,6) are catch/visible; far picks (12,7) & (11,8) are symmetric!
  const state = makeState({
    turn: 5,
    guardPos: { x: 10, y: 6 },
    thiefPos: { x: 12, y: 7 },
    alarms: [{ chest: 'A', status: 'ringing', turnsLeft: 3, real: true }],
    history: [makeRecord({ turn: 5, alarmTriggers: [{ chest: 'A', real: true }] })],
  });
  const view = guardView(state);
  assert.equal(view.opponent, null);

  const chosen = new Set<string>();
  for (let i = 0; i < 30; i++) {
    const brain = createGuardBrain(createRng(`mix-${i}`), 'scan', { useBelief: true });
    const action = brain(view, new FogMemory(), new BeliefState());
    assert.equal(action!.type, 'move');
    if (action!.type === 'move') {
      const end = action!.path[action!.path.length - 1]!;
      chosen.add(`${end.x},${end.y}`);
    }
  }
  assert.ok(
    chosen.size > 1,
    `expected uniform mixing across tied optimal far pick squares, got only ${[...chosen].join(' ')}`,
  );
});

test('Thief EV picking: safe pick on silence, aborts early danger, leans finish near timeout', () => {
  // 1. Silent (footstep === null && opponent === null) -> always pick.
  {
    const brain = createThiefBrain(createRng('ev-safe'), 'nearest', { useBelief: true });
    const st = makeState({
      turn: 5,
      thiefPos: { x: 10, y: 7 }, // next to chest A (11,7)
      guardPos: { x: 1, y: 1 }, // far away -> silent
      pick: { chest: 'A', progress: 1 },
      history: [makeRecord({ turn: 5 })],
    });
    const view = thiefView(st);
    assert.equal(view.opponent, null);
    assert.equal(view.thief.footstep, null);
    assert.deepEqual(brain(view, new FogMemory(), new BeliefState()), { type: 'pick', chest: 'A' });
  }

  // 2. Danger > 0 and pickProgress < pickTurns - 1 -> abort and move away!
  {
    const memory = new FogMemory();
    const belief = new BeliefState();
    const brain = createThiefBrain(createRng('ev-abort'), 'nearest', { useBelief: true });
    const st = makeState({
      turn: 5,
      thiefPos: { x: 10, y: 7 },
      guardPos: { x: 8, y: 7 }, // visible, 2 steps away -> danger = 1.0!
      pick: { chest: 'A', progress: 1 },
      history: [makeRecord({ turn: 5 })],
    });
    const view = thiefView(st);
    assert.notEqual(view.opponent, null);
    belief.update(view, memory);
    assert.equal(guardCatchDanger(belief, view.self.pos, memory), 1);

    const action = brain(view, memory, belief);
    assert.equal(action!.type, 'move', `expected abort move when danger=1 and progress=1, got ${JSON.stringify(action)}`);
  }

  // 3. Final pick turn (pickProgress === pickTurns - 1) near timeout leans strongly toward finishing.
  {
    let finishes = 0;
    const TRIALS = 40;
    for (let i = 0; i < TRIALS; i++) {
      const brain = createThiefBrain(createRng(`ev-final-${i}`), 'nearest', { useBelief: true });
      const st = makeState({
        turn: DEFAULT_CONFIG.maxTurns - 2, // >= maxTurns - 6
        thiefPos: { x: 10, y: 7 },
        guardPos: { x: 8, y: 7 }, // danger = 1.0
        pick: { chest: 'A', progress: DEFAULT_CONFIG.pickTurns - 1 },
        history: [makeRecord({ turn: DEFAULT_CONFIG.maxTurns - 2 })],
      });
      const action = brain(thiefView(st), new FogMemory(), new BeliefState());
      if (action!.type === 'pick') finishes++;
    }
    assert.ok(finishes > TRIALS * 0.6, `expected final pick near timeout to lean finish, got ${finishes}/${TRIALS}`);
  }
});

test('Thief dynamically switches target chest when obstacles add >= 3 steps', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();
  const brain = createThiefBrain(createRng('retarget'), 'nearest', { useBelief: true });

  // Turn 1: Thief at (7, 7), Chest A at (10, 7) [dist 2], Chest B at (4, 7) [dist 2].
  // Chest A wins ties (north/id order).
  const chests = [
    { id: 'A' as const, pos: { x: 10, y: 7 } },
    { id: 'B' as const, pos: { x: 4, y: 7 } },
  ];
  const s1 = makeState({
    turn: 1,
    thiefPos: { x: 7, y: 7 },
    guardPos: { x: 14, y: 14 },
    chests,
  });
  const a1 = brain(thiefView(s1), memory, belief);
  assert.equal(a1!.type, 'move');
  if (a1!.type === 'move') assert.deepEqual(a1!.path[0], { x: 8, y: 7 }); // heading toward A

  // Turn 2: Wall discovered blocking the entire approach around A, forcing a huge detour (>= 3 steps).
  const blocked = [
    { x: 9, y: 7 },
    { x: 9, y: 6 },
    { x: 9, y: 8 },
    { x: 9, y: 5 },
    { x: 9, y: 9 },
  ];
  const s2 = makeState({
    turn: 2,
    thiefPos: { x: 8, y: 7 },
    guardPos: { x: 14, y: 14 },
    chests,
    blocked,
  });
  const v2: ThiefView = thiefView(s2);
  const a2 = brain(v2, memory, belief);
  assert.equal(a2!.type, 'move');
  if (a2!.type === 'move') {
    assert.ok(
      manhattan(a2!.path[0]!, { x: 4, y: 7 }) < manhattan({ x: 8, y: 7 }, { x: 4, y: 7 }),
      `expected Thief to pivot toward Chest B after obstacle wall, moved to ${JSON.stringify(a2!.path[0])}`,
    );
  }
});

test('decoyBluffer avoids bluff chest inside emptyRadius of Guard belief', () => {
  const brain = createThiefBrain(createRng('bluff-avoid-guard'), 'nearest', {
    decoy: 'bluff',
    useBelief: true,
  });
  const memory = new FogMemory();
  const belief = new BeliefState();

  // Turn 1: Guard starts at (7, 7). Chest B is at (8, 7) -> dist 1 <= emptyRadius (2)!
  // Chest C is at (1, 1) -> far from Guard and far from target A (12, 12).
  const st = makeState({
    turn: 1,
    thiefPos: { x: 10, y: 12 }, // 1 step from A's pick square (11, 12)
    guardPos: { x: 7, y: 7 },
    decoysLeft: 2,
    chests: [
      { id: 'A', pos: { x: 12, y: 12 } },
      { id: 'B', pos: { x: 8, y: 7 } }, // within emptyRadius of Guard belief (7,7)
      { id: 'C', pos: { x: 1, y: 1 } },
    ],
  });
  const action = brain(thiefView(st), memory, belief);
  assert.equal(action!.type, 'decoy');
  if (action!.type === 'decoy') {
    assert.equal(action!.chest, 'C', 'must skip Chest B inside emptyRadius of Guard belief');
  }
});

test('compose() resets all per-round bot state cleanly across rounds', () => {
  // Reuse the SAME decoyBluffer bot across Round 1 and Round 2 (both as Thief).
  // Both chests are exactly 2 steps from (7, 7) so whichever target 'seeded'
  // picks, the Thief is inside the 1..2 step decoy window with a valid bluff.
  const bot = createBot('decoyBluffer', 'reuse-seed');
  const chests = [
    { id: 'A' as const, pos: { x: 10, y: 7 } },
    { id: 'B' as const, pos: { x: 4, y: 7 } },
  ];

  // Round 1: thief at (7, 7) triggers decoy.
  const r1 = thiefView(
    makeState({ roundNumber: 1, turn: 1, thiefPos: { x: 7, y: 7 }, guardPos: { x: 7, y: 1 }, chests, decoysLeft: 2 }),
  );
  const a1 = bot.chooseAction(r1);
  assert.equal(a1.type, 'decoy');

  // Round 2: same bot instance MUST reset decoyUsed and be able to decoy again!
  const r2 = thiefView(
    makeState({ roundNumber: 2, turn: 1, thiefPos: { x: 7, y: 7 }, guardPos: { x: 7, y: 1 }, chests, decoysLeft: 2 }),
  );
  const a2 = bot.chooseAction(r2);
  assert.equal(a2.type, 'decoy', 'decoyUsed must not leak from Round 1 to Round 2');

  // Reuse the SAME scout bot across rounds: lit flag must reset.
  const scout = createBot('scout', 'scout-reuse');
  const s1 = thiefView(makeState({ roundNumber: 1, turn: 4, thiefPos: { x: 2, y: 4 }, guardPos: { x: 7, y: 7 } }));
  assert.equal(scout.chooseAction(s1).type, 'lantern');
  const s2 = thiefView(makeState({ roundNumber: 2, turn: 4, thiefPos: { x: 2, y: 4 }, guardPos: { x: 7, y: 7 } }));
  assert.equal(scout.chooseAction(s2).type, 'lantern', 'scout lit flag must not leak across rounds');
});
