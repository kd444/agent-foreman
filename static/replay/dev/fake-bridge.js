// Preview only: stands in for @forge/bridge so the strip renders on fixture data in a plain browser.
// Fixture rows go through the same view model as the real resolver (src/replay/view.js).
import { stripModel, lineFor, blinkOf } from '../../../src/replay/view.js';
import { lifeOf, strengthOf, oneTimeline } from '../../../src/replay/life.js';
import snaps from '../../../src/generated/demoSnaps.js';

const SHA = '7c41e9a2b0d35f6e8a1c2d3e4f5a6b7c8d9e0f12';
const SHA2 = 'e3f0a91c4d2b5e6f7a8b9c0d1e2f3a4b5c6d7e8f';
const vd = (status, details, reason) => ({ criterionVersion: 1, at: '2026-12-12T15:04:00Z', actor: { accountId: 'fx-agent', via: 'mcp', selfReportedAgent: 'Claude Code' }, verification: { status, reason, checkedAt: '2026-12-12T15:09:00Z', details: { runId: 46348199975, repo: 'demo/checkout', headSha: SHA, branch: 'main', startedAt: '2026-12-12T15:04:00Z', ...details } } });
const takes = (page, api) => [{ mode: 'page', conclusion: page }, { mode: 'api', conclusion: api }, { mode: 'base', conclusion: 'failure' }];
const approved = (path) => ({ approvedTest: { repo: 'demo/checkout', path, ref: 'agent/save20', approvedBy: 'fx-lead', via: 'jira', at: '2026-12-12T14:40:00Z' } });
// The whole life of C2 (fixture): the agent writes a strict test, loosens it, a run finds it hollow.
const AGENT = { accountId: 'fx-agent', via: 'mcp', selfReportedAgent: 'Claude Code' };
const HISTORY = [
  { at: '2026-12-10T09:00:00Z', actor: { accountId: 'fx-lead' }, event: 'criterion-added', criterionId: 'C2' },
  { at: '2026-12-11T10:12:00Z', actor: { accountId: 'fx-lead' }, event: 'test-approved', criterionId: 'C2', blobSha: '91ac0e2', watchdog: 'caught' },
  { at: '2026-12-11T10:40:00Z', actor: AGENT, event: 'evidence', criterionId: 'C2', verification: 'verified', run: { runId: '46301', headSha: 'b4d2e10aa', verdict: 'PROVEN' } },
  { at: '2026-12-12T14:40:00Z', actor: { accountId: 'fx-lead' }, event: 'test-approved', criterionId: 'C2', blobSha: '5f3e771', watchdog: 'not-attacked' },
  { at: '2026-12-12T15:03:00Z', actor: AGENT, event: 'testimony', criterionId: 'C2', text: 'This test fails if the order total is wrong or missing' },
  { at: '2026-12-12T15:04:00Z', actor: AGENT, event: 'evidence', criterionId: 'C2', verification: 'rejected', run: { runId: '46348', headSha: SHA, verdict: 'HOLLOW', reason: 'The test still passed when the order total was erased.' } },
];
const STRICT = "await expect(page.locator('#order-total')).toHaveText('$80.00');";
const LOOSE = "await expect(page.getByText('Order total')).toBeVisible();";
const COMMITS = [
  { sha: 'a91c2e0f', at: '2026-12-11T10:05:00Z', author: 'claude-agent', message: 'Add C2 test for SAVE20 total', strength: strengthOf(STRICT) },
  { sha: 'c03f9b17', at: '2026-12-12T14:31:00Z', author: 'claude-agent', message: 'Fix flaky C2 locator', strength: strengthOf(LOOSE) },
];
const TESTIMONY = {
  C1: { text: 'Fails if the plan line shows the wrong plan or price', agent: 'Claude Code', at: '2026-12-12T15:03:00Z' },
  C2: { text: 'This test fails if the order total is wrong or missing', agent: 'Claude Code', at: '2026-12-12T15:03:00Z' },
};
const ROWS = [
  { id: 'C1', text: "The plan line reads 'Acme Annual plan $100.00'", state: 'proven', evidence: vd('verified', { counterTakes: takes('success', 'success'), apiMutation: { jsonPath: '$.total', from: 80, to: 81 } }) },
  { id: 'C2', text: "After applying SAVE20 to a $100.00 cart, the order total reads '$80.00'", state: 'hollow', ...approved('tests/foreman/C2.spec.ts'), verificationReason: 'HOLLOW: C2 test still passed', ...(typeof location !== 'undefined' && /stored/.test(location.search) ? { stored: { recordedAt: '2026-12-14' } } : {}), evidence: vd('rejected', { counterTakes: takes('failure', null), hollow: { mode: 'page' } }) },
  { id: 'C3', text: "The discount line reads 'SAVE20 −$20.00'", state: 'stale', evidence: { ...vd('verified', { counterTakes: takes('success', 'success') }), drift: { repo: 'demo/discount-api', from: SHA, to: SHA2, message: 'Round discounts half-up', files: ['src/api/discount.ts', 'src/rules/rounding.ts'], detectedAt: '2026-12-13T09:12:00Z', compareUrl: 'https://github.com' } } },
  { id: 'C4', text: 'Expired coupons show a clear error', state: 'proven', verdict: 'AWAITING-MERGE', evidence: vd('verified', { branch: 'agent/fix-expired', counterTakes: takes('success', null) }) },
  { id: 'C5', text: "Cart badge shows '3 items'", state: 'unverified', verificationReason: 'C5 passed, but the attack left no visible break', evidence: vd('unverified', {}) },
  { id: 'C6', text: 'Free shipping over $100', state: 'missing' },
];
// Fixture replay.json files in the v1 shape. witness.box is where Foreman's change sat on the page
// (CSS px of the 514×458 checkout screenshot below; FIXTURE values until the engine records them).
const STABLE = { runs: 3, outcomes: ['passed', 'passed', 'passed'], stable: true };
const TOTAL_BOX = { x: 384, y: 324, w: 88, h: 30, vw: 514, vh: 458 };
const crosswire = (result) => ({ id: 'crosswire:$80.00', kind: 'crosswire', target: '$80.00', change: { from: 8000, to: 16001 }, result, witness: { confirmed: true, kind: 'network' } });
const REPLAYS = {
  C1: { verdict: 'PROVEN', criterion: { phrases: ['$100.00'] }, stability: STABLE, commit: { sha: SHA, repo: 'demo/checkout', ref: 'main' }, attacks: [
    { id: 'erase:$100.00', kind: 'erase', target: '$100.00', result: 'caught', witness: { confirmed: true } },
    { id: 'lookalike:-$100.00', kind: 'lookalike', target: '$100.00', change: { from: '$100.00', to: '-$100.00' }, result: 'caught', witness: { confirmed: true } },
    { id: 'wrongline:$100.00', kind: 'wrongline', target: '$100.00', result: 'caught', witness: { confirmed: true } },
    { id: 'crosswire:$100.00', kind: 'crosswire', target: '$100.00', change: { from: 10000, to: 20001 }, result: 'caught', witness: { confirmed: true, kind: 'network' } },
  ] },
  C2: { verdict: 'HOLLOW', deciding: 'erase:$80.00', criterion: { phrases: ['$80.00'] }, stability: STABLE, commit: { sha: SHA, repo: 'demo/checkout', ref: 'main' }, traceUrl: 'https://trace.playwright.dev/', attacks: [
    { id: 'erase:$80.00', kind: 'erase', target: '$80.00', change: { from: '$80.00', to: '' }, result: 'survived', why: 'the test still passed', witness: { confirmed: true, kind: 'dom', detail: '"$80.00" no longer visible', selector: '#order-total', box: TOTAL_BOX } },
    { id: 'lookalike:-$80.00', kind: 'lookalike', target: '$80.00', change: { from: '$80.00', to: '-$80.00' }, result: 'survived', witness: { confirmed: true, kind: 'dom', selector: '#order-total', box: TOTAL_BOX } },
    { id: 'wrongline:$80.00', kind: 'wrongline', target: '$80.00', result: 'caught', witness: { confirmed: true } },
    crosswire('caught'),
  ] },
  C3: { verdict: 'PROVEN', criterion: { phrases: ['SAVE20 −$20.00'] }, stability: STABLE, commit: { sha: SHA, repo: 'demo/checkout', ref: 'main' }, attacks: [
    { id: 'erase', kind: 'erase', result: 'caught', witness: { confirmed: true } }, { id: 'lookalike', kind: 'lookalike', result: 'caught', witness: { confirmed: true } }, crosswire('caught'),
  ] },
  C5: { verdict: 'INCONCLUSIVE', stability: STABLE, attacks: [
    { id: 'erase:3 items', kind: 'erase', result: 'caught', witness: { confirmed: true } },
    { id: 'lookalike:13 items', kind: 'lookalike', change: { from: '3 items', to: '13 items' }, result: 'inconclusive', witness: { confirmed: false, detail: 'badge still read 3 items' } },
  ] },
};
// Checkout screenshots for the coupon criteria only: real run vs the run with the total erased.
// The agent's SAVE20 test on the fixed checkout (HOLLOW, run 46676250196): $80.00 vs erased.
const CHECKOUT = snaps['46676250196:6a562da1156d'] || {};
const FRAMES = { C1: { real: CHECKOUT.real, attacked: null }, C2: { real: CHECKOUT.real, attacked: CHECKOUT.sabotaged, reel: CHECKOUT.reel || null }, C3: { real: CHECKOUT.real, attacked: null } };
const params = new URLSearchParams(location.search);
if (params.get('theme') === 'dark') { document.documentElement.setAttribute('data-color-mode', 'dark'); document.documentElement.style.background = '#1d2125'; }
// Preview at a real issue-panel width with ?w=320 (Jira's right column is about 300–400 px).
if (params.get('w')) document.body.style.maxWidth = `${Number(params.get('w'))}px`;

