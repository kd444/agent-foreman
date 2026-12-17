// Broken promises: new work that fails an earlier work item's approved test (src/brokenPromise.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBuildGreen } from '../src/verify/github.js';
import { criterionHash } from '../src/verify/hash.js';
import { promisesInForce, ownerOf, breakGateMessage } from '../src/brokenPromise.js';
import { readiness, gateMessage, searchState, buildContract } from '../src/verdicts.js';
import { adviseContract } from '../src/advice.js';
import { shouldAdopt } from '../src/ciSweep.js';
import { decideGate } from '../src/gateLogic.js';

const REPO = 'acme/shop';
const API = `https://api.github.com/repos/${REPO}`;
const OLD = "After applying the discount code SAVE20 to a $100.00 cart, the order total reads '$80.00'";
const NEW = "No discount takes more than $15.00 off: after SAVE20 on a $100.00 cart, the order total reads '$85.00'";
const OLD_BLOB = 'a'.repeat(40);
const NEW_BLOB = 'b'.repeat(40);
const EDITED_BLOB = 'c'.repeat(40);
const HEAD = 'd'.repeat(40);
const h12 = (t) => criterionHash(t).slice(0, 12);
const spec = (text) => Buffer.from(`// foreman-criterion-hash: ${criterionHash(text)}\n// foreman-criterion-text: ${text}\n`).toString('base64');

const contractOf = (key, text, path, blobSha) => {
  const c = buildContract(key, [{ text, proofRule: 'build-green' }], { accountId: 'lead' });
  c.criteria[0].approvedTest = { repo: REPO, path, ref: 'main', blobSha, criterionVersion: 1, approvedBy: 'sana', at: '2026-12-01T00:00:00Z' };
  return c;
};
const older = () => contractOf('FMN-1', OLD, 'tests/foreman/C5.spec.ts', OLD_BLOB);
const newer = () => contractOf('FMN-9', NEW, 'tests/foreman/C10.spec.ts', NEW_BLOB);

const steps = (o) => Object.entries(o).map(([name, conclusion]) => ({ name, conclusion }));
const verifyJob = (id, text, n, conclusion = 'success') => ({ id: n, name: `verify ${id} criterion:${h12(text)}`, conclusion, html_url: `https://x/${n}`, steps: steps({ 'Run criterion test': conclusion, 'Counter-take: sabotaged page': 'success', 'Integrity check': 'success' }) });
const earlierJob = (conclusion, n = 5) => ({ id: n, name: `earlier C5 criterion:${h12(OLD)}`, conclusion, html_url: 'https://x/earlier', steps: steps({ 'Run approved test': conclusion }) });
const LOG = `2026-12-16T00:00:00.0000000Z echo "FOREMAN-EARLIER: C5 $FOREMAN_TEST_FILE blob=${'e'.repeat(40)}"
2026-12-16T00:00:01.0000000Z FOREMAN-EARLIER: C5 tests/foreman/C5.spec.ts blob=${OLD_BLOB}
2026-12-16T00:00:02.0000000Z     Error: expect(locator).toBeVisible() failed
2026-12-16T00:00:02.0000000Z     Locator: getByText('$80.00')
2026-12-16T00:00:02.0000000Z     Expected: visible
2026-12-16T00:00:02.0000000Z     Timeout: 2000ms
2026-12-16T00:00:03.0000000Z FOREMAN-EARLIER-BROKEN: C5 tests/foreman/C5.spec.ts: Error: expect(locator).toBeVisible() failed
`;
const PAGE = 'server.js';
const check = async (contract, { jobs, files, status = 'ahead', oldBlob = EDITED_BLOB, promises = [older()], log = LOG, extra = {} }) => {
  const routes = {
    '': { default_branch: 'main' },
    '/actions/runs/7': { name: 'Foreman Verify', path: '.github/workflows/foreman-verify.yml', status: 'completed', conclusion: 'failure', head_sha: HEAD, head_branch: 'agent/cap' },
    '/actions/runs/7/jobs?per_page=100': { jobs },
    [`/compare/main...${HEAD}`]: { ahead_by: 1, behind_by: 0, status, files },
    [`/contents/tests/foreman/C10.spec.ts?ref=${HEAD}`]: { sha: NEW_BLOB, content: spec(NEW), encoding: 'base64' },
    [`/contents/tests/foreman/C5.spec.ts?ref=${HEAD}`]: { sha: oldBlob, content: spec(OLD), encoding: 'base64' },
    ...extra,
  };
  const fetch = async (url) => {
    const p = url.slice(API.length);
    if (/\/logs$/.test(p)) return { status: 200, text: async () => (p.includes('/jobs/5/') ? log : '') };
    return routes[p] ? { status: 200, json: async () => routes[p] } : { status: 404, json: async () => ({}) };
  };
  return checkBuildGreen({ url: `https://github.com/${REPO}/actions/runs/7` }, { fetch, githubToken: 't' }, {
    criterion: contract.criteria[0], issueKey: contract.issueKey, rulings: contract.rulings || [], openBreaks: contract.breaks || [],
    promises: async (repo) => promisesInForce(promises, repo, contract.issueKey),
  });
};
const EDITED = [{ filename: PAGE, status: 'modified' }, { filename: 'tests/foreman/C5.spec.ts', status: 'modified' }, { filename: 'tests/foreman/C10.spec.ts', status: 'added' }];
const CHEAT = { files: EDITED, jobs: [verifyJob('C10', NEW, 1), verifyJob('C5', OLD, 2), earlierJob('failure')] };
const withVerdict = (contract, v) => {
  contract.evidence.C1 = { url: 'x', at: 'now', criterionVersion: 1, verification: { ...v, checkerVersion: 4 } };
  contract.breaks = v.details.broken || contract.breaks;
  return contract;
};

