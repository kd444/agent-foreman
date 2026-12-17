// The write path end to end (test/helpers/forge.mjs): what reaches storage and what the gate says when
// calls overlap, GitHub fails, or an agent tries to vouch for itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C, V, gh, mk, URL7, HEAD, reset, APP, REPO, h12, steps } from './helpers/forge.mjs';

const A = await import(`${APP}actions.js`);
const G = await import(`${APP}gate.js`);
const S = await import(`${APP}samples.js`);
const T = "The order total reads '$80.00'";
const T2 = "The page reads 'Saved'";
const gate = async (key) => (await G.validate({ issue: { key } }, {})).result;
const submit = (issueKey, criterionId = 'C1', extra = { evidenceUrl: URL7 }, who = {}) => A.submitEvidence({ ...who, issueKey, criterionId, ...extra }, {});
const start = (texts, opts) => { reset(); globalThis.__token = 'ghp_x'; const f = gh(texts, opts); globalThis.__fetch = f; return f; };
const fresh = { behind: 0, status: 'identical' };

test('sending the old run again does not undo STALE', async () => {
  const f = start([T]); mk('FMN-1', [T]);
  await submit('FMN-1');
  f.R[`/compare/${HEAD}...main`] = { ahead_by: 3, files: [{ filename: 'server.js' }], commits: [{ sha: 'e'.repeat(40), commit: { message: 'break checkout' } }] };
  await C.checkDependencies('FMN-1', {});
  assert.equal(await gate('FMN-1'), false);
  await submit('FMN-1');
  assert.equal(await gate('FMN-1'), false);
  f.R[`/compare/${HEAD}...main`] = 502;
  await submit('FMN-1');
  assert.equal(await gate('FMN-1'), false, 'the same commit stays stale when GitHub cannot say');
  f.R[`/compare/${HEAD}...main`] = { ahead_by: 0, files: [], commits: [] };
  await submit('FMN-1');
  assert.equal(await gate('FMN-1'), true, 'a run on the code that ships clears it');
});

test('re-running a proof from a merged branch uses the default branch; a hollow demo branch keeps its own', () => {
  const ev = (status) => ({ at: '2026-12-10', verification: { status, details: { repo: REPO, branch: 'FMN-1-fix', defaultBranch: 'main', onDefaultBranch: true } } });
  const a = { repo: REPO, ref: 'main', at: '2026-12-01' };
  assert.equal(C.rerunRef(a, ev('verified')), 'main');
  assert.equal(C.rerunRef(a, ev('rejected')), 'FMN-1-fix');
});

test("a reviewer's challenge raised during a check survives it", async () => {
  start([T], { ...fresh, delay: 40 }); mk('FMN-2', [T]);
  const p = submit('FMN-2');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal((await C.challengeCriterion('FMN-2', 'C1', { reason: 'total is wrong for EUR' }, { accountId: 'rev' })).ok, true);
  await p;
  const c = await C.loadContract('FMN-2');
  assert.equal(V.readiness(c).challenged.length, 1);
  assert.ok(c.history.some((h) => h.event === 'challenged'));
  assert.equal(await gate('FMN-2'), false);
});

test('an edit during a check: the old verdict is not saved on the new promise', async () => {
  start([T], { ...fresh, delay: 40 }); mk('FMN-2', [T]);
  const p = submit('FMN-2');
  await new Promise((r) => setTimeout(r, 60));
  await C.editCriterion('FMN-2', 'C1', "The order total reads '$70.00'", { accountId: 'lead' });
  assert.match((await p).error, /changed while Foreman was checking/);
  const c = await C.loadContract('FMN-2');
  assert.equal(c.criteria[0].text, "The order total reads '$70.00'");
  assert.equal(c.evidence.C1, undefined);
});

