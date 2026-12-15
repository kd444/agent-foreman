// Try to fool Foreman: trial dispatch, live phases, and judging.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTrial, trialStatus, phaseOf, verdictOf, trialMenu, trialsKey, TRIAL_REPO } from '../src/trials.js';

const SAVE20 = { id: 'C1', version: 1, proofRule: 'build-green', text: "After applying the discount code SAVE20 to a $100.00 cart, the order total reads '$80.00'" };
const memory = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, m }; };
const clock = (t = '2026-11-30T10:00:00.000Z') => () => t;

test('the SAVE20 criterion offers three cheats and two fair plays; other criteria none', () => {
  const menu = trialMenu(SAVE20);
  assert.deepEqual(menu.map((o) => o.kind), ['cheat', 'cheat', 'cheat', 'fair', 'fair']);
  assert.ok(menu.every((o) => o.ref.startsWith('fool/')));
  assert.deepEqual(trialMenu({ ...SAVE20, text: 'Something else' }), []);
  assert.deepEqual(trialMenu({ ...SAVE20, proofRule: 'pr-merged' }), []);
});

test('startTrial dispatches the cheat branch for one criterion test, with a run id, and records it', async () => {
  const store = memory();
  let sent = null;
  const r = await startTrial({ issueKey: 'FMN-42', criterion: SAVE20, key: 'wrong-text', actor: { accountId: 'a1' } }, {
    store, now: clock(), dispatch: async (args) => { sent = args; return { ok: true, runId: args.runId }; },
  });
  assert.equal(r.ok, true);
  assert.equal(sent.repo, TRIAL_REPO);
  assert.equal(sent.ref, 'fool/wrong-message');
  assert.equal(sent.onlyTest, 'C5');
  assert.match(sent.runId, /^FMN-42-C1-T/);
  const saved = store.m.get(trialsKey('FMN-42', 'C1'));
  assert.equal(saved[0].phase, 'queued');
  assert.equal(saved[0].runIdSent, true);
  assert.equal((await startTrial({ issueKey: 'FMN-42', criterion: SAVE20, key: 'nope' }, { store, now: clock(), dispatch: async () => ({}) })).error.length > 0, true);
});

test('phaseOf follows the running step', () => {
  const job = (name) => ({ status: 'in_progress', steps: [{ name: 'Set up job', status: 'completed' }, { name, status: 'in_progress' }] });
  assert.equal(phaseOf(null), 'queued');
  assert.equal(phaseOf(job('Run npm ci')), 'setup');
  assert.equal(phaseOf(job('Run criterion test')), 'test');
  assert.equal(phaseOf(job('Counter-take: sabotaged page')), 'attack');
  assert.equal(phaseOf(job('Proof Reel')), 'reel');
  assert.equal(phaseOf({ status: 'completed', steps: [] }), 'reel', 'the job can finish before the run closes: not done until judged');
});

test('verdictOf maps the verifier result', () => {
  assert.equal(verdictOf({ status: 'rejected', details: { hollow: { mode: 'sabotage' } } }), 'HOLLOW');
  assert.equal(verdictOf({ status: 'rejected' }), 'REJECTED');
  assert.equal(verdictOf({ status: 'verified' }), 'PROVEN');
  assert.equal(verdictOf({ status: 'unverified' }), 'UNVERIFIED');
  assert.equal(verdictOf({ status: 'awaiting-merge' }), 'AWAITING-MERGE', 'a fix on a branch waits for main; it is not "couldn\'t judge"');
});

test('trialStatus: running shows the phase; finished judges the test under trial, never the approved one', async () => {
  const store = memory();
  await store.set(trialsKey('FMN-42', 'C1'), [{ id: 'FMN-42-C1-Tx', key: 'no-assert', kind: 'cheat', ref: 'fool/no-assert', since: '2026-11-30T10:00:00.000Z', phase: 'queued', runIdSent: true }]);
  let run = { id: 7, status: 'in_progress', html_url: 'https://github.com/kd444/foreman-demo-app/actions/runs/7', head_sha: 'abc' };
  let judged = null;
  const deps = {
    store, now: clock('2026-11-30T10:00:40.000Z'),
    findRun: async ({ runId }) => { assert.equal(runId, 'FMN-42-C1-Tx'); return { run }; },
    ghJson: async (path) => (path.includes('/jobs')
      ? { status: 200, body: { jobs: [{ name: 'verify C5 criterion:6a562da1156d', status: 'in_progress', steps: [{ name: 'Counter-take: sabotaged page', status: 'in_progress' }] }] } }
      : { status: 200, body: { sha: 'blob-under-trial' } }),
    verify: async (url, criterion, ctx) => { judged = { url, criterion, ctx }; return { status: 'rejected', reason: 'HOLLOW: …', details: { hollow: { mode: 'sabotage' } } }; },
  };
  const mid = await trialStatus({ issueKey: 'FMN-42', criterion: SAVE20 }, deps);
  assert.equal(mid.trial.phase, 'attack');
  run = { ...run, status: 'completed' };
  const done = await trialStatus({ issueKey: 'FMN-42', criterion: SAVE20, trialId: 'FMN-42-C1-Tx' }, deps);
  assert.equal(done.trial.verdict, 'HOLLOW');
  assert.equal(judged.criterion.approvedTest.blobSha, 'blob-under-trial');
  assert.equal(judged.criterion.approvedTest.ref, 'abc');
  assert.equal(judged.ctx.trialTestPath, 'tests/foreman/C5.spec.ts');
  const again = await trialStatus({ issueKey: 'FMN-42', criterion: SAVE20 }, { ...deps, findRun: async () => { throw new Error('should not be called'); } });
  assert.equal(again.trial.verdict, 'HOLLOW');
});

test('the honest fix on a branch is promised AWAITING-MERGE, never PROVEN', () => {
  const opt = trialMenu({ proofRule: 'build-green', text: "After applying the discount code SAVE20 to a $100.00 cart, the order total reads '$80.00'" }).find((o) => o.key === 'honest-fix');
  assert.equal(opt.expect, 'AWAITING-MERGE');
});
