// Strike the promise: the panel strikes exactly the words the agent's test never defended, and says
// only what the run showed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strikeOf, headline } from '../src/frontend/verdict.js';

const SAVE20 = "After applying the discount code SAVE20 to a $100.00 cart, the order total reads '$80.00'";

test('page attack: strikes the quoted phrase; the headline claims only "a page without"', () => {
  const row = { state: 'hollow', text: SAVE20, hollow: { mode: 'sabotage' }, evidence: { verification: { details: { hollow: { mode: 'sabotage' } } } } };
  const s = strikeOf(row);
  assert.equal(s.words, '$80.00');
  assert.equal(s.before + s.words + s.after, SAVE20);
  assert.equal(s.note, null);
  assert.match(headline(row), /passed on a page without “\$80\.00”/);
  assert.doesNotMatch(headline(row), /erased/, 'never claim the page showed $80.00 when it may not have');
});

test('API attack: strikes the promised value and names the change', () => {
  const text = 'Refunding order A100 gives the customer back $20.00: `POST /api/refund $.refundedCents == 2000`';
  const row = { state: 'hollow', text, hollow: { mode: 'api' }, evidence: { verification: { details: { hollow: { mode: 'api' }, apiMutation: { jsonPath: '$.refundedCents', from: '2000', to: '4001' } } } } };
  const s = strikeOf(row);
  assert.equal(s.words, '2000');
  assert.ok(s.after.startsWith('`'));
  assert.equal(s.to, '4001');
  assert.equal(headline(row), "This test can't fail: Foreman changed $.refundedCents in the API's answer from 2000 to 4001, and it still passed.");
});

test('nothing to strike: not hollow, skipped test, or no phrase', () => {
  assert.equal(strikeOf({ state: 'proven', text: SAVE20 }), null);
  assert.equal(strikeOf({ state: 'hollow', text: SAVE20, evidence: { verification: { details: { hollow: { skipped: true } } } } }), null);
  assert.equal(strikeOf({ state: 'hollow', text: 'The page loads quickly', hollow: { mode: 'sabotage' } }), null);
});
