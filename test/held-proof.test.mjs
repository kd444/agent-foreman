// Release blockers from the 17 Dec cross-review, and what its first patch left open. Real verifier,
// storage and gate code on test/helpers/forge.mjs: in-memory storage and a fake GitHub, not live Jira.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C, gh, mk, URL7, HEAD, BLOB, reset, APP, REPO, h12, steps, spec } from './helpers/forge.mjs';

const A = await import(`${APP}actions.js`);
const G = await import(`${APP}gate.js`);
const { checkCandidateTest, headerTrouble } = await import(`${APP}verify/github.js`);
const T = "The order total reads '$80.00'"; const NEW = "The order total reads '$85.00'";
const PATH = 'tests/foreman/C1.spec.ts'; const FIVE = 'tests/foreman/C5.spec.ts';
const J = '/actions/runs/7/jobs?per_page=100';
const LIST = '/actions/workflows/foreman-verify.yml/runs?status=completed&per_page=30';
const fresh = { behind: 0, status: 'identical' };
const url = (n) => URL7.replace('/7', `/${n}`);
const gate = async (key = 'FMN-3') => (await G.validate({ issue: { key } }, {})).result;
const submit = (key, u = URL7) => A.submitEvidence({ issueKey: key, criterionId: 'C1', evidenceUrl: u }, {});
const start = (texts, opts = fresh) => { reset(); globalThis.__token = 'ghp_x'; const f = gh(texts, opts); globalThis.__fetch = f; return f; };
const FAIL = steps({ 'Run criterion test': 'failure' });
const LOST = steps({ 'Run criterion test': 'success', 'Counter-take: sabotaged page': 'failure', 'Integrity check': 'success' });
const failing = (job) => ({ ...job, conclusion: 'failure', steps: FAIL });
const run = (id, over = {}) => ({ id, name: 'Foreman Verify', path: '.github/workflows/foreman-verify.yml', status: 'completed', conclusion: 'failure', event: 'push', ...over });

const OB = 'a'.repeat(40); const EDITED = 'c'.repeat(40);
const MARK = `x FOREMAN-EARLIER: C5 ${FIVE} blob=${OB}\n`;
const earlier = (conclusion, id) => ({ id, name: `earlier C5 criterion:${h12(T)}`, conclusion, html_url: 'https://x/e', steps: steps({ 'Run approved test': conclusion }) });

// ---- 1. A failure on main outlives whatever is sent next --------------------------------------------
// Run 7 fails on main. Run 5 is older and green: `at` is its commit, `files` what changed on main since.
const older = ({ at = '5'.repeat(40), files = ['server.js'] } = {}) => {
  const f = start([T]); mk('FMN-3', [T]);
  const good = f.R[J].jobs[0];
  f.R[J] = { jobs: [failing(good)] };
  Object.assign(f.R, {
    '/actions/runs/5': { ...f.R['/actions/runs/7'], head_sha: at }, '/actions/runs/5/jobs?per_page=100': { jobs: [good] },
    [`/compare/main...${at}`]: { ahead_by: 0, behind_by: 4, status: at === HEAD ? 'identical' : 'behind', files: [] },
    [`/contents/${PATH}?ref=${at}`]: { sha: BLOB, content: spec(T) },
    [`/compare/${at}...main`]: { ahead_by: files.length, files: files.map((filename) => ({ filename })), commits: [{ sha: HEAD, commit: { message: 'break checkout' } }] },
  });
  return { f, good };
};
const recover = async ({ f, good }) => {
  const at = '9'.repeat(40);
  Object.assign(f.R, {
    '/actions/runs/9': { ...f.R['/actions/runs/7'], head_sha: at }, '/actions/runs/9/jobs?per_page=100': { jobs: [good] },
    [`/compare/main...${at}`]: { ahead_by: 0, behind_by: 0, status: 'identical', files: [] }, [`/compare/${at}...main`]: { ahead_by: 0, files: [] },
    [`/contents/${PATH}?ref=${at}`]: { sha: BLOB, content: spec(T) },
  });
  assert.equal((await submit('FMN-3', url(9))).verification.status, 'verified');
  assert.equal(await gate(), true, 'a newer green run settles it');
  assert.equal((await C.loadContract('FMN-3')).held?.C1, undefined, 'and nothing is held any more');
};

