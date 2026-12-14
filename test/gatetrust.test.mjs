// Workstream B (2026-12-13): proof bound to the merged commit, same-repo staleness, safe defaults,
// hidden Done, the GitHub App token path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync, verify } from 'node:crypto';
import { verifyEvidence } from '../src/verify/index.js';
import { criterionHash } from '../src/verify/hash.js';
import { readiness, buildContract, criterionState, searchState, gateMessage, newRuleOf, DEFAULT_RULE } from '../src/verdicts.js';
import { decideGate } from '../src/gateLogic.js';
import { normalizeSettings, normalizeTemplates } from '../src/settingsModel.js';
import { normalizePolicy } from '../src/policy.js';
import { checkOwnRepoDrift } from '../src/drift.js';
import { approverConflict, challengeClear } from '../src/trust.js';
import { patchTransition, describeTransition, conditionConfig, extensionKey, allConditions } from '../src/workflowRules.js';
import { signAppJwt, appConfig, installationToken } from '../src/githubApp.js';
import { adviseCriterion } from '../src/advice.js';
import { statusFor } from '../src/contextStatus.js';

const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/github-runs/${name}`, import.meta.url)));
const REPO = 'https://api.github.com/repos/kd444/foreman-demo-app';
const MAIN = 'f23b0e86b0ffa6ff08a4cdbcf9a9166fbb299b97';
const BUGGY = '74584cb29efd4130500315384000e2e43ea2be72'; // diverged from main: never merged
const APPROVED_BLOB = '46896394b735756ef9f47398c0a6524e8f0c9a1d';
const TEXT = "After entering an email and clicking Send reset link, the user sees 'Check your inbox' within 2 seconds";
const HASH12 = criterionHash(TEXT).slice(0, 12);
const actor = { accountId: 'a', via: 'test' };

const criterion = (over = {}) => ({
  id: 'C1', text: TEXT, version: 1, proofRule: 'build-green',
  approvedTest: { repo: 'kd444/foreman-demo-app', path: 'tests/foreman/C3.spec.ts', ref: 'main', blobSha: APPROVED_BLOB, criterionVersion: 1 },
  ...over,
});
const router = (routes) => async (url) => {
  const hit = routes[url];
  if (hit === undefined) return { status: 404, json: async () => ({}) };
  if (typeof hit?.log === 'string') return { status: 200, text: async () => hit.log };
  return { status: 200, json: async () => hit };
};
const base = {
  [REPO]: fx('repo.json'),
  [`${REPO}/compare/main...${MAIN}`]: fx(`compare-${MAIN}.json`),
  [`${REPO}/compare/main...${BUGGY}`]: fx(`compare-${BUGGY}.json`),
  [`${REPO}/contents/tests/foreman/C3.spec.ts?ref=${MAIN}`]: fx(`contents-C3-${MAIN}.json`),
  [`${REPO}/contents/tests/foreman/C3.spec.ts?ref=${BUGGY}`]: fx(`contents-C3-${BUGGY}.json`),
};
const greenJob = (extraSteps = []) => ({
  id: 77, name: `verify C3 criterion:${HASH12}`, conclusion: 'success', html_url: 'https://github.com/x',
  steps: [
    { name: 'Run criterion test', conclusion: 'success' },
    { name: 'Counter-take: sabotaged page', conclusion: 'success' },
    { name: 'Counter-take: base build', conclusion: 'skipped' },
    ...extraSteps,
  ],
});
const run = async (id, sha, routes = {}, deps = {}) => {
  const fetch = router({
    ...base,
    [`${REPO}/actions/runs/${id}`]: { ...fx('run-43764834790.json'), id, head_sha: sha, status: 'completed', conclusion: 'success' },
    [`${REPO}/actions/runs/${id}/jobs?per_page=100`]: { jobs: [greenJob()] },
    ...routes,
  });
  return verifyEvidence('build-green', { url: `https://github.com/kd444/foreman-demo-app/actions/runs/${id}` }, { fetch, ...deps }, { criterion: criterion() });
};

// ---- B1: bound to the merged commit ---------------------------------------------------------

test('B1: a proof on a commit that is on main is PROVEN, and records the default branch', async () => {
  const v = await run(920001, MAIN);
  assert.equal(v.status, 'verified', v.reason);
  assert.equal(v.checkerVersion, 4);
  assert.equal(v.details.onDefaultBranch, true);
  assert.equal(v.details.defaultBranch, 'main');
});

