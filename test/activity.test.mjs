// Activity log: one line per thing asked of Foreman about a work item.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordActivity, loadActivity, outcomeOf } from '../src/activity.js';

const memory = () => { const m = new Map(); return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); } }; };

test('entries are kept newest first, at most 30', async () => {
  const store = memory();
  for (let i = 0; i < 35; i += 1) await recordActivity('fmn-1', { tool: 't', via: 'mcp', accountId: 'a', outcome: String(i) }, store, () => `2026-12-01T00:00:${String(i).padStart(2, '0')}Z`);
  const list = await loadActivity('FMN-1', 30, store);
  assert.equal(list.length, 30);
  assert.equal(list[0].outcome, '34');
});

test('a store failure never throws', async () => {
  const broken = { get: async () => { throw new Error('down'); }, set: async () => {} };
  await recordActivity('FMN-1', { tool: 't' }, broken);
  assert.deepEqual(await loadActivity('FMN-1', 5, broken), []);
});

test('outcomes say the verdict people see', () => {
  assert.equal(outcomeOf('check-done-ready', { ready: false, advice: [{ id: 'C1', state: 'HOLLOW' }] }), 'not ready: C1 HOLLOW');
  assert.equal(outcomeOf('rerun-status', { phase: 'done', verification: { status: 'rejected', reason: 'HOLLOW: C1 test still passed' } }), 'run finished: HOLLOW');
  assert.equal(outcomeOf('rerun-status', { phase: 'done', verification: { status: 'verified' } }), 'run finished: PROVEN');
  assert.equal(outcomeOf('move-to-done', { ok: false, body: '{"errorMessages":["Blocked by Agent Foreman: C1 (hollow proof). See Done Contract panel."]}' }), 'refused: Blocked by Agent Foreman: C1 (hollow proof).');
  assert.match(outcomeOf('submit-evidence', { error: 'Provide evidenceUrl' }), /^refused:/);
});