test('a submission that fails in between does not reopen Done for an older green run', async () => {
  for (const between of [[], [url(6)], [url(5), url(6)], [url(6), url(5), url(6), url(4)]]) {
    const s = older();
    for (const u of [URL7, ...between, url(5)]) await submit('FMN-3', u);
    assert.equal(await gate(), false, between.join(' '));
    await recover(s);
  }
});

test('an older green run on the very same commit does not undo a newer failure', async () => {
  for (const between of [[], [url(6)]]) {
    const s = older({ at: HEAD, files: [] });
    for (const u of [URL7, ...between]) await submit('FMN-3', u);
    assert.match((await submit('FMN-3', url(5))).error, /newer run \(7\)/i);
    assert.equal(await gate(), false);
    await recover(s);
  }
});

test('the failure sent second counts too, and only for the test that failed', async () => {
  const { f } = older({ at: HEAD, files: [] });
  await submit('FMN-3', url(5)); assert.equal(await gate(), true);
  await submit('FMN-3'); await submit('FMN-3', url(5));
  assert.equal(await gate(), false);
  // A person approves a better test: the old one's failure says nothing about it.
  const c = await C.loadContract('FMN-3'); const B2 = 'c'.repeat(40);
  c.criteria[0].approvedTest.blobSha = B2; globalThis.__kv.set('contract:FMN-3', c);
  f.R[`/contents/${PATH}?ref=${HEAD}`] = { sha: B2, content: spec(T) };
  for (const k of globalThis.__kv.keys()) if (k.startsWith('ghcache:')) globalThis.__kv.delete(k);
  await submit('FMN-3', url(5)); assert.equal(await gate(), true);
});

test('a stale mark set by the hourly sweep outlives a submission that fails', async () => {
  const { f, good } = older();
  f.R[J] = { jobs: [good] }; f.R[`/compare/${HEAD}...main`] = { ahead_by: 0, files: [] };
  await submit('FMN-3', url(5)); assert.equal(await gate(), true);
  await C.checkDependencies('FMN-3', {}); assert.equal(await gate(), false, 'stale');
  await submit('FMN-3', url(6)); await submit('FMN-3', url(5));
  assert.equal(await gate(), false, 'the code still moved on');
  await submit('FMN-3'); assert.equal(await gate(), true, 'proven on the code that ships');
});

test('Re-check cannot turn an older run green past a newer failure', async () => {
  older({ at: HEAD, files: [] });
  const c = await C.loadContract('FMN-3');
  c.held = { C1: { [BLOB]: { failed: { runId: 7, runAttempt: 1 } } } };
  c.evidence.C1 = { url: url(5), actor: {}, at: 'x', criterionVersion: 1, verification: { status: 'awaiting-merge', details: { runId: '5', approvedTestHash: BLOB } } };
  globalThis.__kv.set('contract:FMN-3', c);
  assert.match((await C.reverifyEvidence('FMN-3', 'C1', {})).error, /newer run \(7\)/i);
  assert.equal(await gate(), false);
});

// Two checks at once: run `slow` is held at GitHub while run `quick` is saved.
const race = async (f, slow, quick) => {
  const started = Promise.withResolvers(); const go = Promise.withResolvers();
  globalThis.__fetch = async (u, o) => { if (String(u).endsWith(`/actions/runs/${slow}`)) { started.resolve(); await go.promise; } return f(u, o); };
  const p = submit('FMN-3', url(slow)); await started.promise;
  try { await submit('FMN-3', url(quick)); } finally { go.resolve(); }
  return p;
};
test('two checks at once: the newer failure is saved whichever finishes first', async () => {
  for (const [slow, quick] of [[7, 5], [5, 7]]) {
    const { f } = older({ at: HEAD, files: [] });
    await race(f, slow, quick);
    assert.equal(await gate(), false, `${quick} saved first`);
    assert.equal((await C.loadContract('FMN-3')).evidence.C1.url, URL7);
  }
});