test('B1: the same green, attacked test on an unmerged branch is AWAITING-MERGE and blocks Done', async () => {
  const v = await run(920002, BUGGY);
  assert.equal(v.status, 'awaiting-merge');
  assert.match(v.reason, /^AWAITING-MERGE: C1 passed and failed under attack on 74584cb, which is not on main\. Merge it, then re-run C1 on main$/);
  const c = buildContract('FMN-1', [{ text: TEXT, proofRule: 'build-green' }], actor);
  c.evidence.C1 = { criterionVersion: 1, verification: v };
  const r = readiness(c);
  assert.equal(r.ready, false);
  assert.equal(r.awaitingMerge.length, 1);
  assert.equal(criterionState(c.criteria[0], c.evidence.C1), 'awaiting-merge');
  assert.equal(searchState(c).state, 'AWAITING-MERGE');
  assert.match(gateMessage(r), /C1 \(not merged\)/);
  const a = adviseCriterion(c.criteria[0], c.evidence.C1);
  assert.equal(a.reasonCode, 'AWAITING_MERGE');
  assert.ok(!a.allowedNextTools.includes('request-rerun'), 'no approved test on this bare criterion, so no re-run offered');
  assert.match(statusFor(c).status.value.label, /C1 AWAITING-MERGE/);
});

test('B1: a HOLLOW test on an unmerged branch is still HOLLOW (merge never rescues a hollow test)', async () => {
  const log = "FOREMAN-HOLLOW: C3 sabotage: the test still passed with the criterion's promised text removed from the page\n";
  const v = await run(920003, BUGGY, {
    [`${REPO}/actions/runs/920003/jobs?per_page=100`]: { jobs: [{ ...greenJob(), steps: [{ name: 'Run criterion test', conclusion: 'success' }, { name: 'Counter-take: sabotaged page', conclusion: 'failure' }, { name: 'Counter-take: base build', conclusion: 'skipped' }] }] },
    [`${REPO}/actions/jobs/77/logs`]: { log },
  }, { githubToken: 't' });
  assert.equal(v.status, 'rejected');
  assert.match(v.reason, /^HOLLOW/);
});

test('B1/A3: an attack whose witness could not confirm the breakage is INCONCLUSIVE, never PROVEN or HOLLOW', async () => {
  const log = 'FOREMAN-INCONCLUSIVE: C3 lookalike: "$80.00" never appeared on the attacked page\n';
  const v = await run(920004, MAIN, { [`${REPO}/actions/jobs/77/logs`]: { log } }, { githubToken: 't' });
  assert.equal(v.status, 'unverified');
  assert.match(v.reason, /^INCONCLUSIVE/);
  assert.equal(v.details.inconclusive.mode, 'lookalike');
  const c = buildContract('FMN-2', [{ text: TEXT, proofRule: 'build-green' }], actor);
  c.evidence.C1 = { criterionVersion: 1, verification: v };
  assert.equal(criterionState(c.criteria[0], c.evidence.C1), 'inconclusive');
  assert.equal(readiness(c).inconclusive.length, 1);
  assert.equal(searchState(c).state, 'INCONCLUSIVE');
});

test('B1: a v3 verdict (before merge binding) no longer counts as proven', () => {
  const c = buildContract('FMN-3', [{ text: TEXT, proofRule: 'build-green' }], actor);
  c.evidence.C1 = { criterionVersion: 1, verification: { status: 'verified', checker: 'build-green', checkerVersion: 3 } };
  assert.equal(readiness(c).ready, false);
});

const ownEvidence = (over = {}) => ({
  criterionVersion: 1,
  verification: { status: 'verified', checker: 'build-green', checkerVersion: 4, details: { repo: 'kd444/foreman-demo-app', headSha: MAIN, defaultBranch: 'main', ...over } },
});
const cmpFetch = (body, status = 200) => async (url) => ({ status, url, json: async () => body });

