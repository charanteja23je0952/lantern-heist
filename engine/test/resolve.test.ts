import assert from 'node:assert/strict';
import test from 'node:test';
import { makeConfig } from '../src/config.js';
import { isWalkable, neighbours } from '../src/pathing.js';
import { reachableTiles, resolveTurn, sanitizeAction } from '../src/resolve.js';
import type { Coord, GameState } from '../src/types.js';
import { at, makeState } from './helpers.js';

const CFG = makeConfig();

// ---------------------------------------------------------------------------
// A1: invalid actions become wait
// ---------------------------------------------------------------------------

test('invalid actions are sanitised to wait (A1)', () => {
  const state = makeState();

  // Thief path of 2 steps exceeds thiefSpeed = 1.
  assert.deepEqual(sanitizeAction(state, 'thief', { type: 'move', path: [{ x: 3, y: 4 }, { x: 4, y: 4 }] }), {
    type: 'wait',
  });
  // Pick from a non-adjacent tile.
  assert.deepEqual(sanitizeAction(state, 'thief', { type: 'pick', chest: 'A' }), { type: 'wait' });
  // Lantern with no uses left.
  const broke = makeState({ thiefLanterns: 0 });
  assert.deepEqual(sanitizeAction(broke, 'thief', { type: 'lantern' }), { type: 'wait' });
  // Decoy at a chest with pick progress.
  const picking = makeState({ pick: { chest: 'B', progress: 1 } });
  assert.deepEqual(sanitizeAction(picking, 'thief', { type: 'decoy', chest: 'B' }), { type: 'wait' });
  // Guard cannot pick or decoy.
  assert.deepEqual(sanitizeAction(state, 'guard', { type: 'pick', chest: 'A' }), { type: 'wait' });
  assert.deepEqual(sanitizeAction(state, 'guard', { type: 'decoy', chest: 'A' }), { type: 'wait' });
  // Garbage input.
  assert.deepEqual(sanitizeAction(state, 'thief', 'nonsense'), { type: 'wait' });
  assert.deepEqual(sanitizeAction(state, 'thief', null), { type: 'wait' });
});

test('resolveTurn records wait for invalid actions and keeps state consistent', () => {
  const state = makeState();
  const next = resolveTurn(
    state,
    { type: 'move', path: [{ x: 3, y: 4 }, { x: 4, y: 4 }] },
    { type: 'pick', chest: 'A' },
    CFG,
  );
  const record = next.history[0]!;
  assert.equal(record.thiefAction.type, 'wait');
  assert.equal(record.guardAction.type, 'wait');
  assert.deepEqual(next.players.thief.pos, { x: 2, y: 4 });
  assert.deepEqual(next.players.guard.pos, { x: 4, y: 4 });
  assert.equal(next.turn, 2);
  assert.equal(next.phase, 'active');
  // Input state is not mutated.
  assert.equal(state.turn, 1);
  assert.equal(state.history.length, 0);
});

// ---------------------------------------------------------------------------
// A2: simultaneous movement, only final positions matter
// ---------------------------------------------------------------------------

test('players move simultaneously and may pass through each other mid-path', () => {
  const state = makeState({ thiefPos: { x: 7, y: 7 }, guardPos: { x: 8, y: 7 } });
  const next = resolveTurn(
    state,
    // Thief steps east into the tile the Guard is Leaping away from.
    { type: 'move', path: [{ x: 8, y: 7 }] },
    // Guard Leaps west through (7,7) and lands on (6,7): they cross mid-turn.
    { type: 'move', path: [{ x: 7, y: 7 }, { x: 6, y: 7 }] },
    CFG,
  );
  assert.deepEqual(next.players.thief.pos, { x: 8, y: 7 });
  assert.deepEqual(next.players.guard.pos, { x: 6, y: 7 });
  assert.equal(next.phase, 'active');
  assert.equal(next.turn, 2);
});

test('swapping adjacent tiles ends adjacent, so the catch check fires (A2, step 4)', () => {
  const state = makeState({ thiefPos: { x: 3, y: 4 }, guardPos: { x: 4, y: 4 } });
  const next = resolveTurn(
    state,
    { type: 'move', path: [{ x: 4, y: 4 }] },
    { type: 'move', path: [{ x: 3, y: 4 }] },
    CFG,
  );
  assert.deepEqual(next.players.thief.pos, { x: 4, y: 4 });
  assert.deepEqual(next.players.guard.pos, { x: 3, y: 4 });
  assert.equal(next.phase, 'finished');
  assert.equal(next.result?.outcome, 'caught');
  assert.equal(next.result?.winnerId, 'p2');
});

