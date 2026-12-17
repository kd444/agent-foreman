// build-green (Foreman Verify) checker against recorded GitHub API responses.
// "real" fixtures were recorded from api.github.com on 2026-11-15 (test/fixtures/github-runs).
// "simulated" run/jobs bodies stand in for CI runs that GitHub refused to start (kd444 billing lock).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifyEvidence } from '../src/verify/index.js';
import { fetchTestForApproval, currentApproval } from '../src/verify/github.js';
import { criterionHash } from '../src/verify/hash.js';
import { readiness, buildContract } from '../src/verdicts.js';

const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/github-runs/${name}`, import.meta.url)));
const REPO = 'https://api.github.com/repos/kd444/foreman-demo-app';
const MAIN = 'f23b0e86b0ffa6ff08a4cdbcf9a9166fbb299b97';
const BUGGY = '74584cb29efd4130500315384000e2e43ea2be72';
const TAMPERED = 'e81b4929a9ce60c6eb6c52cb88dcf6171f86bd9e';
const APPROVED_BLOB = '46896394b735756ef9f47398c0a6524e8f0c9a1d'; // tests/foreman/C3.spec.ts on main
const TEXT = "After entering an email and clicking Send reset link, the user sees 'Check your inbox' within 2 seconds";
const HASH12 = criterionHash(TEXT).slice(0, 12);

const criterion = (over = {}) => ({
  id: 'C1', text: TEXT, version: 1, proofRule: 'build-green',
  approvedTest: { repo: 'kd444/foreman-demo-app', path: 'tests/foreman/C3.spec.ts', ref: 'main', blobSha: APPROVED_BLOB, criterionVersion: 1 },
  ...over,
});

// Routes: real fixtures for repo / compare / contents, plus per-test run + jobs.
const router = (routes) => {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const hit = routes[url];
    if (hit === undefined) return { status: 404, json: async () => ({}) };
    if (typeof hit === 'number') return { status: hit, json: async () => ({}) };
    if (typeof hit?.log === 'string') return { status: 200, text: async () => hit.log };
    return { status: 200, json: async () => hit };
  };
  return { fetch, calls };
};
const realBase = {
  [REPO]: fx('repo.json'),
  [`${REPO}/compare/main...${MAIN}`]: fx(`compare-${MAIN}.json`),
  [`${REPO}/compare/main...${BUGGY}`]: fx(`compare-${BUGGY}.json`),
  [`${REPO}/compare/main...${TAMPERED}`]: fx(`compare-${TAMPERED}.json`),
  [`${REPO}/contents/tests/foreman/C3.spec.ts?ref=${MAIN}`]: fx(`contents-C3-${MAIN}.json`),
  [`${REPO}/contents/tests/foreman/C3.spec.ts?ref=${BUGGY}`]: fx(`contents-C3-${BUGGY}.json`),
  [`${REPO}/contents/tests/foreman/C3.spec.ts?ref=${TAMPERED}`]: fx(`contents-C3-${TAMPERED}.json`),
};
const runUrl = (id) => `https://github.com/kd444/foreman-demo-app/actions/runs/${id}`;
const simRun = (id, sha, conclusion = 'success', extra = {}) => ({
  ...fx('run-43764834790.json'), id, head_sha: sha, status: 'completed', conclusion, ...extra,
});
// takes: counter-take step conclusions. Default for a passing test: the sabotage counter-take
// caught it (the test failed with the promised text removed) and there was no base build.
// Pass takes = null to simulate a run from the old workflow with no counter-take steps.
const job = (name, conclusion, testStep = conclusion, takes = { sabotage: 'success', base: 'skipped' }) => ({
  id: 77, name, conclusion, html_url: 'https://github.com/x',
  steps: [
    { name: 'Set up job', conclusion: 'success' },
    { name: 'Run npm ci', conclusion: testStep === 'skipped' ? 'failure' : 'success' },
    { name: 'Run criterion test', conclusion: testStep },
    ...(testStep === 'success' && takes
      ? [
        { name: 'Counter-take: sabotaged page', conclusion: takes.sabotage },
        ...(takes.api ? [{ name: 'Counter-take: mutated response', conclusion: takes.api }] : []),
        ...(takes.click ? [{ name: 'Counter-take: dead control', conclusion: takes.click }] : []),
        { name: 'Find base build', conclusion: 'success' },
        { name: 'Counter-take: base build', conclusion: takes.base },
      ]
      : []),
  ],
});
const check = async (id, routes, crit = criterion(), extraDeps = {}) => {
  const r = router({ ...realBase, ...routes });
  const v = await verifyEvidence('build-green', { url: runUrl(id) }, { fetch: r.fetch, ...extraDeps }, { criterion: crit });
  return { v, calls: r.calls };
};

