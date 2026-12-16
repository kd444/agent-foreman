import test from 'node:test';
import assert from 'node:assert/strict';
import { pickRun, shouldAdopt, sweepCi, watched, ciActor } from '../src/ciSweep.js';
import { approverConflict } from '../src/trust.js';

const run = (id, branch, at, extra = {}) => ({ id, name: 'Foreman Verify', status: 'completed', head_branch: branch, created_at: at, html_url: `https://github.com/o/r/actions/runs/${id}`, display_title: 'Foreman Verify', ...extra });
const base = { issueKey: 'FMN-57', criterionId: 'C1', defaultBranch: 'main' };

test('ci sweep: newest main run wins; a branch run counts only if it names the work item as a whole key', () => {
  const runs = [run(1, 'main', '2026-12-10T00:00:00Z'), run(2, 'main', '2026-12-12T00:00:00Z'), run(3, 'FMN-57-fix', '2026-12-13T00:00:00Z'), run(4, 'other', '2026-12-14T00:00:00Z')];
  assert.equal(pickRun(runs, base).id, 2);
  assert.equal(pickRun([runs[2], runs[3]], base).id, 3);
  assert.equal(pickRun([runs[3]], base), null);
  assert.equal(pickRun([run(5, 'fmn-570-fix', '2026-12-14T00:00:00Z')], base), null, 'FMN-570 is not FMN-57');
  assert.equal(pickRun([run(6, 'feature/fmn-57', '2026-12-14T00:00:00Z')], base).id, 6);
});

test('ci sweep: skips the current proof, runs at or below the high-water mark, unfinished runs and other workflows', () => {
  const ev = { at: '2026-12-12T00:00:00Z', verification: { status: 'rejected', details: { runId: '2' } } };
  const runs = [run(2, 'main', '2026-12-13T00:00:00Z'), run(1, 'main', '2026-12-11T00:00:00Z'), run(5, 'main', '2026-12-14T00:00:00Z', { status: 'in_progress' }), run(6, 'main', '2026-12-14T00:00:00Z', { name: 'CI' }), run(7, 'main', '2026-12-15T00:00:00Z')];
  assert.equal(pickRun(runs, { ...base, ev, mark: 7 }), null);
  assert.equal(pickRun(runs, { ...base, ev }).id, 7);
});

test('ci sweep: a newer run created before the last adoption is still picked up (run ids, not clocks)', () => {
  // R1 adopted at 10:05; R2 was created at 10:03 but finished later.
  const ev = { at: '2026-12-14T10:05:00Z', verification: { status: 'rejected', reason: 'C1 test FAILED in x', details: { runId: '100' } } };
  assert.equal(pickRun([run(101, 'main', '2026-12-14T10:03:00Z')], { ...base, ev }).id, 101);
});

test('ci sweep: never walks back to an older run once a newer one was seen', () => {
  assert.equal(pickRun([run(50, 'main', '2026-12-14T00:00:00Z')], { ...base, mark: 60 }), null);
});

test("ci sweep: a person's re-run of another criterion of this item isn't this criterion's proof", () => {
  const runs = [run(8, 'main', '2026-12-14T00:00:00Z', { event: 'workflow_dispatch', display_title: 'Foreman Verify FMN-57-C2-tmx2su0k' })];
  assert.equal(pickRun(runs, { ...base, criterionId: 'C2' }).id, 8);
  const dispatched = [run(8, 'main', '2026-12-14T00:00:00Z', { event: 'workflow_dispatch', display_title: 'Foreman Verify FMN-57-C2-tmx2su0k' })];
  assert.equal(pickRun(dispatched, base), null);
  const commit = [run(9, 'main', '2026-12-14T00:00:00Z', { event: 'push', display_title: 'FMN-57-C9-zz tidy up' })];
  assert.equal(pickRun(commit, base).id, 9, "a push run's commit title can't hide it");
});

