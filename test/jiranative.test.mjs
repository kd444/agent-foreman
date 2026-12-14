// The Jira-native surfaces: the Proof field text and the facts automation rules branch on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proofLabel } from '../src/proofField.js';
import { proofFacts } from '../src/automation.js';
import { rowsFor } from '../src/contractRows.js';
import { lineFor, attackReport } from '../src/polygraph/view.js';
import { CHECKER_VERSIONS } from '../src/readiness.js';

const CV = CHECKER_VERSIONS['build-green'];
const SHA = 'a'.repeat(40);

test('Proof field: worst state first, with the criteria in that state', () => {
  assert.equal(proofLabel({ state: 'HOLLOW', proven: 1, total: 3, criteria: ['C1:PROVEN', 'C2:HOLLOW', 'C3:STALE'] }), 'HOLLOW · C2');
  assert.equal(proofLabel({ state: 'PROVEN', proven: 3, total: 3, criteria: ['C1:PROVEN', 'C2:PROVEN', 'C3:PROVEN'] }), 'PROVEN · 3 of 3');
  assert.equal(proofLabel({ state: 'STALE', proven: 0, total: 6, criteria: ['C1:STALE', 'C2:STALE', 'C3:STALE', 'C4:STALE', 'C5:STALE', 'C6:STALE'] }), 'STALE · C1, C2, C3, C4…');
  assert.equal(proofLabel(null), null);
  assert.equal(proofLabel({ state: 'MISSING', proven: 0, total: 0, criteria: [] }), null);
});

test('automation facts: a HOLLOW item names what Foreman broke, the approver and the fix', () => {
  const c = {
    issueKey: 'FMN-70', version: 1,
    criteria: [{ id: 'C1', version: 1, proofRule: 'build-green', text: 'Refund reads `POST /api/refund $.refundedCents == 2000`',
      approvedTest: { repo: 'o/r', path: 't.spec.ts', ref: 'main', blobSha: 'b', criterionVersion: 1, approvedBy: 'lead-1', at: '2026-12-10T09:00:00Z' } }],
    evidence: { C1: { criterionVersion: 1, at: '2026-12-10T10:00:00Z', verification: { status: 'rejected', reason: 'HOLLOW', checkerVersion: CV,
      details: { runId: 9, repo: 'o/r', headSha: SHA, hollow: { mode: 'api' }, apiMutation: { jsonPath: '$.refundedCents', from: '2000', to: '4001' }, counterTakes: [{ mode: 'api', conclusion: 'success' }] } } } },
  };
  const reports = rowsFor(c).map((row) => attackReport(row, lineFor(row)));
  const f = proofFacts(c, reports);
  assert.equal(f.state, 'HOLLOW');
  assert.equal(f.label, 'HOLLOW · C1');
  assert.equal(f.hollow, 'C1');
  assert.equal(f.approver, 'lead-1');
  assert.match(f.fix, /toBe\(2000\)/);
  assert.match(f.summary, /^C1 is HOLLOW: Foreman .*stayed green\.$/);
});

test('automation facts: no contract is a plain NONE, never an error', () => {
  assert.equal(proofFacts(null, []).state, 'NONE');
});
