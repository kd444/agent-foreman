import test from 'node:test';
import assert from 'node:assert/strict';
import { priorityOf, byPriority, priorityLine } from '../src/priority.js';

test('priority: Done without proof, and hollow tests, are fixed first, each with its reason', () => {
  assert.equal(priorityOf({ state: 'missing', done: true }).label, 'Fix first');
  assert.match(priorityOf({ state: 'missing', done: true }).why, /Closed as Done/);
  assert.equal(priorityOf({ state: 'hollow' }).label, 'Fix first');
  assert.equal(priorityOf({ state: 'proven', done: true }).label, 'Proven');
});

test('priority: failing, challenged and stale come next; the rest wait', () => {
  for (const s of ['rejected', 'challenged', 'stale']) assert.equal(priorityOf({ state: s }).label, 'Next', s);
  for (const s of ['awaiting-merge', 'missing', 'unverified', 'inconclusive']) assert.equal(priorityOf({ state: s }).label, 'Waiting', s);
  assert.equal(priorityOf({ state: 'something-new' }).label, 'Waiting');
});

test('priority: sorting is stable within a rank, and the summary line counts each rank', () => {
  const items = [{ k: 'A', state: 'missing' }, { k: 'B', state: 'stale' }, { k: 'C', state: 'hollow' }, { k: 'D', state: 'rejected' }, { k: 'E', state: 'proven' }, { k: 'F', state: 'missing', done: true }];
  assert.deepEqual(byPriority(items).map((i) => i.k), ['C', 'F', 'B', 'D', 'A', 'E']);
  assert.equal(priorityLine(items), '2 to fix first · 2 next · 1 waiting');
  assert.equal(priorityLine([{ state: 'proven' }]), 'Nothing to fix: every work item is proven');
});