// ---------------------------------------------------------------------------
// Catch precedence, pick & chest opening
// ---------------------------------------------------------------------------

test('catch takes precedence over completing a pick (step 4 before step 5)', () => {
  const state = makeState({
    thiefPos: { x: 5, y: 4 }, // pick square next to chest A at (6,4)
    guardPos: { x: 4, y: 4 }, // one step from the Thief's final tile
    pick: { chest: 'A', progress: CFG.pickTurns - 1 },
  });
  const next = resolveTurn(state, { type: 'pick', chest: 'A' }, { type: 'wait' }, CFG);
  assert.equal(next.phase, 'finished');
  assert.equal(next.result?.outcome, 'caught');
  assert.equal(next.result?.winnerId, 'p2');
  assert.equal(next.result?.chestOpened, null);
  // Pick progress was not applied.
  assert.equal(next.history[0]!.pickProgressAfter, CFG.pickTurns - 1);
});

test('opening a chest on the last allowed turn beats the timeout (step 5 before step 8)', () => {
  const state = makeState({
    thiefPos: { x: 5, y: 4 },
    guardPos: { x: 0, y: 0 },
    pick: { chest: 'A', progress: CFG.pickTurns - 1 },
    turn: 30,
    maxTurns: 30,
  });
  const next = resolveTurn(state, { type: 'pick', chest: 'A' }, { type: 'wait' }, CFG);
  assert.equal(next.phase, 'finished');
  assert.equal(next.result?.outcome, 'chest_opened');
  assert.equal(next.result?.winnerId, 'p1');
  assert.equal(next.result?.turns, 30);
  assert.equal(next.result?.chestOpened, 'A');
});

test('a catch on turn 30 wins by catch, not timeout (step 4 before step 8)', () => {
  const state = makeState({
    thiefPos: { x: 5, y: 4 },
    guardPos: { x: 4, y: 4 }, // adjacent: catches on the final turn
    turn: 30,
    maxTurns: 30,
  });
  const next = resolveTurn(state, { type: 'wait' }, { type: 'wait' }, CFG);
  assert.equal(next.phase, 'finished');
  assert.equal(next.result?.outcome, 'caught');
  assert.equal(next.result?.winnerId, 'p2');
  assert.equal(next.result?.turns, 30);
});

test('reaching maxTurns without a win is a timeout for the Guard (R1)', () => {
  const state = makeState({ thiefPos: { x: 5, y: 4 }, guardPos: { x: 0, y: 0 }, turn: 30, maxTurns: 30 });
  const next = resolveTurn(state, { type: 'wait' }, { type: 'wait' }, CFG);
  assert.equal(next.result?.outcome, 'timeout');
  assert.equal(next.result?.winnerId, 'p2');
  assert.equal(next.result?.turns, 30);
});

test('pick progress resets on any non-pick action (A4)', () => {
  const state = makeState({ thiefPos: { x: 5, y: 4 }, guardPos: { x: 0, y: 0 }, pick: { chest: 'A', progress: 2 } });
  const next = resolveTurn(state, { type: 'wait' }, { type: 'wait' }, CFG);
  assert.equal(next.pick, null);
  assert.equal(next.history[0]!.pickProgressAfter, 0);
});

// ---------------------------------------------------------------------------
// Decoys (A6, AL2)
// ---------------------------------------------------------------------------

test('decoy with delay 0 rings an alarm on the same turn', () => {
  const cfg = makeConfig({ decoyDelay: 0 });
  const next = resolveTurn(makeState(), { type: 'decoy', chest: 'B' }, { type: 'wait' }, cfg);
  assert.deepEqual(next.alarms, [{ chest: 'B', status: 'ringing', turnsLeft: cfg.alarmTurns, real: false }]);
  assert.equal(next.pendingDecoys.length, 0);
  assert.equal(next.players.thief.decoysLeft, 1);
  assert.deepEqual(next.history[0]!.alarmTriggers, [{ chest: 'B', real: false }]);
});

