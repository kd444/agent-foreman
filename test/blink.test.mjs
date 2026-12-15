import test from 'node:test';
import assert from 'node:assert/strict';
import { blinkOf } from '../src/replay/view.js';

const run = 'https://github.com/kd444/foreman-demo-app/actions/runs/46676250196';
const page = { verdict: 'HOLLOW', runUrl: run, phrase: '$80.00', attacks: [{ kind: 'sabotage', result: 'missed' }, { kind: 'base', supporting: true, result: 'skipped' }] };

test('page blink: the real app vs the promise erased, the real run pinned', () => {
  const b = blinkOf(page, true);
  assert.equal(b.kind, 'page');
  assert.equal(b.pinned, "Agent's test: still PASSED on this broken page");
  assert.equal(b.a.label, 'Real app');
  assert.equal(b.b.label, '“$80.00” erased by Foreman');
  assert.match(b.changed, /passed on both/);
});

test('no page pair, no blink: nothing is flipped that was not recorded', () => {
  assert.equal(blinkOf(page, false), null);
});

test('API blink flips the field Foreman changed', () => {
  const b = blinkOf({ verdict: 'HOLLOW', runUrl: run, attacks: [{ kind: 'api', result: 'missed' }], api: { request: 'POST /api/refund', field: '$.refundedCents', from: '2000', to: '4001' } });
  assert.equal(b.kind, 'api');
  assert.deepEqual([b.a.value, b.b.value], ['2000', '4001']);
  assert.match(b.changed, /2000 → 4001/);
});

test('only HOLLOW blinks', () => {
  for (const verdict of ['PROVEN', 'STALE', 'AWAITING-MERGE', 'INCONCLUSIVE']) assert.equal(blinkOf({ ...page, verdict }, true), null);
  assert.equal(blinkOf({ ...page, attacks: [{ kind: 'sabotage', result: 'caught' }] }, true), null);
});
