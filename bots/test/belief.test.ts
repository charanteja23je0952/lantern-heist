import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CONFIG,
  bfsDistances,
  coordEquals,
  createRound,
  makeConfig,
  manhattan,
  resolveTurn,
  sectorOf,
  viewFor,
  type Coord,
  type GuardView,
  type ThiefView,
} from '@lantern-heist/engine';
import { BeliefState, footstepDirection } from '../src/belief.js';
import { FogMemory } from '../src/memory.js';
import { at, guardView, makeRecord, makeState, thiefView } from './helpers.js';

const EPS = 1e-9;

function totalProb(belief: BeliefState): number {
  let sum = 0;
  for (let i = 0; i < belief.cellCount; i++) {
    const p = belief.belief[i]!;
    assert.ok(Number.isFinite(p), `belief[${i}] must be finite, got ${p}`);
    assert.ok(p >= 0, `belief[${i}] must be non-negative, got ${p}`);
    sum += p;
  }
  return sum;
}

function assertNormalized(belief: BeliefState): void {
  const support = belief.supportCoords();
  assert.ok(support.length > 0, 'support must be non-empty');
  assert.ok(Math.abs(totalProb(belief) - 1) < EPS, `expected total prob 1, got ${totalProb(belief)}`);
}

// ---------------------------------------------------------------------------
// Data layout & lifecycle
// ---------------------------------------------------------------------------

test('BeliefState uses fixed-size typed arrays over gridSize^2', () => {
  const b = new BeliefState();
  assert.ok(b.possible instanceof Uint8Array);
  assert.ok(b.belief instanceof Float64Array);
  assert.equal(b.possible.length, DEFAULT_CONFIG.gridSize * DEFAULT_CONFIG.gridSize);
  assert.equal(b.belief.length, 225);
  assert.equal(b.probAt({ x: -1, y: 0 }), 0);
  assert.equal(b.probAt({ x: 15, y: 0 }), 0);
  assert.equal(b.expectedDistTo({ x: 7, y: 7 }), Number.POSITIVE_INFINITY);
});

test('BeliefState resets on round change, turn rewind, and explicit reset()', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();

  // Turn 5 Guard view with visible Thief and earlyPing.
  const s1 = makeState({
    roundNumber: 1,
    turn: 6,
    thiefPos: { x: 1, y: 1 },
    guardPos: { x: 2, y: 2 },
    earlyPingSent: true,
    history: [makeRecord({ turn: 5, thiefTo: { x: 1, y: 1 }, guardTo: { x: 2, y: 2 } })],
  });
  const v1: GuardView = {
    ...guardView(s1),
    events: [{ kind: 'alarm_trigger', chest: 'A' }],
  };
  belief.update(v1, memory);
  assert.deepEqual(belief.lastOpp, { pos: { x: 1, y: 1 }, turn: 6 });
  assert.equal(belief.lastEarlyPing, sectorOf({ x: 1, y: 1 }, DEFAULT_CONFIG.gridSize));
  assert.equal(belief.isProvenFake('A'), true);

  // Round change resets everything.
  const vRound2 = guardView(makeState({ roundNumber: 2, turn: 1, thiefPos: { x: 0, y: 0 }, guardPos: { x: 7, y: 7 } }));
  belief.update(vRound2, memory);
  assert.equal(belief.lastOpp, null);
  assert.equal(belief.lastEarlyPing, null);
  assert.equal(belief.isProvenFake('A'), false);
  assertNormalized(belief);

  // Turn rewind within same round resets Thief heardTurn & lastOpp.
  const vt1 = thiefView(
    makeState({
      roundNumber: 2,
      turn: 6,
      thiefPos: { x: 6, y: 7 },
      guardPos: { x: 7, y: 7 },
      earlyPingSent: true,
      history: [makeRecord({ turn: 5 })],
    }),
  );
  belief.update(vt1, memory);
  assert.equal(belief.heardTurn, 6);
  assert.deepEqual(belief.lastOpp, { pos: { x: 7, y: 7 }, turn: 6 });

  const vtRewind = thiefView(makeState({ roundNumber: 2, turn: 1, thiefPos: { x: 0, y: 0 }, guardPos: { x: 7, y: 7 } }));
  belief.update(vtRewind, memory);
  assert.equal(belief.heardTurn, null);
  assert.equal(belief.lastOpp, null);
  assert.equal(belief.probAt({ x: 7, y: 7 }), 1);

  // Explicit reset clears everything.
  belief.reset();
  assert.equal(belief.supportCoords().length, 0);
  assert.equal(belief.lastOpp, null);
  assert.equal(belief.lastEarlyPing, null);
  assert.equal(belief.heardTurn, null);
  assert.equal(belief.provenFakeChests.size, 0);
});