test('decoy with delay 1 pends, then rings on a later turn (AL2)', () => {
  const cfg = makeConfig({ decoyDelay: 1 });
  const afterDecoy = resolveTurn(makeState(), { type: 'decoy', chest: 'B' }, { type: 'wait' }, cfg);
  assert.equal(afterDecoy.alarms.length, 0);
  assert.deepEqual(afterDecoy.pendingDecoys, [{ chest: 'B', startsAfterTurn: 2 }]);

  const next = resolveTurn(afterDecoy, { type: 'wait' }, { type: 'wait' }, cfg);
  assert.deepEqual(next.alarms, [{ chest: 'B', status: 'ringing', turnsLeft: cfg.alarmTurns, real: false }]);
  assert.equal(next.pendingDecoys.length, 0);
  assert.deepEqual(next.history[1]!.alarmTriggers, [{ chest: 'B', real: false }]);
});

// ---------------------------------------------------------------------------
// Alarm lifecycle (AL3, AL5, AL6, AL7)
// ---------------------------------------------------------------------------

test('an untriggered alarm expires when turnsLeft reaches 0 (AL5)', () => {
  const state = makeState({
    alarms: [{ chest: 'A', status: 'ringing', turnsLeft: 1, real: false }],
    guardPos: { x: 0, y: 0 },
  });
  const next = resolveTurn(state, { type: 'wait' }, { type: 'wait' }, CFG);
  assert.equal(next.alarms.length, 0);
});

test('a real pick trigger refreshes turnsLeft instead of decrementing (AL3, AL4)', () => {
  const state = makeState({
    thiefPos: { x: 5, y: 4 },
    guardPos: { x: 0, y: 0 },
    alarms: [{ chest: 'A', status: 'ringing', turnsLeft: 1, real: true }],
  });
  const next = resolveTurn(state, { type: 'pick', chest: 'A' }, { type: 'wait' }, CFG);
  const alarm = next.alarms.find((a) => a.chest === 'A');
  assert.equal(alarm?.status, 'ringing');
  assert.equal(alarm?.turnsLeft, CFG.alarmTurns);
  assert.equal(alarm?.real, true);
  assert.deepEqual(next.history[0]!.alarmTriggers, [{ chest: 'A', real: true }]);
});

test('guard proximity empties a ringing alarm when the Thief is not picking there (AL6)', () => {
  const state = makeState({
    guardPos: { x: 5, y: 3 }, // within EMPTY_RADIUS of chest A (6,4), far from the Thief
    alarms: [{ chest: 'A', status: 'ringing', turnsLeft: 3, real: false }],
  });
  const next = resolveTurn(state, { type: 'wait' }, { type: 'wait' }, CFG);
  const alarm = next.alarms.find((a) => a.chest === 'A');
  assert.equal(alarm?.status, 'empty');
  assert.equal(alarm?.turnsLeft, 2);
});

test('active pick progress protects an alarm from the empty check (AL6)', () => {
  const state = makeState({
    thiefPos: { x: 5, y: 4 }, // picking chest A
    guardPos: { x: 6, y: 3 }, // adjacent to chest A, 2 tiles from the Thief
    pick: { chest: 'A', progress: 1 },
    alarms: [{ chest: 'A', status: 'ringing', turnsLeft: 3, real: true }],
  });
  const next = resolveTurn(state, { type: 'pick', chest: 'A' }, { type: 'wait' }, CFG);
  const alarm = next.alarms.find((a) => a.chest === 'A');
  assert.equal(alarm?.status, 'ringing');
  assert.equal(alarm?.turnsLeft, 2);
});

// ---------------------------------------------------------------------------
// reachableTiles must match sanitizeAction exactly
// ---------------------------------------------------------------------------

/** Every end tile of a walk of exactly `steps` steps (revisits allowed). */
function bruteForceEnds(state: GameState, from: Coord, steps: number): Set<string> {
  let frontier: Coord[] = [from];
  for (let i = 0; i < steps; i++) {
    const next: Coord[] = [];
    for (const pos of frontier) {
      for (const n of neighbours(pos)) {
        if (isWalkable(state.tiles, n)) next.push(n);
      }
    }
    frontier = next;
  }
  return new Set(frontier.map((c) => `${c.x},${c.y}`));
}

