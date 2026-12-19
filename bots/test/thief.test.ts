import assert from 'node:assert/strict';
import test from 'node:test';
import { createRng, manhattan } from '@lantern-heist/engine';
import { FogMemory } from '../src/memory.js';
import { createThiefBrain } from '../src/thief.js';
import { makeState, thiefView } from './helpers.js';

const BLUFF_CHESTS = [
  { id: 'A' as const, pos: { x: 10, y: 7 } }, // nearest to the Thief's approach lane
  { id: 'B' as const, pos: { x: 4, y: 4 } },
  { id: 'C' as const, pos: { x: 4, y: 10 } },
];

test('scout does not raise its lantern on Turn 1', () => {
  const brain = createThiefBrain(createRng('scout-t1'), 'nearest', { scoutLight: true });
  const memory = new FogMemory();

  const state = makeState({
    turn: 1,
    thiefPos: { x: 2, y: 4 },
    guardPos: { x: 7, y: 7 }, // centre spawn, far outside Thief vision
  });
  const view = thiefView(state);
  assert.equal(view.opponent, null, 'test setup: Guard must be hidden on Turn 1');
  assert.equal(view.thief.footstep, null);

  const action = brain(view, memory);
  assert.notEqual(action!.type, 'lantern', 'scout must not lantern while the Guard is still at centre');
});

test('scout raises its lantern once Turn 4 arrives and the Guard is still hidden', () => {
  const brain = createThiefBrain(createRng('scout-t4'), 'nearest', { scoutLight: true });
  const memory = new FogMemory();

  const state = makeState({
    turn: 4,
    thiefPos: { x: 2, y: 4 },
    guardPos: { x: 7, y: 7 },
  });
  const view = thiefView(state);
  assert.equal(view.opponent, null);
  assert.equal(view.thief.footstep, null);

  const action = brain(view, memory);
  assert.equal(action!.type, 'lantern');
});

test('decoyBluffer spends at most one decoy and never two turns in a row on approach', () => {
  const brain = createThiefBrain(createRng('bluff-1'), 'nearest', { decoy: 'bluff' });
  const memory = new FogMemory();

  // Thief at (7,7): two steps from chest A's pick square (9,7) — inside the
  // 1..2 step decoy window with two plausible bluffs available.
  const state = makeState({
    thiefPos: { x: 7, y: 7 },
    guardPos: { x: 7, y: 1 }, // far enough that the Guard is not visible
    decoysLeft: 2,
    chests: BLUFF_CHESTS,
  });
  const view = thiefView(state);
  assert.equal(view.opponent, null);

  const first = brain(view, memory);
  assert.equal(first!.type, 'decoy', `expected a decoy at distance 2, got ${JSON.stringify(first)}`);
  if (first!.type === 'decoy') {
    assert.notEqual(first!.chest, 'A', 'the decoy must not target the chest being opened');
  }

  // Same position next turn: the decoy used a whole turn, so the brain must
  // move instead of burning the second decoy back-to-back.
  const second = brain(view, memory);
  assert.notEqual(second!.type, 'decoy', 'two decoys back-to-back is the freeze bug');
  assert.equal(second!.type, 'move');
});

test('decoyBluffer does not decoy while still 3 steps out', () => {
  const brain = createThiefBrain(createRng('bluff-3'), 'nearest', { decoy: 'bluff' });
  const memory = new FogMemory();

  const state = makeState({
    thiefPos: { x: 6, y: 7 }, // three steps from (9,7)
    guardPos: { x: 7, y: 1 },
    decoysLeft: 2,
    chests: BLUFF_CHESTS,
  });
  const view = thiefView(state);

  const action = brain(view, memory);
  assert.equal(action!.type, 'move', `expected approach move at distance 3, got ${JSON.stringify(action)}`);
});

test('decoy target is the non-target chest farthest from the target', () => {
  const brain = createThiefBrain(createRng('bluff-far'), 'nearest', { decoy: 'bluff' });
  const memory = new FogMemory();

  // Chest A target; B and C equidistant from A here, so instead make C clearly
  // farther: keep B close to A and push C to the far corner.
  const state = makeState({
    thiefPos: { x: 7, y: 7 },
    guardPos: { x: 7, y: 1 },
    decoysLeft: 2,
    chests: [
      { id: 'A', pos: { x: 10, y: 7 } },
      { id: 'B', pos: { x: 8, y: 5 } }, // manhattan 4 from A
      { id: 'C', pos: { x: 1, y: 13 } }, // manhattan 15 from A
    ],
  });
  const view = thiefView(state);

  const action = brain(view, memory);
  assert.equal(action!.type, 'decoy');
  if (action!.type === 'decoy') {
    assert.equal(action!.chest, 'C', 'farthest bluff should be picked');
    assert.ok(manhattan({ x: 1, y: 13 }, { x: 10, y: 7 }) > manhattan({ x: 8, y: 5 }, { x: 10, y: 7 }));
  }
});
