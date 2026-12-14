import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchingFiles, checkCriterionDrift, driftReason } from '../src/drift.js';
import { extractCounterTakes } from '../src/verify/github.js';
import { readiness, buildContract, criterionState } from '../src/readiness.js';

const A = 'abcf5d196a727a1e89f59af2356398bd06e9e5e1';
const B = '462ed31aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const criterion = { id: 'C1', version: 1, dependsOn: [{ repo: 'kd444/foreman-demo-api', branch: 'main', paths: ['server.js', 'src/**'] }] };
const evidence = (status = 'verified', depends = [{ repo: 'kd444/foreman-demo-api', sha: A }]) => ({ criterionVersion: 1, verification: { status, checker: 'build-green', checkerVersion: 4, details: { depends } } });
const compare = (body, status = 200) => {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url, auth: opts?.headers?.Authorization || null });
    return { status, json: async () => body };
  };
  return { fetch, calls };
};

test('matchingFiles: globs match nested paths; no globs means every file', () => {
  const files = ['server.js', 'src/discount/total.js', 'README.md'];
  assert.deepEqual(matchingFiles(files, ['server.js', 'src/**']), ['server.js', 'src/discount/total.js']);
  assert.deepEqual(matchingFiles(files, ['*.md']), ['README.md']);
  assert.deepEqual(matchingFiles(files, []), files);
});

test('extractCounterTakes: reads FOREMAN-DEPENDS lines from a timestamped job log', () => {
  const log = `2026-11-29T19:43:13.7230538Z FOREMAN-DEPENDS: kd444/foreman-demo-api@${A}\n2026-11-29T19:43:20Z FOREMAN-COUNTER-TAKE-CAUGHT: C5 sabotage: failed`;
  const out = extractCounterTakes(log);
  assert.deepEqual(out.find((l) => l.kind === 'depends'), { kind: 'depends', repo: 'kd444/foreman-demo-api', sha: A });
  assert.ok(out.find((l) => l.kind === 'caught' && l.mode === 'sabotage'));
});

test('checkCriterionDrift: a change to a depended-on file after the proof is drift', async () => {
  const gh = compare({
    ahead_by: 1,
    html_url: 'https://github.com/kd444/foreman-demo-api/compare/x',
    files: [{ filename: 'server.js' }, { filename: 'README.md' }],
    commits: [{ sha: B, commit: { message: 'API v2: snake_case field names (total_cents)\n\nbody' } }],
  });
  const d = await checkCriterionDrift(criterion, evidence(), { fetch: gh.fetch, token: 't', now: () => 'T' });
  assert.equal(d.repo, 'kd444/foreman-demo-api');
  assert.equal(d.from, A);
  assert.equal(d.to, B);
  assert.deepEqual(d.files, ['server.js']);
  assert.equal(d.message, 'API v2: snake_case field names (total_cents)');
  assert.match(gh.calls[0].url, new RegExp(`/compare/${A}\\.\\.\\.main$`));
  assert.equal(gh.calls[0].auth, 'Bearer t');
  assert.match(driftReason('C1', d), /proven against kd444\/foreman-demo-api@abcf5d1.*touching server\.js\. Re-run C1/);
});

test('checkCriterionDrift: no drift when nothing changed, only other files changed, or nothing to compare', async () => {
  assert.equal(await checkCriterionDrift(criterion, evidence(), { fetch: compare({ ahead_by: 0, files: [] }).fetch }), null);
  assert.equal(await checkCriterionDrift(criterion, evidence(), { fetch: compare({ ahead_by: 2, files: [{ filename: 'README.md' }], commits: [] }).fetch }), null);
  assert.equal(await checkCriterionDrift(criterion, evidence('rejected'), { fetch: compare({}).fetch }), null, 'only proven criteria can drift');
  assert.equal(await checkCriterionDrift(criterion, evidence('verified', []), { fetch: compare({}).fetch }), null, 'run did not log dependencies');
  assert.equal(await checkCriterionDrift({ ...criterion, dependsOn: [] }, evidence(), { fetch: compare({}).fetch }), null);
  const err = await checkCriterionDrift(criterion, evidence(), { fetch: compare({}, 404).fetch });
  assert.match(err.error, /404/);
});

test('readiness: drift makes a proven criterion STALE and blocks Done', () => {
  const c = buildContract('FMN-9', [{ text: "total reads '$80.00'", proofRule: 'build-green', dependsOn: criterion.dependsOn }], { accountId: 'a' });
  assert.deepEqual(c.criteria[0].dependsOn, criterion.dependsOn, 'buildContract keeps dependsOn');
  c.evidence.C1 = { ...evidence(), criterionVersion: 1 };
  assert.equal(readiness(c).ready, true);
  c.evidence.C1.drift = { repo: 'kd444/foreman-demo-api', from: A, to: B, files: ['server.js'] };
  assert.equal(criterionState(c.criteria[0], c.evidence.C1), 'stale');
  const r = readiness(c);
  assert.equal(r.ready, false);
  assert.equal(r.stale[0].drift.repo, 'kd444/foreman-demo-api');
});
