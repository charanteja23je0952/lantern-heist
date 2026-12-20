/**
 * Vs-bot smoke test: play full matches with a random "human" against the bots.
 *
 * Every round must end, no exceptions may escape, Guard views must never carry
 * Thief-only data, and every match must finish with a winner.
 *
 * Run: npm run smoke  (from repo root; builds engine+bots first)
 */

import assert from 'node:assert/strict';
import { createLocalSession } from '@lantern-heist/bots';
import {
  DEFAULT_CONFIG,
  createRng,
  leapPathForMove,
  manhattan,
  pathForMove,
  type Action,
  type Rng,
  type View,
} from '@lantern-heist/engine';

const MATCHES = 200;
const BOT_IDS = ['camper', 'rusher', 'responder', 'decoyBluffer'] as const;
const MAX_SUBMITS_PER_MATCH = 200; // 3 rounds x 40 turns max, plus slack

/** Fields that must never appear in a Guard view (V3, AL8). */
const FORBIDDEN_IN_GUARD_VIEW = [
  'pickProgress',
  'pickChest',
  'decoysLeft',
  'alarmLabels',
  'thiefAction',
  'guardAction',
  'alarmTriggers',
  '"real"',
];

function assertNoGuardLeak(view: View, matchIndex: number): void {
  if (view.role !== 'guard') return;
  const json = JSON.stringify(view);
  for (const field of FORBIDDEN_IN_GUARD_VIEW) {
    assert.ok(!json.includes(field), `match ${matchIndex}: guard view leaks '${field}'`);
  }
}

/** A random-but-legal-ish human: waits, lanterns, picks adjacent chests, decoys, short moves. */
function randomHumanAction(view: View, rng: Rng): Action {
  const options: Action[] = [{ type: 'wait' }];
  if (view.self.lanternsLeft > 0) options.push({ type: 'lantern' });

  if (view.role === 'thief') {
    for (const chest of view.chests) {
      if (manhattan(view.self.pos, chest.pos) === 1) options.push({ type: 'pick', chest: chest.id });
    }
    if (view.thief.decoysLeft > 0 && rng.chance(0.3)) {
      options.push({ type: 'decoy', chest: rng.pick(view.chests).id });
    }
  }

  const speed = view.role === 'thief' ? DEFAULT_CONFIG.thiefSpeed : DEFAULT_CONFIG.guardSpeed;
  for (const target of rng.shuffle(view.reachable).slice(0, 3)) {
    const path = pathForMove(view, target, speed);
    if (path !== null && path.length > 0) {
      options.push({ type: 'move', path });
      break;
    }
  }
  if (view.role === 'guard' && view.guard.leapReady) {
    for (const target of rng.shuffle(view.guard.leapReachable)) {
      const leap = leapPathForMove(view, target, DEFAULT_CONFIG.guardLeapDistance);
      if (leap !== null) {
        options.push({ type: 'move', path: leap });
        break;
      }
    }
  }
  return rng.pick(options);
}

let totalRounds = 0;
let thiefWins = 0;
let guardWins = 0;
const outcomes = new Map<string, number>();

for (let i = 0; i < MATCHES; i++) {
  const humanRole = i % 2 === 0 ? 'thief' : 'guard';
  const botId = BOT_IDS[i % BOT_IDS.length]!;
  const session = createLocalSession({ humanRole, botId, seed: `smoke-${i}` });
  const rng = createRng(`human-${i}`);

  let submits = 0;
  for (;;) {
    const view = session.getView();
    assertNoGuardLeak(view, i);

    if (view.result !== null) {
      // Round ended: replay must exist and the match must progress or finish.
      const replay = session.getReplay();
      assert.ok(replay, `match ${i}: getReplay() null after round end`);
      assert.ok(replay.turns.length > 0, `match ${i}: replay has no turns`);
      assert.equal(replay.result.outcome, view.result.outcome);
      totalRounds++;
      outcomes.set(view.result.outcome, (outcomes.get(view.result.outcome) ?? 0) + 1);
      if (view.result.winnerId === view.result.thiefId) thiefWins++;
      else guardWins++;

      const match = session.getMatchState();
      if (match.status === 'finished') {
        assert.ok(match.winnerId !== null, `match ${i}: finished without a winner`);
        assert.ok(match.rounds.length >= 1);
        break;
      }
      session.nextRound();
      continue;
    }

    assert.ok(submits < MAX_SUBMITS_PER_MATCH, `match ${i}: exceeded ${MAX_SUBMITS_PER_MATCH} submits`);
    session.submitAction(randomHumanAction(view, rng));
    submits++;
  }
}

console.log(`smoke: ${MATCHES} matches, ${totalRounds} rounds, all finished with a winner`);
console.log(`round outcomes: ${JSON.stringify(Object.fromEntries(outcomes))}`);
console.log(`thief wins: ${thiefWins}, guard wins: ${guardWins}`);
