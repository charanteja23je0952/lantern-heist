import assert from 'node:assert/strict';
import test from 'node:test';
import { FogMemory } from '../src/memory.js';
import { guardView, makeState } from './helpers.js';

const ROCK = { x: 7, y: 5 }; // inside the Guard's base vision from (7,7)

function rockState(roundNumber: number, guardPos = { x: 7, y: 7 }) {
  return makeState({
    roundNumber,
    guardPos,
    blocked: [ROCK],
  });
}

test('FogMemory remembers blocked tiles within a round', () => {
  const memory = new FogMemory();
  memory.observe(guardView(rockState(1)));
  assert.equal(memory.walkable(ROCK), false);
});

test('FogMemory clears seen tiles when the round number changes', () => {
  const memory = new FogMemory();
  memory.observe(guardView(rockState(1)));
  assert.equal(memory.walkable(ROCK), false);

  // Round 2: the Guard stands elsewhere, so the rock tile is no longer visible.
  // observe() must drop round-1 memory instead of keeping the stale rock.
  memory.observe(guardView(rockState(2, { x: 12, y: 12 })));
  assert.equal(memory.walkable(ROCK), true);
});

test('FogMemory clears seen tiles when the turn counter rewinds', () => {
  const memory = new FogMemory();
  memory.observe(guardView(makeState({ turn: 9, blocked: [ROCK] })));
  assert.equal(memory.walkable(ROCK), false);

  // A restart/replay rewinds `turn`; stale tiles must not survive it.
  memory.observe(guardView(makeState({ turn: 1, blocked: [ROCK], guardPos: { x: 12, y: 12 } })));
  assert.equal(memory.walkable(ROCK), true);
});

test('FogMemory.reset() drops all seen tiles and the round cursor', () => {
  const memory = new FogMemory();
  memory.observe(guardView(rockState(1)));
  assert.equal(memory.walkable(ROCK), false);

  memory.reset();
  assert.equal(memory.walkable(ROCK), true);

  // After reset, observing the same round again starts from a clean slate.
  memory.observe(guardView(rockState(1)));
  assert.equal(memory.walkable(ROCK), false);
});
