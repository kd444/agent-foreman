// Ways a proof could be accepted that shouldn't be (audit follow-up, 2026-12-17). Each of these let an
// item through, or lost a person's decision, before the fix it guards. test/helpers/forge.mjs: in-memory
// storage and a fake GitHub, not live Jira.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C, V, gh, mk, URL7, HEAD, BLOB, reset, APP, REPO, h12, steps, spec } from './helpers/forge.mjs';

const A = await import(`${APP}actions.js`);
const G = await import(`${APP}gate.js`);
const { shouldAdopt } = await import(`${APP}ciSweep.js`);
const { adviseContract } = await import(`${APP}advice.js`);
const T = "The order total reads '$80.00'";
const OLD = T; const NEW = "The order total reads '$85.00'";
const OB = 'a'.repeat(40); const EDITED = 'c'.repeat(40); const PH = 'f'.repeat(40); const CM = '9'.repeat(40); const CM2 = '8'.repeat(40); const PAR = '7'.repeat(40);
const fresh = { behind: 0, status: 'identical' };
const gate = async (key) => (await G.validate({ issue: { key } }, {})).result;
const submit = (issueKey, url = URL7, who = {}) => A.submitEvidence({ ...who, issueKey, criterionId: 'C1', evidenceUrl: url }, {});
const start = (texts, opts) => { reset(); globalThis.__token = 'ghp_x'; const f = gh(texts, opts); globalThis.__fetch = f; return f; };
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- What a merged change broke -------------------------------------------------------------------
const RUN = (id, over = {}) => ({ id, name: 'Foreman Verify', path: '.github/workflows/foreman-verify.yml', status: 'completed', conclusion: 'failure', event: 'push', ...over });
const commits = (path) => `/commits?sha=${HEAD}&path=${path}&per_page=`;
const LOG = `x FOREMAN-EARLIER: C5 tests/foreman/C5.spec.ts blob=${OB}\n`;
const EARLIER = (conclusion = 'failure') => ({ id: 60, name: `earlier C5 criterion:${h12(OLD)}`, conclusion, html_url: 'https://x/e', steps: steps({ 'Run approved test': conclusion }) });
const DISCOVER = { id: 61, name: 'discover criteria', conclusion: 'success', steps: [] };
const PATH = 'tests/foreman/C1.spec.ts';
// FMN-1 C1 is an approved promise on tests/foreman/C5.spec.ts; FMN-9 is new work already on main.
const merged = ({ touching = [CM], pulls = { [CM]: [{ merged_at: '2026-12-12', head: { sha: PH } }] }, runs = { [PH]: [RUN(6)] }, jobs = [DISCOVER, EARLIER()], log = LOG, over = {} } = {}) => {
  const list = touching.map((sha) => ({ sha, parents: [{ sha: PAR }] }));
  const R = { ...fresh, over: {
    '/actions/runs/6/jobs?per_page=100': { jobs }, '/actions/jobs/60/logs': log,
    [`/contents/tests/foreman/C5.spec.ts?ref=${HEAD}`]: { sha: EDITED, content: spec(OLD) },
    [`/contents/tests/foreman/C5.spec.ts?ref=${PAR}`]: { sha: OB, content: spec(OLD) },
    ...over } };
  for (const n of [1, 30]) R.over[`${commits(PATH)}${n}`] = list.slice(0, n);
  // Folder listings, as GitHub gives them, from the file answers above.
  const dir = (ref) => Object.entries(R.over).filter(([k]) => k.endsWith(`.spec.ts?ref=${ref}`)).map(([k, v]) => ({ path: k.slice('/contents/'.length).split('?')[0], sha: v.sha }));
  for (const ref of [HEAD, PAR]) R.over[`/contents/tests/foreman?ref=${ref}`] = dir(ref);
  for (const [sha, p] of Object.entries(pulls)) R.over[`/commits/${sha}/pulls`] = p;
  for (const [sha, r] of Object.entries(runs)) R.over[`/actions/runs?head_sha=${sha}&per_page=30`] = { workflow_runs: r };
  const f = start([NEW], R);
  const c = mk('FMN-1', [OLD]);
  Object.assign(c.criteria[0].approvedTest, { path: 'tests/foreman/C5.spec.ts', blobSha: OB });
  globalThis.__kv.set('contract:FMN-1', structuredClone(c));
  mk('FMN-9', [NEW]);
  return f;
};
const refused = async (why) => {
  const r = await submit('FMN-9');
  assert.notEqual(r.verification.status, 'verified', r.verification.reason);
  assert.equal(await gate('FMN-9'), false);
  if (why) assert.match(r.verification.reason, why);
  return r;
};