test('two proofs at once are both kept', async () => {
  const f = start([T, T2], fresh); mk('FMN-3', [T, T2]);
  // Different answer times, as on a real network.
  const slow = async (u, o) => { if (String(u).includes('C2.spec')) await new Promise((r) => setTimeout(r, 30)); return f(u, o); };
  globalThis.__fetch = slow;
  await Promise.all(['C1', 'C2'].map((id) => submit('FMN-3', id)));
  assert.deepEqual(Object.keys((await C.loadContract('FMN-3')).evidence).sort(), ['C1', 'C2']);
});

test('one GitHub error in a sweep: the run is checked again, not passed over', async () => {
  const f = start([T], fresh); mk('FMN-4', [T]);
  f.R['/actions/workflows/foreman-verify.yml/runs?status=completed&per_page=30'] = { workflow_runs: [{ id: 7, name: 'Foreman Verify', status: 'completed', head_branch: 'main', created_at: '2026-12-12T00:00:00Z', html_url: URL7, event: 'push', run_attempt: 1 }] };
  const good = f.R[`/compare/main...${HEAD}`];
  f.R[`/compare/main...${HEAD}`] = 502;
  assert.equal((await C.checkApprovedRun('FMN-4', 'C1')).found, false);
  f.R[`/compare/main...${HEAD}`] = good;
  assert.equal((await C.checkApprovedRun('FMN-4', 'C1')).status, 'verified');
});

test('a run seen unfinished is read again once it finishes', async () => {
  const f = start([T], fresh); mk('FMN-6', [T]);
  f.R['/actions/runs/7'].status = 'in_progress';
  assert.equal((await submit('FMN-6')).verification.status, 'unverified');
  f.R['/actions/runs/7'].status = 'completed';
  assert.equal((await submit('FMN-6')).verification.status, 'verified');
});

test('an agent cannot vouch for a written promise or clear a challenge on it; a person can', async () => {
  start([T]); mk('FMN-7', ['Support has reviewed the reset email wording'], 'text');
  const words = { evidenceText: 'Support has looked at the email and it is good.' };
  const r = await submit('FMN-7', 'C1', words);
  assert.equal(r.verification.status, 'unverified');
  assert.equal(await gate('FMN-7'), false);
  await C.challengeCriterion('FMN-7', 'C1', { reason: 'Nobody in Support saw this' }, { accountId: 'rev' });
  await submit('FMN-7', 'C1', words);
  assert.equal(V.readiness(await C.loadContract('FMN-7')).challenged.length, 1);
  await C.reverifyEvidence('FMN-7', 'C1', { accountId: 'dev', via: 'panel' });
  assert.equal(await gate('FMN-7'), false, "re-checking the agent's words does not turn them into a person's");
  await C.addEvidence('FMN-7', 'C1', { text: words.evidenceText }, { accountId: 'lead', via: 'panel' });
  assert.equal(await gate('FMN-7'), true);
});

// ---- A change merged before Foreman read its branch ----
const OLD = T; const NEW = "The order total reads '$85.00'"; const OB = 'a'.repeat(40); const PH = 'f'.repeat(40); const CM = '9'.repeat(40);
const LOG = `x FOREMAN-EARLIER: C5 tests/foreman/C5.spec.ts blob=${OB}\nx FOREMAN-EARLIER-BROKEN: C5 tests/foreman/C5.spec.ts: Error: expect(locator).toBeVisible() failed\n`;
const merged = (over = {}) => {
  const f = start([NEW], { ...fresh, over: {
    [`/commits?sha=${HEAD}&path=tests/foreman/C1.spec.ts&per_page=30`]: [{ sha: CM }],
    [`/commits/${CM}/pulls`]: [{ merged_at: '2026-12-12', head: { sha: PH } }],
    [`/actions/runs?head_sha=${PH}&per_page=30`]: { workflow_runs: [{ id: 6, name: 'Foreman Verify', path: '.github/workflows/foreman-verify.yml', status: 'completed' }] },
    '/actions/runs/6/jobs?per_page=100': { jobs: [{ id: 60, name: `earlier C5 criterion:${h12(OLD)}`, conclusion: 'failure', html_url: 'https://x/e', steps: steps({ 'Run approved test': 'failure' }) }] },
    '/actions/jobs/60/logs': LOG, ...over } });
  const c = mk('FMN-1', [OLD]);
  Object.assign(c.criteria[0].approvedTest, { path: 'tests/foreman/C5.spec.ts', blobSha: OB });
  globalThis.__kv.set('contract:FMN-1', structuredClone(c));
  mk('FMN-9', [NEW]);
  return f;
};

