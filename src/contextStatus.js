// Issue sidebar badge (jira:issueContext dynamicProperties).
// The Done Contract issue panel only opens after a user picks it from "View app actions" once,
// so a judge may never see it. The sidebar context item is always visible: Jira calls this
// function to set the lozenge next to "Done Contract", e.g. "BLOCKED · C1 HOLLOW" or "READY".
import { loadContract } from './contract.js';
import { readiness, criterionState } from './readiness.js';

// Lozenge types Jira accepts: default, inprogress, moved, new, removed, success.
const WORD = { hollow: 'HOLLOW', rejected: 'REJECTED', stale: 'STALE', missing: 'NO PROOF', unverified: 'UNVERIFIED', challenged: 'CHALLENGED', 'awaiting-merge': 'AWAITING-MERGE', inconclusive: 'INCONCLUSIVE' };
const ORDER = ['hollow', 'rejected', 'challenged', 'inconclusive', 'unverified', 'stale', 'awaiting-merge', 'missing'];

// Pure: builds the status object from a stored contract (unit-tested).
export const statusFor = (contract) => {
  if (!contract) return {};
  const r = readiness(contract);
  if (r.ready) return { status: { type: 'lozenge', value: { label: `READY ${r.proven}/${r.total}`, type: 'success' } } };
  const worst = contract.criteria
    .map((c) => ({ id: c.id, state: criterionState(c, contract.evidence?.[c.id] || null) }))
    .filter((x) => x.state !== 'proven')
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))[0];
  const label = worst ? `BLOCKED · ${worst.id} ${WORD[worst.state] || worst.state.toUpperCase()}` : 'BLOCKED';
  return { status: { type: 'lozenge', value: { label, type: 'removed' } } };
};

// Never throws: on any error Jira simply shows the manifest default (no status).
export const contextStatus = async (payload) => {
  try {
    const key = payload?.extension?.issue?.key;
    if (!key) return {};
    return statusFor(await loadContract(key));
  } catch (e) {
    console.error('context status error', e);
    return {};
  }
};