test('ci sweep: once proven on main, only a main run can replace the proof', () => {
  const ev = { at: '2026-12-12T00:00:00Z', verification: { status: 'verified', details: { runId: '1', onDefaultBranch: true } } };
  assert.equal(pickRun([run(9, 'FMN-57-x', '2026-12-14T00:00:00Z')], { ...base, ev }), null);
  assert.equal(pickRun([run(10, 'main', '2026-12-14T00:00:00Z')], { ...base, ev }).id, 10);
});

test('ci sweep: only verdicts about the approved test are adopted', () => {
  assert.equal(shouldAdopt(null, { status: 'verified' }), true);
  assert.equal(shouldAdopt(null, { status: 'awaiting-merge' }), true);
  assert.equal(shouldAdopt({ status: 'verified' }, { status: 'rejected', reason: 'HOLLOW: C1 test still passed with the promise erased' }), true);
  assert.equal(shouldAdopt({ status: 'verified' }, { status: 'rejected', reason: 'C1 test FAILED in Foreman Verify on abc1234' }), true);
  assert.equal(shouldAdopt({ status: 'rejected', reason: 'HOLLOW: x' }, { status: 'rejected', reason: "Test file at the run's commit differs from the approved test" }), false);
  assert.equal(shouldAdopt(null, { status: 'rejected', reason: 'Run is from a/b, but the approved test lives in c/d' }), false);
  assert.equal(shouldAdopt({ status: 'verified' }, { status: 'unverified', reason: 'INCONCLUSIVE: x' }), false);
  assert.equal(shouldAdopt(null, { status: 'unverified', reason: 'INCONCLUSIVE: x' }), true);
  assert.equal(shouldAdopt(null, { status: 'unverified', reason: 'Criterion tests never ran (run concluded failure)' }), false);
});

test('ci sweep: a proof waiting for its merge is replaced only by the merged proof or its own branch', () => {
  const waiting = { status: 'awaiting-merge', details: { branch: 'FMN-57-fix' } };
  const failed = { status: 'rejected', reason: 'C1 test FAILED in Foreman Verify on abc1234' };
  assert.equal(shouldAdopt(waiting, failed, { head_branch: 'main' }), false, 'main without the fix is not news');
  assert.equal(shouldAdopt(waiting, { status: 'verified' }, { head_branch: 'main' }), true, 'merged and proven');
  assert.equal(shouldAdopt(waiting, failed, { head_branch: 'FMN-57-fix' }), true, 'the branch itself regressed');
});

test("ci sweep: pushing instead of pasting can't get around separation of duties", () => {
  const alice = { accountId: 'alice', via: 'mcp' };
  const swept = { actor: ciActor({ actor: alice }) };
  assert.equal(swept.actor.via, 'ci');
  assert.ok(approverConflict(swept, { accountId: 'alice' }, { separateApprover: true }), 'Alice still may not approve');
  assert.equal(approverConflict(swept, { accountId: 'bob' }, { separateApprover: true }), null);
  assert.equal(ciActor({ actor: { accountId: 'admin', via: 'admin-page' } }).accountId, null, 'demo history has no author');
  assert.equal(ciActor(null).accountId, null);
});

test('ci sweep: a stuck Re-run (nobody followed it for 15 minutes) no longer blocks the sweep', () => {
  const approval = { repo: 'o/r' };
  const now = Date.parse('2026-12-14T12:00:00Z');
  const c = (since) => ({ issueKey: 'FMN-1', criteria: [{ id: 'C1', proofRule: 'build-green' }], pendingRuns: { C1: { since } } });
  assert.equal(watched(c('2026-12-14T11:55:00Z'), () => approval, now).length, 0);
  assert.equal(watched(c('2026-12-14T11:40:00Z'), () => approval, now).length, 1);
});