// ---------------------------------------------------------------------------
// Guard belief
// ---------------------------------------------------------------------------

test('Guard Turn 1 init is uniform over valid edge tiles >= thiefStartMin from every chest pick square', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();
  const state = makeState({
    turn: 1,
    guardPos: { x: 7, y: 7 },
    thiefPos: { x: 14, y: 14 },
  });
  belief.update(guardView(state), memory);
  assertNormalized(belief);

  const support = belief.supportCoords();
  const size = DEFAULT_CONFIG.gridSize;
  const expectedProb = 1 / support.length;

  for (const c of support) {
    assert.ok(
      c.x === 0 || c.y === 0 || c.x === size - 1 || c.y === size - 1,
      `non-edge tile (${c.x},${c.y}) in turn-1 support`,
    );
    assert.ok(Math.abs(belief.probAt(c) - expectedProb) < EPS);

    const dist = bfsDistances(state.tiles, c);
    for (const chest of state.chests) {
      const minPickDist = Math.min(...chest.pickSquares.map((p) => dist.at(p)));
      assert.ok(
        minPickDist >= DEFAULT_CONFIG.thiefStartMin,
        `tile (${c.x},${c.y}) too close (${minPickDist}) to chest ${chest.id}`,
      );
    }
  }

  // (14, 7) is on the edge, only 2 steps from chest A's pick square (12, 7) -> excluded.
  assert.equal(at(support, { x: 14, y: 7 }), false);
  // (14, 14) is far from all chests -> included.
  assert.equal(at(support, { x: 14, y: 14 }), true);
});

test('Guard transition diffuses mass across {u} U walkableNeighbours respecting FogMemory', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();
  const wall = { x: 1, y: 2 };

  // Turn 1: Thief visible at (1, 1) (e.g. lantern glow) next to a rock visible to Guard at (2, 2).
  const s1 = makeState({
    turn: 1,
    guardPos: { x: 2, y: 2 },
    thiefPos: { x: 1, y: 1 },
    blocked: [wall],
    chests: [{ id: 'A', pos: { x: 12, y: 12 } }],
    history: [makeRecord({ turn: 0, thiefGlow: true, thiefTo: { x: 1, y: 1 }, guardTo: { x: 2, y: 2 } })],
  });
  belief.update(guardView(s1), memory);
  assert.deepEqual(belief.supportCoords(), [{ x: 1, y: 1 }]);
  assert.equal(belief.probAt({ x: 1, y: 1 }), 1);

  // Turn 2: Guard moves far away so Thief is hidden; Thief can be at (1,1), (1,0), (2,1), (0,1) — NOT wall (1,2).
  const s2 = makeState({
    turn: 2,
    guardPos: { x: 10, y: 10 },
    thiefPos: { x: 0, y: 1 },
    blocked: [wall],
    chests: [{ id: 'A', pos: { x: 12, y: 12 } }],
  });
  belief.update(guardView(s2), memory);
  assertNormalized(belief);

  const support = belief.supportCoords();
  assert.equal(support.length, 4);
  for (const c of [{ x: 1, y: 1 }, { x: 1, y: 0 }, { x: 2, y: 1 }, { x: 0, y: 1 }]) {
    assert.ok(at(support, c));
    assert.ok(Math.abs(belief.probAt(c) - 0.25) < EPS);
  }
  assert.equal(at(support, wall), false);
});

