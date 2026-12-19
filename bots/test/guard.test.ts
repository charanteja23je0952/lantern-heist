import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CONFIG, createRng, manhattan } from '@lantern-heist/engine';
import { createGuardBrain } from '../src/guard.js';
import { FogMemory } from '../src/memory.js';
import { endPos, guardView, makeRecord, makeState } from './helpers.js';

const GUARD_START = { x: 7, y: 7 };

function pickAction(view: ReturnType<typeof guardView>, seed: string, idle: 'wait' | 'probe' | 'scan' = 'wait') {
  const memory = new FogMemory();
  const brain = createGuardBrain(createRng(seed), idle);
  return brain(view, memory);
}

test("idle 'probe' moves the Guard toward the nearest chest instead of standing still", () => {
  const state = makeState({
    guardPos: GUARD_START,
    thiefPos: { x: 0, y: 0 }, // out of vision: no chase, no alarms
    chests: [
      { id: 'A', pos: { x: 11, y: 7 } },
      { id: 'B', pos: { x: 3, y: 3 } },
      { id: 'C', pos: { x: 3, y: 11 } },
    ],
  });
  const action = pickAction(guardView(state), 'probe-1', 'probe');
  assert.notEqual(action, null);
  assert.equal(action!.type, 'move');
  if (action!.type !== 'move') return;
  assert.ok(action!.path.length > 0, 'probe must produce a non-empty path');

  // The step must make progress toward the nearest chest (A at (11,7)).
  const end = action!.path[action!.path.length - 1]!;
  assert.ok(
    manhattan(end, { x: 11, y: 7 }) < manhattan(GUARD_START, { x: 11, y: 7 }),
    `expected progress toward chest A, ended at ${end.x},${end.y}`,
  );
});

test('visible Thief 2 tiles away is caught by stepping onto their tile', () => {
  const thiefPos = { x: 7, y: 5 }; // manhattan 2 from the Guard, inside base vision
  const state = makeState({
    guardPos: GUARD_START,
    thiefPos,
    chests: [
      { id: 'A', pos: { x: 2, y: 2 } },
      { id: 'B', pos: { x: 2, y: 12 } },
      { id: 'C', pos: { x: 12, y: 12 } },
    ],
  });
  const view = guardView(state);
  assert.notEqual(view.opponent, null, 'test setup: Thief must be visible');

  const action = pickAction(view, 'catch-2');
  assert.equal(action!.type, 'move');
  if (action!.type !== 'move') return;
  const end = action!.path[action!.path.length - 1]!;
  // Guard speed 2 reaches the Thief's tile; every Thief next-turn square is
  // then inside catchRadius, so this is the guaranteed catch.
  assert.deepEqual(end, thiefPos);
});

test('visible Thief 4+ tiles away is still chased, not ignored', () => {
  const thiefPos = { x: 7, y: 3 }; // manhattan 4: outside base vision
  const state = makeState({
    guardPos: GUARD_START,
    thiefPos,
    turn: 2,
    history: [
      makeRecord({
        turn: 1,
        thiefFrom: { x: 7, y: 4 },
        thiefTo: thiefPos,
        thiefGlow: true, // revealed by lantern: visible to the Guard at any range
        guardFrom: GUARD_START,
        guardTo: GUARD_START,
      }),
    ],
    chests: [
      { id: 'A', pos: { x: 2, y: 2 } },
      { id: 'B', pos: { x: 2, y: 12 } },
      { id: 'C', pos: { x: 12, y: 12 } },
    ],
  });
  const view = guardView(state);
  assert.notEqual(view.opponent, null, 'test setup: lantern glow must reveal the Thief');
  assert.equal(view.opponent!.pos.x, thiefPos.x);
  assert.equal(view.opponent!.pos.y, thiefPos.y);

  const action = pickAction(view, 'chase-4');
  assert.equal(action!.type, 'move', 'Guard must move toward a visible distant Thief');
  if (action!.type !== 'move') return;
  const end = endPos(action!, GUARD_START);
  assert.ok(
    manhattan(end, thiefPos) < manhattan(GUARD_START, thiefPos),
    `expected the Guard to close the distance, ended at ${end.x},${end.y}`,
  );
});

test('symmetric uncovered pick squares are not always resolved the same way', () => {
  // Chest directly north of the Guard: pick squares west/east/south are
  // symmetric, and the north pick square is the Guard's own tile. With an
  // alarm ringing and the Guard inside emptyRadius, closeCatch must break
  // ties randomly — path search's north-first bias must not decide.
  const state = makeState({
    guardPos: GUARD_START,
    thiefPos: { x: 0, y: 0 },
    turn: 6,
    alarms: [{ chest: 'A', status: 'ringing', turnsLeft: DEFAULT_CONFIG.alarmTurns, real: true }],
    chests: [
      { id: 'A', pos: { x: 7, y: 6 } },
      { id: 'B', pos: { x: 2, y: 2 } },
      { id: 'C', pos: { x: 12, y: 12 } },
    ],
  });
  const view = guardView(state);

  const ends = new Set<string>();
  for (let i = 0; i < 24; i++) {
    const action = pickAction(view, `sym-${i}`);
    assert.equal(action!.type, 'move', `seed sym-${i} should move, got ${JSON.stringify(action)}`);
    if (action!.type === 'move') {
      const end = action!.path[action!.path.length - 1]!;
      ends.add(`${end.x},${end.y}`);
    }
  }
  assert.ok(
    ends.size > 1,
    `Guard picked the same end tile on every seed (${[...ends].join(' ')}); tie-breaking is deterministic`,
  );
});
