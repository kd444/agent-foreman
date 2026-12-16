// Stored runs: with GitHub unreachable, the demo's verdicts come out the same from the recorded answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withStoredRuns, unpackRecordings, storedPathOf } from '../src/verify/stored.js';
import packed from '../src/generated/demoGithub.js';
import { checkBuildGreen, fetchTestForApproval } from '../src/verify/github.js';
import { DEMO_CASES } from '../src/samples.js';
import { criterionHash } from '../src/verify/hash.js';

const REPO = 'kd444/foreman-demo-app';
const rec = unpackRecordings(packed);
const down = async () => { throw new Error('GitHub unreachable'); };
const run = (id) => `https://github.com/${REPO}/actions/runs/${id}`;

const verdictOffline = async (demo, ctx = {}) => {
  const sf = withStoredRuns(down, rec);
  const deps = { fetch: sf.fetch, githubToken: null };
  const c = { id: 'C1', text: demo.criteria[0].text, version: 1, proofRule: 'build-green' };
  const got = await fetchTestForApproval({ repo: REPO, path: demo.test.path, ref: demo.test.ref }, c, deps);
  assert.ok(!got.error, got.error);
  assert.match(got.source, /foreman-criterion-hash/);
  c.approvedTest = { repo: REPO, path: demo.test.path, ref: got.ref, blobSha: got.blobSha, criterionVersion: 1 };
  const v = await checkBuildGreen({ url: demo.evidence }, deps, { criterion: c, ...ctx });
  return { v, stored: sf.stored() };
};

test('stored paths: demo repos only, GET only', () => {
  assert.equal(storedPathOf('https://api.github.com/repos/kd444/foreman-demo-app/actions/runs/1'), '/repos/kd444/foreman-demo-app/actions/runs/1');
  assert.equal(storedPathOf('https://api.github.com/repos/someone/else/actions/runs/1'), null);
  assert.equal(storedPathOf('https://api.github.com/repos/kd444/foreman-demo-app/dispatches', { method: 'POST' }), null);
  assert.ok(rec.recordedAt && Object.keys(rec.answers).length > 20);
});

test('live answers win; stored only when GitHub fails', async () => {
  const path = Object.keys(rec.answers)[0];
  const live = async () => ({ status: 200, json: async () => ({ live: true }), text: async () => '{"live":true}' });
  const sf = withStoredRuns(live, rec);
  const r = await sf.fetch(`https://api.github.com${path}`);
  assert.deepEqual(await r.json(), { live: true });
  assert.equal(sf.stored(), null);
  const sf2 = withStoredRuns(async () => ({ status: 401 }), rec);
  const r2 = await sf2.fetch(`https://api.github.com${path}`);
  assert.equal(r2.status, rec.answers[path].status);
  assert.equal(sf2.stored().recordedAt, rec.recordedAt);
});

test('offline: SAVE20 demo is HOLLOW from the stored run', async () => {
  const { v, stored } = await verdictOffline(DEMO_CASES[0]);
  assert.equal(v.status, 'rejected');
  assert.ok(v.details?.hollow, v.reason);
  assert.ok(stored);
});

test('offline: refund API demo is HOLLOW (2000 -> 4001)', async () => {
  const { v } = await verdictOffline(DEMO_CASES[3]);
  assert.equal(v.details?.apiMutation?.to, '4001');
  assert.ok(v.details?.hollow, v.reason);
});

test('offline: password reset demo is REJECTED (test failed)', async () => {
  const { v } = await verdictOffline(DEMO_CASES[1]);
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /FAILED/);
});

test('offline: an unrecorded run is not invented', async () => {
  // GitHub is down and nothing is stored for this run: the check can't succeed (Foreman's
  // verifyEvidence turns the error into "unverified").
  const out = await verdictOffline({ ...DEMO_CASES[0], evidence: run('1') }).catch((e) => ({ v: { status: 'error', reason: e.message } }));
  assert.notEqual(out.v.status, 'verified');
});

test('offline: the typed-in page is HOLLOW on the API change, with the erase caught', async () => {
  const { v } = await verdictOffline(DEMO_CASES[5]);
  assert.equal(v.status, 'rejected', v.reason);
  assert.equal(v.details.hollow?.mode, 'api');
  assert.equal(v.details.counterTakes.find((t) => t.mode === 'sabotage').conclusion, 'success');
  assert.equal(String(v.details.apiMutation.to), '16001');
});

test('offline: the $15.00 cap breaks both older SAVE20 promises, from the stored run', async () => {
  const older = async (i, issueKey) => {
    const { v } = await verdictOffline({ ...DEMO_CASES[i], test: { ...DEMO_CASES[i].test, ref: 'main' } });
    const text = DEMO_CASES[i].criteria[0].text;
    return { issueKey, criterionId: 'C1', text, hash12: criterionHash(text).slice(0, 12), path: DEMO_CASES[i].test.path, blobSha: v.details.approvedTestHash };
  };
  const promises = [await older(2, 'KAN-3'), await older(5, 'KAN-6')];
  const { v } = await verdictOffline(DEMO_CASES[6], { issueKey: 'KAN-7', promises: async () => promises });
  assert.match(v.reason, /^BREAKS KAN-\d C1 and 1 more/);
  assert.deepEqual(v.details.broken.map((b) => b.issueKey).sort(), ['KAN-3', 'KAN-6']);
});
