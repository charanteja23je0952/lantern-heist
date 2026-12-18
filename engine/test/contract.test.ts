import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChestPin, GuardView, ThiefView, View, VisibleAlarm, VisibleOpponent } from '../src/types.js';

/**
 * Compile-time leak guards (spec V3, AL8). `npm test` type-checks this file, so each
 * @ts-expect-error below fails the build if the contract ever starts to allow the leak.
 */
test('the Guard view type carries no Thief-only data', () => {
  const guard = { self: {} } as unknown as GuardView;
  // @ts-expect-error Guards never see the Thief's pick progress or alarm labels
  void guard.thief;
  // @ts-expect-error pick progress is not part of the shared self block
  void guard.self.pickProgress;
  assert.ok(true);
});

test('alarms and chest pins carry no hidden fields', () => {
  const alarm: VisibleAlarm = {
    chest: 'A',
    status: 'ringing',
    turnsLeft: 3,
    // @ts-expect-error alarms must not carry a real or fake flag (AL8)
    real: true,
  };
  const pin: ChestPin = {
    id: 'B',
    pos: { x: 3, y: 9 },
    // @ts-expect-error pins must not expose pick progress (V3)
    pickProgress: 2,
  };
  const opponent: VisibleOpponent = {
    pos: { x: 1, y: 1 },
    revealedBy: 'vision',
    // @ts-expect-error the opponent's resources are never sent (A7)
    lanternsLeft: 2,
  };
  assert.ok(alarm && pin && opponent);
});

test('views narrow on role', () => {
  const describe = (view: View): string => (view.role === 'thief' ? `pick ${view.thief.pickProgress}` : `ping ${view.guard.earlyPing}`);
  const thief = { role: 'thief', thief: { pickProgress: 2 } } as ThiefView;
  const guard = { role: 'guard', guard: { earlyPing: 4 } } as GuardView;
  assert.equal(describe(thief), 'pick 2');
  assert.equal(describe(guard), 'ping 4');
});