const fakes = (contracts, over = {}) => {
  let listings = 0;
  const adopted = [];
  const marks = new Map();
  let cursor = 0;
  const deps = {
    contracts: async () => contracts,
    currentApproval: (c) => c.approvedTest,
    repoInfo: async () => { listings += 1; return { defaultBranch: 'main', runs: [run(11, 'main', '2026-12-14T00:00:00Z')] }; },
    check: async (c, cr) => (cr.id === 'C1' ? { status: 'verified', reason: 'ok' } : { status: 'rejected', reason: "Test file at the run's commit differs from the approved test" }),
    adopt: async (k, id) => { adopted.push(`${k}:${id}`); },
    markGet: async (k, id) => marks.get(`${k}:${id}`) || null,
    markSet: async (k, id, m) => { marks.set(`${k}:${id}`, m); },
    cursorGet: async () => cursor,
    cursorSet: async (n) => { cursor = n; },
    ...over,
  };
  return { deps, adopted, listings: () => listings, cursor: () => cursor };
};
const approval = { repo: 'o/r', blobSha: 'x', criterionVersion: 1 };
const contract = (key, ids) => ({ issueKey: key, evidence: {}, criteria: ids.map((id) => ({ id, version: 1, proofRule: 'build-green', approvedTest: approval })) });

test('ci sweep: end to end on fakes, one GitHub listing per repo, each run handled once', async () => {
  const f = fakes([contract('FMN-1', ['C1', 'C2'])]);
  const r = await sweepCi(f.deps);
  assert.equal(f.listings(), 1);
  assert.deepEqual(f.adopted, ['FMN-1:C1']);
  assert.equal(r.checked, 2);
  assert.equal(r.skipped.length, 1);
  assert.equal((await sweepCi(f.deps)).checked, 0, 'a run is checked once');
});

test('ci sweep: one failure is recorded and the sweep goes on; the failed run is retried next time', async () => {
  let fail = true;
  const f = fakes([contract('FMN-1', ['C1']), contract('FMN-2', ['C1'])], {
    check: async (c) => { if (c.issueKey === 'FMN-1' && fail) throw new Error('GitHub timed out'); return { status: 'verified', reason: 'ok' }; },
  });
  const r = await sweepCi(f.deps);
  assert.equal(r.errors.length, 1);
  assert.deepEqual(f.adopted, ['FMN-2:C1']);
  fail = false;
  await sweepCi(f.deps);
  assert.deepEqual(f.adopted, ['FMN-2:C1', 'FMN-1:C1']);
});

test('ci sweep: budget and deadline stop a sweep, and the next one starts where it stopped', async () => {
  const f = fakes([contract('FMN-1', ['C1']), contract('FMN-2', ['C1']), contract('FMN-3', ['C1'])], { check: async () => ({ status: 'verified', reason: 'ok' }) });
  const a = await sweepCi(f.deps, { budget: 2 });
  assert.equal(a.budgetSpent, true);
  assert.deepEqual(f.adopted, ['FMN-1:C1', 'FMN-2:C1']);
  await sweepCi(f.deps, { budget: 2 });
  assert.equal(f.adopted[2], 'FMN-3:C1', 'round robin, not the same first items every time');
  let t = 0;
  const g = fakes([contract('FMN-1', ['C1']), contract('FMN-2', ['C1'])], { now: () => t, check: async () => { t += 20000; return { status: 'verified', reason: 'ok' }; } });
  const d = await sweepCi(g.deps, { deadlineMs: 15000 });
  assert.equal(d.budgetSpent, true);
  assert.equal(d.checked, 1);
});

test('ci sweep: a slow merge run is not lost behind a faster branch run (separate marks)', () => {
  // Branch run 101 was adopted as AWAITING-MERGE; merge run 100 finishes later.
  const ev = { at: '2026-12-14T10:05:00Z', verification: { status: 'awaiting-merge', details: { runId: '101', branch: 'FMN-57-fix', onDefaultBranch: false } } };
  assert.equal(pickRun([run(100, 'main', '2026-12-14T10:00:00Z')], { ...base, ev, mark: { main: 0, branch: 101 } }).id, 100);
});