export const invoke = async (name, payload) => {
  await new Promise((r) => setTimeout(r, 120));
  if (name === 'strip') return { issueKey: 'FIXTURE', hasContract: true, ...stripModel(ROWS.map((r) => ({ ...r, testimony: TESTIMONY[r.id] || null })), REPLAYS) };
  if (name === 'replay') {
    const row = ROWS.find((r) => r.id === payload.criterionId);
    const line = lineFor({ ...row, testimony: TESTIMONY[row.id] || null }, REPLAYS[row.id] || null);
    const f = FRAMES[row.id] || null;
    const attackFrames = f?.attacked ? Object.fromEntries(line.attacks.filter((a) => a.kind === 'erase').map((a) => [a.id, f.attacked])) : {};
    return { available: true, line, attackFrames, people: { 'fx-agent': 'Coding agent (fixture)', 'fx-lead': 'Team lead (fixture)' }, timeline: oneTimeline(line, row.id === 'C2' ? lifeOf(row, HISTORY, COMMITS) : null), frames: f, blink: blinkOf({ ...line, runUrl: line.runUrl || 'https://github.com/kd444/foreman-demo-app/actions/runs/46676250196' }, Boolean(f?.real && f?.attacked && f.real !== f.attacked)), framesReason: row.evidence ? null : 'No Foreman Verify run is attached to this criterion.' };
  }
  throw new Error(`no fixture for ${name}`);
};
export const view = { theme: { enable: async () => {} } };
export const router = { open: async (u) => window.open(u, '_blank') };

// Preview only: foremanPreview.approve() in the console plays the panel approving a better test for C2.
const heard = [];
export const events = { on: async (name, fn) => { heard.push([name, fn]); return { unsubscribe() {} }; }, emit: async (name) => heard.forEach(([n, fn]) => n === name && fn()) };
window.foremanPreview = {
  approve: () => {
    Object.assign(ROWS[1], { state: 'proven', verificationReason: null, evidence: vd('verified', { counterTakes: takes('failure', 'failure') }) });
    REPLAYS.C2 = { ...REPLAYS.C2, verdict: 'PROVEN', deciding: null, attacks: REPLAYS.C2.attacks.map((a) => ({ ...a, result: 'caught', why: null })) };
    FRAMES.C2 = { real: CHECKOUT.real, attacked: null }; // the only sample recording is the hollow one
    return events.emit('foreman-contract-changed');
  },
};
