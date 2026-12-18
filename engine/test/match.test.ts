import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createForfeitResult,
  createMatch,
  createRound,
  nextRoundSeed,
  otherPlayer,
  recordRoundResult,
  rolesForRound,
} from '../src/match.js';
import type { MatchState, RoundResult } from '../src/types.js';
import { makeState } from './helpers.js';

function mkResult(roundNumber: number, over: Partial<RoundResult> = {}): RoundResult {
  return {
    roundNumber,
    thiefId: 'p1',
    guardId: 'p2',
    outcome: 'chest_opened',
    winnerId: 'p1',
    turns: 5,
    thiefBestPickProgress: 0,
    chestOpened: 'A',
    seed: 'seed',
    configVersion: 'test',
    ...over,
  };
}

const layoutId = (mapId: string): string => mapId.split('/')[0] ?? mapId;

// ---------------------------------------------------------------------------
// Role assignment (R2, R6)
// ---------------------------------------------------------------------------

test('round 1 uses the seeded thief, round 2 swaps roles, round 3 is a seeded flip (R2, R6)', () => {
  for (const seed of ['alpha', 'beta', 'gamma', 'delta']) {
    const match = createMatch({ seed });

    const r1 = rolesForRound(match, 1);
    assert.equal(r1.thiefId, match.firstThiefId);
    assert.equal(r1.guardId, otherPlayer(match.firstThiefId));

    const r2 = rolesForRound(match, 2);
    assert.equal(r2.thiefId, otherPlayer(match.firstThiefId));
    assert.equal(r2.guardId, match.firstThiefId);

    // Sudden death: deterministic, valid roles, independent per round number.
    const sdA = rolesForRound(match, 3);
    const sdB = rolesForRound(match, 3);
    assert.deepEqual(sdA, sdB);
    assert.ok(sdA.thiefId === 'p1' || sdA.thiefId === 'p2');
    assert.equal(sdA.guardId, otherPlayer(sdA.thiefId));
  }
});

// ---------------------------------------------------------------------------
// Match flow (R1-R7)
// ---------------------------------------------------------------------------

test('a single round result keeps the match in progress for round 2', () => {
  const match = createMatch({ seed: 'm' });
  const next = recordRoundResult(match, mkResult(1));
  assert.equal(next.status, 'in_progress');
  assert.equal(next.currentRound, 2);
  assert.equal(next.rounds.length, 1);
  assert.equal(next.winnerId, null);
});

test('same player winning both rounds wins by round wins (R3)', () => {
  let match = createMatch({ seed: 'm' });
  match = recordRoundResult(match, mkResult(1, { winnerId: 'p1', turns: 9 }));
  match = recordRoundResult(match, mkResult(2, { winnerId: 'p1', turns: 3 }));
  assert.equal(match.status, 'finished');
  assert.equal(match.winnerId, 'p1');
  assert.equal(match.decidedBy, 'round_wins');
});

test('both thieves winning: fewer turns wins (R4 faster_result)', () => {
  let match = createMatch({ seed: 'm' });
  match = recordRoundResult(match, mkResult(1, { thiefId: 'p1', guardId: 'p2', winnerId: 'p1', turns: 8 }));
  // Round 2 roles are swapped: p2 is the Thief and wins faster.
  match = recordRoundResult(
    match,
    mkResult(2, { thiefId: 'p2', guardId: 'p1', winnerId: 'p2', turns: 4, chestOpened: 'B' }),
  );
  assert.equal(match.status, 'finished');
  assert.equal(match.winnerId, 'p2');
  assert.equal(match.decidedBy, 'faster_result');
});

test('both thieves winning on equal turns goes to sudden death (R4 -> R6)', () => {
  let match = createMatch({ seed: 'm' });
  match = recordRoundResult(match, mkResult(1, { winnerId: 'p1', turns: 7 }));
  match = recordRoundResult(
    match,
    mkResult(2, { thiefId: 'p2', guardId: 'p1', winnerId: 'p2', turns: 7, chestOpened: 'C' }),
  );
  assert.equal(match.status, 'sudden_death');
  assert.equal(match.currentRound, 3);
  assert.equal(match.winnerId, null);
});

test('both guards winning: fewer turns wins (R4 faster_result)', () => {
  let match = createMatch({ seed: 'm' });
  // Round 1: Thief p1 caught by Guard p2 on turn 7.
  match = recordRoundResult(
    match,
    mkResult(1, { outcome: 'caught', winnerId: 'p2', turns: 7, chestOpened: null, thiefBestPickProgress: 2 }),
  );
  // Round 2: Thief p2 times out; Guard p1 wins on turn 9 (counts as maxTurns).
  match = recordRoundResult(
    match,
    mkResult(2, {
      thiefId: 'p2',
      guardId: 'p1',
      outcome: 'timeout',
      winnerId: 'p1',
      turns: 30,
      chestOpened: null,
      thiefBestPickProgress: 3,
    }),
  );
  assert.equal(match.status, 'finished');
  assert.equal(match.winnerId, 'p2');
  assert.equal(match.decidedBy, 'faster_result');
});

