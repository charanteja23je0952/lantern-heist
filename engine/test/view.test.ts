import assert from 'node:assert/strict';
import test from 'node:test';
import { makeConfig } from '../src/config.js';
import { resolveTurn } from '../src/resolve.js';
import { viewFor } from '../src/view.js';
import type { GuardView, ThiefView } from '../src/types.js';
import { makeRecord, makeState } from './helpers.js';

const CFG = makeConfig();

// ---------------------------------------------------------------------------
// V1-V3, V5, AL8: hidden information must never reach the Guard
// ---------------------------------------------------------------------------

test('guard view contains no hidden state (V2, V3)', () => {
  const state = makeState({
    seed: 'topsecret-seed',
    mapId: 'triangle/rotate90',
    turn: 2,
    thiefPos: { x: 2, y: 4 },
    guardPos: { x: 0, y: 0 }, // out of vision: opponent must be hidden
    pick: { chest: 'A', progress: 2 },
    alarms: [
      { chest: 'A', status: 'ringing', turnsLeft: 3, real: true },
      { chest: 'B', status: 'empty', turnsLeft: 2, real: false },
    ],
    history: [
      makeRecord({
        turn: 1,
        thiefAction: { type: 'move', path: [{ x: 3, y: 4 }] },
        thiefFrom: { x: 2, y: 4 },
        thiefTo: { x: 3, y: 4 },
        guardAction: { type: 'wait' },
        guardFrom: { x: 0, y: 0 },
        guardTo: { x: 0, y: 0 },
        alarmTriggers: [{ chest: 'A', real: true }],
        pickProgressAfter: 2,
      }),
    ],
  });

  const view = viewFor(state, 'guard', CFG) as GuardView;
  const json = JSON.stringify(view);

  // Server-only fields must not appear anywhere in the serialised view.
  for (const forbidden of [
    'topsecret-seed',
    'triangle',
    'rotate90',
    'decoysLeft',
    'pickProgress',
    'pickChest',
    'alarmLabels',
    'thiefAction',
    'guardAction',
    'thiefFrom',
    'thiefTo',
    'guardFrom',
    'guardTo',
    'alarmTriggers',
    'pendingDecoys',
    '"real"',
    '"decoy"',
  ]) {
    assert.ok(!json.includes(forbidden), `guard view leaks '${forbidden}'`);
  }

  assert.equal(view.role, 'guard');
  assert.ok(!('thief' in view), 'guard view must not have a thief section');
  assert.equal(view.opponent, null, 'opponent is out of vision and did not glow');

  // Alarms carry exactly { chest, status, turnsLeft } (AL8).
  for (const alarm of view.alarms) {
    assert.deepEqual(Object.keys(alarm).sort(), ['chest', 'status', 'turnsLeft']);
  }

  // Events expose only the allowed kinds and never the opponent's action/path.
  for (const event of view.events) {
    assert.ok(
      ['self_action', 'opponent_glow', 'alarm_trigger', 'alarm_empty'].includes(event.kind),
      `unexpected event kind ${event.kind}`,
    );
    if (event.kind === 'alarm_trigger') {
      assert.deepEqual(Object.keys(event).sort(), ['chest', 'kind']);
    }
  }

  // Sanity: the same state DOES hide nothing from the Thief, so the test is not vacuous.
  const thiefJson = JSON.stringify(viewFor(state, 'thief', CFG));
  assert.ok(thiefJson.includes('pickProgress'));
  assert.ok(thiefJson.includes('decoysLeft'));
});

test('real and fake alarms produce byte-identical guard views (AL8, V5)', () => {
  const mk = (real: boolean) =>
    makeState({
      turn: 2,
      alarms: [{ chest: 'A', status: 'ringing', turnsLeft: 3, real }],
      history: [makeRecord({ turn: 1, alarmTriggers: [{ chest: 'A', real }] })],
    });

  const realView = JSON.stringify(viewFor(mk(true), 'guard', CFG));
  const fakeView = JSON.stringify(viewFor(mk(false), 'guard', CFG));
  assert.equal(realView, fakeView);

  // The Thief's private labels do differ (AL9).
  const realThief = viewFor(mk(true), 'thief', CFG) as ThiefView;
  const fakeThief = viewFor(mk(false), 'thief', CFG) as ThiefView;
  assert.deepEqual(realThief.thief.alarmLabels, [{ chest: 'A', label: 'real' }]);
  assert.deepEqual(fakeThief.thief.alarmLabels, [{ chest: 'A', label: 'decoy' }]);
});

// ---------------------------------------------------------------------------
// S1-S3: vision, lantern glow
// ---------------------------------------------------------------------------

test('a lantern reveals the exact opponent tile for one turn only (S3)', () => {
  const state = makeState({ thiefPos: { x: 2, y: 4 }, guardPos: { x: 0, y: 0 } });
  const afterGlow = resolveTurn(state, { type: 'lantern' }, { type: 'wait' }, CFG);

  const guardView = viewFor(afterGlow, 'guard', CFG);
  assert.deepEqual(guardView.opponent, { pos: { x: 2, y: 4 }, revealedBy: 'lantern' });
  assert.ok(
    guardView.events.some((e) => e.kind === 'opponent_glow' && e.pos.x === 2 && e.pos.y === 4),
  );
  assert.equal(afterGlow.players.thief.lanternsLeft, 2);

  // Next turn, no glow and out of vision: the opponent is hidden again.
  const afterWait = resolveTurn(afterGlow, { type: 'wait' }, { type: 'wait' }, CFG);
  assert.equal(viewFor(afterWait, 'guard', CFG).opponent, null);
});