test('Guard hard constraints: catchRadius (active only), visibleTiles, and earlyPing persistence', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();

  // Start directly on turn 5 with earlyPing in sector 0 (x in 0..4, y in 0..4).
  const s5 = makeState({
    turn: 6,
    guardPos: { x: 2, y: 2 },
    thiefPos: { x: 0, y: 4 }, // sector 0, dist 4 from guard -> hidden
    earlyPingSent: true,
    history: [makeRecord({ turn: 5, thiefTo: { x: 0, y: 4 }, guardTo: { x: 2, y: 2 } })],
  });
  const v5 = guardView(s5);
  assert.equal(v5.opponent, null);
  assert.equal(v5.guard.earlyPing, 0);

  belief.update(v5, memory);
  assertNormalized(belief);
  assert.equal(belief.lastEarlyPing, 0);

  const visibleSet = new Set(v5.visibleTiles.map((t) => `${t.pos.x},${t.pos.y}`));
  for (const c of belief.supportCoords()) {
    assert.equal(sectorOf(c, DEFAULT_CONFIG.gridSize), 0);
    assert.ok(manhattan(c, v5.self.pos) > DEFAULT_CONFIG.catchRadius);
    assert.equal(visibleSet.has(`${c.x},${c.y}`), false);
  }

  // On next turn, earlyPing is null on View but lastEarlyPing remains persisted.
  const s6 = makeState({
    turn: 7,
    guardPos: { x: 12, y: 12 },
    thiefPos: { x: 0, y: 4 },
    earlyPingSent: true,
  });
  belief.update(guardView(s6), memory);
  assert.equal(belief.lastEarlyPing, 0);
  assertNormalized(belief);

  // Finished phase does NOT prune catchRadius if opponent is hidden.
  const finishedBelief = new BeliefState();
  const finishedMem = new FogMemory();
  const sFin = makeState({
    turn: 4,
    phase: 'finished',
    guardPos: { x: 7, y: 7 },
    thiefPos: { x: 8, y: 7 },
  });
  const vFin: GuardView = {
    ...guardView(sFin),
    opponent: null,
    visibleTiles: [], // isolate catchRadius check from visibleTiles
  };
  finishedBelief.update(vFin, finishedMem);
  assert.ok(at(finishedBelief.supportCoords(), { x: 8, y: 7 }));
});