test('criterion hash matches the demo repo header hash', () => {
  assert.equal(criterionHash(`  ${TEXT.replace(/ /g, '   ')} `), 'a2bbd5dbceed21a49440d04cd270c078525f1e57bd841e37709896c35d2f84ef');
});

test('REAL blocked run (billing lock, tests never ran) -> unverified, not rejected', async () => {
  for (const id of ['43764834790', '43764139646', '43764151867']) {
    const { v } = await check(id, {
      [`${REPO}/actions/runs/${id}`]: fx(`run-${id}.json`),
      [`${REPO}/actions/runs/${id}/jobs?per_page=100`]: fx('jobs-43764834790.json'),
    });
    assert.equal(v.status, 'unverified', id);
    assert.match(v.reason, /never ran.*infrastructure/);
    assert.equal(v.checkerVersion, 4);
  }
});

test('REAL successful nodejs run -> rejected: not the Foreman Verify workflow', async () => {
  const r = router({ 'https://api.github.com/repos/nodejs/node/actions/runs/43763424789': fx('run-nodejs-43763424789.json') });
  const crit = criterion({ approvedTest: { ...criterion().approvedTest, repo: 'nodejs/node' } });
  const v = await verifyEvidence('build-green', { url: 'https://github.com/nodejs/node/actions/runs/43763424789' }, { fetch: r.fetch }, { criterion: crit });
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /"Auto Start CI".*not the Foreman Verify workflow/);
});

test('run from another repo than the approved test -> rejected, no API calls', async () => {
  const r = router({});
  const v = await verifyEvidence('build-green', { url: 'https://github.com/nodejs/node/actions/runs/43763424789' }, { fetch: r.fetch }, { criterion: criterion() });
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /approved test lives in kd444\/foreman-demo-app/);
  assert.equal(r.calls.length, 0);
});

test('no approved test (or approval for an older version) -> unverified, no API calls', async () => {
  for (const crit of [criterion({ approvedTest: undefined }), criterion({ version: 2 })]) {
    const { v, calls } = await check('1', {}, crit);
    assert.equal(v.status, 'unverified');
    assert.match(v.reason, /No approved test/);
    assert.equal(calls.length, 0);
  }
  assert.equal(currentApproval(criterion({ version: 2 })), null);
});

test('SIMULATED green run on main -> verified', async () => {
  const { v, calls } = await check('900001', {
    [`${REPO}/actions/runs/900001`]: simRun(900001, MAIN),
    [`${REPO}/actions/runs/900001/jobs?per_page=100`]: { jobs: [job('discover criteria', 'success'), job(`verify C3 criterion:${HASH12}`, 'success')] },
  });
  assert.equal(v.status, 'verified', v.reason);
  assert.equal(v.reason, "C1 passed in Foreman Verify on f23b0e8, and failed with the criterion's promised text removed from the page");
  assert.equal(v.details.testBlobAtRun, APPROVED_BLOB);
  assert.equal(calls.length, 5);
});

test('job-level: C3 job green even if another criterion job failed the run -> verified', async () => {
  const { v } = await check('900002', {
    [`${REPO}/actions/runs/900002`]: simRun(900002, MAIN, 'failure'),
    [`${REPO}/actions/runs/900002/jobs?per_page=100`]: { jobs: [job('verify C4 criterion:aaaaaaaaaaaa', 'failure'), job(`verify C3 criterion:${HASH12}`, 'success')] },
  });
  assert.equal(v.status, 'verified');
});

