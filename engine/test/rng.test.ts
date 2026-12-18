import assert from 'node:assert/strict';
import test from 'node:test';
import { createRng, hashSeed, roundSeed } from '../src/rng.js';

test('same seed produces the same sequence', () => {
  const a = createRng('match-1');
  const b = createRng('match-1');
  for (let i = 0; i < 100; i++) assert.equal(a.next(), b.next());
});

test('different seeds produce different sequences', () => {
  const a = createRng('match-1');
  const b = createRng('match-2');
  const seqA = Array.from({ length: 10 }, () => a.next());
  const seqB = Array.from({ length: 10 }, () => b.next());
  assert.notDeepEqual(seqA, seqB);
});

test('numeric and string seeds are equivalent', () => {
  assert.equal(createRng(42).next(), createRng('42').next());
});

test('next() stays in [0, 1)', () => {
  const rng = createRng('range');
  for (let i = 0; i < 10000; i++) {
    const v = rng.next();
    assert.ok(v >= 0 && v < 1, `out of range: ${v}`);
  }
});

test('int() stays in [0, max) and rejects bad bounds', () => {
  const rng = createRng('ints');
  for (let i = 0; i < 1000; i++) {
    const v = rng.int(6);
    assert.ok(Number.isInteger(v) && v >= 0 && v < 6);
  }
  assert.throws(() => rng.int(0), RangeError);
  assert.throws(() => rng.int(-3), RangeError);
  assert.throws(() => rng.int(2.5), RangeError);
});

test('intRange() covers the inclusive range', () => {
  const rng = createRng('range2');
  const seen = new Set<number>();
  for (let i = 0; i < 500; i++) {
    const v = rng.intRange(3, 5);
    assert.ok(v === 3 || v === 4 || v === 5);
    seen.add(v);
  }
  assert.deepEqual([...seen].sort(), [3, 4, 5]);
  assert.throws(() => rng.intRange(5, 3), RangeError);
});

test('chance() honours 0 and 1', () => {
  const never = createRng('never');
  const always = createRng('always');
  for (let i = 0; i < 100; i++) {
    assert.equal(never.chance(0), false);
    assert.equal(always.chance(1), true);
  }
});

test('pick() returns an element and rejects empty lists', () => {
  const rng = createRng('pick');
  const items = ['a', 'b', 'c'] as const;
  for (let i = 0; i < 50; i++) assert.ok(items.includes(rng.pick(items)));
  assert.throws(() => rng.pick([]), RangeError);
});

test('shuffle() is a deterministic permutation that leaves input unchanged', () => {
  const input = [1, 2, 3, 4, 5, 6, 7, 8];
  const a = createRng('shuffle').shuffle(input);
  const b = createRng('shuffle').shuffle(input);
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort((x, y) => x - y), input);
  assert.deepEqual(input, [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('fork() is independent of draws already made', () => {
  const early = createRng('fork-test').fork('map');
  const lateRng = createRng('fork-test');
  lateRng.next();
  lateRng.int(10);
  const late = lateRng.fork('map');
  for (let i = 0; i < 20; i++) assert.equal(early.next(), late.next());
});

test('fork() with different labels gives different streams', () => {
  const a = createRng('fork-test').fork('map');
  const b = createRng('fork-test').fork('bot');
  assert.notEqual(a.next(), b.next());
});

test('roundSeed() derives a per-round seed (M8)', () => {
  assert.equal(roundSeed('match', 1), 'match/round-1');
  assert.equal(roundSeed('match', 3), 'match/round-3');
  assert.notEqual(roundSeed('match', 1), roundSeed('match', 2));
});

test('hashSeed() is stable and seed-sensitive', () => {
  assert.equal(hashSeed('abc'), hashSeed('abc'));
  assert.notEqual(hashSeed('abc'), hashSeed('abd'));
});
