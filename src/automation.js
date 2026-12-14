// Jira Automation actions. Automation runs the rule; Foreman supplies the facts. Neither action can
// change a verdict or approve anything.
//
// - Check Foreman proof (GET): the work item's proof state, hollow criteria, the test approver and the
//   first fix line, as outputs a rule can branch on.
// - Send back with Foreman's counterexample (UPDATE): comments what Foreman broke, that the test
//   stayed green and the fix, and assigns the person who approved the test. A built-in "Transition
//   work item" step before it moves the item out of Done.
import api, { route } from '@forge/api';
import { loadContract } from './contract.js';
import { rowsFor } from './contractRows.js';
import { searchState } from './readiness.js';
import { lineFor, attackReport } from './polygraph/view.js';
import { loadReplay } from './polygraph/replayStore.js';
import { proofLabel } from './proofField.js';

const keyOf = (payload) => String(payload?.workItemKey || payload?.issueKey || '').trim().toUpperCase();

/** Pure: the facts a rule needs, from the contract rows and their attack reports. */
export const proofFacts = (contract, reports) => {
  const s = searchState(contract);
  if (!s) return { state: 'NONE', label: 'No Done Contract', hollow: '', approver: '', fix: '', summary: 'This work item has no Done Contract.' };
  const hollow = reports.filter((r) => r.verdict === 'HOLLOW');
  const approved = rowsFor(contract).map((r) => r.approvedTest?.approvedBy).filter(Boolean);
  const first = hollow[0];
  const missed = first?.counterexamples.find((c) => c.testStayedGreen);
  return {
    state: s.state,
    label: proofLabel(s),
    hollow: hollow.map((r) => r.id).join(', '),
    approver: approved[0] || '',
    fix: first?.fixes[0]?.fix || '',
    summary: first
      ? `${first.id} is HOLLOW: Foreman ${missed ? `${missed.label.charAt(0).toLowerCase()}${missed.label.slice(1)}${missed.change ? ` (${missed.change})` : ''}` : 'broke the promise'} and the test stayed green.`
      : `Proof: ${proofLabel(s)}.`,
  };
};

const reportsFor = async (issueKey, contract) => {
  const out = [];
  for (const row of rowsFor(contract)) out.push(attackReport(row, lineFor(row, await loadReplay(issueKey, row))));
  return out;
};

export const proofCheck = async (payload) => {
  const issueKey = keyOf(payload);
  if (!issueKey) return { state: 'NONE', label: '', hollow: '', approver: '', fix: '', summary: 'workItemKey is required' };
  const contract = await loadContract(issueKey);
  return proofFacts(contract, contract ? await reportsFor(issueKey, contract) : []);
};

// Atlassian Document Format: a short paragraph per line, the fix in a code block.
const adf = (lines, code) => ({
  type: 'doc',
  version: 1,
  content: [
    ...lines.filter(Boolean).map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })),
    ...(code ? [{ type: 'codeBlock', attrs: { language: 'typescript' }, content: [{ type: 'text', text: code }] }] : []),
  ],
});

export const sendBack = async (payload) => {
  const issueKey = keyOf(payload);
  if (!issueKey) return { ok: false, result: 'workItemKey is required' };
  const contract = await loadContract(issueKey);
  if (!contract) return { ok: false, result: `${issueKey} has no Done Contract.` };
  const facts = proofFacts(contract, await reportsFor(issueKey, contract));
  if (facts.state !== 'HOLLOW') return { ok: false, result: `${issueKey} is ${facts.state}, not HOLLOW. Nothing sent back.` };
  const body = adf([
    `Agent Foreman: ${facts.summary}`,
    'A test that stays green while the promise is broken can\'t prove it. Fix the test, push, and re-run it; a person approves the new version.',
    facts.fix ? 'Suggested fix:' : null,
  ], facts.fix ? facts.fix.replace(/^[^:]*:\s*/, '') : null);
  const c = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  let assigned = false;
  if (facts.approver && payload?.assignApprover !== 'false') {
    const a = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/assignee`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: facts.approver }),
    });
    assigned = a.status === 204;
  }
  return { ok: c.status === 201, result: `${facts.summary}${assigned ? ' Assigned to the test approver.' : ''}` };
};