test('Guard detects provably-fake alarm triggers and clears on feasible trigger', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();

  // Turn 1: Guard sees Thief at (0, 0). Chest A is at (11, 7). Alarm A triggers -> proven fake!
  const s1 = makeState({
    turn: 1,
    guardPos: { x: 0, y: 2 },
    thiefPos: { x: 0, y: 0 },
    alarms: [{ chest: 'A', status: 'ringing', turnsLeft: 4, real: false }],
    history: [
      makeRecord({
        turn: 1,
        thiefTo: { x: 0, y: 0 },
        guardTo: { x: 0, y: 2 },
        alarmTriggers: [{ chest: 'A', real: false }],
      }),
    ],
  });
  belief.update(guardView(s1), memory);
  assert.equal(belief.isProvenFake('A'), true);

  // Also test when Thief is hidden but all pick squares of chest B are visible and empty.
  // In the engine, AL6 marks that alarm 'empty' immediately on the trigger turn.
  const b2 = new BeliefState();
  const m2 = new FogMemory();
  const s2 = makeState({
    turn: 2,
    guardPos: { x: 4, y: 3 },
    thiefPos: { x: 14, y: 14 },
    alarms: [{ chest: 'B', status: 'empty', turnsLeft: 4, real: false }],
    history: [
      makeRecord({
        turn: 2,
        thiefTo: { x: 14, y: 14 },
        guardTo: { x: 4, y: 3 },
        alarmTriggers: [{ chest: 'B', real: false }],
      }),
    ],
  });
  b2.update(guardView(s2), m2);
  assert.equal(b2.isProvenFake('B'), true);

  // A subsequent feasible alarm_trigger on chest A (Thief adjacent) clears provenFake.
  const s3 = makeState({
    turn: 2,
    guardPos: { x: 12, y: 9 },
    thiefPos: { x: 12, y: 7 }, // adjacent to chest A at (11,7)
    alarms: [{ chest: 'A', status: 'ringing', turnsLeft: 4, real: true }],
    history: [
      makeRecord({
        turn: 2,
        thiefTo: { x: 12, y: 7 },
        guardTo: { x: 12, y: 9 },
        alarmTriggers: [{ chest: 'A', real: true }],
      }),
    ],
  });
  const v3: GuardView = { ...guardView(s3), opponent: null, visibleTiles: [] };
  belief.update(v3, memory);
  // Wait: from (0,0) on turn 1, Thief cannot reach (12,7) in 1 turn -> still proven fake!
  assert.equal(belief.isProvenFake('A'), true);

  // Fresh round where Thief IS reachable to chest A clears it on feasible trigger.
  const b3 = new BeliefState();
  const m3 = new FogMemory();
  b3.update(guardView(s1), m3);
  assert.equal(b3.isProvenFake('A'), true);
  const sJump = makeState({
    turn: 20, // enough turns to reach chest A
    guardPos: { x: 14, y: 14 },
    thiefPos: { x: 12, y: 7 },
    alarms: [{ chest: 'A', status: 'ringing', turnsLeft: 4, real: true }],
    history: [
      makeRecord({
        turn: 20,
        thiefTo: { x: 12, y: 7 },
        guardTo: { x: 14, y: 14 },
        alarmTriggers: [{ chest: 'A', real: true }],
      }),
    ],
  });
  b3.update(guardView(sJump), m3);
  assert.equal(b3.isProvenFake('A'), false);
});

test('Guard AL6 narrowing restricts ringing alarm inside emptyRadius to far pick squares', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();

  // Chest A is at (11, 7). Guard stands at (10, 6) -> manhattan = 2 <= emptyRadius (2).
  // Pick squares: (10,7) [dist 1, catch], (11,6) [dist 1, catch], (12,7) [dist 3, far], (11,8) [dist 3, far].
  // Thief is at (12, 7) (dist 3 > visionBase 2 -> hidden!).
  const state = makeState({
    turn: 4,
    guardPos: { x: 10, y: 6 },
    thiefPos: { x: 12, y: 7 },
    alarms: [{ chest: 'A', status: 'ringing', turnsLeft: 3, real: true }],
    history: [makeRecord({ turn: 4, alarmTriggers: [{ chest: 'A', real: true }] })],
  });
  const view = guardView(state);
  assert.equal(view.opponent, null);

  belief.update(view, memory);
  assertNormalized(belief);
  const support = belief.supportCoords();
  assert.deepEqual(support, [
    { x: 12, y: 7 },
    { x: 11, y: 8 },
  ]);
  assert.ok(Math.abs(belief.probAt({ x: 12, y: 7 }) - 0.5) < EPS);
  assert.ok(Math.abs(belief.probAt({ x: 11, y: 8 }) - 0.5) < EPS);
  assert.equal(belief.isProvenFake('A'), false);
});