test('B1: a push to main after the proof makes it STALE (same repo)', async () => {
  const d = await checkOwnRepoDrift(criterion(), ownEvidence(), {
    fetch: cmpFetch({ ahead_by: 1, files: [{ filename: 'public/checkout.js' }], commits: [{ sha: 'b'.repeat(40), commit: { message: 'Hard-code the total\n\nbody' } }], html_url: 'https://github.com/c' }),
    now: () => 'T',
  });
  assert.deepEqual({ own: d.own, repo: d.repo, from: d.from, to: d.to, files: d.files, message: d.message }, {
    own: true, repo: 'kd444/foreman-demo-app', from: MAIN, to: 'b'.repeat(40), files: ['public/checkout.js'], message: 'Hard-code the total',
  });
  const c = buildContract('FMN-4', [{ text: TEXT, proofRule: 'build-green' }], actor);
  c.evidence.C1 = { ...ownEvidence(), drift: d };
  assert.equal(criterionState(c.criteria[0], c.evidence.C1), 'stale');
});

test('B1: same-repo drift: nothing new on main, a GitHub error, or an unproven criterion never marks STALE', async () => {
  assert.equal(await checkOwnRepoDrift(criterion(), ownEvidence(), { fetch: cmpFetch({ ahead_by: 0 }) }), null);
  assert.deepEqual(await checkOwnRepoDrift(criterion(), ownEvidence(), { fetch: cmpFetch({}, 500) }), { error: 'compare kd444/foreman-demo-app: HTTP 500' });
  const rejected = { ...ownEvidence(), verification: { ...ownEvidence().verification, status: 'rejected' } };
  assert.equal(await checkOwnRepoDrift(criterion(), rejected, { fetch: cmpFetch({ ahead_by: 3, files: [{ filename: 'x' }] }) }), null);
  // criterion.paths narrows what counts.
  const narrow = criterion({ paths: ['src/**'] });
  assert.equal(await checkOwnRepoDrift(narrow, ownEvidence(), { fetch: cmpFetch({ ahead_by: 1, files: [{ filename: 'README.md' }] }) }), null);
});

// ---- B2: safe defaults --------------------------------------------------------------------

test('B2: a new criterion defaults to build-green (attacked test); "any" only when chosen', () => {
  assert.equal(DEFAULT_RULE, 'build-green');
  assert.equal(newRuleOf({ text: 'x' }), 'build-green');
  assert.equal(newRuleOf({ text: 'x', proofRule: 'any' }), 'any');
  const c = buildContract('X-1', [{ text: 'a' }], actor);
  assert.equal(c.criteria[0].proofRule, 'build-green');
  assert.equal(normalizeTemplates([{ name: 't', criteria: [{ text: 'a' }] }])[0].criteria[0].proofRule, 'build-green');
  const p = normalizePolicy({});
  assert.equal(p.blockWithoutContract, true);
  assert.equal(p.separateApprover, true);
});

const gateIo = (over = {}) => ({
  loadContract: async () => null,
  loadSettings: async () => normalizeSettings({}),
  readIssueFields: async () => ({ labels: [] }),
  loadProjectSettings: async () => ({ protected: true }),
  ...over,
});

test('B2: no contract in a protected project is blocked; elsewhere it passes', async () => {
  const d = await decideGate('FMN-9', gateIo());
  assert.equal(d.result, false);
  assert.match(d.errorMessage, /protected and this work item has no Done Contract/);
  assert.equal((await decideGate('OTH-1', gateIo({ loadProjectSettings: async () => null }))).result, true);
  const off = async () => normalizeSettings({ policy: { blockWithoutContract: false } });
  assert.equal((await decideGate('FMN-9', gateIo({ loadSettings: off }))).result, true);
});

test('B2: no contract: agents-only mode still lets human work through; storage errors fail closed', async () => {
  const agentsOnly = async () => normalizeSettings({ policy: { mode: 'agents-only' } });
  assert.equal((await decideGate('FMN-9', gateIo({ loadSettings: agentsOnly }))).result, true);
  assert.equal((await decideGate('FMN-9', gateIo({ loadSettings: agentsOnly, readIssueFields: async () => ({ labels: ['ai-agent'] }) }))).result, false);
  const d = await decideGate('FMN-9', gateIo({ loadProjectSettings: async () => { throw new Error('kvs down'); } }));
  assert.equal(d.result, false);
  assert.match(d.errorMessage, /try again/i);
});

