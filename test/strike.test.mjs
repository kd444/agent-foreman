// Strike the promise: the panel strikes exactly the words the agent's test never defended, and says
// only what the run showed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strikeOf, headline, nextStep } from '../src/frontend/verdict.js';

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
  assert.equal(headline(row), "This test missed it: Foreman changed $.refundedCents in the API's answer from 2000 to 4001, and it still passed.");
});

test('nothing to strike: not hollow, skipped test, or no phrase', () => {
  assert.equal(strikeOf({ state: 'proven', text: SAVE20 }), null);
  assert.equal(strikeOf({ state: 'hollow', text: SAVE20, evidence: { verification: { details: { hollow: { skipped: true } } } } }), null);
  assert.equal(strikeOf({ state: 'hollow', text: 'The page loads quickly', hollow: { mode: 'sabotage' } }), null);
});

test('PROVEN by a dead-button attack says the button was made to do nothing, not erased', () => {
  const row = { state: 'proven', text: "Clicking 'Clear completed' removes them", evidence: { verification: { details: { counterTakes: [{ mode: 'sabotage', conclusion: 'skipped' }, { mode: 'click', conclusion: 'success' }] } } } };
  assert.match(headline(row), /“Clear completed” made to do nothing/);
  assert.doesNotMatch(headline(row), /erased/);
  const page = { state: 'proven', text: "the page reads '$80.00'", evidence: { verification: { details: { counterTakes: [{ mode: 'sabotage', conclusion: 'success' }] } } } };
  assert.match(headline(page), /“\$80\.00” erased from the page/);
});

test('PROVEN names only attacks that ran: a step the run never had (null) is not one', () => {
  const row = { state: 'proven', text: 'Refunding order A100 gives back $20.00: `POST /api/refund $.refundedCents == 2000`', evidence: { verification: { details: { counterTakes: [{ mode: 'sabotage', conclusion: 'skipped' }, { mode: 'api', conclusion: 'success' }, { mode: 'click', conclusion: null }] } } } };
  assert.match(headline(row), /the API's promised value changed/);
  assert.doesNotMatch(headline(row), /button/);
});

// Both halves promised, the erase caught and the API change missed: the page may be at fault, so the
// wording must not say the test missed it, nor claim to know the page is faked.
test("a page that doesn't follow its data isn't blamed on the test alone", async () => {
  const { adviseCriterion } = await import('../src/advice.js');
  const { lineFor } = await import('../src/replay/view.js');
  const text = "After applying SAVE20, the order total reads '$80.00': `POST /api/discount $.totalCents == 8000`";
  const details = (sabotage) => ({ approvedTestHash: 'b', hollow: { mode: 'api' }, counterTakes: [{ mode: 'sabotage', conclusion: sabotage }, { mode: 'api', conclusion: 'failure' }], apiMutation: { method: 'POST', path: '/api/discount', jsonPath: '$.totalCents', from: '8000', to: '16001' } });
  const evidence = (s) => ({ criterionVersion: 1, verification: { status: 'rejected', checker: 'build-green', checkerVersion: 4, details: details(s) } });
  const row = (s) => ({ id: 'C1', state: 'hollow', text, hollow: { mode: 'api' }, evidence: evidence(s) });
  const crit = { id: 'C1', text, version: 1, proofRule: 'build-green', approvedTest: { repo: 'o/r', path: 't.spec.ts', blobSha: 'b', criterionVersion: 1 } };
  const said = (s) => [headline(row(s)), adviseCriterion(crit, evidence(s)).fixHint, JSON.stringify(lineFor(row(s)))].join(' ');

  assert.match(headline(row('success')), /page didn't follow its data.*8000 to 16001.*Either the page doesn't use that answer, or the test/);
  assert.equal(adviseCriterion(crit, evidence('success')).reasonCode, 'HOLLOW_PAGE_IGNORED_API');
  assert.doesNotMatch(said('success'), /test missed it|fake/i);
  assert.match(nextStep(row('success')), /make the page show the API's value/);
  assert.match(nextStep(row('skipped')), /^add proof|^approve a test/);
  // Without the caught erase, the test is still the one to fix.
  assert.match(headline(row('skipped')), /^This test missed it/);
  assert.equal(adviseCriterion(crit, evidence('skipped')).reasonCode, 'HOLLOW_API_VALUE_CHANGED');
});