test('Guard footprints prune possible tiles by BFS distance age * thiefSpeed', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();
  // Guard at (7,7) sees footprint at (5,7) with age 2 (max BFS dist = 2).
  // Place a rock at (4,7) so detour around it takes extra steps.
  const view: GuardView = {
    configVersion: 'test',
    roundNumber: 1,
    turn: 5,
    maxTurns: 30,
    phase: 'active',
    role: 'guard',
    self: { id: 'p2', pos: { x: 7, y: 7 }, lanternsLeft: 5 },
    visibleTiles: [
      { pos: { x: 7, y: 7 }, type: 'open' },
      { pos: { x: 4, y: 7 }, type: 'rock' },
    ],
    chests: [{ id: 'A', pos: { x: 11, y: 7 } }],
    opponent: null,
    opponentConnected: true,
    alarms: [],
    events: [],
    reachable: [],
    result: null,
    guard: {
      earlyPing: null,
      footprints: [{ pos: { x: 5, y: 7 }, age: 2 }],
      leapReady: true,
      leapReachable: [],
    },
  };

  belief.update(view, memory);
  assertNormalized(belief);
  const support = belief.supportCoords();
  // (3,7) has manhattan 2 from (5,7), but BFS dist around rock at (4,7) is 4 > 2 -> excluded!
  assert.equal(at(support, { x: 3, y: 7 }), false);
  // (5,5) has BFS dist 2 from (5,7) and outside catchRadius 1 -> included!
  assert.equal(at(support, { x: 5, y: 5 }), true);
  // (8,7) is far from footprint -> excluded!
  assert.equal(at(support, { x: 8, y: 7 }), false);
});

test('Guard gracefully falls back without NaN when hard constraints contradict support', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();

  // Turn 1: lock Thief at (0, 0) via lantern glow.
  const s1 = makeState({
    turn: 1,
    guardPos: { x: 7, y: 7 },
    thiefPos: { x: 0, y: 0 },
    history: [makeRecord({ turn: 0, thiefGlow: true, thiefTo: { x: 0, y: 0 }, guardTo: { x: 7, y: 7 } })],
  });
  belief.update(guardView(s1), memory);

  // Turn 2: contradictory earlyPing in sector 8 (Thief cannot jump from (0,0) to sector 8 in 1 turn).
  const s2 = makeState({
    turn: 2,
    guardPos: { x: 7, y: 7 },
    thiefPos: { x: 14, y: 14 },
    earlyPingSent: true,
    history: [
      makeRecord({
        turn: 2,
        thiefTo: { x: 14, y: 14 },
        guardTo: { x: 7, y: 7 },
        alarmTriggers: [{ chest: 'A', real: true }],
      }),
    ],
  });
  const v2: GuardView = {
    ...guardView(s2),
    guard: { earlyPing: 8, footprints: [], leapReady: true, leapReachable: [] },
  };
  belief.update(v2, memory);
  assertNormalized(belief);

  // Should have fallen back to the unpruned 1-step transition from (0, 0): {(0,0), (1,0), (0,1)}.
  assert.deepEqual(belief.supportCoords(), [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 0, y: 1 },
  ]);
  // Should not falsely mark alarm_trigger as provenFake during fallback recovery.
  assert.equal(belief.isProvenFake('A'), false);
});

// ---------------------------------------------------------------------------
// Thief belief
// ---------------------------------------------------------------------------

test('Thief Turn 1 init is point mass at centre and diffuses across one Guard turn (walk or Leap)', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();
  const centre = { x: DEFAULT_CONFIG.centre, y: DEFAULT_CONFIG.centre };

  // Turn 1: Thief at (0, 0), Guard at centre (7, 7).
  belief.update(thiefView(makeState({ turn: 1, thiefPos: { x: 0, y: 0 }, guardPos: centre })), memory);
  assert.deepEqual(belief.supportCoords(), [centre]);
  assert.equal(belief.probAt(centre), 1);

  // Turn 2: one Guard turn from (7, 7) — stay, 4 walk steps, or 4 Leap
  // landings (Leap armed on the alternating model) -> 1 + 4 + 4 = 9 tiles.
  belief.update(thiefView(makeState({ turn: 2, thiefPos: { x: 0, y: 0 }, guardPos: centre })), memory);
  assertNormalized(belief);
  const support = belief.supportCoords();
  assert.equal(support.length, 9);
  for (const c of support) {
    const d = manhattan(c, centre);
    assert.ok(d <= DEFAULT_CONFIG.guardLeapDistance, `tile (${c.x},${c.y}) too far`);
    assert.ok(Math.abs(belief.probAt(c) - 1 / 9) < EPS);
  }
  // Leap landings are exactly 2 straight tiles away.
  assert.ok(at(support, { x: 5, y: 7 }));
  assert.ok(at(support, { x: 9, y: 7 }));
  assert.ok(at(support, { x: 7, y: 5 }));
  assert.ok(at(support, { x: 7, y: 9 }));
  // Diagonal tiles at distance 2 are NOT reachable in one Guard turn.
  assert.equal(at(support, { x: 5, y: 5 }), false);
  assert.equal(at(support, { x: 6, y: 6 }), false);
});

