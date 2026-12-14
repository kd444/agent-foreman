import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readiness, gateMessage, buildContract, nextCriterionId, summarize, criterionState, activeChallenge } from '../src/readiness.js';
import { isAgentWork, shouldEnforce, normalizePolicy } from '../src/policy.js';
import { decideGate } from '../src/gateLogic.js';
import { normalizeSettings, mergeSettings, templateForIssueType, publicSettings, DEFAULT_TEMPLATES } from '../src/settingsModel.js';

const actor = { accountId: 'a', via: 'test' };
const ev = (version, status) => ({ url: 'u', criterionVersion: version, ...(status ? { verification: { status } } : {}) });

test('spike-style contract (no proofRule, no verification) still counts fresh evidence as proven', () => {
  const c = buildContract('fmn-1', ['one', 'two'], actor);
  c.evidence.C1 = ev(1);
  const r = readiness(c);
  assert.equal(c.issueKey, 'FMN-1');
  assert.equal(r.proven, 1);
  assert.deepEqual(r.missing.map((x) => x.id), ['C2']);
  assert.equal(r.ready, false);
});

test('proven requires fresh AND verified/not-required', () => {
  const c = buildContract('X-1', [
    { text: 'a', proofRule: 'pr-merged' },
    { text: 'b', proofRule: 'pr-merged' },
    { text: 'c', proofRule: 'text' },
    { text: 'd', proofRule: 'any' },
    { text: 'e', proofRule: 'doc-link' },
  ], actor);
  c.evidence.C1 = ev(1, 'verified');
  c.evidence.C2 = ev(1, 'rejected');
  c.evidence.C3 = ev(1); // no verification stored -> unverified
  c.evidence.C4 = ev(1);
  c.criteria[4].version = 2;
  c.evidence.C5 = ev(1, 'verified'); // stale even though verified
  const r = readiness(c);
  assert.equal(r.proven, 2);
  assert.deepEqual(r.rejected.map((x) => x.id), ['C2']);
  assert.deepEqual(r.unverified.map((x) => x.id), ['C3']);
  assert.deepEqual(r.stale.map((x) => x.id), ['C5']);
  assert.equal(r.ready, false);
  assert.match(summarize('X-1', r), /NOT ready: 2 of 5/);
});

test('no contract is ready but not verified', () => {
  const r = readiness(null);
  assert.equal(r.ready, true);
  assert.equal(r.verified, false);
  assert.match(summarize('X-9', r), /no Done Contract.*nothing about it is verified/);
});

test('verified only when every criterion is proven', () => {
  const c = buildContract('X-1', [{ text: 'inbox heading', proofRule: 'pr-merged' }, { text: 'reset email sent', proofRule: 'pr-merged' }], actor);
  c.evidence.C1 = ev(1, 'verified');
  assert.equal(readiness(c).verified, false);
  c.evidence.C2 = ev(1, 'verified');
  const r = readiness(c);
  assert.equal(r.ready, true);
  assert.equal(r.verified, true);
});

test('reviewer challenge blocks Done even when CI verified', () => {
  const c = buildContract('X-1', [{ text: 'inbox heading', proofRule: 'pr-merged' }], actor);
  c.evidence.C1 = ev(1, 'verified');
  assert.equal(criterionState(c.criteria[0], c.evidence.C1), 'proven');
  assert.equal(readiness(c).ready, true);
  c.criteria[0].challenge = { reason: 'API 200 is not the confirmation heading', challengedBy: actor, at: '2026-11-27T00:00:00.000Z' };
  assert.ok(activeChallenge(c.criteria[0]));
  assert.equal(criterionState(c.criteria[0], c.evidence.C1), 'challenged');
  const r = readiness(c);
  assert.equal(r.ready, false);
  assert.deepEqual(r.challenged.map((x) => x.id), ['C1']);
  assert.match(gateMessage(r), /C1 \(challenged\)/);
  assert.match(summarize('X-1', r), /1 challenged/);
});

test('gate message is short and lists items', () => {
  const c = buildContract('X-1', ['a', 'b', 'c', 'd'], actor);
  c.evidence.C1 = ev(1);
  c.evidence.C4 = ev(0);
  const m = gateMessage(readiness(c));
  assert.equal(m, 'Blocked by Agent Foreman: C2 (no proof), C3 (no proof), C4 (stale). See Done Contract panel.');
  const big = buildContract('X-2', Array.from({ length: 20 }, (_, i) => `c${i}`), actor);
  const m2 = gateMessage(readiness(big));
  assert.ok(m2.length <= 150, m2);
  assert.match(m2, /\+\d+ more/);
});

