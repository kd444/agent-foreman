import test from 'node:test';
import assert from 'node:assert/strict';
import { withRetry } from '../src/frontend/retry.js';

const failing = (times, message) => {
  const calls = [];
  const fn = async (...a) => { calls.push(a); if (calls.length <= times) throw new Error(message); return 'ok'; };
  return { fn, calls };
};

test('an expired token is retried once, with the same arguments', async () => {
  const { fn, calls } = failing(1, 'Token has expired: 1797404233 > 1797404140');
  assert.equal(await withRetry(fn)('approveTest', { a: 1 }), 'ok');
  assert.deepEqual(calls, [['approveTest', { a: 1 }], ['approveTest', { a: 1 }]]);
});

test('it gives up after the second expired token', async () => {
  const { fn, calls } = failing(9, 'Token has expired: 2 > 1');
  await assert.rejects(withRetry(fn)('x'), /Token has expired/);
  assert.equal(calls.length, 2);
});

test('any other error is never retried: the call may have run', async () => {
  const { fn, calls } = failing(1, 'Network error');
  await assert.rejects(withRetry(fn)('approveTest'), /Network error/);
  assert.equal(calls.length, 1);
});