test('a lantern expands the raiser’s own vision for that turn (S1)', () => {
  const state = makeState({ thiefPos: { x: 0, y: 0 }, guardPos: { x: 4, y: 4 } });

  const before = viewFor(state, 'guard', CFG);
  assert.ok(!before.visibleTiles.some((t) => t.pos.x === 0 && t.pos.y === 4)); // dist 4 > visionBase 2

  const afterGlow = resolveTurn(state, { type: 'wait' }, { type: 'lantern' }, CFG);
  const guardView = viewFor(afterGlow, 'guard', CFG);
  assert.ok(
    guardView.visibleTiles.some((t) => t.pos.x === 0 && t.pos.y === 4),
    'tile at distance 4 should be visible under lanternGuard = 6',
  );
});

// ---------------------------------------------------------------------------
// S6, S8: footprints and early ping
// ---------------------------------------------------------------------------

test('footprints are shown to the Guard only inside current vision, with age (S6)', () => {
  const cfg = makeConfig({ footprintsOn: true });
  // Guard at (2,3): within vision 2 of the print at (2,4) but not within
  // catchRadius 1 of the Thief's destination (3,4).
  const state = makeState({ thiefPos: { x: 2, y: 4 }, guardPos: { x: 2, y: 3 } });
  const next = resolveTurn(state, { type: 'move', path: [{ x: 3, y: 4 }] }, { type: 'wait' }, cfg);
  assert.equal(next.phase, 'active');

  // Guard at (4,4) is within vision 2 of the print at (2,4).
  const near = viewFor(next, 'guard', cfg) as GuardView;
  assert.deepEqual(near.guard.footprints, [{ pos: { x: 2, y: 4 }, age: 0 }]);

  // Same state but Guard out of vision of the print.
  const farState = {
    ...next,
    players: {
      thief: next.players.thief,
      guard: { ...next.players.guard, pos: { x: 0, y: 0 } },
    },
  };
  const far = viewFor(farState, 'guard', cfg) as GuardView;
  assert.deepEqual(far.guard.footprints, []);

  // The Thief view has no footprints field at all.
  assert.ok(!('footprints' in (viewFor(next, 'thief', cfg) as ThiefView)));
});

test('early ping reveals the sector only on the ping turn (S8)', () => {
  const state = makeState({
    turn: 6,
    earlyPingSent: true,
    thiefPos: { x: 2, y: 4 },
    guardPos: { x: 0, y: 0 },
    history: [makeRecord({ turn: 5 })],
  });

  const guardView = viewFor(state, 'guard', CFG) as GuardView;
  // (2,4) on a 15x15 grid is sector 0 (top-left 5x5).
  assert.equal(guardView.guard.earlyPing, 0);

  const thiefView = viewFor(state, 'thief', CFG) as ThiefView;
  assert.equal(thiefView.thief.heard, true);

  // One turn later the ping is gone.
  const later = makeState({
    turn: 7,
    earlyPingSent: true,
    thiefPos: { x: 2, y: 4 },
    guardPos: { x: 0, y: 0 },
    history: [makeRecord({ turn: 6 })],
  });
  assert.equal((viewFor(later, 'guard', CFG) as GuardView).guard.earlyPing, null);
  assert.equal((viewFor(later, 'thief', CFG) as ThiefView).thief.heard, false);
});

test('Guard view exposes Leap readiness and landings; Thief sees them only while the Guard is visible', () => {
  const state = makeState({ guardPos: { x: 4, y: 4 }, thiefPos: { x: 0, y: 8 } });
  const guardView = viewFor(state, 'guard', CFG) as GuardView;
  assert.equal(guardView.guard.leapReady, true);
  // Straight leap landings are exposed; a chest tile is not walkable.
  assert.ok(guardView.guard.leapReachable.some((c) => c.x === 2 && c.y === 4));
  assert.ok(guardView.guard.leapReachable.some((c) => c.x === 4 && c.y === 2));
  assert.ok(!guardView.guard.leapReachable.some((c) => c.x === 6 && c.y === 4)); // chest A
  // `reachable` stays walk-only: Leap landings are not in it.
  assert.ok(!guardView.reachable.some((c) => c.x === 2 && c.y === 4));
  assert.ok(guardView.reachable.every((c) => Math.abs(c.x - 4) + Math.abs(c.y - 4) === 1));

  // Hidden Guard: the Thief view carries no Leap information at all.
  const hiddenThief = viewFor(state, 'thief', CFG) as ThiefView;
  assert.equal(hiddenThief.opponent, null);
  assert.ok(!JSON.stringify(hiddenThief).includes('leapReady'));

  // Visible Guard (within visionBase): opponent.leapReady is exposed.
  const visible = makeState({ guardPos: { x: 4, y: 4 }, thiefPos: { x: 4, y: 6 } });
  const thiefView = viewFor(visible, 'thief', CFG) as ThiefView;
  assert.equal(thiefView.opponent?.leapReady, true);

  // After a Leap the Guard view reports recovering and no landings.
  const leapt = resolveTurn(
    state,
    { type: 'wait' },
    { type: 'move', path: [{ x: 3, y: 4 }, { x: 2, y: 4 }] },
    CFG,
  );
  const gv2 = viewFor(leapt, 'guard', CFG) as GuardView;
  assert.equal(gv2.guard.leapReady, false);
  assert.deepEqual(gv2.guard.leapReachable, []);
});