test('merged: an earlier test that failed on a check with its own message is not counted as fine', async () => {
  merged({ log: `${LOG}x     Error: total after the discount\nx \nx     expect(locator).toBeVisible() failed\n` });
  await refused(/FMN-1 C1/);
});

test('merged: an earlier test that failed without reaching a check is not counted as fine', async () => {
  merged({ log: `${LOG}x     Error: page.goto: net::ERR_CONNECTION_REFUSED\n` });
  await refused(/FMN-1 C1/);
});

test('merged: an earlier test that was cancelled is not counted as fine', async () => {
  merged({ jobs: [DISCOVER, EARLIER('cancelled')] });
  await refused(/FMN-1 C1/);
});

test('merged: a later edit to the new test does not hide what the first change broke', async () => {
  merged({ touching: [CM2, CM], pulls: { [CM2]: [], [CM]: [{ merged_at: 'x', head: { sha: PH } }] }, runs: { [CM2]: [RUN(5)], [PH]: [RUN(6)] },
    log: `${LOG}x FOREMAN-EARLIER-BROKEN: C5 tests/foreman/C5.spec.ts: Error: expect(locator).toBeVisible() failed\n`,
    over: { '/actions/runs/5/jobs?per_page=100': { jobs: [DISCOVER] } } });
  await refused(/^BREAKS FMN-1 C1/);
});

test('pushed straight to main: an approved test that changed with no run of it is not counted as fine', async () => {
  merged({ pulls: { [CM]: [] }, runs: {} });
  const r = await refused(/FMN-1 C1/);
  assert.ok(r.verification.reason.length < 200, 'not cut off');
  assert.ok(shouldAdopt({ status: 'verified', details: { onDefaultBranch: true } }, r.verification), 'the sweep replaces an older PROVEN with it');
  const [a] = adviseContract(await C.loadContract('FMN-9'));
  assert.match(a.fixHint, /FMN-1/);
});

test('merged: a narrowed re-run on the same commit does not hide the full run', async () => {
  merged({ runs: { [PH]: [RUN(8, { event: 'workflow_dispatch' }), RUN(6)] },
    log: `${LOG}x FOREMAN-EARLIER-BROKEN: C5 tests/foreman/C5.spec.ts: Error: expect(locator).toBeVisible() failed\n`,
    over: { '/actions/runs/8/jobs?per_page=100': { jobs: [DISCOVER] } } });
  await refused(/^BREAKS FMN-1 C1/);
});

test('merged: rewording the older promise before its break was ever seen does not hide it', async () => {
  merged({ log: `${LOG}x FOREMAN-EARLIER-BROKEN: C5 tests/foreman/C5.spec.ts: Error: expect(locator).toBeVisible() failed\n` });
  const rovo = { context: { agentId: 'agent-1', accountId: 'dev' } };
  assert.equal((await A.editCriterionAction({ ...rovo, issueKey: 'FMN-1', criterionId: 'C1', newText: `${OLD}.` }, {})).ok, true);
  await refused(/^BREAKS FMN-1 C1/);
  const r = await C.ruleOnBreak('FMN-9', { earlierKey: 'FMN-1', criterionId: 'C1', decision: 'changed' }, { accountId: 'lead', via: 'panel' });
  assert.equal(r.ok, true, r.error);
  assert.equal(await gate('FMN-9'), true);
});

test('merged: nothing edited, or the approved version is back on main: still proven', async () => {
  merged({ jobs: [DISCOVER], over: { [`/contents/tests/foreman/C5.spec.ts?ref=${HEAD}`]: { sha: OB, content: spec(OLD) } } });
  assert.equal((await submit('FMN-9')).verification.status, 'verified');
  merged({ pulls: { [CM]: [] }, runs: {}, over: { [`/contents/tests/foreman/C5.spec.ts?ref=${HEAD}`]: { sha: OB, content: spec(OLD) } } });
  assert.equal((await submit('FMN-9')).verification.status, 'verified');
  // Approved on a branch that isn't merged: main never had that version, so nothing on main replaced it.
  merged({ pulls: { [CM]: [] }, runs: {}, over: { [`/contents/tests/foreman/C5.spec.ts?ref=${PAR}`]: { sha: EDITED, content: spec(OLD) } } });
  assert.equal((await submit('FMN-9')).verification.status, 'verified');
});