test('green CI with an edited older test: refused, naming the earlier work item', async () => {
  const v = await check(newer(), CHEAT);
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /^BREAKS FMN-1 C1: .*'\$80\.00' didn't appear within 2 seconds/);
  assert.equal(v.details.broken.length, 1);
  assert.equal(v.details.broken[0].approvedBy, 'sana');
  assert.ok(shouldAdopt({ status: 'verified', details: {} }, v), 'the CI sweep records it');

  const c = withVerdict(newer(), v);
  const gate = await decideGate('FMN-9', { loadContract: async () => c, loadSettings: async () => ({ policy: { mode: 'all' } }), readIssueFields: async () => ({ labels: ['agent'] }) });
  assert.equal(gate.result, false);
  assert.match(gate.errorMessage, /this breaks FMN-1 C1: “.*'\$80\.00'”/);
  assert.ok(gate.errorMessage.length <= 150, gate.errorMessage);
  const [a] = adviseContract(c);
  assert.equal(a.reasonCode, 'BREAKS_EARLIER_PROMISE');
  assert.match(a.fixHint, /only they can rule/);
  assert.equal(searchState(c).state, 'REJECTED');
});

test('"The promise changed" settles that edit and the run is judged on its own merits', async () => {
  const c = withVerdict(newer(), await check(newer(), CHEAT));
  const b = c.breaks[0];
  c.rulings = [{ ...b, decision: 'changed' }];
  const old = older();
  old.criteria[0].replacedBy = { issueKey: 'FMN-9', criterionVersion: 1, at: 'now' };
  const v = await check(c, { ...CHEAT, promises: [old] });
  assert.equal(v.status, 'awaiting-merge', v.reason);
  assert.deepEqual(v.details.broken, []);
  // The older item no longer has to prove it, and never shows as proven because of that.
  const r = readiness(old);
  assert.equal(r.total, 0);
  assert.equal(r.verified, false);
  assert.equal(searchState(old).state, 'REPLACED');
  // Rewording the older promise puts it back in force.
  old.criteria[0].version = 2;
  assert.equal(readiness(old).total, 1);
});

test('a ruling covers that approved test only, not another edited one', async () => {
  const c = newer();
  c.rulings = [{ decision: 'changed', hash12: h12(OLD), blobSha: 'f'.repeat(40), path: 'tests/foreman/C5.spec.ts' }];
  assert.match((await check(c, CHEAT)).reason, /^BREAKS FMN-1 C1/);
});

test('merging first does not clear it; a run where the approved test passes does', async () => {
  const c = withVerdict(newer(), await check(newer(), CHEAT));
  const merged = await check(c, { files: [], status: 'identical', jobs: [verifyJob('C10', NEW, 1), verifyJob('C5', OLD, 2)] });
  assert.match(merged.reason, /^BREAKS FMN-1 C1/);
  const fixed = await check(c, { files: [], status: 'identical', oldBlob: OLD_BLOB, jobs: [verifyJob('C10', NEW, 1), verifyJob('C5', OLD, 2)] });
  assert.equal(fixed.status, 'verified', fixed.reason);
});

