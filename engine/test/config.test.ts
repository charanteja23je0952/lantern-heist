import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONFIG_VERSION,
  DEFAULT_CONFIG,
  guardDistanceInTurns,
  makeConfig,
  validateConfig,
} from '../src/config.js';

test('defaults match Rules Spec v3.2 section 3', () => {
  const c = DEFAULT_CONFIG;
  assert.equal(c.version, CONFIG_VERSION);
  assert.equal(c.gridSize, 15);
  assert.equal(c.centre, 7);
  assert.equal(c.maxTurns, 40);
  assert.equal(c.turnSeconds, 8);
  assert.equal(c.revealMs, 1500);
  assert.equal(c.roundsPerMatch, 2);
  assert.equal(c.pickTurns, 4);
  assert.equal(c.alarmTurns, c.pickTurns);
  assert.equal(c.decoyDelay, 0);
  assert.equal(c.thiefSpeed, 1);
  assert.equal(c.guardSpeed, 1);
  assert.equal(c.guardLeapDistance, 2);
  assert.equal(c.guardLeapCooldownTurns, 1);
  assert.equal(c.visionBase, 2);
  assert.equal(c.lanternThief, 7);
  assert.equal(c.lanternGuard, 6);
  assert.equal(c.thiefLanterns, 3);
  assert.equal(c.guardLanterns, 5);
  assert.equal(c.decoys, 2);
  assert.equal(c.emptyRadius, 2);
  assert.equal(c.footstepRadius, 4);
  assert.equal(c.earlyPingTurn, 5);
  assert.equal(c.footprintsOn, false);
  assert.equal(c.chestCount, 3);
  assert.equal(c.chestSpacing, 8);
  assert.equal(c.thiefStartMin, 6);
  assert.equal(c.minThiefStarts, 10);
  assert.equal(c.graceSeconds, 30);
  assert.equal(c.graceTotalSeconds, 90);
  assert.equal(c.afkLimit, 3);
});

test('guard reach with alternating Leap is 5 tiles in 3 turns by default', () => {
  // leap, walk, leap = 2 + 1 + 2 = 5 (vs the old 3 * guardSpeed = 6)
  assert.equal(guardDistanceInTurns(DEFAULT_CONFIG, 3), 5);
  assert.equal(guardDistanceInTurns(DEFAULT_CONFIG, 1), 2);
  assert.equal(guardDistanceInTurns(DEFAULT_CONFIG, 2), 3);
  assert.equal(guardDistanceInTurns(DEFAULT_CONFIG, 4), 6);
});

test('makeConfig derives alarmTurns from pickTurns and marks custom versions', () => {
  const same = makeConfig();
  assert.equal(same.version, CONFIG_VERSION);

  const custom = makeConfig({ pickTurns: 3, decoys: 1 });
  assert.equal(custom.pickTurns, 3);
  assert.equal(custom.alarmTurns, 3);
  assert.equal(custom.decoys, 1);
  assert.equal(custom.version, `${CONFIG_VERSION}+custom`);
});

test('validateConfig rejects broken invariants', () => {
  const base = makeConfig();
  assert.throws(() => validateConfig({ ...base, alarmTurns: 2 }), /alarmTurns/);
  assert.throws(() => validateConfig({ ...base, lanternGuard: 2 }), /lantern/);
  assert.throws(() => validateConfig({ ...base, chestDistMin: 7 }), /chestDist/);
  assert.throws(() => validateConfig({ ...base, centre: 6 }), /centre/);
});