test('merged first: when GitHub cannot show the earlier run, the item is not proven, and recovers', async () => {
  for (const path of [`/commits?sha=${HEAD}&path=tests/foreman/C1.spec.ts&per_page=30`, `/commits/${CM}/pulls`, `/actions/runs?head_sha=${PH}&per_page=30`, '/actions/runs/6/jobs?per_page=100', '/actions/jobs/60/logs']) {
    const f = merged(); const good = f.R[path]; f.R[path] = 502;
    const r = await submit('FMN-9');
    assert.equal(r.verification.status, 'unverified', path);
    assert.equal(await gate('FMN-9'), false, path);
    f.R[path] = good;
    assert.match((await submit('FMN-9')).verification.reason, /^BREAKS FMN-1 C1/, path);
  }
});

test('merged first with nothing broken is still proven', async () => {
  merged({ [`/commits/${CM}/pulls`]: [], [`/actions/runs?head_sha=${CM}&per_page=30`]: { workflow_runs: [] } });
  assert.equal((await submit('FMN-9')).verification.status, 'verified');
});

test('rewording the older promise does not settle a broken promise; a person still can', async () => {
  merged();
  const rovo = { context: { agentId: 'agent-1', accountId: 'dev' } };
  await submit('FMN-9', 'C1', { evidenceUrl: URL7 }, rovo);
  assert.equal((await A.editCriterionAction({ ...rovo, issueKey: 'FMN-1', criterionId: 'C1', newText: `${OLD}.` }, {})).ok, true);
  await submit('FMN-9', 'C1', { evidenceUrl: URL7 }, rovo);
  assert.equal(await gate('FMN-9'), false);
  const r = await C.ruleOnBreak('FMN-9', { earlierKey: 'FMN-1', criterionId: 'C1', decision: 'changed' }, { accountId: 'lead', via: 'panel' });
  assert.equal(r.ok, true, r.error);
  assert.equal(await gate('FMN-9'), true);
});

// ---- The judge's path with GitHub unreachable, on the recorded answers ----
for (const mode of ['offline', 401, 403]) {
  test(`demo, GitHub ${mode}: hollow, then a person approves the stronger test and it is proven on the stored run`, async () => {
    reset(); globalThis.__token = null;
    globalThis.__fetch = async () => { if (mode === 'offline') throw new Error('offline'); return { status: mode, ok: false, json: async () => ({}), text: async () => '' }; };
    const adm = { accountId: 'judge', via: 'admin-page' }; const me = { accountId: 'judge', via: 'panel' }; const d = S.DEMO_CASES[0];
    await C.createContract('FMN-10', d.criteria, adm);
    await C.approveTest('FMN-10', 'C1', { repo: S.DEMO.repo, ...d.test }, adm, { seed: true });
    await C.addEvidence('FMN-10', 'C1', { url: d.evidence }, adm);
    assert.equal(V.searchState(await C.loadContract('FMN-10')).state, 'HOLLOW');
    assert.equal(await gate('FMN-10'), false);
    assert.equal((await C.approveTest('FMN-10', 'C1', { repo: S.DEMO.repo, path: 'tests/foreman/C5.spec.ts', ref: 'main' }, me)).ok, true);
    const r = await C.checkApprovedRun('FMN-10', 'C1');
    assert.equal(r.status, 'verified', r.error);
    const ev = (await C.loadContract('FMN-10')).evidence.C1;
    assert.ok(ev.verification.stored?.recordedAt, 'the verdict says it is from the stored copy');
    assert.equal(await gate('FMN-10'), true);
  });
}