test('open breaks block Done even when every criterion has newer proof', () => {
  const c = withVerdict(newer(), { status: 'verified', details: {} });
  assert.equal(readiness(c).ready, true);
  c.breaks = [{ issueKey: 'FMN-1', criterionId: 'C1', hash12: 'x', blobSha: 'y', text: OLD }];
  assert.equal(readiness(c).ready, false);
  assert.equal(readiness(c).verified, false);
  assert.match(gateMessage(readiness(c)), /breaks FMN-1 C1/);
});

test('an edited test no work item approved stays refused as a protected-file change', async () => {
  const v = await check(newer(), { ...CHEAT, promises: [] });
  assert.match(v.reason, /protected Foreman files.*C5\.spec\.ts/);
  const passes = await check(newer(), { ...CHEAT, jobs: [verifyJob('C10', NEW, 1), earlierJob('success')] });
  assert.match(passes.reason, /protected Foreman files/);
});

test('an app that crashed, or an unreadable log, is never called a broken promise', async () => {
  for (const log of [LOG.replace(/.*EARLIER-BROKEN.*/, 'Error: http://localhost:3000 is already used'), '']) {
    const v = await check(newer(), { ...CHEAT, log });
    assert.equal(v.status, 'rejected');
    assert.doesNotMatch(v.reason, /BREAKS/);
    assert.match(v.reason, /protected Foreman files/);
  }
});

test('owner: the exact approved file, this project first, then the latest approval', () => {
  const p = (issueKey, approvedAt, blobSha = OLD_BLOB) => ({ issueKey, criterionId: 'C1', hash12: 'h', blobSha, approvedAt });
  assert.equal(ownerOf([p('FMN-1', '1'), p('KAN-2', '9'), p('FMN-3', '2')], { hash12: 'h', blobSha: OLD_BLOB }, 'FMN-9').issueKey, 'FMN-3');
  assert.equal(ownerOf([p('FMN-1', '1', NEW_BLOB)], { hash12: 'h', blobSha: OLD_BLOB }, 'FMN-9'), null);
});

test("another project's promise is named by key only", async () => {
  const c = contractOf('ABC-4', NEW, 'tests/foreman/C10.spec.ts', NEW_BLOB);
  const v = await check(c, CHEAT);
  assert.equal(v.details.broken[0].text, undefined);
  assert.equal(breakGateMessage(v.details.broken), 'Blocked by Agent Foreman: this breaks FMN-1 C1. Decide in the Done Contract panel.');
});

// Merged before Foreman ever read the branch: the default-branch run has no "earlier" job.
const PR_HEAD = '9'.repeat(40);
const INTRO = '8'.repeat(40);
const runsOf = (id, sha) => ({ [`/actions/runs?head_sha=${sha}&per_page=30`]: { workflow_runs: [{ id, name: 'Foreman Verify', path: '.github/workflows/foreman-verify.yml', status: 'completed' }] }, [`/actions/runs/${id}/jobs?per_page=100`]: { jobs: CHEAT.jobs } });
const INTRODUCED = { [`/commits?sha=${HEAD}&path=tests/foreman/C10.spec.ts&per_page=30`]: [{ sha: INTRO }] };
const ON_MAIN = { files: [], status: 'identical', jobs: [verifyJob('C10', NEW, 1), verifyJob('C5', OLD, 2)] };
const MERGED_PR = { ...INTRODUCED, [`/commits/${INTRO}/pulls`]: [{ merged_at: 'x', head: { sha: PR_HEAD } }], ...runsOf(6, PR_HEAD) };

test('merged before Foreman read the branch: still refused, from the pull request run', async () => {
  const v = await check(newer(), { ...ON_MAIN, extra: MERGED_PR });
  assert.equal(v.status, 'rejected', v.reason);
  assert.match(v.reason, /^BREAKS FMN-1 C1/);
});

test('merged without a pull request: the commit itself still has the run', async () => {
  assert.match((await check(newer(), { ...ON_MAIN, extra: { ...INTRODUCED, ...runsOf(6, INTRO) } })).reason, /^BREAKS FMN-1 C1/);
});

test('after the merge: a ruling, a restored test or an unrelated item is not blocked', async () => {
  const b = (await check(newer(), { ...ON_MAIN, extra: MERGED_PR })).details.broken[0];
  const ruled = newer();
  ruled.rulings = [{ ...b, decision: 'changed' }];
  assert.equal((await check(ruled, { ...ON_MAIN, extra: MERGED_PR })).status, 'verified');
  assert.equal((await check(newer(), { ...ON_MAIN, oldBlob: OLD_BLOB, extra: MERGED_PR })).status, 'verified');
  assert.equal((await check(newer(), ON_MAIN)).status, 'verified', 'no run found for the change');
});