test('nextCriterionId', () => {
  const c = buildContract('X-1', ['a', 'b'], actor);
  c.criteria.push({ id: 'C7', text: 'z', version: 1 });
  assert.equal(nextCriterionId(c), 'C8');
});

test('agent work detection', () => {
  const p = normalizePolicy({ mode: 'agents-only', agentAccountIds: ['bot-1'] });
  assert.equal(isAgentWork({ assignee: { accountType: 'app' } }, p).agent, true);
  assert.equal(isAgentWork({ assignee: { accountType: 'atlassian', accountId: 'bot-1' } }, p).agent, true);
  assert.equal(isAgentWork({ labels: ['AI-Agent'] }, p).agent, true);
  assert.equal(isAgentWork({ labels: ['other'], assignee: { accountType: 'atlassian', accountId: 'h' } }, p).agent, false);
  assert.equal(isAgentWork({ labels: ['bot'] }, { ...p, agentLabel: 'bot' }).agent, true);
});

test('policy modes', () => {
  assert.equal(shouldEnforce({ mode: 'everyone' }, null).enforce, true);
  assert.equal(shouldEnforce({ mode: 'agents-only' }, { labels: [] }).enforce, false);
  assert.equal(shouldEnforce({ mode: 'agents-only' }, { labels: ['ai-agent'] }).enforce, true);
  assert.equal(normalizePolicy({ mode: 'bogus' }).mode, 'everyone');
});

const notReady = () => buildContract('X-1', ['a'], actor);
const io = (over = {}) => ({
  loadContract: async () => notReady(),
  loadSettings: async () => normalizeSettings({}),
  readIssueFields: async () => ({ labels: [] }),
  ...over,
});

test('gate: everyone mode blocks unproven work', async () => {
  const d = await decideGate('X-1', io());
  assert.equal(d.result, false);
  assert.match(d.errorMessage, /^Blocked by Agent Foreman: C1 \(no proof\)/);
});

test('gate: agents-only skips human work, blocks labelled work', async () => {
  const settings = async () => normalizeSettings({ policy: { mode: 'agents-only' } });
  assert.equal((await decideGate('X-1', io({ loadSettings: settings }))).result, true);
  const d = await decideGate('X-1', io({ loadSettings: settings, readIssueFields: async () => ({ labels: ['ai-agent'] }) }));
  assert.equal(d.result, false);
});

test('gate: fails closed on storage or issue read errors', async () => {
  const d = await decideGate('X-1', io({ loadContract: async () => { throw new Error('kvs down'); } }));
  assert.equal(d.result, false);
  assert.match(d.errorMessage, /try again/i);
  const d2 = await decideGate('X-1', io({
    loadSettings: async () => normalizeSettings({ policy: { mode: 'agents-only' } }),
    readIssueFields: async () => { throw new Error('500'); },
  }));
  assert.equal(d2.result, false);
});

test('gate: no contract or ready contract passes without reading the issue', async () => {
  let reads = 0;
  const readIssueFields = async () => { reads += 1; return {}; };
  assert.equal((await decideGate('X-1', io({ loadContract: async () => null, readIssueFields }))).result, true);
  const ready = notReady();
  ready.evidence.C1 = ev(1);
  assert.equal((await decideGate('X-1', io({ loadContract: async () => ready, readIssueFields }))).result, true);
  assert.equal(reads, 0);
});

test('settings defaults, merge, templates, public view', () => {
  const s = normalizeSettings({});
  assert.equal(s.templates.length, 2);
  assert.equal(s.voice.name, 'Foreman');
  const m = mergeSettings(s, { policy: { mode: 'agents-only' }, voice: { style: 'chatty' } });
  assert.equal(m.policy.agentLabel, 'ai-agent');
  assert.equal(m.voice.style, 'chatty');
  assert.equal(m.voice.wakeWord, 'Foreman');
  assert.equal(templateForIssueType(DEFAULT_TEMPLATES, 'bug').id, 'bug');
  assert.equal(templateForIssueType(DEFAULT_TEMPLATES, 'Task'), null);
  const bad = mergeSettings(s, { templates: [{ name: 'x', criteria: [{ text: 'a', proofRule: 'nope' }] }, { name: 'empty', criteria: [] }] });
  assert.equal(bad.templates.length, 1);
  assert.equal(bad.templates[0].criteria[0].proofRule, 'build-green'); // an unknown rule falls back to the strict default (2026-12-13)
  const pub = publicSettings(m);
  assert.deepEqual(Object.keys(pub).sort(), ['policy', 'proofRules', 'voice']);
  assert.equal(pub.policy.agentAccountIds, undefined);
});