test('Thief silence zeroes tiles within footstepRadius and visibleTiles', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();

  // Start at turn 5, Thief at (7, 7), Guard far away at (14, 14) -> opponent null & footstep null.
  const view = thiefView(
    makeState({
      turn: 5,
      thiefPos: { x: 7, y: 7 },
      guardPos: { x: 14, y: 14 },
      history: [makeRecord({ turn: 5 })],
    }),
  );
  assert.equal(view.opponent, null);
  assert.equal(view.thief.footstep, null);

  belief.update(view, memory);
  assertNormalized(belief);
  for (const c of belief.supportCoords()) {
    assert.ok(
      manhattan(c, { x: 7, y: 7 }) > DEFAULT_CONFIG.footstepRadius,
      `tile (${c.x},${c.y}) should have been zeroed by silent footstep`,
    );
  }
});

test('Thief footstep matches engine/src/view.ts footstepDirection including vertical tie-breaks', () => {
  // Verify helper parity across all relative offsets in [-5..5] x [-5..5].
  const thiefPos = { x: 7, y: 7 };
  for (let dy = -5; dy <= 5; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      const guardPos = { x: thiefPos.x + dx, y: thiefPos.y + dy };
      if (guardPos.x < 0 || guardPos.y < 0 || guardPos.x >= 15 || guardPos.y >= 15) continue;
      // Compare directly against viewFor() output!
      const st = makeState({
        turn: 2,
        thiefPos,
        guardPos,
        chests: [], // avoid blocking any test coordinate
        history: [makeRecord({ turn: 2, thiefTo: thiefPos, guardTo: guardPos })],
      });
      const v = viewFor(st, 'thief') as ThiefView;
      const expected = footstepDirection(thiefPos, guardPos, DEFAULT_CONFIG.visionBase);
      assert.equal(
        v.thief.footstep,
        expected,
        `mismatch for offset (${dx},${dy}): engine=${v.thief.footstep}, belief=${expected}`,
      );
    }
  }

  // Vertical tie-break: dx=2, dy=2 -> 'south'; dx=-2, dy=-2 -> 'north'.
  assert.equal(footstepDirection(thiefPos, { x: 9, y: 9 }, 2), 'south');
  assert.equal(footstepDirection(thiefPos, { x: 5, y: 9 }, 2), 'south');
  assert.equal(footstepDirection(thiefPos, { x: 9, y: 5 }, 2), 'north');
  assert.equal(footstepDirection(thiefPos, { x: 5, y: 5 }, 2), 'north');

  // Strict BeliefState filter check on a vertical tie-break ('south').
  const memory = new FogMemory();
  const belief = new BeliefState();
  const st = makeState({
    turn: 5,
    thiefPos,
    guardPos: { x: 9, y: 9 }, // dx=2, dy=2 -> 'south'
    history: [makeRecord({ turn: 5, thiefTo: thiefPos, guardTo: { x: 9, y: 9 } })],
  });
  const view = thiefView(st);
  assert.equal(view.thief.footstep, 'south');
  belief.update(view, memory);
  assertNormalized(belief);

  const support = belief.supportCoords();
  assert.ok(at(support, { x: 9, y: 9 })); // vertical tie -> south
  assert.ok(at(support, { x: 5, y: 9 })); // vertical tie -> south
  assert.equal(at(support, { x: 9, y: 5 }), false); // north
  assert.equal(at(support, { x: 10, y: 8 }), false); // east (|dx|=3 > |dy|=1)
  assert.equal(at(support, { x: 4, y: 8 }), false); // west
  assert.equal(at(support, { x: 7, y: 9 }), false); // dist 2 <= visionBase
  assert.equal(at(support, { x: 7, y: 12 }), false); // dist 5 > footstepRadius
});

