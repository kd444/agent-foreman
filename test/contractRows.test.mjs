// Project tab ordering: the worst verdict on a work item decides where it sorts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { worstState, STATE_ORDER } from '../src/contractRows.js';

test('worstState picks the most urgent verdict; HOLLOW outranks everything', () => {
  assert.equal(worstState([{ state: 'proven' }, { state: 'stale' }]), 'stale');
  assert.equal(worstState([{ state: 'rejected' }, { state: 'hollow' }, { state: 'proven' }]), 'hollow');
  assert.equal(worstState([{ state: 'proven' }]), 'proven');
  assert.equal(worstState([]), 'missing');
  assert.equal(STATE_ORDER[0], 'hollow');
});