// ---- Whose result it is ---------------------------------------------------------------------------
test('another test claiming the same promise cannot stand in for the approved one', async () => {
  const f = start([T], fresh); mk('FMN-2', [T]);
  const jobs = f.R['/actions/runs/7/jobs?per_page=100'].jobs;
  const mine = { ...jobs[0], conclusion: 'failure', steps: steps({ 'Run criterion test': 'failure' }) };
  const other = { ...jobs[0], id: 79, name: `verify C99 criterion:${h12(T)}` };
  f.R['/actions/runs/7/jobs?per_page=100'] = { jobs: [other, mine] };
  assert.match((await submit('FMN-2')).verification.reason, /test FAILED/);
  f.R['/actions/runs/7/jobs?per_page=100'] = { jobs: [other] };
  start([T], { ...fresh, over: { '/actions/runs/7/jobs?per_page=100': { jobs: [other] } } }); mk('FMN-2', [T]);
  assert.notEqual((await submit('FMN-2')).verification.status, 'verified');
  assert.equal(await gate('FMN-2'), false);
});

test('a failed check on main is not undone by sending an older green run', async () => {
  const URL5 = URL7.replace('/7', '/5'); const OLDSHA = '5'.repeat(40);
  const f = start([T], fresh); mk('FMN-3', [T]);
  const good = f.R['/actions/runs/7/jobs?per_page=100'].jobs[0];
  f.R['/actions/runs/7/jobs?per_page=100'] = { jobs: [{ ...good, conclusion: 'failure', steps: steps({ 'Run criterion test': 'failure' }) }] };
  Object.assign(f.R, {
    '/actions/runs/5': { ...f.R['/actions/runs/7'], head_sha: OLDSHA }, '/actions/runs/5/jobs?per_page=100': { jobs: [good] },
    [`/compare/main...${OLDSHA}`]: { ahead_by: 0, behind_by: 4, status: 'behind', files: [] },
    [`/contents/${PATH}?ref=${OLDSHA}`]: { sha: BLOB, content: spec(T) },
    [`/compare/${OLDSHA}...main`]: { ahead_by: 4, files: [{ filename: 'server.js' }], commits: [{ sha: HEAD, commit: { message: 'break checkout' } }] },
  });
  await submit('FMN-3'); assert.equal(await gate('FMN-3'), false);
  await submit('FMN-3', URL5);
  assert.equal(await gate('FMN-3'), false, 'the code that ships still fails');
  f.R[`/compare/${OLDSHA}...main`] = 502;
  await submit('FMN-3'); await submit('FMN-3', URL5);
  assert.equal(await gate('FMN-3'), false, 'GitHub cannot say: not proven');
});

// ---- A person's decision made while Foreman was waiting on GitHub ---------------------------------
const runsList = { workflow_runs: [{ id: 7, name: 'Foreman Verify', status: 'completed', head_branch: 'main', created_at: '2026-12-12T00:00:00Z', html_url: URL7, event: 'push', run_attempt: 1 }] };
const LIST = '/actions/workflows/foreman-verify.yml/runs?status=completed&per_page=30';

test('an edit while the sweep checks a run: the verdict is not put on the new promise', async () => {
  start([T], { ...fresh, delay: 25, over: { [LIST]: runsList } }); mk('FMN-4', [T]);
  const p = C.checkApprovedRun('FMN-4', 'C1');
  await tick(95);
  await C.editCriterion('FMN-4', 'C1', NEW, { accountId: 'lead' });
  const r = await p;
  assert.equal(r.found, false);
  assert.equal((await C.loadContract('FMN-4')).evidence.C1, undefined);
  assert.equal(await gate('FMN-4'), false);
});