test("copying a run's screenshots meanwhile is not a change of proof", async () => {
  const f = start([T]); mk('FMN-3', [T]); await submit('FMN-3');
  globalThis.__fetch = async (u, o) => {
    const c = await C.loadContract('FMN-3');
    if (!c.evidence.C1.persisted) { c.evidence.C1.persisted = { runId: '7', ok: true }; globalThis.__kv.set('contract:FMN-3', c); }
    return f(u, o);
  };
  assert.equal((await C.reverifyEvidence('FMN-3', 'C1', {})).ok, true);
});

test('a broken promise found by a slower, newer check is saved too', async () => {
  const f = start([NEW]); mk('FMN-3', [NEW]);
  const c = mk('FMN-1', [T]); Object.assign(c.criteria[0].approvedTest, { path: FIVE, blobSha: OB }); globalThis.__kv.set('contract:FMN-1', c);
  const own = f.R[J].jobs[0];
  f.R['/actions/runs/5'] = { ...f.R['/actions/runs/7'] }; f.R['/actions/runs/5/jobs?per_page=100'] = { jobs: [own] };
  f.R[J] = { jobs: [own, earlier('failure', 820)] };
  f.R['/actions/jobs/820/logs'] = `${MARK}x FOREMAN-EARLIER-BROKEN: C5 ${FIVE}: Error: expect(locator).toBeVisible() failed\n`;
  await race(f, 7, 5);
  assert.equal((await C.loadContract('FMN-3')).breaks?.length, 1);
  assert.equal(await gate(), false);
});

test('a first green run, a genuine fix and a later push behave as before', async () => {
  const { f, good } = older(); f.R[J] = { jobs: [good] };
  assert.equal((await submit('FMN-3')).verification.status, 'verified'); assert.equal(await gate(), true);
  const c = await C.loadContract('FMN-3');
  assert.equal(c.held, undefined, 'nothing is stored for an item that never failed');
  // Re-check of a STALE proof stays STALE; only a new run settles it.
  f.R[`/compare/${HEAD}...main`] = { ahead_by: 1, files: [{ filename: 'server.js' }], commits: [{ sha: '9'.repeat(40), commit: { message: 'm' } }] };
  await C.checkDependencies('FMN-3', {}); assert.equal(await gate(), false);
  assert.equal((await C.reverifyEvidence('FMN-3', 'C1', {})).ok, true); assert.equal(await gate(), false);
  await recover({ f, good });
});

test('a failed run whose failure was read again as unclear is still a failure for older runs', async () => {
  const { f, good } = older({ at: HEAD, files: [] });
  await submit('FMN-3');
  f.R['/actions/runs/7'].run_attempt = 2; f.R[J] = { jobs: [{ ...good, id: 72, conclusion: 'failure', steps: LOST }] }; f.R['/actions/jobs/72/logs'] = 410;
  assert.equal((await C.reverifyEvidence('FMN-3', 'C1', {})).verification.status, 'unverified');
  await submit('FMN-3', url(5)); assert.equal(await gate(), false);
  // The same run's third attempt is newer than its first.
  f.R['/actions/runs/7'].run_attempt = 3; f.R[J] = { jobs: [good] };
  await submit('FMN-3'); assert.equal(await gate(), true);
});