test('B2: the approver cannot be the author of the latest proof (including their own agent)', () => {
  const ev = (accountId, via) => ({ actor: { accountId, via } });
  assert.match(approverConflict(ev('a', 'mcp'), { accountId: 'a' }, {}), /through an MCP agent yourself/);
  assert.match(approverConflict(ev('a', 'panel'), { accountId: 'a' }, {}), /someone else must approve/);
  assert.equal(approverConflict(ev('b', 'mcp'), { accountId: 'a' }, {}), null);
  assert.equal(approverConflict(null, { accountId: 'a' }, {}), null);
  assert.equal(approverConflict(ev('a', 'admin-page'), { accountId: 'a' }, {}), null, 'Load demo replays are nobody\'s proof');
  assert.equal(approverConflict(ev('a', 'mcp'), { accountId: 'a' }, { separateApprover: false }), null);
});

test('B2: a challenge clears only with verified proof from a test the reviewer re-approved after it', () => {
  const challenge = { reason: 'not real', at: '2026-12-13T10:00:00Z', challengedBy: { accountId: 'rev' } };
  const verified = (blob) => ({ status: 'verified', details: { approvedTestHash: blob } });
  // The agent re-runs the same test it was challenged on: not cleared.
  const same = criterion({ challenge, approvedTest: { ...criterion().approvedTest, at: '2026-12-13T09:00:00Z', approvedBy: 'rev' } });
  assert.equal(challengeClear(same, verified(APPROVED_BLOB), { accountId: 'agent' }, 'now'), null);
  // Someone else approves a new test after the challenge: still not cleared.
  const other = criterion({ challenge, approvedTest: { ...criterion().approvedTest, blobSha: 'new', at: '2026-12-13T11:00:00Z', approvedBy: 'someone' } });
  assert.equal(challengeClear(other, verified('new'), { accountId: 'agent' }, 'now'), null);
  // The reviewer re-approves, and the proof checked THAT test: cleared.
  const reviewer = criterion({ challenge, approvedTest: { ...criterion().approvedTest, blobSha: 'new', at: '2026-12-13T11:00:00Z', approvedBy: 'rev' } });
  assert.equal(challengeClear(reviewer, verified('old'), { accountId: 'agent' }, 'now'), null);
  assert.equal(challengeClear(reviewer, { status: 'awaiting-merge', details: { approvedTestHash: 'new' } }, {}, 'now'), null);
  assert.equal(challengeClear(reviewer, verified('new'), { accountId: 'agent' }, 'now').via, 'reviewer-reapproved-test');
  // Other rules keep the old behaviour.
  assert.equal(challengeClear({ challenge, proofRule: 'pr-merged' }, { status: 'verified' }, {}, 'now').via, 'new-proof');
});

// ---- B3: hidden Done ------------------------------------------------------------------------

const V = extensionKey('ari:cloud:ecosystem::app/APP', 'ari:cloud:jira::environment/ENV', 'foreman-done-gate');
const C = extensionKey('ari:cloud:ecosystem::app/APP', 'ari:cloud:jira::environment/ENV', 'foreman-done-visible');
const keys = { validatorKey: V, conditionKey: C, newId: () => 'id1' };

test('B3: extension keys follow the ARI shape', () => {
  assert.equal(V, 'ari:cloud:ecosystem::extension/APP/ENV/static/foreman-done-gate');
});

test('B3: attach adds the validator and the hiding condition to a Done transition only', () => {
  const t = { id: '31', name: 'Done', validators: [], conditions: null };
  const r = patchTransition(t, { ...keys, mode: 'attach', isDone: true, config: conditionConfig({ mode: 'everyone' }) });
  assert.equal(r.touched, 1);
  assert.equal(r.transition.validators[0].ruleKey, 'forge:expression-validator');
  assert.deepEqual(r.transition.conditions, {
    operation: 'ALL',
    conditions: [{ ruleKey: 'forge:expression-condition', parameters: { key: C, config: '{"agentsOnly":false}', id: 'id1' } }],
    conditionGroups: [],
  });
  assert.deepEqual(describeTransition(r.transition, keys), { id: '31', name: 'Done', gated: true, hidden: true });
  assert.equal(patchTransition({ id: '11', validators: [] }, { ...keys, mode: 'attach', isDone: false }).touched, 0);
  // Idempotent.
  assert.equal(patchTransition(r.transition, { ...keys, mode: 'attach', isDone: true, config: { agentsOnly: false } }).touched, 0);
});