test('both guards winning on equal turns: lower thief pick progress wins (R5)', () => {
  let match = createMatch({ seed: 'm' });
  match = recordRoundResult(
    match,
    mkResult(1, { outcome: 'caught', winnerId: 'p2', turns: 30, chestOpened: null, thiefBestPickProgress: 2 }),
  );
  match = recordRoundResult(
    match,
    mkResult(2, {
      thiefId: 'p2',
      guardId: 'p1',
      outcome: 'caught',
      winnerId: 'p1',
      turns: 30,
      chestOpened: null,
      thiefBestPickProgress: 1,
    }),
  );
  assert.equal(match.status, 'finished');
  assert.equal(match.winnerId, 'p1');
  assert.equal(match.decidedBy, 'pick_progress');
});

test('both guards winning with equal turns and progress goes to sudden death (R5 -> R6)', () => {
  let tied = createMatch({ seed: 'm2' });
  tied = recordRoundResult(
    tied,
    mkResult(1, { outcome: 'caught', winnerId: 'p2', turns: 30, chestOpened: null, thiefBestPickProgress: 2 }),
  );
  tied = recordRoundResult(
    tied,
    mkResult(2, {
      thiefId: 'p2',
      guardId: 'p1',
      outcome: 'caught',
      winnerId: 'p1',
      turns: 30,
      chestOpened: null,
      thiefBestPickProgress: 2,
    }),
  );
  assert.equal(tied.status, 'sudden_death');
  assert.equal(tied.currentRound, 3);
});

test('sudden death round winner takes the match (R6)', () => {
  let match = createMatch({ seed: 'm' });
  match = recordRoundResult(match, mkResult(1, { winnerId: 'p1', turns: 7 }));
  match = recordRoundResult(
    match,
    mkResult(2, { thiefId: 'p2', guardId: 'p1', winnerId: 'p2', turns: 7, chestOpened: 'B' }),
  );
  assert.equal(match.status, 'sudden_death');

  const finished = recordRoundResult(match, mkResult(3, { thiefId: 'p1', guardId: 'p2', winnerId: 'p2', outcome: 'caught', chestOpened: null }));
  assert.equal(finished.status, 'finished');
  assert.equal(finished.winnerId, 'p2');
  assert.equal(finished.decidedBy, 'sudden_death');
});

test('a forfeit ends the match immediately with no tiebreaks (R7)', () => {
  const match = createMatch({ seed: 'm' });
  const state = makeState();
  const forfeit = createForfeitResult(state, 'p1');
  assert.equal(forfeit.outcome, 'forfeit');
  assert.equal(forfeit.winnerId, 'p2');

  const finished = recordRoundResult(match, forfeit);
  assert.equal(finished.status, 'finished');
  assert.equal(finished.winnerId, 'p2');
  assert.equal(finished.decidedBy, 'forfeit');
  assert.equal(finished.currentRound, 1);
});

test('recordRoundResult throws once the match is finished', () => {
  let match = createMatch({ seed: 'm' });
  match = recordRoundResult(match, mkResult(1, { winnerId: 'p1' }));
  match = recordRoundResult(match, mkResult(2, { winnerId: 'p1' }));
  assert.equal(match.status, 'finished');
  assert.throws(() => recordRoundResult(match, mkResult(3)), /already finished/);
});

// ---------------------------------------------------------------------------
// Map layout exclusion (M3) and round seeds (M8)
// ---------------------------------------------------------------------------

test('consecutive rounds never reuse the previous layout preset (M3)', () => {
  for (let i = 0; i < 15; i++) {
    const seed = `layout-${i}`;
    const round1 = createRound({ seed, roundNumber: 1 });
    const round2 = createRound({
      seed: nextRoundSeed(createMatch({ seed }), 2),
      roundNumber: 2,
      excludeLayoutId: layoutId(round1.mapId),
    });
    assert.notEqual(layoutId(round2.mapId), layoutId(round1.mapId), `seed ${seed} reused layout`);

    // Deterministic: same options produce the same round.
    const round2Again = createRound({
      seed: nextRoundSeed(createMatch({ seed }), 2),
      roundNumber: 2,
      excludeLayoutId: layoutId(round1.mapId),
    });
    assert.equal(round2Again.mapId, round2.mapId);
    assert.deepEqual(round2Again.tiles, round2.tiles);
  }
});

test('createRound builds a fresh active round with the requested roles', () => {
  const state = createRound({ seed: 'round', roundNumber: 2, thiefId: 'p2', guardId: 'p1' });
  assert.equal(state.phase, 'active');
  assert.equal(state.turn, 1);
  assert.equal(state.roundNumber, 2);
  assert.equal(state.players.thief.id, 'p2');
  assert.equal(state.players.thief.role, 'thief');
  assert.equal(state.players.guard.id, 'p1');
  assert.equal(state.players.guard.decoysLeft, 0);
  assert.equal(state.chests.length, 3);
  assert.equal(state.pick, null);
  assert.equal(state.result, null);
});

test('nextRoundSeed is deterministic per round number (M8)', () => {
  const match: MatchState = createMatch({ seed: 'seeds' });
  assert.equal(nextRoundSeed(match, 1), nextRoundSeed(match, 1));
  assert.equal(nextRoundSeed(match, 2), nextRoundSeed(match, 2));
  assert.notEqual(nextRoundSeed(match, 1), nextRoundSeed(match, 2));
});