// ---- 2. What an earlier change proved can't speak for a later one ------------------------------------
const [NEWER, OLDER, PAR, P1, P2, BASE] = ['8', '9', '7', '1', '2', '3'].map((x) => x.repeat(40));
const DISCOVER = { id: 61, name: 'discover criteria', conclusion: 'success', steps: [] };
// FMN-9's test was touched by two merged pull requests, OLDER then NEWER. FMN-1 C1 is an approved
// promise on C5.spec.ts, which is no longer the approved file on main.
const history = ({ newer = [DISCOVER], old = [DISCOVER], edits = {}, now = EDITED, log = MARK, over = {} } = {}) => {
  const files = (sha) => ({ ahead_by: 1, behind_by: 0, status: 'ahead', files: edits[sha] || [] });
  const f = start([NEW], { ...fresh, over: {
    [`/commits?sha=${HEAD}&path=${PATH}&per_page=30`]: [{ sha: NEWER, parents: [{ sha: OLDER }] }, { sha: OLDER, parents: [{ sha: PAR }] }],
    [`/commits/${NEWER}/pulls`]: [{ merged_at: 'x', head: { sha: P2 }, base: { sha: BASE } }], [`/commits/${OLDER}/pulls`]: [{ merged_at: 'x', head: { sha: P1 }, base: { sha: BASE } }],
    [`/actions/runs?head_sha=${P2}&per_page=30`]: { workflow_runs: [run(62, { head_branch: 'later' })] }, [`/actions/runs?head_sha=${P1}&per_page=30`]: { workflow_runs: [run(61, { head_branch: 'prior' })] },
    '/actions/runs/62/jobs?per_page=100': { jobs: newer }, '/actions/runs/61/jobs?per_page=100': { jobs: old },
    '/actions/jobs/820/logs': log, '/actions/jobs/810/logs': log,
    [`/compare/${BASE}...${P2}`]: files(P2), [`/compare/${BASE}...${P1}`]: files(P1),
    [`/contents/${FIVE}?ref=${BASE}`]: { sha: OB, content: spec(T) }, [`/contents/${FIVE}?ref=${HEAD}`]: { sha: now, content: spec(T) },
    '/contents/tests/foreman': [], ...over } });
  for (const [ref, sha] of [[HEAD, now], [PAR, OB], [OLDER, OB]]) f.R[`/contents/tests/foreman?ref=${ref}`] = [{ path: FIVE, sha }];
  const c = mk('FMN-1', [T]); Object.assign(c.criteria[0].approvedTest, { path: FIVE, blobSha: OB });
  globalThis.__kv.set('contract:FMN-1', structuredClone(c)); mk('FMN-9', [NEW]);
  return f;
};
const CHANGED = [{ filename: FIVE, status: 'modified' }];
const nine = async (status, why) => {
  const r = await submit('FMN-9');
  assert.equal(r.verification.status, status, `${why}: ${r.verification.reason}`);
  assert.equal(await gate('FMN-9'), status === 'verified', why);
  return r;
};

test("merged: an older change's pass does not excuse a later change that cancelled the same test", async () => {
  history({ newer: [DISCOVER, earlier('cancelled', 820)], old: [DISCOVER, earlier('success', 810)] });
  assert.match((await nine('unverified', 'cancelled later')).verification.reason, /FMN-1 C1/);
  history({ newer: [DISCOVER, earlier('success', 820)], old: [DISCOVER, earlier('cancelled', 810)] });
  await nine('verified', 'a later pass does settle an earlier cancellation');
});

test('merged: finding the tests is not running them', async () => {
  // The run was stopped before GitHub listed the "earlier" jobs.
  history({ edits: { [P2]: CHANGED } });
  assert.match((await nine('unverified', 'edited, never run')).verification.reason, /FMN-1 C1/);
  history({ edits: { [P2]: CHANGED }, old: [DISCOVER, earlier('success', 810)] });
  await nine('unverified', 'an older pass is about older code');
  history({ edits: { [P2]: [{ filename: FIVE, status: 'removed' }] } });
  await nine('unverified', 'deleted');
  history({ edits: { [P2]: [{ filename: 'tests/foreman/other/C5.spec.ts', previous_filename: FIVE, status: 'renamed' }] } });
  await nine('unverified', 'renamed');
  history({ edits: { [P2]: CHANGED }, over: { [`/compare/${BASE}...${P2}`]: 502 } });
  await nine('unverified', 'GitHub cannot say what changed');
});