test('thief reachable tiles are exactly-thiefSpeed destinations, guard is 1..guardSpeed', () => {
  const cfg = makeConfig({ thiefSpeed: 2 });
  const state = makeState({ thiefPos: { x: 2, y: 4 }, guardPos: { x: 4, y: 4 } });

  const thiefReach = reachableTiles(state, 'thief', cfg);
  const expected = bruteForceEnds(state, { x: 2, y: 4 }, 2);
  expected.delete('2,4'); // start tile is never highlighted
  assert.deepEqual(new Set(thiefReach.map((c) => `${c.x},${c.y}`)), expected);

  // Spot check the parity consequence: (3,4) is one tile away but cannot be an
  // exactly-2-steps destination, while (4,4) two tiles away can.
  assert.ok(!at(thiefReach, { x: 3, y: 4 }));
  assert.ok(at(thiefReach, { x: 4, y: 4 }));

  const guardReach = reachableTiles(state, 'guard', cfg);
  assert.ok(at(guardReach, { x: 3, y: 4 })); // 1 step is legal for the Guard
});

test('default speeds: both roles walk exactly one tile; Leap landings are separate', () => {
  const state = makeState({ thiefPos: { x: 2, y: 4 }, guardPos: { x: 0, y: 0 } });
  const thiefReach = reachableTiles(state, 'thief', CFG);
  assert.deepEqual(
    thiefReach.map((c) => `${c.x},${c.y}`).sort(),
    ['1,4', '2,3', '2,5', '3,4'],
  );
  // Guard walking reach is only the orthogonal neighbours — Leap landings
  // live in view.guard.leapReachable, not in reachable.
  const guardReach = reachableTiles(state, 'guard', CFG);
  assert.deepEqual(
    guardReach.map((c) => `${c.x},${c.y}`).sort(),
    ['0,1', '1,0'],
  );
});

// ---------------------------------------------------------------------------
// Guard Leap (v3.2): 2 straight tiles, one-turn recovery
// ---------------------------------------------------------------------------

test('guard can Leap two tiles in a straight line when ready', () => {
  const state = makeState({ guardPos: { x: 4, y: 4 }, thiefPos: { x: 0, y: 0 } });
  const leap = { type: 'move' as const, path: [{ x: 3, y: 4 }, { x: 2, y: 4 }] };
  const next = resolveTurn(state, { type: 'wait' }, leap, CFG);
  assert.deepEqual(next.players.guard.pos, { x: 2, y: 4 });
  assert.equal(next.guardLeapReady, false);
  const record = next.history[0]!;
  assert.equal(record.guardAction.type, 'move');
  assert.equal(record.guardAction.type === 'move' ? record.guardAction.path.length : 0, 2);
});

test('Leap cannot be used on the turn after a Leap; one recovery turn restores it', () => {
  const state = makeState({ guardPos: { x: 4, y: 4 }, thiefPos: { x: 0, y: 0 } });
  const next = resolveTurn(state, { type: 'wait' }, { type: 'move', path: [{ x: 3, y: 4 }, { x: 2, y: 4 }] }, CFG);
  assert.equal(next.guardLeapReady, false);

  // Recovering: a Leap attempt is sanitised to Wait, but walking still works.
  const recovering = resolveTurn(
    next,
    { type: 'wait' },
    { type: 'move', path: [{ x: 1, y: 4 }, { x: 0, y: 4 }] },
    CFG,
  );
  assert.equal(recovering.history[1]!.guardAction.type, 'wait');
  assert.deepEqual(recovering.players.guard.pos, { x: 2, y: 4 });
  assert.equal(recovering.guardLeapReady, true);

  // Leap is available again on the following turn.
  const again = resolveTurn(
    recovering,
    { type: 'wait' },
    { type: 'move', path: [{ x: 1, y: 4 }, { x: 0, y: 4 }] },
    CFG,
  );
  assert.deepEqual(again.players.guard.pos, { x: 0, y: 4 });
  assert.equal(again.guardLeapReady, false);
});

test('walking, Lantern and Wait never consume Leap; recovery accepts all of them', () => {
  // Walk while ready: stays ready.
  const walked = resolveTurn(
    makeState({ guardPos: { x: 4, y: 4 } }),
    { type: 'wait' },
    { type: 'move', path: [{ x: 5, y: 4 }] },
    CFG,
  );
  assert.equal(walked.guardLeapReady, true);

  // Lantern while ready: stays ready.
  const lit = resolveTurn(
    makeState({ guardPos: { x: 4, y: 4 } }),
    { type: 'wait' },
    { type: 'lantern' },
    CFG,
  );
  assert.equal(lit.guardLeapReady, true);

  // After a Leap, each kind of recovery turn restores readiness.
  const leapt = resolveTurn(
    makeState({ guardPos: { x: 4, y: 4 }, thiefPos: { x: 0, y: 0 } }),
    { type: 'wait' },
    { type: 'move', path: [{ x: 3, y: 4 }, { x: 2, y: 4 }] },
    CFG,
  );
  for (const recovery of [
    { type: 'move' as const, path: [{ x: 1, y: 4 }] },
    { type: 'wait' as const },
    { type: 'lantern' as const },
  ]) {
    const next = resolveTurn(leapt, { type: 'wait' }, recovery, CFG);
    assert.equal(next.guardLeapReady, true, `recovery via ${recovery.type}`);
  }
});

