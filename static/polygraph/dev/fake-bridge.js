// Preview only: stands in for @forge/bridge so the strip renders on fixture data in a plain browser.
// Fixture rows go through the same view model as the real resolver (src/polygraph/view.js).
import { stripModel, lineFor } from '../../../src/polygraph/view.js';
import snaps from '../../../src/generated/demoSnaps.js';

const SHA = '7c41e9a2b0d35f6e8a1c2d3e4f5a6b7c8d9e0f12';
const SHA2 = 'e3f0a91c4d2b5e6f7a8b9c0d1e2f3a4b5c6d7e8f';
const vd = (status, details, reason) => ({ criterionVersion: 1, at: '2026-12-12T15:04:00Z', verification: { status, reason, checkedAt: '2026-12-12T15:09:00Z', details: { runId: 46348199975, repo: 'demo/checkout', headSha: SHA, branch: 'main', startedAt: '2026-12-12T15:04:00Z', ...details } } });
const takes = (page, api) => [{ mode: 'page', conclusion: page }, { mode: 'api', conclusion: api }, { mode: 'base', conclusion: 'failure' }];
const ROWS = [
  { id: 'C1', text: "Checkout shows 'Total: $80.00' after SAVE20", state: 'proven', evidence: vd('verified', { counterTakes: takes('success', 'success'), apiMutation: { jsonPath: '$.total', from: 80, to: 81 } }) },
  { id: 'C2', text: 'The coupon can only be applied once per order', state: 'hollow', verificationReason: 'HOLLOW: C2 test still passed', evidence: vd('rejected', { counterTakes: takes('failure', null), hollow: { mode: 'page' } }) },
  { id: 'C3', text: "The discount line reads 'SAVE20 −$20.00'", state: 'stale', evidence: { ...vd('verified', { counterTakes: takes('success', 'success') }), drift: { repo: 'demo/discount-api', from: SHA, to: SHA2, message: 'Round discounts half-up', detectedAt: '2026-12-13T09:12:00Z', compareUrl: 'https://github.com' } } },
  { id: 'C4', text: 'Expired coupons show a clear error', state: 'proven', verdict: 'AWAITING-MERGE', evidence: vd('verified', { branch: 'agent/fix-expired', counterTakes: takes('success', null) }) },
  { id: 'C5', text: "Cart badge shows '3 items'", state: 'unverified', verificationReason: 'C5 passed, but the attack left no visible break', evidence: vd('unverified', {}) },
  { id: 'C6', text: 'Free shipping over $100', state: 'missing' },
];
const REPLAYS = {
  C2: { deciding: 'lookalike:$180.00', commit: { sha: SHA, repo: 'demo/checkout' }, traceUrl: 'https://trace.playwright.dev/', attacks: [
    { id: 'lookalike:$180.00', kind: 'lookalike', change: { from: '$80.00', to: '$180.00' }, result: 'survived', witness: { confirmed: true, detail: 'DOM shows $180.00' } },
    { kind: 'wrongline', result: 'survived', witness: { confirmed: true, detail: 'value moved to the shipping row' } },
    { kind: 'crosswire', change: { from: 8000, to: 16001 }, result: 'caught', witness: { confirmed: true } },
  ] },
  C5: { attacks: [{ kind: 'lookalike', change: { from: '3 items', to: '13 items' }, result: 'inconclusive', witness: { confirmed: false, detail: 'badge still read 3 items' } }] },
};
const snap = Object.values(snaps)[0] || {};
const params = new URLSearchParams(location.search);
if (params.get('theme') === 'dark') document.documentElement.setAttribute('data-color-mode', 'dark');

export const invoke = async (name, payload) => {
  await new Promise((r) => setTimeout(r, 120));
  if (name === 'strip') return { issueKey: 'FIXTURE', hasContract: true, ...stripModel(ROWS, REPLAYS) };
  if (name === 'replay') {
    const row = ROWS.find((r) => r.id === payload.criterionId);
    return { available: true, line: lineFor(row, REPLAYS[row.id] || null), frames: row.evidence ? { real: snap.real, attacked: snap.sabotaged } : null, framesReason: row.evidence ? null : 'No Foreman Verify run is attached to this criterion.' };
  }
  throw new Error(`no fixture for ${name}`);
};
export const view = { theme: { enable: async () => {} } };
export const router = { open: async (u) => window.open(u, '_blank') };