test('merged: changes that left the approved test alone, or replaced another version, are still proven', async () => {
  history(); await nine('verified', 'someone else changed C5 properly, in their own item');
  history({ edits: { [P2]: [{ filename: 'server.js', status: 'modified' }, { filename: PATH, status: 'added' }] } });
  await nine('verified', 'only the app and the new test');
  history({ edits: { [P2]: CHANGED }, now: OB }); await nine('verified', 'the approved version is back');
  history({ edits: { [P2]: CHANGED }, over: { [`/contents/${FIVE}?ref=${BASE}`]: { sha: 'e'.repeat(40), content: spec(T) } } });
  await nine('verified', 'main never had the approved version');
});

test("merged: an old run whose log GitHub deleted doesn't block new work for ever", async () => {
  history({ old: [DISCOVER, earlier('success', 810)], log: 410, now: OB });
  await nine('verified', 'the approved file is on main, untouched');
  history({ old: [DISCOVER, earlier('success', 810)], log: 410 });
  assert.match((await nine('unverified', 'changed, and nothing shows it passing')).verification.reason, /FMN-1 C1/);
  history({ old: [DISCOVER, earlier('success', 810)], log: 503, now: OB });
  assert.match((await nine('unverified', 'not yet known')).verification.reason, /couldn't show/);
});

// ---- 3. A second attempt of the same run ------------------------------------------------------------
const attempts = async () => {
  const f = start([T]); mk('FMN-3', [T]); await submit('FMN-3'); assert.equal(await gate(), true);
  f.R[LIST] = { workflow_runs: [run(7, { head_branch: 'main', run_attempt: 2, html_url: URL7 })] };
  f.R['/actions/runs/7'].run_attempt = 2;
  return f;
};
test('a second attempt that proves nothing replaces the first one that did', async () => {
  for (const [why, job, log] of [
    ['attack failed, log deleted', { conclusion: 'failure', steps: LOST }, 410],
    ['cancelled before the test', { conclusion: 'cancelled', steps: steps({ 'Run criterion test': 'skipped' }) }, ''],
  ]) {
    const f = await attempts();
    const good = f.R[J].jobs[0];
    f.R[J] = { jobs: [{ ...good, id: 72, ...job }] }; f.R['/actions/jobs/72/logs'] = log;
    assert.deepEqual((await C.checkApprovedRun('FMN-3', 'C1')).status, 'unverified', why);
    assert.equal(await gate(), false, why);
    assert.equal((await C.checkApprovedRun('FMN-3', 'C1')).found, false, 'handled once');
    // Attempt 3 works: Done opens by itself.
    f.R[J] = { jobs: [{ ...good, id: 73 }] }; f.R['/actions/runs/7'].run_attempt = 3; f.R[LIST].workflow_runs[0].run_attempt = 3;
    assert.equal((await C.checkApprovedRun('FMN-3', 'C1')).status, 'verified');
    assert.equal(await gate(), true);
  }
});

test("a second attempt GitHub can't show yet is tried again, then no longer counts as proven", async () => {
  const f = await attempts();
  f.R[J] = { jobs: [{ ...f.R[J].jobs[0], id: 72, conclusion: 'failure', steps: LOST }] }; f.R['/actions/jobs/72/logs'] = 503;
  for (let i = 0; i < 5; i += 1) assert.equal((await C.checkApprovedRun('FMN-3', 'C1')).found, false);
  assert.equal(await gate(), true, 'an outage is not a verdict');
  for (let i = 0; i < 31; i += 1) await C.checkApprovedRun('FMN-3', 'C1');
  assert.equal(await gate(), false, 'but it is not forgotten either');
});

test('an unclear result from another run still leaves the proof alone', async () => {
  const f = await attempts();
  f.R['/actions/runs/8'] = { ...f.R['/actions/runs/7'], run_attempt: 1 };
  f.R['/actions/runs/8/jobs?per_page=100'] = { jobs: [{ ...f.R[J].jobs[0], id: 82, conclusion: 'failure', steps: LOST }] }; f.R['/actions/jobs/82/logs'] = 410;
  f.R[LIST] = { workflow_runs: [run(8, { head_branch: 'main', html_url: url(8) })] };
  assert.equal((await C.checkApprovedRun('FMN-3', 'C1')).found, false);
  assert.equal(await gate(), true);
});

// ---- Smaller findings -------------------------------------------------------------------------------
test("Re-run asks CI for the approved test's own id, or for all of them when it isn't known", async () => {
  for (const [testId, sent] of [['C5', 'C5'], [undefined, undefined]]) {
    const f = start([T]); const c = mk('FMN-3', [T]);
    Object.assign(c.criteria[0].approvedTest, { path: testId ? FIVE : 'tests/foreman/total.spec.ts', ...(testId ? { testId } : {}) });
    globalThis.__kv.set('contract:FMN-3', c);
    let asked = null;
    globalThis.__fetch = async (u, o) => {
      if (o?.method === 'POST') { asked = JSON.parse(o.body); return { status: 204 }; }
      if (String(u).includes('/contents/.github/')) return { status: 200, text: async () => 'on:\n  workflow_dispatch:\n    inputs:\n      foreman_run_id:\n        required: false\n      criterion:\n        required: false' };
      return f(u, o);
    };
    assert.equal((await C.rerunCriterion('FMN-3', 'C1', { via: 'panel' })).ok, true);
    assert.equal(asked.inputs.criterion, sent);
  }
});

test("approval never credits another test's result", async () => {
  const f = start([T]);
  f.R['/commits/main'] = { sha: HEAD }; f.R[`/actions/workflows/foreman-verify.yml/runs?head_sha=${HEAD}&per_page=10`] = { workflow_runs: [run(7)] };
  const look = (extra) => checkCandidateTest({ repo: REPO, ref: 'main', path: PATH, ...extra }, { text: T }, { fetch: f });
  assert.equal((await look()).state, 'caught');
  f.R[J] = { jobs: [{ ...f.R[J].jobs[0], name: `verify C99 criterion:${h12(T)}` }] };
  assert.equal((await look()).state, 'not-attacked');
  assert.equal((await look({ path: 'tests/foreman/total.spec.ts', testId: 'C99' })).state, 'caught');
});

test('a job list GitHub cut short proves nothing', async () => {
  const f = start([T]); mk('FMN-3', [T]);
  f.R[J] = { total_count: 101, jobs: [f.R[J].jobs[0], ...Array.from({ length: 99 }, (_, n) => ({ id: 200 + n, name: `unrelated ${n}`, conclusion: 'success', steps: [] }))] };
  f.R[`${J}&page=2`] = { total_count: 101, jobs: [] };
  assert.match((await submit('FMN-3')).verification.reason, /^GitHub couldn't/);
  assert.equal(await gate(), false);
});

test('a test file with two criterion ids is refused', () => {
  const src = Buffer.from(spec(T), 'base64').toString();
  assert.equal(headerTrouble(`// foreman-criterion-id: C1\n${src}`, { text: T }), null);
  assert.match(headerTrouble(`// foreman-criterion-id: C1\n// foreman-criterion-id: C2\n${src}`, { text: T }), /criterion-id/);
});

// ---- 5. What GitHub didn't list, and what a recorded demo run may skip ---------------------------------
test('merged: a change older than the first page of history is still looked at', async () => {
  const sha = (i) => i.toString(16).padStart(40, 'e');
  const page = Array.from({ length: 30 }, (_, i) => ({ sha: sha(i), parents: [{ sha: sha(i + 1) }] }));
  const list = `/commits?sha=${HEAD}&path=${PATH}&per_page=30`;
  const dirs = { [`/contents/tests/foreman?ref=${sha(30)}`]: [{ path: FIVE, sha: EDITED }] };
  history({ over: { [list]: page, [`${list}&page=2`]: [{ sha: sha(30), parents: [{ sha: PAR }] }], ...dirs } });
  assert.match((await nine('unverified', 'the 31st change replaced it')).verification.reason, /FMN-1 C1/);
  history({ over: { [list]: page, [`${list}&page=2`]: 500, ...dirs } });
  await nine('unverified', 'GitHub did not list the rest');
  history({ now: OB, over: { [list]: page, [`${list}&page=2`]: [], [`/contents/tests/foreman?ref=${sha(30)}`]: [{ path: FIVE, sha: OB }] } });
  await nine('verified', 'thirty changes exactly, and nothing was replaced');
});

test("a recorded demo run skips the merge history only when GitHub didn't answer, and says so", async () => {
  const { checkBuildGreen, fetchTestForApproval } = await import('../src/verify/github.js');
  const { withStoredRuns, unpackRecordings } = await import('../src/verify/stored.js');
  const { DEMO_APPROVED_RUN } = await import('../src/demoRepos.js');
  const { DEMO_CASES } = await import('../src/samples.js');
  const rec = unpackRecordings((await import('../src/generated/demoGithub.js')).default);
  const repo = 'kd444/foreman-demo-app';
  const c = { id: 'C1', text: DEMO_CASES[0].criteria[0].text, version: 1 };
  // GitHub answers everything it is asked (with the recorded bytes), and the history as given.
  const check = async (history) => {
    const fetch = async (url) => {
      const path = String(url).replace('https://api.github.com', '');
      const own = history(path.replace(`/repos/${repo}`, ''));
      const a = own === undefined ? rec.answers[path] : own === null ? { status: 503, body: '{}' } : { status: 200, body: JSON.stringify(own) };
      return { status: a?.status || 404, json: async () => JSON.parse(a?.body || '{}'), text: async () => a?.body || '' };
    };
    const sf = withStoredRuns(fetch, rec);
    const deps = { fetch: sf.fetch, githubToken: 't' };
    const got = await fetchTestForApproval({ repo, path: FIVE, ref: 'main' }, c, deps);
    const criterion = { ...c, approvedTest: { repo, path: FIVE, ref: got.ref, blobSha: got.blobSha, criterionVersion: 1 } };
    const old = { issueKey: 'FMN-1', criterionId: 'C1', text: 'x', hash12: 'b'.repeat(12), path: 'tests/foreman/C8.spec.ts', blobSha: OB };
    const v = await checkBuildGreen({ url: DEMO_APPROVED_RUN }, deps, { criterion, issueKey: 'FMN-9', promises: async () => [old], rulings: [], openBreaks: [] });
    return { v, stored: sf.stored() };
  };
  const merged = (p) => (/^\/commits\?/.test(p) ? [{ sha: NEWER, parents: [{ sha: PAR }] }] : /^\/commits\/\w+\/pulls/.test(p) ? [] : /^\/actions\/runs\?/.test(p) ? { workflow_runs: [] }
    : /^\/contents\/tests\/foreman\?/.test(p) ? [{ path: 'tests/foreman/C8.spec.ts', sha: p.endsWith(PAR) ? OB : EDITED }] : undefined);
  const live = await check(merged);
  assert.equal(live.v.status, 'unverified', `GitHub answered, and an approved test was replaced: ${live.v.reason}`);
  assert.equal(live.stored, null);
  const down = await check((p) => (/^\/commits\?/.test(p) ? null : undefined));
  assert.equal(down.v.status, 'verified', down.v.reason);
  assert.ok(down.stored?.recordedAt, 'the verdict says it leaned on the recorded run');
});