test('Leap rejects turning, diagonal paths, obstacles, chests and Thief use', () => {
  const state = makeState({ guardPos: { x: 4, y: 4 }, thiefPos: { x: 0, y: 8 } });
  const bad = (path: { x: number; y: number }[]) =>
    sanitizeAction(state, 'guard', { type: 'move', path }, CFG);

  // Two steps that turn a corner.
  assert.equal(bad([{ x: 5, y: 4 }, { x: 5, y: 5 }]).type, 'wait');
  // Diagonal jump.
  assert.equal(bad([{ x: 5, y: 5 }, { x: 6, y: 6 }]).type, 'wait');
  // Leap onto chest A at (6,4).
  assert.equal(bad([{ x: 5, y: 4 }, { x: 6, y: 4 }]).type, 'wait');
  // Thief can never Leap (2-step path exceeds thiefSpeed).
  assert.equal(sanitizeAction(state, 'thief', { type: 'move', path: [{ x: 1, y: 8 }, { x: 2, y: 8 }] }, CFG).type, 'wait');
});

test('Leap cannot pass through or land on obstacles', () => {
  // Rock on the midpoint.
  const midBlocked = makeState({ guardPos: { x: 4, y: 4 }, blocked: [{ x: 5, y: 4 }] });
  assert.equal(
    sanitizeAction(midBlocked, 'guard', { type: 'move', path: [{ x: 5, y: 4 }, { x: 6, y: 4 }] }, CFG).type,
    'wait',
  );
  // Open midpoint but a blocked landing tile (chests block too: B sits at (2,6)).
  const destBlocked = makeState({
    guardPos: { x: 4, y: 6 },
    chests: [
      { id: 'A', pos: { x: 0, y: 0 } },
      { id: 'B', pos: { x: 2, y: 6 } },
      { id: 'C', pos: { x: 8, y: 8 } },
    ],
  });
  assert.equal(
    sanitizeAction(destBlocked, 'guard', { type: 'move', path: [{ x: 3, y: 6 }, { x: 2, y: 6 }] }, CFG).type,
    'wait',
  );
});

test('a Leap passing through the Thief mid-path does not catch; only final positions count', () => {
  // Thief at (3,4) steps aside to (3,5); Guard Leaps (4,4)->(2,4) through (3,4).
  // Final tiles are 2 apart, so the round continues.
  const state = makeState({ thiefPos: { x: 3, y: 4 }, guardPos: { x: 4, y: 4 } });
  const next = resolveTurn(
    state,
    { type: 'move', path: [{ x: 3, y: 5 }] },
    { type: 'move', path: [{ x: 3, y: 4 }, { x: 2, y: 4 }] },
    CFG,
  );
  assert.equal(next.phase, 'active');
  assert.deepEqual(next.players.thief.pos, { x: 3, y: 5 });
  assert.deepEqual(next.players.guard.pos, { x: 2, y: 4 });
  assert.equal(next.guardLeapReady, false);
});

test('guard Leap state: ready at round start, cooldown survives every end branch', () => {
  // New rounds always start Leap-ready.
  const fresh = makeState();
  assert.equal(fresh.guardLeapReady, true);

  // Leap then catch on the same resolution still records cooldown correctly:
  // the Thief steps onto the Leap landing tile.
  const state = makeState({ thiefPos: { x: 3, y: 4 }, guardPos: { x: 4, y: 4 } });
  const caught = resolveTurn(
    state,
    { type: 'move', path: [{ x: 2, y: 4 }] },
    { type: 'move', path: [{ x: 3, y: 4 }, { x: 2, y: 4 }] },
    CFG,
  );
  assert.equal(caught.phase, 'finished');
  assert.equal(caught.result?.outcome, 'caught');
  assert.equal(caught.guardLeapReady, false);
});