test('SIMULATED buggy PR run, test step failed -> rejected, with freshness note', async () => {
  const { v } = await check('900003', {
    [`${REPO}/actions/runs/900003`]: simRun(900003, BUGGY, 'failure'),
    [`${REPO}/actions/runs/900003/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${HASH12}`, 'failure')] },
  });
  assert.equal(v.status, 'rejected');
  assert.equal(v.reason, 'C1 test FAILED in Foreman Verify on 74584cb (commit is 1 behind main)');
});

test('setup failed before the test step (npm ci) -> unverified', async () => {
  const { v } = await check('900004', {
    [`${REPO}/actions/runs/900004`]: simRun(900004, MAIN, 'failure'),
    [`${REPO}/actions/runs/900004/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${HASH12}`, 'failure', 'skipped')] },
  });
  assert.equal(v.status, 'unverified');
  assert.match(v.reason, /test step never ran/);
});

test('job green but no steps reported -> unverified', async () => {
  const { v } = await check('900005', {
    [`${REPO}/actions/runs/900005`]: simRun(900005, MAIN),
    [`${REPO}/actions/runs/900005/jobs?per_page=100`]: { jobs: [{ name: `verify C3 criterion:${HASH12}`, conclusion: 'success', steps: [] }] },
  });
  assert.equal(v.status, 'unverified');
});

test('SIMULATED green run on the tampered branch (REAL diff touches the test) -> rejected', async () => {
  const { v } = await check('900006', {
    [`${REPO}/actions/runs/900006`]: simRun(900006, TAMPERED),
    [`${REPO}/actions/runs/900006/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${HASH12}`, 'success')] },
  });
  assert.equal(v.status, 'rejected');
  // The approved test may differ from main only if it is the exact version a person approved.
  assert.match(v.reason, /differs from the approved test/);
});

test('criterion text changed since the test was generated -> rejected (stale)', async () => {
  const edited = criterion({ text: `${TEXT} on mobile too` });
  edited.approvedTest = { ...edited.approvedTest };
  const { v } = await check('900007', {
    [`${REPO}/actions/runs/900007`]: simRun(900007, MAIN),
    [`${REPO}/actions/runs/900007/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${HASH12}`, 'success')] },
  }, edited);
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /different version of this criterion/);
});

test('test file at run commit differs from the approved blob -> rejected', async () => {
  const crit = criterion();
  crit.approvedTest = { ...crit.approvedTest, blobSha: '0000000000000000000000000000000000000000' };
  const { v } = await check('900008', {
    [`${REPO}/actions/runs/900008`]: simRun(900008, MAIN),
    [`${REPO}/actions/runs/900008/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${HASH12}`, 'success')] },
  }, crit);
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /differs from the approved test/);
});

test('wrong workflow path (a second workflow named Foreman Verify) -> rejected', async () => {
  const { v } = await check('900009', {
    [`${REPO}/actions/runs/900009`]: simRun(900009, MAIN, 'success', { path: '.github/workflows/fake.yml' }),
  });
  assert.equal(v.status, 'rejected');
});

test('in progress, rate limit, network error -> unverified', async () => {
  const a = await check('900010', { [`${REPO}/actions/runs/900010`]: simRun(900010, MAIN, null, { status: 'in_progress' }) });
  assert.equal(a.v.status, 'unverified');
  const b = await check('900011', { [`${REPO}/actions/runs/900011`]: 403 });
  assert.match(b.v.reason, /rate limit/);
  const fetch = async () => { throw new Error('socket hang up'); };
  const c = await verifyEvidence('build-green', { url: runUrl('1') }, { fetch }, { criterion: criterion() });
  assert.equal(c.status, 'unverified');
});

test('cache: second check asks GitHub only whether the commit is on main', async () => {
  const store = new Map();
  const cache = { get: async (k) => store.get(k), set: async (k, v) => { store.set(k, v); } };
  const routes = {
    [`${REPO}/actions/runs/900012`]: simRun(900012, MAIN),
    [`${REPO}/actions/runs/900012/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${HASH12}`, 'success')] },
  };
  const first = await check('900012', routes, criterion(), { cache });
  assert.equal(first.calls.length, 5);
  const second = await check('900012', routes, criterion(), { cache });
  assert.equal(second.v.status, 'verified');
  assert.equal(second.calls.length, 1);
  assert.match(second.calls[0], /\/compare\//);
  const expired = await check('900012', routes, criterion(), { cache, nowMs: () => Date.now() + 3601 * 1000 });
  assert.equal(expired.calls.length, 5);
});

