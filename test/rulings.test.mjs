// A person's ruling on a broken promise, run through the real contract code with Forge's storage and
// Jira replaced by in-memory stand-ins.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const stubs = {
  '@forge/kvs': `const m = globalThis.__kv;
    const q = (pre) => ({ where: (_k, w) => q(w), limit: () => q(pre), cursor: () => q(pre), getMany: async () => ({ results: [...m].filter(([k]) => k.startsWith(pre)).map(([key, value]) => ({ key, value: structuredClone(value) })) }) });
    export const kvs = { get: async (k) => structuredClone(m.get(k)), set: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => { m.delete(k); }, query: () => q('') };
    export const WhereConditions = { beginsWith: (p) => p };`,
  '@forge/api': `const call = (as) => ({ requestJira: async (path, o = {}) => { globalThis.__jira.push({ as, path, method: o.method || 'GET', body: o.body || '' }); return { status: String(path).includes('/search/') ? 200 : 201, json: async () => ({}), text: async () => '' }; } });
    export const route = (s, ...v) => s.reduce((a, x, i) => a + x + (v[i] ?? ''), '');
    export const assumeTrustedRoute = (x) => x; export const getAppContext = () => ({});
    export const fetch = async () => { throw new Error('offline'); };
    export default { asApp: () => call('app'), asUser: () => call('user') };`,
};
globalThis.__kv = new Map();
globalThis.__jira = [];
registerHooks({
  resolve: (s, c, next) => (stubs[s] ? { url: `data:text/javascript,${encodeURIComponent(stubs[s])}`, shortCircuit: true } : next(s, c)),
});
const { ruleOnBreak, loadContract, addEvidence, readiness } = await import('../src/contract.js');
const { buildContract } = await import('../src/verdicts.js');
const { criterionHash } = await import('../src/verify/hash.js');

const OLD = "The order total reads '$80.00'";
const blob = 'a'.repeat(40);
const brk = { issueKey: 'FMN-1', criterionId: 'C1', hash12: criterionHash(OLD).slice(0, 12), blobSha: blob, path: 'tests/foreman/C5.spec.ts', text: OLD };
const broken = { status: 'rejected', reason: 'BREAKS FMN-1 C1', details: { broken: [brk] } };
const lead = { accountId: 'lead', via: 'panel' };
const put = (c) => globalThis.__kv.set(`contract:${c.issueKey}`, c);

beforeEach(async () => {
  globalThis.__kv.clear();
  globalThis.__jira.length = 0;
  const old = buildContract('FMN-1', [{ text: OLD, proofRule: 'build-green' }], lead);
  old.criteria[0].approvedTest = { repo: 'acme/shop', path: brk.path, blobSha: blob, criterionVersion: 1 };
  put(old);
  put(buildContract('FMN-9', [{ text: "The order total reads '$85.00'", proofRule: 'build-green' }], lead));
  await addEvidence('FMN-9', 'C1', { url: 'https://github.com/acme/shop/actions/runs/7' }, { accountId: 'dev', via: 'mcp' }, { verification: structuredClone(broken) });
});
const rule = (decision, actor = lead) => ruleOnBreak('FMN-9', { earlierKey: 'FMN-1', criterionId: 'C1', decision }, actor);

test("it's a bug: stays blocked, the older promise stands, the item says so", async () => {
  assert.equal((await rule('bug')).ok, true);
  const c = await loadContract('FMN-9');
  assert.equal(readiness(c).ready, false);
  assert.equal(c.breaks[0].bug.by, 'lead');
  assert.equal(c.evidence.C1.verification.details.broken[0].bug.by, 'lead');
  assert.equal((await loadContract('FMN-1')).criteria[0].replacedBy, undefined);
  assert.ok(globalThis.__jira.some((r) => r.path === '/rest/api/3/issue/FMN-9/comment' && /ruled a bug/.test(r.body)));
});

test('the promise changed: the older one is replaced, both items are linked, the break is settled', async () => {
  assert.equal((await rule('changed')).ok, true);
  const old = await loadContract('FMN-1');
  assert.equal(old.criteria[0].replacedBy.issueKey, 'FMN-9');
  assert.equal(readiness(old).total, 0);
  const c = await loadContract('FMN-9');
  assert.equal(readiness(c).breaks, undefined);
  assert.equal(c.rulings[0].by, 'lead');
  assert.ok(globalThis.__jira.some((r) => r.path === '/rest/api/3/issueLink' && /FMN-1/.test(r.body) && /FMN-9/.test(r.body)));
  assert.match((await rule('changed')).error, /already decided/);
});

test("the person whose agent sent the proof can't rule that the promise changed", async () => {
  const r = await rule('changed', { accountId: 'dev', via: 'panel' });
  assert.equal(r.reasonCode, 'SAME_PERSON');
  assert.equal((await loadContract('FMN-1')).criteria[0].replacedBy, undefined);
});

test('if the older promise got a new approved test meanwhile, the ruling is refused', async () => {
  const old = await loadContract('FMN-1');
  old.criteria[0].approvedTest.blobSha = 'b'.repeat(40);
  put(old);
  assert.match((await rule('changed')).error, /changed since this run/);
});

test('agents have no way to rule', async () => {
  const { readFileSync } = await import('node:fs');
  assert.ok(!/ruleOnBreak/.test(readFileSync(new URL('../src/actions.js', import.meta.url), 'utf8')));
  assert.ok(!/ruleOnBreak/.test(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8')));
});

test('a fully replaced item never reads as proven, anywhere', async () => {
  await rule('changed');
  const { statusFor } = await import('../src/contextStatus.js');
  const { proofLabel } = await import('../src/proofField.js');
  const { summarize, searchState } = await import('../src/verdicts.js');
  const old = await loadContract('FMN-1');
  assert.equal(statusFor(old).status.value.label, 'REPLACED');
  assert.equal(proofLabel(searchState(old)), 'REPLACED · C1');
  assert.match(summarize('FMN-1', readiness(old)), /Nothing about it is verified/);
});

test('an agent asking about a project it cannot see is never told everything is proven', async () => {
  const { findUnproven } = await import('../src/actions.js');
  const r = await findUnproven({ projectKey: 'NOPE' }, {});
  assert.match(r.summary, /nothing there is proven/);
});
