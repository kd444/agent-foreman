import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hollowCatches, doneRefusals, caughtCounts, caughtLine } from '../src/caught.js';

const hollowRun = { runId: '111', headSha: 'abc', verdict: 'HOLLOW' };

test('hollowCatches: one per criterion and run, from history and the current verdict', () => {
  const contract = {
    issueKey: 'FMN-70',
    history: [
      { event: 'evidence', criterionId: 'C1', run: hollowRun },
      { event: 'reverified', criterionId: 'C1', run: hollowRun }, // same run again: not a new catch
      { event: 'evidence', criterionId: 'C1', run: { runId: '222', verdict: 'PROVEN' } },
      { event: 'test-approval-refused', criterionId: 'C2', blobSha: 'b1', runUrl: 'https://github.com/o/r/actions/runs/333/job/9' },
      { event: 'evidence', criterionId: 'C2', run: null },
    ],
    evidence: { C1: { verification: { details: { hollow: { mode: 'sabotage' }, runId: 111 } } } },
  };
  assert.deepEqual(hollowCatches(contract).sort(), ['C1:111', 'C2:333']);
});

test('hollowCatches: nothing stored, nothing counted', () => {
  assert.deepEqual(hollowCatches({}), []);
  assert.deepEqual(hollowCatches({ history: [{ event: 'evidence', criterionId: 'C1', run: { runId: '1', verdict: 'PROVEN' } }] }), []);
});

test('doneRefusals: only moves the Done gate refused', () => {
  assert.equal(doneRefusals([
    { tool: 'move to Done', via: 'gate', outcome: 'refused: C1 is HOLLOW' },
    { tool: 'move to Done', via: 'gate', outcome: 'allowed' },
    { tool: 'move-to-done', via: 'mcp', outcome: 'refused: blocked by the Done gate' }, // the gate entry already counts it
    { tool: 'submit-evidence', via: 'mcp', outcome: 'refused: no' },
    { tool: 'move to Done', via: 'gate', outcome: 'refused: C2 has no proof' },
  ]), 2);
  assert.equal(doneRefusals(undefined), 0);
});

test('caughtCounts and caughtLine: project totals in one line', () => {
  const contracts = [
    { issueKey: 'A-1', history: [{ event: 'evidence', criterionId: 'C1', run: hollowRun }] },
    { issueKey: 'A-2', history: [] },
  ];
  const c = caughtCounts(contracts, { 'A-1': [{ via: 'gate', outcome: 'refused: x' }], 'A-2': [{ via: 'gate', outcome: 'refused: y' }, { via: 'gate', outcome: 'refused: z' }] });
  assert.deepEqual(c, { hollowCaught: 1, doneRefused: 3 });
  assert.equal(caughtLine(c), '1 hollow test caught · 3 Done attempts refused');
  assert.equal(caughtLine({ hollowCaught: 0, doneRefused: 1 }), '0 hollow tests caught · 1 Done attempt refused');
});