test('a challenge raised while Foreman follows a re-run that never started survives', async () => {
  start([T], { ...fresh, delay: 40 }); const c = mk('FMN-5', [T]);
  c.pendingRuns = { C1: { repo: REPO, ref: 'main', since: '2026-12-01T00:00:00Z', runId: 'x' } };
  globalThis.__kv.set('contract:FMN-5', structuredClone(c));
  globalThis.__fetch = async () => { await tick(40); return { status: 200, json: async () => ({ workflow_runs: [] }) }; };
  const p = C.rerunStatus('FMN-5', 'C1', {});
  await tick(10);
  await C.challengeCriterion('FMN-5', 'C1', { reason: 'wrong for EUR' }, { accountId: 'rev' });
  assert.equal((await p).phase, 'lost');
  assert.equal(V.readiness(await C.loadContract('FMN-5')).challenged.length, 1);
});

test('a challenge raised while Foreman comments on a stale Done item survives', async () => {
  const f = start([T], fresh); mk('FMN-6', [T]);
  await submit('FMN-6');
  f.R[`/compare/${HEAD}...main`] = { ahead_by: 1, files: [{ filename: 'server.js' }], commits: [{ sha: 'e'.repeat(40), commit: { message: 'm' } }] };
  const jira = globalThis.__jira;
  let raised = null;
  globalThis.__jira = (p, o) => {
    if (/comment/.test(p)) raised = C.challengeCriterion('FMN-6', 'C1', { reason: 'wrong for EUR' }, { accountId: 'rev' });
    if (/fields=status/.test(p)) return { status: 200, body: { fields: { status: { statusCategory: { key: 'done' } } } } };
    return jira(p, o);
  };
  try { await C.checkDependencies('FMN-6', {}); } finally { globalThis.__jira = jira; }
  assert.ok(raised, 'the comment was posted'); await raised;
  assert.equal(V.readiness(await C.loadContract('FMN-6')).challenged.length, 1);
});

test('a broken promise found by one check is not erased by another that started before it', async () => {
  merged({ jobs: [DISCOVER, EARLIER('success')], log: LOG });
  const f = globalThis.__fetch;
  globalThis.__fetch = async (u, o) => { await tick(15); return f(u, o); };
  const p = submit('FMN-9');
  await tick(20);
  const c = await C.loadContract('FMN-9');
  c.breaks = [{ issueKey: 'FMN-1', criterionId: 'C1', hash12: h12(OLD), blobSha: 'e'.repeat(40), path: 'tests/foreman/C5.spec.ts', text: OLD }];
  globalThis.__kv.set('contract:FMN-9', c);
  await p;
  assert.equal((await C.loadContract('FMN-9')).breaks.length, 1, 'still open');
  assert.equal(await gate('FMN-9'), false);
});

// ---- Who may clear a challenge --------------------------------------------------------------------
test("an agent's proof never clears a person's challenge, whatever the proof rule", async () => {
  const PR = `https://github.com/${REPO}/pull/3`;
  for (const rule of ['pr-merged', 'any']) {
    start([T], { over: { '/pulls/3': { merged: true, merged_at: '2026-12-10', state: 'closed' } } }); mk('FMN-7', ['The refund page is live'], rule);
    await C.challengeCriterion('FMN-7', 'C1', { reason: 'That PR is about something else' }, { accountId: 'rev' });
    await submit('FMN-7', PR, { context: { agentId: 'agent-1', accountId: 'dev' } });
    assert.equal(V.readiness(await C.loadContract('FMN-7')).challenged.length, 1, rule);
    assert.equal(await gate('FMN-7'), false, rule);
    await C.addEvidence('FMN-7', 'C1', { url: PR }, { accountId: 'rev', via: 'panel' });
    assert.equal(await gate('FMN-7'), true, rule);
  }
});

// ---- The gate itself ------------------------------------------------------------------------------
test('the gate refuses when it cannot read or make sense of the contract', async () => {
  reset();
  globalThis.__kv.set('contract:FMN-8', { issueKey: 'FMN-8', version: 1, evidence: {}, history: [] });
  assert.equal(await gate('FMN-8'), false);
});

// ---- A long GitHub outage -------------------------------------------------------------------------
test('GitHub failing for several sweeps does not lose the run', async () => {
  const f = start([T], { ...fresh, over: { [LIST]: runsList } }); mk('FMN-4', [T]);
  const k = `/compare/main...${HEAD}`; const good = f.R[k]; f.R[k] = 502;
  for (let i = 0; i < 5; i += 1) await C.checkApprovedRun('FMN-4', 'C1');
  f.R[k] = good;
  assert.equal((await C.checkApprovedRun('FMN-4', 'C1')).status, 'verified');
});