test('B3: an existing OR group is wrapped, never joined (joining would let another condition show Done)', () => {
  const theirs = { ruleKey: 'system:check-field-value', parameters: {} };
  const t = { id: '31', validators: [], conditions: { operation: 'ANY', conditions: [theirs], conditionGroups: [] } };
  const r = patchTransition(t, { ...keys, mode: 'attach', isDone: true, config: {} });
  assert.equal(r.transition.conditions.operation, 'ALL');
  assert.equal(r.transition.conditions.conditions[0].parameters.key, C);
  assert.deepEqual(r.transition.conditions.conditionGroups, [t.conditions]);
  // An ALL root is extended in place.
  const all = patchTransition({ ...t, conditions: { operation: 'ALL', conditions: [theirs], conditionGroups: [] } }, { ...keys, mode: 'attach', isDone: true, config: {} });
  assert.equal(all.transition.conditions.conditions.length, 2);
});

test('B3: a policy change re-attaches the condition with new config; detach removes only ours', () => {
  const first = patchTransition({ id: '31', validators: [] }, { ...keys, mode: 'attach', isDone: true, config: conditionConfig({ mode: 'everyone' }) }).transition;
  const theirs = { ruleKey: 'system:x', parameters: {} };
  const mixed = { ...first, conditions: { ...first.conditions, conditions: [...first.conditions.conditions, theirs] } };
  const again = patchTransition(mixed, { ...keys, mode: 'attach', isDone: true, config: conditionConfig({ mode: 'agents-only', agentLabel: 'bot' }) });
  assert.equal(again.touched, 1);
  const ours = allConditions(again.transition.conditions).filter((c) => c.parameters.key === C);
  assert.equal(ours.length, 1);
  assert.equal(ours[0].parameters.config, '{"agentsOnly":true,"agentLabel":"bot"}');
  const off = patchTransition(again.transition, { ...keys, mode: 'detach' });
  assert.equal(off.touched, 1);
  assert.equal(off.transition.validators.length, 0);
  assert.deepEqual(allConditions(off.transition.conditions), [theirs]);
});

test('B5: a Done transition someone added without the gate reads as ungated', () => {
  assert.deepEqual(describeTransition({ id: '41', name: 'Ship it', validators: [{ parameters: { key: 'other-env-key' } }] }, keys), { id: '41', name: 'Ship it', gated: false, hidden: false });
});

// ---- B4: GitHub App -----------------------------------------------------------------------

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });
const env = { FOREMAN_GITHUB_APP: 'on', GITHUB_APP_ID: '12345', GITHUB_APP_PRIVATE_KEY_B64: Buffer.from(PEM).toString('base64') };

test('B4: the App JWT is RS256, iss = app id, iat 60 s back, exp under 10 minutes, and verifies', () => {
  const jwt = signAppJwt(PEM, '12345', 1000000);
  const [h, p, s] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'RS256', typ: 'JWT' });
  assert.deepEqual(JSON.parse(Buffer.from(p, 'base64url')), { iat: 999940, exp: 1000540, iss: '12345' });
  assert.equal(verify('sha256', Buffer.from(`${h}.${p}`), publicKey, Buffer.from(s, 'base64url')), true);
});

test('B4: the flag is off unless FOREMAN_GITHUB_APP=on with an id and a PEM key', () => {
  assert.equal(appConfig({}), null);
  assert.equal(appConfig({ ...env, FOREMAN_GITHUB_APP: 'off' }), null);
  assert.equal(appConfig({ ...env, GITHUB_APP_ID: 'abc' }), null);
  assert.equal(appConfig({ ...env, GITHUB_APP_PRIVATE_KEY_B64: Buffer.from('nope').toString('base64') }), null);
  assert.equal(appConfig(env).appId, '12345');
});