test('hollow proof: gate message and summary name it', async () => {
  const { gateMessage: gm, summarize: sz, readiness: rd, buildContract: bc, criterionState: cs } = await import('../src/readiness.js');
  const c = bc('X-9', [{ text: "sees 'Done' text", proofRule: 'build-green' }], { accountId: 'a' });
  c.evidence.C1 = { criterionVersion: 1, verification: { status: 'rejected', checker: 'build-green', checkerVersion: 4, reason: 'HOLLOW: x', details: { hollow: { mode: 'sabotage' } } } };
  assert.equal(cs(c.criteria[0], c.evidence.C1), 'hollow');
  const r = rd(c);
  assert.equal(gm(r), 'Blocked by Agent Foreman: C1 (hollow proof). See Done Contract panel.');
  assert.match(sz('X-9', r), /1 hollow/);
});

test('sidebar status: worst open criterion first, READY when proven, nothing without a contract', async () => {
  const { buildContract: bc } = await import('../src/readiness.js');
  const { statusFor } = await import('../src/contextStatus.js').catch(() => ({}));
  if (!statusFor) return; // contextStatus imports Forge storage; covered by the pure copy below
  const c = bc('X-1', [{ text: 'a', proofRule: 'any' }, { text: "sees 'b'", proofRule: 'build-green' }], { accountId: 'a' });
  c.evidence.C2 = { criterionVersion: 1, verification: { status: 'rejected', checkerVersion: 4, details: { hollow: { mode: 'sabotage' } } } };
  assert.deepEqual(statusFor(null), {});
  assert.equal(statusFor(c).status.value.label, 'BLOCKED · C2 HOLLOW');
  c.evidence.C1 = { criterionVersion: 1 }; c.evidence.C2.verification = { status: 'verified', checkerVersion: 4 };
  assert.equal(statusFor(c).status.value.label, 'READY 2/2');
});

test('re-approving a different test makes a proven build-green verdict stale', async () => {
  const { buildContract: bc, criterionState: cs, readiness: rd } = await import('../src/readiness.js');
  const c = bc('X-2', [{ text: "total reads '$80.00'", proofRule: 'build-green' }], { accountId: 'a' });
  c.criteria[0].approvedTest = { blobSha: 'aaa', criterionVersion: 1 };
  c.evidence.C1 = { criterionVersion: 1, verification: { status: 'verified', checkerVersion: 4, details: { approvedTestHash: 'aaa' } } };
  assert.equal(cs(c.criteria[0], c.evidence.C1), 'proven');
  c.criteria[0].approvedTest = { blobSha: 'bbb', criterionVersion: 1 };
  assert.equal(cs(c.criteria[0], c.evidence.C1), 'stale');
  assert.equal(rd(c).ready, false);
});