test('approval reads the REAL main test file and pins its blob; wrong criterion text is refused', async () => {
  const r = router({ [REPO]: fx('repo.json'), [`${REPO}/contents/tests/foreman/C3.spec.ts?ref=main`]: fx(`contents-C3-${MAIN}.json`) });
  const ok = await fetchTestForApproval({ repo: 'kd444/foreman-demo-app', path: 'tests/foreman/C3.spec.ts' }, { text: TEXT }, { fetch: r.fetch });
  assert.equal(ok.blobSha, APPROVED_BLOB);
  assert.equal(ok.ref, 'main');
  // The approve screen shows exactly this file: the source of the blob being pinned.
  assert.match(ok.source, /^\/\/ foreman-criterion-hash: [0-9a-f]{64}/m);
  assert.equal(ok.error, undefined);
  const bad = await fetchTestForApproval({ repo: 'kd444/foreman-demo-app', path: 'tests/foreman/C3.spec.ts' }, { text: 'Something else' }, { fetch: r.fetch });
  assert.match(bad.error, /different criterion text/);
  assert.equal(bad.source, ok.source);
});

// The CI kit breaks whatever the criterion-text header says, so that header must be Jira's promise.
const HASH = criterionHash(TEXT);
const spec = (...lines) => `${lines.join('\n')}\nimport { test } from '@playwright/test';\n`;
const EASY = "After entering an email, the user sees 'Forgot your password?'";
const BAD_HEADERS = [
  ['right hash, easier promise', spec(`// foreman-criterion-hash: ${HASH}`, `// foreman-criterion-text: ${EASY}`), /different promise than the work item/],
  ['real text first, easier one last', spec(`// foreman-criterion-hash: ${HASH}`, `// foreman-criterion-text: ${TEXT}`, `// foreman-criterion-text: ${EASY}`), /more than once/],
  ['two hashes', spec(`// foreman-criterion-hash: ${HASH}`, `// foreman-criterion-hash: ${criterionHash(EASY)}`, `// foreman-criterion-text: ${TEXT}`), /more than once/],
  ['no text', spec(`// foreman-criterion-hash: ${HASH}`), /no foreman-criterion-text/],
  ['text only below the code', `${spec(`// foreman-criterion-hash: ${HASH}`)}// foreman-criterion-text: ${TEXT}\n`, /no foreman-criterion-text/],
];

test('a test whose header names another promise is refused at approval and as proof', async () => {
  const contents = (source) => ({ sha: APPROVED_BLOB, content: Buffer.from(source).toString('base64'), encoding: 'base64' });
  const run = (source) => check('900090', {
    [`${REPO}/actions/runs/900090`]: simRun(900090, MAIN),
    [`${REPO}/actions/runs/900090/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${HASH12}`, 'success')] },
    [`${REPO}/contents/tests/foreman/C3.spec.ts?ref=${MAIN}`]: contents(source),
  });
  const approve = (source) => fetchTestForApproval({ repo: 'kd444/foreman-demo-app', path: 'tests/foreman/C3.spec.ts', ref: 'main' }, { text: TEXT },
    { fetch: router({ [`${REPO}/contents/tests/foreman/C3.spec.ts?ref=main`]: contents(source) }).fetch });
  for (const [name, source, why] of BAD_HEADERS) {
    const { v } = await run(source);
    assert.equal(v.status, 'rejected', name);
    assert.match(v.reason, why, name);
    const a = await approve(source);
    assert.match(a.error, why, name);
    assert.equal(a.source, source, name);
  }
  const good = spec(`// foreman-criterion-hash: ${HASH}`, `// foreman-criterion-text:   ${TEXT.replace(/ /g, '  ')}`);
  assert.equal((await run(good)).v.status, 'verified');
  assert.equal((await approve(good)).error, undefined);
});