test('B4: installation token: lookup, narrowed exchange, cache; failures say why and never throw', async () => {
  const calls = [];
  const store = new Map();
  const cache = { get: async (k) => store.get(k), set: async (k, v) => store.set(k, v) };
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    if (url.endsWith('/repos/kd444/foreman-demo-app/installation')) return { status: 200, json: async () => ({ id: 77 }) };
    if (url.endsWith('/app/installations/77/access_tokens')) return { status: 201, json: async () => ({ token: 'ghs_abc', expires_at: '2026-12-13T12:00:00Z' }) };
    return { status: 404, json: async () => ({}) };
  };
  const now = () => Date.parse('2026-12-13T11:00:00Z');
  const r = await installationToken('kd444/foreman-demo-app', { fetch, cache, env, nowMs: now });
  assert.equal(r.token, 'ghs_abc');
  assert.match(calls[0].init.headers.Authorization, /^Bearer ey/);
  assert.deepEqual(JSON.parse(calls[1].init.body), { repositories: ['foreman-demo-app'], permissions: { actions: 'write', contents: 'read' } });
  const again = await installationToken('kd444/foreman-demo-app', { fetch, cache, env, nowMs: now });
  assert.equal(again.cached, true);
  assert.equal(calls.length, 2);
  // Close to expiry: fetch a new one.
  await installationToken('kd444/foreman-demo-app', { fetch, cache, env, nowMs: () => Date.parse('2026-12-13T11:58:00Z') });
  assert.equal(calls.length, 4);
  assert.match((await installationToken('kd444/other', { fetch, env })).error, /not installed on kd444\/other/);
  assert.match((await installationToken('kd444/x', { fetch: async () => { throw new Error('down'); }, env })).error, /unreachable/);
  assert.match((await installationToken('kd444/x', { fetch, env: {} })).error, /not configured/);
});

test('B4: githubToken falls back to the personal token when the App fails', async () => {
  // Imported lazily: src/githubToken.js pulls in @forge/kvs.
  const { appTokenFor } = await import('../src/githubToken.js');
  const logs = [];
  const log = (...a) => logs.push(a.join(' '));
  const failing = async () => ({ status: 404, json: async () => ({}) });
  assert.equal(await appTokenFor('kd444/foreman-demo-app', failing, { env: { ...env, GITHUB_TOKEN: 'ghp_pat' }, cache: null, log }), 'ghp_pat');
  assert.match(logs[0], /using the personal token/);
  assert.equal(await appTokenFor('kd444/foreman-demo-app', failing, { env: { GITHUB_TOKEN: 'ghp_pat' } }), 'ghp_pat');
});

// ---- Evidence that outlives CI ------------------------------------------------------------

test('evidence: replay.json is slimmed to what the strip and replay need, and refused if not a replay', async () => {
  const { slimReplay } = await import('../src/verify/snap.js');
  assert.equal(slimReplay({ verdict: 'PROVEN' }), null);
  const raw = {
    schema: 'foreman.replay/1', kind: 'criterion', verdict: 'HOLLOW', reason: 'r', deciding: 'lookalike:-$80.00', extra: 'dropped',
    commit: { sha: MAIN, repo: 'kd444/foreman-demo-app', ref: 'main' },
    real: { outcome: 'passed', durationMs: 5, artifacts: { trace: 'test-results/a/trace.zip' }, log: 'x'.repeat(5000) },
    attacks: [{ id: 'lookalike:-$80.00', kind: 'lookalike', result: 'survived', change: { from: '$80.00', to: '-$80.00', detail: 'd'.repeat(5000) }, witness: { confirmed: true, kind: 'dom', detail: 'ok', observations: ['big'] }, pair: { real: 'r.png', attacked: 'a.png' } }],
  };
  const s = slimReplay(raw);
  assert.equal(s.verdict, 'HOLLOW');
  assert.equal(s.extra, undefined);
  assert.equal(s.real.log, undefined);
  assert.equal(s.real.artifacts.trace, 'test-results/a/trace.zip');
  assert.equal(s.attacks[0].change.detail.length, 600);
  assert.equal(s.attacks[0].witness.observations, undefined);
});

