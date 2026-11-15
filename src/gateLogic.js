// Pure gate decision with injected I/O so it can be unit-tested. Fails closed on read errors.
import { readiness, gateMessage, GATE_STORAGE_ERROR, GATE_ISSUE_ERROR } from './readiness.js';
import { needsIssueFields, shouldEnforce } from './policy.js';

export const decideGate = async (issueKey, { loadContract, loadSettings, readIssueFields }) => {
  if (!issueKey) return { result: false, why: 'no issue key', errorMessage: GATE_ISSUE_ERROR };
  let contract;
  let settings;
  try {
    [contract, settings] = await Promise.all([loadContract(issueKey), loadSettings()]);
  } catch (e) {
    return { result: false, why: `storage error: ${e?.message || e}`, errorMessage: GATE_STORAGE_ERROR };
  }
  // No contract = not managed by Foreman (keeps unrelated work items moving).
  if (!contract) return { result: true, why: 'no contract' };
  const r = readiness(contract);
  if (r.ready) return { result: true, why: 'ready', readiness: r };
  let fields = null;
  if (needsIssueFields(settings.policy)) {
    try {
      fields = await readIssueFields(issueKey);
    } catch (e) {
      return { result: false, why: `issue read error: ${e?.message || e}`, errorMessage: GATE_ISSUE_ERROR, readiness: r };
    }
  }
  const p = shouldEnforce(settings.policy, fields);
  if (!p.enforce) return { result: true, why: `not enforced: ${p.why}`, readiness: r };
  return { result: false, why: `enforced: ${p.why}`, errorMessage: gateMessage(r), readiness: r };
};