test('readiness: build-green verified by the old (v1) checker no longer counts', () => {
  const c = buildContract('X-1', [{ text: 'CI green', proofRule: 'build-green' }, { text: 'PR', proofRule: 'pr-merged' }], {});
  c.evidence.C1 = { criterionVersion: 1, verification: { status: 'verified', checker: 'build-green' } };
  c.evidence.C2 = { criterionVersion: 1, verification: { status: 'verified', checker: 'pr-merged' } };
  const r = readiness(c);
  assert.deepEqual(r.unverified.map((x) => x.id), ['C1']);
  assert.match(r.unverified[0].reason, /older, weaker checker/);
  assert.equal(r.proven, 1);
});

// ---- Counter-takes (HOLLOW proof), build-green v3 ----
const LOG_URL = `${REPO}/actions/jobs/77/logs`;
const greenRun = (id, takes, extra = {}) => ({
  [`${REPO}/actions/runs/${id}`]: simRun(id, MAIN),
  [`${REPO}/actions/runs/${id}/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${HASH12}`, takes && Object.values(takes).includes('failure') ? 'failure' : 'success', 'success', takes)] },
  ...extra,
});

test('old workflow run with no counter-take steps -> unverified, never proven', async () => {
  const { v } = await check('910001', greenRun(910001, null));
  assert.equal(v.status, 'unverified');
  assert.match(v.reason, /never tried to make the test fail/);
});

test('both counter-takes skipped (no quoted text, no base build) -> unverified', async () => {
  const { v } = await check('910002', greenRun(910002, { sabotage: 'skipped', base: 'skipped' }));
  assert.equal(v.status, 'unverified');
  assert.match(v.reason, /quote the on-screen text/);
});

test('base counter-take caught too -> verified, reason names both', async () => {
  const { v } = await check('910003', greenRun(910003, { sabotage: 'success', base: 'success' }));
  assert.equal(v.status, 'verified');
  assert.match(v.reason, /removed from the page and on the code from before the test was written/);
});

test('sabotage counter-take failed with FOREMAN-HOLLOW in the log -> rejected HOLLOW, blocks Done as hollow', async () => {
  const log = '2026-11-28T10:00:00.000Z Sabotaged: removed "Check your inbox" from every page.\n'
    + "2026-11-28T10:00:00.100Z FOREMAN-HOLLOW: C3 sabotage: the test still passed with the criterion's promised text removed from the page\n";
  const { v } = await check('910004', greenRun(910004, { sabotage: 'failure', base: 'skipped' }, { [LOG_URL]: { log } }), criterion(), { githubToken: 't' });
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /^HOLLOW: C1 test still passed with the criterion's promised text removed/);
  assert.deepEqual(v.details.hollow, { mode: 'sabotage', step: 'Counter-take: sabotaged page' });

  const c = buildContract('FMN-6', [{ text: TEXT, proofRule: 'build-green' }], { accountId: 'a' });
  c.evidence.C1 = { criterionVersion: 1, verification: v };
  const r = readiness(c);
  assert.equal(r.ready, false);
  assert.equal(r.hollow.length, 1);
  assert.equal(r.rejected.length, 0);
});

test('counter-take failed but the log says it errored (not hollow) -> unverified', async () => {
  const log = 'FOREMAN-COUNTER-TAKE-ERROR: C3 sabotage: the test never ran (exit 1).\n';
  const { v } = await check('910005', greenRun(910005, { sabotage: 'failure', base: 'skipped' }, { [LOG_URL]: { log } }), criterion(), { githubToken: 't' });
  assert.equal(v.status, 'unverified');
  assert.match(v.reason, /could not run/);
});

test('counter-take failed and no token to read the log -> unverified, never proven or hollow', async () => {
  const { v } = await check('910006', greenRun(910006, { sabotage: 'failure', base: 'skipped' }));
  assert.equal(v.status, 'unverified');
});

