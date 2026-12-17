import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mk, reset, APP } from './helpers/forge.mjs';

const { projectHandler } = await import(`${APP}resolvers/project.js`);
const { specModel } = await import(`${APP}spec/model.js`);
const { adviseCriterion } = await import(`${APP}advice.js`);
const { promiseCheck } = await import(`${APP}promiseCheck.js`);
const { headline } = await import(`${APP}frontend/verdict.js`);

test('a replaced promise is neither proven nor hollow on the project page and in the spec', async () => {
  reset();
  const gone = { issueKey: 'FMN-9', by: 'lead', at: '2026-12-11', criterionVersion: 1 };
  const all = mk('FMN-2', ["The order total reads '$80.00'"]); all.criteria[0].replacedBy = gone;
  const half = mk('FMN-1', ["The order total reads '$80.00'", "The page reads 'Saved'"]); half.criteria[0].replacedBy = gone;
  half.evidence.C1 = { criterionVersion: 1, at: '2026-12-10', verification: { status: 'rejected', checkerVersion: 4, reason: 'HOLLOW: x', details: { hollow: { mode: 'sabotage' } } } };
  for (const c of [all, half]) globalThis.__kv.set(`contract:${c.issueKey}`, structuredClone(c));
  globalThis.__jira = (p) => (p.includes('/search/jql') ? { status: 200, body: { issues: ['FMN-1', 'FMN-2'].map((key) => ({ key, fields: { summary: key, status: { name: 'Done', statusCategory: { key: 'done' } } } })) } } : { status: 404, body: {} });
  const ov = await projectHandler.getOverview({ context: { extension: { project: { key: 'FMN' } } } });
  const by = Object.fromEntries(ov.items.map((i) => [i.issueKey, i]));
  assert.equal(by['FMN-2'].state, 'replaced');
  assert.equal(by['FMN-2'].priority.label, 'Replaced');
  assert.equal(ov.tiles.proven, 0);
  assert.equal(by['FMN-1'].state, 'missing');
  assert.deepEqual(by['FMN-1'].open, ['C2 MISSING']);
  assert.match(specModel({ issueKey: 'FMN-2', lines: [], replaced: 1 }).headline, /newer work item replaced/);
});

test('advice and the panel quote the words Foreman erased, not an apostrophe or a button', () => {
  for (const [text, words] of [["After the user's order ships, the customer's page reads 'Delivered today'", 'Delivered today'], ["After the user clicks 'Apply', the order total reads '$80.00'", '$80.00']]) {
    const c = { id: 'C1', text, version: 1, proofRule: 'build-green', approvedTest: { blobSha: 'b', criterionVersion: 1 } };
    const ev = { criterionVersion: 1, verification: { status: 'rejected', checkerVersion: 4, reason: 'HOLLOW: x', details: { hollow: { mode: 'sabotage' }, counterTakes: [{ mode: 'sabotage', conclusion: 'failure' }] } } };
    assert.ok(adviseCriterion(c, ev).fixHint.includes(`with '${words}' erased`), text);
    assert.ok(headline({ ...c, state: 'hollow', evidence: ev, hollow: { mode: 'sabotage' } }).includes(`“${words}”`), text);
  }
});

test("'not' inside the quoted words is not a promise of absence", () => {
  assert.equal(promiseCheck("After a declined payment, the page reads 'Card not accepted'").checkable, true);
  assert.equal(promiseCheck("Non-admins don't see 'Delete project'").checkable, false);
});