test('Thief lantern widens visionRadius when filtering footsteps', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();
  // Thief used lantern (vision = 7 > footstepRadius = 4), so opponent at dist 3 is seen.
  const st = makeState({
    turn: 5,
    thiefPos: { x: 7, y: 7 },
    guardPos: { x: 10, y: 7 },
    history: [makeRecord({ turn: 5, thiefAction: { type: 'lantern' }, thiefGlow: true })],
  });
  const view = thiefView(st);
  assert.deepEqual(view.opponent?.pos, { x: 10, y: 7 });
  belief.update(view, memory);
  assert.deepEqual(belief.supportCoords(), [{ x: 10, y: 7 }]);
  assert.deepEqual(belief.lastOpp, { pos: { x: 10, y: 7 }, turn: 5 });
});

test('Thief alarm_empty localizes Guard within emptyRadius of that chest', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();

  // Chest A at (11, 7). Turn 5 alarm_empty for A while Guard is hidden from Thief at (0, 0).
  const state = makeState({
    turn: 5,
    thiefPos: { x: 0, y: 0 },
    guardPos: { x: 10, y: 6 },
    alarms: [{ chest: 'A', status: 'empty', turnsLeft: 2, real: false }],
    history: [makeRecord({ turn: 5 })],
  });
  const view: ThiefView = {
    ...thiefView(state),
    events: [{ kind: 'alarm_empty', chest: 'A' }],
  };

  belief.update(view, memory);
  assertNormalized(belief);
  const support = belief.supportCoords();
  assert.ok(at(support, { x: 10, y: 6 }));
  for (const c of support) {
    assert.ok(
      manhattan(c, { x: 11, y: 7 }) <= DEFAULT_CONFIG.emptyRadius,
      `tile (${c.x},${c.y}) outside emptyRadius of chest A`,
    );
  }
});

test('Thief persists heardTurn and gracefully recovers from contradiction without NaN', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();

  // Turn 1: Guard starts at (7, 7).
  belief.update(thiefView(makeState({ turn: 1, thiefPos: { x: 0, y: 0 }, guardPos: { x: 7, y: 7 } })), memory);

  // Turn 2: contradictory alarm_empty at chest A (11,7) [dist 4] when Guard could only reach dist 2? Wait, 2 steps from (7,7) hits (9,7) which IS within emptyRadius=2 of (11,7).
  // Use a chest at (14, 14) instead so alarm_empty contradicts turn-2 reach!
  const v2: ThiefView = {
    ...thiefView(
      makeState({
        turn: 2,
        thiefPos: { x: 0, y: 0 },
        guardPos: { x: 14, y: 14 },
        chests: [{ id: 'A', pos: { x: 14, y: 14 } }],
        earlyPingSent: true,
        history: [makeRecord({ turn: 5 })],
      }),
    ),
    events: [{ kind: 'alarm_empty', chest: 'A' }],
    thief: {
      decoysLeft: 2,
      pickChest: null,
      pickProgress: 0,
      alarmLabels: [],
      footstep: null,
      heard: true,
    },
  };
  belief.update(v2, memory);
  assert.equal(belief.heardTurn, 2);
  assertNormalized(belief);
  // Recovered to unpruned one-turn Guard diffusion from (7, 7): 9 tiles.
  assert.equal(belief.supportCoords().length, 9);

  // Subsequent turn without heard flag keeps heardTurn persisted.
  const v3 = thiefView(makeState({ turn: 3, thiefPos: { x: 0, y: 0 }, guardPos: { x: 7, y: 7 } }));
  belief.update(v3, memory);
  assert.equal(belief.heardTurn, 2);
});

