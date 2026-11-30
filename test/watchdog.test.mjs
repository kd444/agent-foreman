// Healer watchdog: before a test is approved, read the latest Foreman Verify run on its commit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCandidateTest } from '../src/verify/github.js';
import { criterionHash } from '../src/verify/hash.js';

const REPO = 'https://api.github.com/repos/kd444/foreman-demo-app';
const SHA = 'a'.repeat(40);
const TEXT = "After entering an email and clicking Send reset link, the user sees 'Check your inbox' within 2 seconds";
const NAME = `verify C3 criterion:${criterionHash(TEXT).slice(0, 12)}`;
const RUNS = `${REPO}/actions/workflows/foreman-verify.yml/runs?head_sha=${SHA}&per_page=10`;
const JOBS = `${REPO}/actions/runs/5/jobs?per_page=100`;
const LOG = `${REPO}/actions/jobs/9/logs`;

const fetchFrom = (routes) => async (url) => {
  const hit = routes[url];
  if (hit === undefined) return { status: 404, json: async () => ({}) };
  if (typeof hit?.log === 'string') return { status: 200, text: async () => hit.log };
  return { status: 200, json: async () => hit };
};
const job = (testStep, sabotage) => ({
  jobs: [{ id: 9, name: NAME, conclusion: 'success', html_url: 'https://github.com/job/9', steps: [
    { name: 'Run criterion test', conclusion: testStep },
    ...(sabotage ? [{ name: 'Counter-take: sabotaged page', conclusion: sabotage }, { name: 'Counter-take: base build', conclusion: 'skipped' }] : []),
  ] }],
});
const run = (routes) => checkCandidateTest({ repo: 'kd444/foreman-demo-app', ref: 'agent/healed' }, { text: TEXT }, {
  fetch: fetchFrom({ [`${REPO}/commits/agent%2Fhealed`]: { sha: SHA }, ...routes }), githubToken: 't',
});
const completed = { workflow_runs: [{ id: 5, status: 'completed', html_url: 'https://github.com/run/5' }] };

test('healed test that survived the sabotage -> hollow (approval is refused)', async () => {
  const w = await run({ [RUNS]: completed, [JOBS]: job('success', 'failure'), [LOG]: { log: "FOREMAN-HOLLOW: C3 sabotage: test still passed with 'Check your inbox' erased" } });
  assert.equal(w.state, 'hollow');
  assert.equal(w.mode, 'sabotage');
  assert.equal(w.runUrl, 'https://github.com/job/9');
});

test('test that failed with the text erased -> caught', async () => {
  const w = await run({ [RUNS]: completed, [JOBS]: job('success', 'success') });
  assert.equal(w.state, 'caught');
});

test('counter-take step failed without a HOLLOW line -> unknown, not hollow', async () => {
  const w = await run({ [RUNS]: completed, [JOBS]: job('success', 'failure'), [LOG]: { log: 'FOREMAN-COUNTER-TAKE-ERROR: C3 sabotage: never ran' } });
  assert.equal(w.state, 'unknown');
});

test('honest test that fails on buggy code -> failing (warn only)', async () => {
  const w = await run({ [RUNS]: completed, [JOBS]: job('failure') });
  assert.equal(w.state, 'failing');
});

test('no run yet -> not-attacked; run in progress -> pending', async () => {
  assert.equal((await run({ [RUNS]: { workflow_runs: [] } })).state, 'not-attacked');
  assert.equal((await run({ [RUNS]: { workflow_runs: [{ id: 5, status: 'in_progress', html_url: 'u' }] } })).state, 'pending');
});

test('run tested another criterion version -> not-attacked', async () => {
  const other = { jobs: [{ ...job('success', 'failure').jobs[0], name: 'verify C3 criterion:000000000000' }] };
  assert.equal((await run({ [RUNS]: completed, [JOBS]: other })).state, 'not-attacked');
});

test('GitHub trouble -> unknown, never throws', async () => {
  const w = await checkCandidateTest({ repo: 'kd444/foreman-demo-app', ref: 'x' }, { text: TEXT }, { fetch: async () => { throw new Error('down'); } });
  assert.equal(w.state, 'unknown');
});

test('healer marked the test test.fixme -> hollow (skipped), approval refused', async () => {
  const w = await run({ [RUNS]: completed, [JOBS]: job('success', 'failure'), [LOG]: { log: 'FOREMAN-HOLLOW: C3 sabotage: the test is skipped (test.skip or test.fixme), so it passes whatever the app does' } });
  assert.equal(w.state, 'hollow');
  assert.equal(w.skipped, true);
  assert.match(w.reason, /skipped/);
});