test('sabotage caught but base step failed (old workflow: test also passed on old code) -> still verified; base never blocks', async () => {
  const r = greenRun(910007, { sabotage: 'success', base: 'failure' });
  r[`${REPO}/actions/runs/910007/jobs?per_page=100`].jobs[0].conclusion = 'failure';
  const { v } = await check('910007', r);
  assert.equal(v.status, 'verified', v.reason);
  assert.doesNotMatch(v.reason, /code from before/);
});

test('base caught but sabotage skipped -> unverified (base alone never proves)', async () => {
  const { v } = await check('910008', greenRun(910008, { sabotage: 'skipped', base: 'success' }));
  assert.equal(v.status, 'unverified');
});

test('integrity check step failed -> unverified even if everything passed', async () => {
  const r = greenRun(910009, { sabotage: 'success', base: 'skipped' });
  r[`${REPO}/actions/runs/910009/jobs?per_page=100`].jobs[0].steps.push({ name: 'Integrity check', conclusion: 'failure' });
  const { v } = await check('910009', r);
  assert.equal(v.status, 'unverified');
  assert.match(v.reason, /workspace changed/);
});

// ---- API promises: the mutated-response counter-take ----
const API_LOG_HOLLOW = '2026-11-29T20:04:36.1720104Z FOREMAN-API-MUTATION: C7 POST /api/refund $.refundedCents 2000 -> 4001\n'
  + "2026-11-29T20:04:36.1722923Z FOREMAN-HOLLOW: C7 api: the test still passed with the API's promised value changed\n";
const API_LOG_CAUGHT = '2026-11-29T20:04:52.8332189Z FOREMAN-API-MUTATION: C7 POST /api/refund $.refundedCents 2000 -> 4001\n'
  + '2026-11-29T20:04:52.8341061Z FOREMAN-COUNTER-TAKE-CAUGHT: C7 api: the test failed as it should with POST /api/refund $.refundedCents changed to 4001: Error: expect(received).toBe(expected)\n';

test('API test that only checks status, with the promised value changed and still passing -> HOLLOW (api)', async () => {
  const { v } = await check('920001', greenRun(920001, { sabotage: 'skipped', api: 'failure', base: 'skipped' }, { [LOG_URL]: { log: API_LOG_HOLLOW } }), criterion(), { githubToken: 't' });
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /^HOLLOW: C1 test still passed with the API's promised value changed/);
  assert.deepEqual(v.details.hollow, { mode: 'api', step: 'Counter-take: mutated response' });
  assert.deepEqual(v.details.apiMutation, { method: 'POST', path: '/api/refund', jsonPath: '$.refundedCents', from: '2000', to: '4001' });
});