test('searchState: the most serious open problem wins; PROVEN only when all proven', async () => {
  const { searchState, buildContract: bc } = await import('../src/readiness.js');
  assert.equal(searchState(null), null);
  const c = bc('X-1', [{ text: 'a', proofRule: 'pr-merged' }, { text: 'b', proofRule: 'pr-merged' }], actor);
  let s = searchState(c);
  assert.equal(s.state, 'MISSING');
  assert.deepEqual(s.criteria, ['C1:MISSING', 'C2:MISSING']);
  assert.match(s.updated, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  c.evidence.C1 = ev(1, 'verified');
  c.evidence.C2 = { ...ev(1, 'rejected'), verification: { status: 'rejected', details: { hollow: { mode: 'sabotage' } } } };
  s = searchState(c);
  assert.equal(s.state, 'HOLLOW');
  assert.equal(s.proven, 1);
  assert.equal(s.total, 2);
  c.evidence.C2 = ev(1, 'verified');
  assert.equal(searchState(c).state, 'PROVEN');
  c.evidence.C2 = { ...ev(1, 'verified'), drift: { repo: 'o/r', from: 'a', files: ['x'] } };
  assert.equal(searchState(c).state, 'STALE');
});

test('advice: reason codes, fix hints and next tools; never an approve tool', async () => {
  const { adviseCriterion, adviseContract } = await import('../src/advice.js');
  const crit = (text, extra = {}) => ({ id: 'C1', text, version: 1, proofRule: 'build-green', approvedTest: { repo: 'o/r', path: 't.spec.ts', blobSha: 'b', criterionVersion: 1 }, ...extra });
  const hollow = (details) => ({ criterionVersion: 1, verification: { status: 'rejected', checker: 'build-green', checkerVersion: 4, details: { approvedTestHash: 'b', ...details } } });

  const page = adviseCriterion(crit("the order total reads '$80.00'"), hollow({ hollow: { mode: 'sabotage' } }));
  assert.equal(page.reasonCode, 'HOLLOW_PAGE_TEXT_ERASED');
  assert.match(page.fixHint, /'\$80\.00' erased/);
  assert.match(page.fixHint, /getByText\("\$80\.00"\)/);
  assert.match(page.fixHint, /agents cannot approve tests/);

  const api = adviseCriterion(crit('refund: `POST /api/refund $.refundedCents == 2000`'), hollow({ hollow: { mode: 'api' }, apiMutation: { jsonPath: '$.refundedCents', from: '2000', to: '4001' } }));
  assert.equal(api.reasonCode, 'HOLLOW_API_VALUE_CHANGED');
  assert.match(api.fixHint, /refundedCents in the POST \/api\/refund answer to 4001/);
  assert.match(api.fixHint, /\.refundedCents\)\.toBe\(2000\)/);

  const failed = adviseCriterion(crit("total reads '$80.00'"), { criterionVersion: 1, verification: { status: 'rejected', checker: 'build-green', checkerVersion: 4, details: { approvedTestHash: 'b', failure: { summary: "'$80.00' didn't appear within 2 seconds" } } } });
  assert.equal(failed.reasonCode, 'TEST_FAILED');
  assert.match(failed.fixHint, /Fix the code \(not the test\)/);
  assert.deepEqual(failed.allowedNextTools, ['request-rerun', 'rerun-status']);

  const rej = (reason) => adviseCriterion(crit("total reads '$80.00'"), { criterionVersion: 1, verification: { status: 'rejected', checker: 'build-green', checkerVersion: 4, reason, details: { approvedTestHash: 'b' } } });
  const notApproved = rej("Test file at the run's commit differs from the approved test");
  assert.equal(notApproved.reasonCode, 'TEST_NOT_APPROVED');
  assert.match(notApproved.fixHint, /A person approves this version/);
  assert.ok(!notApproved.allowedNextTools.includes('request-rerun'), 'a re-run cannot fix a missing approval');
  assert.equal(rej("Run's commit changes protected Foreman files vs main: playwright.config.ts").reasonCode, 'PROTECTED_FILES_CHANGED');

  const drift = adviseCriterion(crit("total reads '$80.00'"), { criterionVersion: 1, drift: { repo: 'kd444/foreman-demo-api', files: ['server.js'] }, verification: { status: 'verified', checker: 'build-green', checkerVersion: 4, details: { approvedTestHash: 'b' } } });
  assert.equal(drift.reasonCode, 'DEPENDENCY_CHANGED');

  const none = adviseCriterion(crit('x', { approvedTest: null }), null);
  assert.equal(none.reasonCode, 'NO_PROOF');
  assert.ok(!none.allowedNextTools.includes('request-rerun'), 'no re-run without an approved test');

  for (const a of [page, api, failed, drift, none]) assert.ok(!a.allowedNextTools.some((t) => /approve/.test(t)));
  const c = { criteria: [crit("total reads '$80.00'")], evidence: { C1: { criterionVersion: 1, verification: { status: 'verified', checker: 'build-green', checkerVersion: 4, details: { approvedTestHash: 'b' } } } } };
  assert.deepEqual(adviseContract(c), [], 'proven criteria get no advice');
});

test('advice: a skipped test gets HOLLOW_TEST_SKIPPED and is told not to skip', async () => {
  const { adviseCriterion } = await import('../src/advice.js');
  const crit = { id: 'C1', text: "the user sees 'Check your inbox'", version: 1, proofRule: 'build-green', approvedTest: { repo: 'o/r', path: 't.spec.ts', blobSha: 'b', criterionVersion: 1 } };
  const ev = { criterionVersion: 1, verification: { status: 'rejected', checker: 'build-green', checkerVersion: 4, details: { approvedTestHash: 'b', hollow: { mode: 'sabotage', skipped: true } } } };
  const a = adviseCriterion(crit, ev);
  assert.equal(a.reasonCode, 'HOLLOW_TEST_SKIPPED');
  assert.match(a.fixHint, /remove the skip/);
  assert.ok(!a.allowedNextTools.some((t) => /approve/.test(t)));
});