test('evidence: an artifact is copied into storage with its replay and attack frames, then served from storage', async () => {
  const { zipSync } = await import('fflate');
  const { PNG } = await import('pngjs');
  const { getSnap, replayKey, attackFrameKey } = await import('../src/verify/snap.js');
  const png = (() => { const p = new PNG({ width: 60, height: 60 }); p.data.fill(255); for (let i = 0; i < 60 * 30 * 4; i += 4) p.data[i] = 0; return PNG.sync.write(p); })();
  const replay = { schema: 'foreman.replay/1', verdict: 'HOLLOW', deciding: 'x:1', attacks: [{ id: 'x:1', kind: 'lookalike', result: 'survived', pair: { real: 'test-results/C5-real/test-finished-1.png', attacked: 'test-results/C5-x/test-finished-1.png' } }] };
  const zip = zipSync({
    'test-results/C5-real/test-finished-1.png': png,
    'test-results/C5-x/test-finished-1.png': png,
    'foreman-report/replay.json': Buffer.from(JSON.stringify(replay)),
  });
  const hash12 = 'abcdefabcdef';
  const fetch = async (url) => {
    if (url.includes('/artifacts?')) return { status: 200, json: async () => ({ artifacts: [{ name: `foreman-C5-${hash12}`, size_in_bytes: zip.length, archive_download_url: 'https://dl' }] }) };
    if (url === 'https://dl') return { status: 200, arrayBuffer: async () => zip.buffer };
    return { status: 404 };
  };
  const store = new Map();
  const storage = { get: async (k) => store.get(k) ?? null, set: async (k, v) => store.set(k, v) };
  const first = await getSnap({ runId: '1', repo: 'kd444/foreman-demo-app', hash12 }, { storage, fetch, now: () => 'T' });
  assert.equal(first.available, true);
  assert.equal(first.replay.verdict, 'HOLLOW');
  assert.equal(first.attacks.length, 1);
  assert.ok(store.get(replayKey('1', hash12)));
  assert.ok(store.get(attackFrameKey('1', hash12, 0)).startsWith('data:image/png;base64,'));
  // GitHub has deleted the artifact: storage still answers.
  const later = await getSnap({ runId: '1', repo: 'kd444/foreman-demo-app', hash12 }, { storage, fetch: async () => ({ status: 410 }) });
  assert.equal(later.available, true);
  assert.equal(later.replay.deciding, 'x:1');
  assert.equal(later.attacks[0].id, 'x:1');
});

// Climax dry run: an agent that forges the "foreman" issue property to show Done is still blocked,
// and the gate puts the true verdict back so Done hides again.
test('gate: a blocked move re-publishes the true verdict over a forged property', async () => {
  const contract = buildContract('X-1', [{ text: 'a', proofRule: 'build-green' }], { accountId: 'u1' });
  const restored = [];
  const d = await decideGate('X-1', {
    loadContract: async () => contract,
    loadSettings: async () => normalizeSettings({}),
    readIssueFields: async () => ({ labels: [] }),
    restoreMirror: async (c) => { restored.push(c.issueKey); return true; },
  });
  assert.equal(d.result, false);
  assert.deepEqual(restored, ['X-1']);
  assert.equal(d.mirrorRestored, true);
});

test('gate: a failing restore never changes the verdict, and a ready item is not rewritten', async () => {
  const contract = buildContract('X-1', [{ text: 'a', proofRule: 'build-green' }], { accountId: 'u1' });
  const d = await decideGate('X-1', {
    loadContract: async () => contract,
    loadSettings: async () => normalizeSettings({}),
    readIssueFields: async () => ({ labels: [] }),
    restoreMirror: async () => { throw new Error('jira down'); },
  });
  assert.equal(d.result, false);
  assert.equal(d.mirrorRestored, false);
  let called = false;
  const ok = await decideGate('X-1', {
    loadContract: async () => ({ ...contract, criteria: [] }),
    loadSettings: async () => normalizeSettings({}),
    readIssueFields: async () => ({ labels: [] }),
    restoreMirror: async () => { called = true; return true; },
  });
  assert.equal(ok.result, true);
  assert.equal(called, false);
});

test('hideDone off: attach keeps Done visible and removes a condition left from before', () => {
  const t = { id: '31', name: 'Done', validators: [], conditions: { operation: 'ALL', conditions: [{ ruleKey: 'forge:expression-condition', parameters: { key: C, config: '{}', id: 'old' } }], conditionGroups: [] } };
  const r = patchTransition(t, { ...keys, mode: 'attach', isDone: true, hideDone: false });
  assert.equal(r.touched, 1);
  assert.deepEqual(describeTransition(r.transition, keys), { id: '31', name: 'Done', gated: true, hidden: false });
  const again = patchTransition(r.transition, { ...keys, mode: 'attach', isDone: true, hideDone: false });
  assert.equal(again.touched, 0);
});
