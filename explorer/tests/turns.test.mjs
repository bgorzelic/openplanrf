import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inTurns } from '../src/turns.js';

const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
const queue = () => { const q = []; return { q, later: (f) => q.push(f), step: () => q.shift()?.() }; };

test('one item per turn, in order, then done once', () => {
  const { q, later, step } = queue(), seen = []; let done = 0;
  inTurns(['a', 'b'], (x, i) => seen.push(x + i), () => done++, later);
  assert.deepEqual(seen, [], 'nothing runs before the first turn');
  step(); assert.deepEqual(seen, ['a0']); step(); assert.deepEqual(seen, ['a0', 'b1']); assert.equal(done, 0);
  step(); assert.equal(done, 1); assert.equal(q.length, 0);
});

test('stopping drops the turns that are left, and done is not called', () => {
  const { q, later, step } = queue(), seen = []; let done = 0;
  const stop = inTurns([1, 2, 3], (x) => seen.push(x), () => done++, later);
  step(); stop(); while (q.length) step();
  assert.deepEqual(seen, [1]); assert.equal(done, 0);
});

test('the list of every floor predicts one floor per turn and says how far it is', () => {
  const body = app.slice(app.indexOf('function floorResults()'), app.indexOf('function floorList()'));
  assert.match(body, /flStop\(\);/); assert.match(body, /inTurns\(todo/); assert.match(body, /Predicting the other floors/);
});