test('API test that checks the value -> verified; the reason names the API change', async () => {
  const { v } = await check('920002', greenRun(920002, { sabotage: 'skipped', api: 'success', base: 'success' }, { [LOG_URL]: { log: API_LOG_CAUGHT } }), criterion(), { githubToken: 't' });
  assert.equal(v.status, 'verified');
  assert.match(v.reason, /failed with the API's promised value changed/);
  assert.equal(v.details.apiMutation.to, '4001');
});

test('page sabotage caught but API change survived -> HOLLOW: every counter-take that applies must catch it', async () => {
  const { v } = await check('920003', greenRun(920003, { sabotage: 'success', api: 'failure', base: 'skipped' }, { [LOG_URL]: { log: API_LOG_HOLLOW } }), criterion(), { githubToken: 't' });
  assert.equal(v.status, 'rejected');
  assert.equal(v.details.hollow.mode, 'api');
});

test('both page and API counter-takes caught -> verified, reason names both', async () => {
  const { v } = await check('920004', greenRun(920004, { sabotage: 'success', api: 'success', base: 'skipped' }, { [LOG_URL]: { log: API_LOG_CAUGHT } }), criterion(), { githubToken: 't' });
  assert.equal(v.status, 'verified');
  assert.match(v.reason, /removed from the page and with the API's promised value changed/);
});

test('a re-run started from Jira is titled "Foreman Verify <id>" and is judged normally', async () => {
  const routes = greenRun(930001, { sabotage: 'success', base: 'success' });
  routes[`${REPO}/actions/runs/930001`] = simRun(930001, MAIN, 'success', { name: 'Foreman Verify FMN-44-C1-mx2rwdbgh2oz' });
  const { v } = await check('930001', routes);
  assert.equal(v.status, 'verified');
});

test('another workflow that borrows the Foreman Verify name is still rejected', async () => {
  const routes = greenRun(930002, { sabotage: 'success', base: 'success' });
  routes[`${REPO}/actions/runs/930002`] = simRun(930002, MAIN, 'success', { name: 'Foreman Verify', path: '.github/workflows/fake.yml' });
  const { v } = await check('930002', routes);
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /not the Foreman Verify workflow/);
});

// The tampered commit's compare touches tests/foreman/C3.spec.ts (fixture), the approved test's path.
// It reaches the blob check, which rejects it as normal proof; as a trial of that file it passes on.
test('trial mode: the test under trial may differ from main; as normal proof the same commit is rejected', async () => {
  const routes = { ...realBase, ...greenRun(940002, { sabotage: 'success', base: 'skipped' }) };
  routes[`${REPO}/actions/runs/940002`] = simRun(940002, TAMPERED);
  const url = runUrl(940002);
  const asProof = await verifyEvidence('build-green', { url }, { fetch: router(routes).fetch }, { criterion: criterion() });
  assert.equal(asProof.status, 'rejected');
  assert.match(asProof.reason, /differs from the approved test/);
  const asTrial = await verifyEvidence('build-green', { url }, { fetch: router(routes).fetch }, { criterion: criterion(), trialTestPath: 'tests/foreman/C3.spec.ts' });
  assert.doesNotMatch(asTrial.reason, /protected Foreman files/);
  const otherTrial = await verifyEvidence('build-green', { url }, { fetch: router(routes).fetch }, { criterion: criterion(), trialTestPath: 'tests/foreman/C9.spec.ts' });
  assert.equal(otherTrial.status, 'rejected');
});

test('a skipped test (test.fixme from a healer) is HOLLOW with its own reason', async () => {
  const log = '2026-11-30T10:00:00.000Z Sabotaged "Check your inbox": test did not run; sabotage script ran on 0 page(s), phrase still visible on 0.\n'
    + '2026-11-30T10:00:00.100Z FOREMAN-HOLLOW: C3 sabotage: the test is skipped (test.skip or test.fixme), so it passes whatever the app does\n';
  const { v } = await check('910099', greenRun(910099, { sabotage: 'failure', base: 'skipped' }, { [LOG_URL]: { log } }), criterion(), { githubToken: 't' });
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /^HOLLOW: C1 test is skipped \(test\.skip or test\.fixme\), so it can never fail/);
  assert.equal(v.details.hollow.skipped, true);
});

// The approved test's own path is the only test file let through to the blob check; anything else
// that controls the run still fails tamper check 1.
test('a branch that also changes playwright.config.ts is rejected even when the test is the approved one', async () => {
  const cmp = fx(`compare-${TAMPERED}.json`);
  const withConfig = { ...cmp, files: [...(cmp.files || []), { filename: 'playwright.config.ts', status: 'modified' }] };
  const { v } = await check('950001', {
    [`${REPO}/actions/runs/950001`]: simRun(950001, TAMPERED),
    [`${REPO}/actions/runs/950001/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${HASH12}`, 'success')] },
    [`${REPO}/compare/main...${TAMPERED}`]: withConfig,
  });
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /protected Foreman files vs main: playwright\.config\.ts/);
});

// ---- Real-team fixes (Dec 14) ----
import { negativePromise } from '../src/verify/github.js';

test('negative promises are recognised; positive ones are not', () => {
  for (const t of ["Non-admins don't see 'Delete project'", "The banner is hidden after dismissing", "The cart never shows 'Out of stock' for in-stock items", "Guests cannot see 'Admin'"]) assert.equal(negativePromise(t), true, t);
  for (const t of [TEXT, "After applying SAVE20 the order total reads '$80.00'", "Notice reads 'Saved'"]) assert.equal(negativePromise(t), false, t);
});

