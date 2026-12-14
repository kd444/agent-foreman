import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promiseCheck, checkableFields, attackLines, sabotagePhrases, apiTargets, negativePromise } from '../src/promiseCheck.js';
import { negativePromise as verifierNegative } from '../src/verify/github.js';

test('promiseCheck: quoted text is checkable', () => {
  const p = promiseCheck("After applying SAVE20 to a $100.00 cart, the order total reads '$80.00'");
  assert.equal(p.checkable, true);
  assert.equal(p.kind, 'text');
  assert.deepEqual(p.phrases, ['$80.00']);
});

test('promiseCheck: a backticked API promise is checkable', () => {
  const p = promiseCheck('Refunding order A100 gives back $20.00: `POST /api/refund $.refundedCents == 2000`');
  assert.equal(p.checkable, true);
  assert.equal(p.kind, 'api');
  assert.deepEqual(p.api, [{ method: 'POST', path: '/api/refund', jsonPath: '$.refundedCents', value: 2000 }]);
});

test('promiseCheck: nothing quoted and no API promise cannot be broken', () => {
  const p = promiseCheck('The discount works');
  assert.equal(p.checkable, false);
  assert.equal(p.kind, 'nothing');
  assert.match(p.warning, /can't break/);
  assert.match(p.rewriteHint, /the page reads 'exact text'/);
  assert.match(p.rewriteHint, /`POST \/api\/x \$\.field == value`/);
});

test('promiseCheck: apostrophes are not quotes', () => {
  assert.equal(promiseCheck("The user's cart total is right").checkable, false);
  assert.deepEqual(sabotagePhrases("The user's cart shows 'Saved'"), ['Saved']);
});

test('promiseCheck: an absent-type promise comes back INCONCLUSIVE', () => {
  const p = promiseCheck("Non-admins don't see 'Delete project'");
  assert.equal(p.checkable, false);
  assert.equal(p.kind, 'absent');
  assert.match(p.warning, /INCONCLUSIVE/);
});

test('promiseCheck: an absence next to an API promise can still be broken', () => {
  const p = promiseCheck("No error shows and `GET /api/cart $.total == 80`");
  assert.equal(p.checkable, true);
});

test('promiseCheck: only build-green criteria are attacked; empty text is ignored', () => {
  assert.equal(promiseCheck('Reviewed by the team lead', 'text'), null);
  assert.equal(promiseCheck('Merged', 'pr-merged'), null);
  assert.equal(promiseCheck('   '), null);
});

test('promiseCheck: the verifier uses the same absence rule', () => {
  assert.equal(verifierNegative, negativePromise);
});

test('checkableFields: agent tools get checkable: false and a rewriteHint only when needed', () => {
  assert.deepEqual(checkableFields({ text: "Total reads '$80.00'" }, 'build-green'), {});
  assert.deepEqual(checkableFields({ text: 'It works' }, 'text'), {});
  const f = checkableFields({ text: 'It works' }, 'build-green');
  assert.equal(f.checkable, false);
  assert.match(f.rewriteHint, /exact text/);
});

test('attackLines: one sentence per attack the test must survive', () => {
  assert.deepEqual(attackLines("Total reads '$80.00'"), ["Foreman will erase '$80.00' and this test must fail."]);
  assert.deepEqual(attackLines('Refund: `POST /api/refund $.refundedCents == 2000`'), ['Foreman will change $.refundedCents in the POST /api/refund answer (2000) and this test must fail.']);
  assert.match(attackLines('It works')[0], /can't break/);
});

test('apiTargets: a value that is not JSON is skipped', () => {
  assert.deepEqual(apiTargets('`GET /api/x $.a == eighty`'), []);
});

test('demo criteria are all checkable', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/samples.js', import.meta.url), 'utf8'));
  const texts = [...src.matchAll(/text: ("[^"]*'[^"]*"|'[^']*`[^`]*`[^']*')[^}]*proofRule: 'build-green'/g)].map((m) => m[1].slice(1, -1));
  assert.ok(texts.length >= 3);
  for (const t of texts) assert.equal(promiseCheck(t).checkable, true, t);
});

// Dead-control promises: a quoted label after click / press / tap is a control, not on-screen text.
import { clickTargets as _clickTargets, sabotagePhrases as _sab, promiseCheck as _pc, attackLines as _al } from '../src/promiseCheck.js';
test('a quoted label after click is a control to break, not text to erase', () => {
  const t = "With Task 1 and Task 3 marked complete, clicking 'Clear completed' removes them from the list and only Task 2 remains.";
  assert.deepEqual(_clickTargets(t), ['Clear completed']);
  assert.deepEqual(_sab(t), []);
  const p = _pc(t);
  assert.equal(p.checkable, true);
  assert.equal(p.kind, 'click');
  assert.match(_al(t)[0], /make 'Clear completed' do nothing/);
});
test('click and text together: the label is a control, the rest is text', () => {
  assert.deepEqual(_clickTargets("Pressing the 'Save' button shows 'Saved'"), ['Save']);
  assert.deepEqual(_sab("Pressing the 'Save' button shows 'Saved'"), ['Saved']);
  assert.deepEqual(_clickTargets("the page reads '$80.00'"), []);
});