test('"Re-run failed jobs" on the same run is picked up, once', async () => {
  const list = structuredClone(runsList);
  const f = start([T], { ...fresh, over: { [LIST]: list } }); mk('FMN-4', [T]);
  const J = '/actions/runs/7/jobs?per_page=100'; const good = f.R[J];
  f.R[J] = { jobs: [{ ...good.jobs[0], conclusion: 'failure', steps: steps({ 'Run criterion test': 'failure' }) }] };
  f.R['/actions/runs/7'].run_attempt = 1;
  assert.equal((await C.checkApprovedRun('FMN-4', 'C1')).status, 'rejected');
  assert.equal((await C.checkApprovedRun('FMN-4', 'C1')).found, false);
  f.R[J] = good; f.R['/actions/runs/7'].run_attempt = 2; list.workflow_runs[0].run_attempt = 2;
  assert.equal((await C.checkApprovedRun('FMN-4', 'C1')).status, 'verified');
  assert.equal((await C.checkApprovedRun('FMN-4', 'C1')).found, false);
});

test("an attack step that failed while GitHub can't show its log is tried again, not judged", async () => {
  const f = start([T], { ...fresh, over: { [LIST]: runsList } }); mk('FMN-4', [T]);
  const j = f.R['/actions/runs/7/jobs?per_page=100'].jobs[0];
  j.steps = steps({ 'Run criterion test': 'success', 'Counter-take: sabotaged page': 'failure', 'Integrity check': 'success' });
  f.R['/actions/jobs/70/logs'] = 503;
  assert.equal((await C.checkApprovedRun('FMN-4', 'C1')).found, false);
  f.R['/actions/jobs/70/logs'] = 'x FOREMAN-HOLLOW: C1 sabotage: the test still passed\n';
  await C.checkApprovedRun('FMN-4', 'C1');
  assert.equal(V.searchState(await C.loadContract('FMN-4')).state, 'HOLLOW');
});

// ---- The all-clear agents read --------------------------------------------------------------------
test('find-unproven reads past the first page before it says nothing is left', async () => {
  reset();
  const jira = globalThis.__jira;
  const item = { key: 'FMN-99', fields: { summary: 'x', status: { name: 'To Do', statusCategory: { key: 'new' } } }, properties: { foreman: { state: 'HOLLOW' } } };
  const replaced = { key: 'FMN-1', fields: { summary: 'old' }, properties: { foreman: { state: 'REPLACED' } } };
  try {
    globalThis.__jira = (p) => ({ status: 200, body: /nextPageToken=p2/.test(p) ? { issues: [item] } : { issues: [replaced], nextPageToken: 'p2' } });
    assert.deepEqual((await A.findUnproven({ projectKey: 'FMN' }, {})).items.map((i) => i.issueKey), ['FMN-99']);
    globalThis.__jira = () => ({ status: 200, body: { issues: [replaced], nextPageToken: 'more' } });
    assert.doesNotMatch((await A.findUnproven({ projectKey: 'FMN' }, {})).summary, /Nothing left/);
  } finally { globalThis.__jira = jira; }
});

test('a delayed green submission cannot overwrite a newer failure on the same criterion', async () => {
  const f = start([T], fresh); mk('FMN-3', [T]);
  const jobs = '/actions/runs/7/jobs?per_page=100';
  f.R['/actions/runs/5'] = { ...f.R['/actions/runs/7'] };
  f.R['/actions/runs/5/jobs?per_page=100'] = f.R[jobs];
  f.R[jobs] = { jobs: [{ ...f.R[jobs].jobs[0], conclusion: 'failure', steps: steps({ 'Run criterion test': 'failure' }) }] };
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  globalThis.__fetch = async (url, opts) => {
    if (url.endsWith('/actions/runs/5')) { started.resolve(); await resume.promise; }
    return f(url, opts);
  };
  const pending = submit('FMN-3', URL7.replace('/7', '/5'));
  await started.promise;
  try { await submit('FMN-3'); } finally { resume.resolve(); }
  assert.match((await pending).error, /proof changed/i);
  assert.equal((await C.loadContract('FMN-3')).evidence.C1.url, URL7);
  assert.equal(await gate('FMN-3'), false);
});