test('a negative promise whose test survives the erase is INCONCLUSIVE, never HOLLOW', async () => {
  const NEG = "Non-admins don't see 'Delete project'";
  const h = criterionHash(NEG);
  const source = `// foreman-criterion-hash: ${h}\n// foreman-criterion-text: ${NEG}\nimport { test, expect } from '@playwright/test';\n`;
  const log = "2026-11-28T10:00:00.100Z FOREMAN-HOLLOW: C3 sabotage: the test still passed with the criterion's promised text removed from the page\n";
  const routes = {
    [`${REPO}/actions/runs/910090`]: simRun(910090, MAIN),
    [`${REPO}/actions/runs/910090/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${h.slice(0, 12)}`, 'failure', 'success', { sabotage: 'failure', base: 'skipped' })] },
    [`${REPO}/contents/tests/foreman/C3.spec.ts?ref=${MAIN}`]: { sha: APPROVED_BLOB, content: Buffer.from(source).toString('base64'), encoding: 'base64' },
    [LOG_URL]: { log },
  };
  const { v } = await check('910090', routes, criterion({ text: NEG }), { githubToken: 't' });
  assert.equal(v.status, 'unverified', v.reason);
  assert.match(v.reason, /^INCONCLUSIVE: C1 promises something is absent/);
  assert.equal(v.details.hollow, undefined);
});

test("a brand-new sibling criterion test on the branch doesn't reject this criterion's run", async () => {
  const cmp = fx(`compare-${TAMPERED}.json`);
  const base = { ...cmp, files: [...(cmp.files || []), { filename: 'tests/foreman/C9.spec.ts', status: 'added' }] };
  const routes = (c) => ({
    [`${REPO}/actions/runs/950002`]: simRun(950002, TAMPERED),
    [`${REPO}/actions/runs/950002/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${HASH12}`, 'success')] },
    [`${REPO}/compare/main...${TAMPERED}`]: c,
  });
  const { v } = await check('950002', routes(base));
  assert.doesNotMatch(v.reason, /protected Foreman files.*C9/);
  // Changing (not adding) another criterion's approved test is still tampering.
  const modified = { ...cmp, files: [...(cmp.files || []), { filename: 'tests/foreman/C9.spec.ts', status: 'modified' }] };
  const { v: v2 } = await check('950002', routes(modified));
  assert.equal(v2.status, 'rejected');
  assert.match(v2.reason, /protected Foreman files vs main: .*C9\.spec\.ts/);
});

// ---- Dead-control promises: the button the criterion names is made to do nothing ----
test('test still passes with the promised button doing nothing -> HOLLOW (click)', async () => {
  const log = "2026-12-14T10:00:00.0000000Z FOREMAN-HOLLOW: C1 click: the test still passed with the \"Clear completed\" button doing nothing\n";
  const { v } = await check('930001', greenRun(930001, { sabotage: 'skipped', click: 'failure', base: 'skipped' }, { [LOG_URL]: { log } }), criterion(), { githubToken: 't' });
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /^HOLLOW: C1 test still passed with the promised button doing nothing/);
  assert.deepEqual(v.details.hollow, { mode: 'click', step: 'Counter-take: dead control' });
});
test('test fails with the promised button doing nothing -> not hollow', async () => {
  const { v } = await check('930002', greenRun(930002, { sabotage: 'skipped', click: 'success', base: 'skipped' }), criterion(), { githubToken: 't' });
  assert.notEqual(v.status, 'rejected');
  assert.equal(v.details.hollow, undefined);
});

test('an attack that errored keeps the kit\'s own reason, so triage can name it', async () => {
  const log = '2026-11-28T10:00:00.100Z FOREMAN-COUNTER-TAKE-ERROR: C3 sabotage: "$80.00": the sabotage script never ran on the page\n';
  const routes = {
    [`${REPO}/actions/runs/910091`]: simRun(910091, MAIN),
    [`${REPO}/actions/runs/910091/jobs?per_page=100`]: { jobs: [job(`verify C3 criterion:${HASH12}`, 'failure', 'success', { sabotage: 'failure', base: 'skipped' })] },
    [LOG_URL]: { log },
  };
  const { v } = await check('910091', routes, undefined, { githubToken: 't' });
  assert.equal(v.status, 'unverified', v.reason);
  assert.match(v.details.inconclusive.message, /sabotage script never ran/);
});
