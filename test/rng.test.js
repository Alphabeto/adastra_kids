import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng, int, pick, shuffle } from '../shared/rng.js';

test('seeded RNG and helpers are deterministic', () => {
  const first = createRng('seed-123');
  const second = createRng('seed-123');
  assert.deepEqual(Array.from({ length: 10 }, () => first()), Array.from({ length: 10 }, () => second()));
  assert.equal(int(createRng('choice'), 2, 2), 2);
  assert.equal(pick(createRng('pick'), ['only']), 'only');
  assert.deepEqual(shuffle(createRng('shuffle'), [1, 2, 3]), shuffle(createRng('shuffle'), [1, 2, 3]));
});

test('seeded RNG rejects invalid helper inputs', () => {
  assert.throws(() => int(createRng('invalid'), 4, 2), RangeError);
  assert.throws(() => pick(createRng('empty'), []), RangeError);
});