test('ci sweep: a run that keeps failing is given up after three sweeps', async () => {
  const f = fakes([contract('FMN-1', ['C1'])], { check: async () => { throw new Error('boom'); } });
  for (let i = 0; i < 3; i += 1) assert.equal((await sweepCi(f.deps)).errors.length, 1);
  assert.equal((await sweepCi(f.deps)).checked, 0);
});

test('ci sweep: storage keys stay inside the Forge key alphabet', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/contract.js', import.meta.url), 'utf8'));
  const body = src.match(/export const ciBranchKey = \(repo\) => (`[^`]+`)/)[1];
  const ciBranchKey = new Function('repo', `return ${body};`);
  const key = ciBranchKey('kd444/Foreman-Demo-App');
  assert.match(key, /^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/);
  assert.equal(key, 'ci-default-branch:kd444:foreman-demo-app');
});

test('ci sweep: tests approved by Load demo are left alone, a real approval on the same repo is not', async () => {
  const { isSeededApproval } = await import('../src/contract.js').catch(() => ({}));
  if (!isSeededApproval) return; // contract.js needs the Forge runtime in some setups
  assert.equal(isSeededApproval({ repo: 'kd444/foreman-demo-app', seeded: true, watchdog: null }), true);
  assert.equal(isSeededApproval({ repo: 'kd444/foreman-demo-app', watchdog: null }), true);
  assert.equal(isSeededApproval({ repo: 'kd444/foreman-demo-app', watchdog: { state: 'caught' } }), false);
  assert.equal(isSeededApproval({ repo: 'acme/shop', watchdog: null }), false);
  assert.equal(isSeededApproval(null), false);
});

// Push -> CI finishes -> a sweep sees the run -> a person approves the new test. The usual order.
const approvedLate = (evRun = 100) => {
  const c = { issueKey: 'FMN-1', criteria: [{ id: 'C1', version: 1, approvedTest: { repo: 'a/b', blobSha: 'OLD' } }],
    evidence: { C1: { at: '2026-01-02', criterionVersion: 1, verification: { status: 'rejected', reason: 'HOLLOW: x', details: { runId: evRun, branch: 'main', onDefaultBranch: true, approvedTestHash: 'OLD' } } } } };
  const st = { mark: null, adopted: [], checks: 0 };
  const deps = {
    contracts: async () => [c], currentApproval: (x) => x.approvedTest,
    repoInfo: async () => ({ defaultBranch: 'main', runs: [{ id: 101, status: 'completed', name: 'Foreman Verify', head_branch: 'main', html_url: 'r101' }] }),
    check: async (_, x) => { st.checks += 1; return x.approvedTest.blobSha === 'NEW' ? { status: 'verified' } : { status: 'rejected', reason: 'not the approved test' }; },
    adopt: async (i, k, u) => st.adopted.push(u), markGet: async () => st.mark, markSet: async (i, k, m) => { st.mark = m; },
  };
  return { c, st, deps };
};

test('ci sweep: a run that finished before its test was approved is still picked up after approval', async () => {
  const { c, st, deps } = approvedLate();
  await sweepCi(deps);
  assert.deepEqual(st.adopted, [], 'not the approved test yet');
  c.criteria[0].approvedTest = { repo: 'a/b', blobSha: 'NEW' };
  await sweepCi(deps);
  assert.deepEqual(st.adopted, ['r101']);
  await sweepCi(deps);
  assert.equal(st.checks, 2, 'and only once');
});

test('ci sweep: the old proof\'s own run id does not hide the new test\'s run', async () => {
  const { c, st, deps } = approvedLate(250); // the hollow proof came from a later run, e.g. on a branch
  c.criteria[0].approvedTest = { repo: 'a/b', blobSha: 'NEW' };
  await sweepCi(deps);
  assert.deepEqual(st.adopted, ['r101']);
});

test('ci sweep: for the same test, an older run is still never picked up', async () => {
  const { st, deps } = approvedLate(250);
  await sweepCi(deps);
  assert.equal(st.checks, 0);
});
