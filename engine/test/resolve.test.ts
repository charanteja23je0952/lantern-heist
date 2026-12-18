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
  const state = makeState({ thiefPos: { x: 1, y: 1 }, guardPos: { x: 4, y: 1 } });
  const next = resolveTurn(
    state,
    { type: 'move', path: [{ x: 2, y: 1 }] },
    // Guard crosses the tile the Thief is leaving and ends 2 tiles away.
    { type: 'move', path: [{ x: 3, y: 1 }, { x: 3, y: 2 }] },
    CFG,
  );
  assert.deepEqual(next.players.thief.pos, { x: 2, y: 1 });
  assert.deepEqual(next.players.guard.pos, { x: 3, y: 2 });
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

test('default speeds: thief reachable is the 4 neighbours, guard is 1..2 steps', () => {
  const state = makeState({ thiefPos: { x: 2, y: 4 }, guardPos: { x: 0, y: 0 } });
  const thiefReach = reachableTiles(state, 'thief', CFG);
  assert.deepEqual(
    thiefReach.map((c) => `${c.x},${c.y}`).sort(),
    ['1,4', '2,3', '2,5', '3,4'],
  );
  const guardReach = reachableTiles(state, 'guard', CFG);
  assert.ok(at(guardReach, { x: 1, y: 0 })); // 1 step from (0,0)
  assert.ok(at(guardReach, { x: 2, y: 0 })); // 2 steps from (0,0)
  assert.ok(!at(guardReach, { x: 3, y: 0 })); // 3 steps: too far
  assert.ok(!at(guardReach, { x: 0, y: 0 })); // start excluded
});