// ---------------------------------------------------------------------------
// Query helpers & end-to-end engine parity
// ---------------------------------------------------------------------------

test('Query helpers: expectedDistTo and canReachWithin respect walls and radii', () => {
  const memory = new FogMemory();
  const belief = new BeliefState();

  // Single known opponent position at (4, 7), wall at (5, 7).
  const state = makeState({
    turn: 2,
    guardPos: { x: 6, y: 7 },
    thiefPos: { x: 4, y: 7 },
    blocked: [{ x: 5, y: 7 }],
    history: [makeRecord({ turn: 2, thiefTo: { x: 4, y: 7 }, guardTo: { x: 6, y: 7 } })],
  });
  belief.update(guardView(state), memory);
  assert.deepEqual(belief.supportCoords(), [{ x: 4, y: 7 }]);
  assert.equal(belief.expectedDistTo({ x: 6, y: 7 }), 2);
  assert.equal(belief.expectedDistTo({ x: 4, y: 7 }), 0);

  // Direct path (4,7) -> (5,7) -> (6,7) is blocked by rock at (5,7), so detour takes 4 steps!
  assert.equal(belief.canReachWithin({ x: 6, y: 7 }, 0, 2), false);
  assert.equal(belief.canReachWithin({ x: 6, y: 7 }, 0, 3), false);
  assert.equal(belief.canReachWithin({ x: 6, y: 7 }, 0, 4), true);
  // With radius 1 around (6,7), tile (5,6) is 2 steps from (4,7) and within radius 1? No, dist((5,6),(6,7))=2.
  // Tile (6,6) is 3 steps from (4,7) and dist 1 from (6,7).
  assert.equal(belief.canReachWithin({ x: 6, y: 7 }, 1, 2), false);
  assert.equal(belief.canReachWithin({ x: 6, y: 7 }, 1, 3), true);
  assert.equal(belief.canReachWithin({ x: 6, y: 7 }, 1, -1), false);
});

test('End-to-end engine simulation keeps true opponent inside BeliefState support', () => {
  const cfg = makeConfig();
  let state = createRound({
    seed: 'belief-e2e-seed',
    roundNumber: 1,
    thiefId: 'p1',
    guardId: 'p2',
    config: cfg,
  });

  const guardMem = new FogMemory();
  const thiefMem = new FogMemory();
  const guardBelief = new BeliefState();
  const thiefBelief = new BeliefState();

  for (let t = 0; t < 12 && state.phase === 'active'; t++) {
    const gv = viewFor(state, 'guard', cfg);
    const tv = viewFor(state, 'thief', cfg);
    guardBelief.update(gv, guardMem);
    thiefBelief.update(tv, thiefMem);

    assertNormalized(guardBelief);
    assertNormalized(thiefBelief);

    assert.ok(
      guardBelief.supportCoords().some((c) => coordEquals(c, state.players.thief.pos)),
      `turn ${state.turn}: guard belief dropped real thief pos (${state.players.thief.pos.x},${state.players.thief.pos.y})`,
    );
    assert.ok(
      thiefBelief.supportCoords().some((c) => coordEquals(c, state.players.guard.pos)),
      `turn ${state.turn}: thief belief dropped real guard pos (${state.players.guard.pos.x},${state.players.guard.pos.y})`,
    );

    const thiefStep = tv.reachable[0];
    const guardStep = gv.reachable[gv.reachable.length - 1];
    state = resolveTurn(
      state,
      thiefStep ? { type: 'move', path: [thiefStep] } : { type: 'wait' },
      guardStep
        ? {
            type: 'move',
            path: manhattan(gv.self.pos, guardStep) === 1 ? [guardStep] : [gv.reachable.find((r) => manhattan(gv.self.pos, r) === 1 && manhattan(r, guardStep) === 1) ?? guardStep, guardStep],
          }
        : { type: 'wait' },
      cfg,
    );
  }
});