test('manual Re-check and resubmission read the latest attempt of the same run', async () => {
  for (const recheck of [true, false]) {
    const f = start([T], fresh); mk('FMN-3', [T]);
    await submit('FMN-3');
    assert.equal(await gate('FMN-3'), true);
    f.R['/actions/runs/7'].run_attempt = 2;
    const jobs = '/actions/runs/7/jobs?per_page=100';
    f.R[jobs] = { jobs: [{ ...f.R[jobs].jobs[0], id: 72, conclusion: 'failure', steps: steps({ 'Run criterion test': 'failure' }) }] };
    const r = recheck ? await C.reverifyEvidence('FMN-3', 'C1', { via: 'panel' }) : await submit('FMN-3');
    assert.equal(r.verification.details.runAttempt, 2);
    assert.equal(r.verification.status, 'rejected');
    assert.equal(await gate('FMN-3'), false);
  }
});

test('a completed rerun cannot remove or prove a newer pending request', async () => {
  const f = start([T], fresh); const c = mk('FMN-3', [T]);
  const pending = { repo: REPO, ref: 'main', since: '2026-12-01T00:00:00Z', runId: 'first' };
  c.pendingRuns = { C1: pending };
  globalThis.__kv.set('contract:FMN-3', structuredClone(c));
  globalThis.__fetch = async (url, opts) => {
    if (!url.includes('event=workflow_dispatch')) return f(url, opts);
    c.pendingRuns.C1 = { ...pending, runId: 'second' };
    globalThis.__kv.set('contract:FMN-3', structuredClone(c));
    return { status: 200, json: async () => ({ workflow_runs: [{ ...RUN(7), created_at: pending.since, display_title: 'Foreman Verify first', html_url: URL7 }] }) };
  };
  await C.rerunStatus('FMN-3', 'C1', {});
  assert.equal((await C.loadContract('FMN-3')).pendingRuns.C1?.runId, 'second');
  assert.equal(await gate('FMN-3'), false);
});

test('an earlier success without the approved blob cannot clear a bug ruling', async () => {
  const f = merged({ log: LOG + 'x FOREMAN-EARLIER-BROKEN: C5 tests/foreman/C5.spec.ts: Error: expect(locator).toBeVisible() failed\n' });
  await refused(/^BREAKS/);
  const ruled = await C.ruleOnBreak('FMN-9', { earlierKey: 'FMN-1', criterionId: 'C1', decision: 'bug' }, { accountId: 'rev', via: 'panel' });
  assert.equal(ruled.ok, true);
  f.R['/actions/runs/8'] = { ...f.R['/actions/runs/7'], head_sha: CM2 };
  f.R['/actions/runs/8/jobs?per_page=100'] = { jobs: [...f.R['/actions/runs/7/jobs?per_page=100'].jobs, { ...EARLIER('success'), id: 80 }] };
  f.R['/actions/jobs/80/logs'] = 404;
  f.R[`/compare/main...${CM2}`] = f.R[`/compare/main...${HEAD}`];
  f.R[`/contents/${PATH}?ref=${CM2}`] = { sha: BLOB, content: spec(NEW) };
  await submit('FMN-9', URL7.replace('/7', '/8'));
  assert.equal(await gate('FMN-9'), false);
  assert.equal((await C.loadContract('FMN-9')).breaks[0].bug.by, 'rev');
});

test('a cancelled earlier test with a reworded promise cannot disappear', async () => {
  merged({ jobs: [DISCOVER, EARLIER('cancelled')], log: 404 });
  await C.editCriterion('FMN-1', 'C1', OLD + '.', { accountId: 'dev' });
  await refused(/couldn't show|INCONCLUSIVE/);
});

test('a green job needs every declared dependency commit to track future drift', async () => {
  const one = 'x FOREMAN-DEPENDS: acme/api@' + HEAD;
  const both = one + '\nx FOREMAN-DEPENDS: acme/orders@' + CM;
  for (const log of [410, '', one, both]) {
    start([T], { ...fresh, over: { '/actions/jobs/70/logs': log } });
    const c = mk('FMN-3', [T]);
    c.criteria[0].dependsOn = [{ repo: 'acme/api' }, { repo: 'acme/orders' }];
    globalThis.__kv.set('contract:FMN-3', c);
    const result = await submit('FMN-3');
    assert.equal(result.verification.status, log === both ? 'verified' : 'unverified');
    if (log !== both) assert.equal(result.verification.details.inconclusive.mode, 'dependency');
    assert.equal(await gate('FMN-3'), log === both);
  }
});
