// Pure gate decision with injected I/O so it can be unit-tested. Fails closed on read errors.
import { readiness, gateMessage, GATE_STORAGE_ERROR, GATE_ISSUE_ERROR, GATE_NO_CONTRACT } from './verdicts.js';
import { needsIssueFields, shouldEnforce, normalizePolicy } from './policy.js';

const projectOf = (issueKey) => String(issueKey).split('-')[0].toUpperCase();

// loadProjectSettings(projectKey) -> { protected } (src/settings.js); optional for older callers.
// restoreMirror(contract) -> bool: rewrites the issue property "foreman" from storage. The hidden-Done
// condition reads that property, which anyone who can edit the item can forge; when the gate blocks,
// it puts the true verdict back so Done hides again. Best effort: never changes the verdict.
export const decideGate = async (issueKey, deps) => {
  const out = await decide(issueKey, deps);
  if (out.result || !out.contract || !deps.restoreMirror) return strip(out);
  let restored = false;
  try {
    restored = Boolean(await deps.restoreMirror(out.contract));
  } catch {
    restored = false;
  }
  return { ...strip(out), mirrorRestored: restored };
};
const strip = ({ contract: _contract, ...rest }) => rest;

const decide = async (issueKey, { loadContract, loadSettings, readIssueFields, loadProjectSettings = null }) => {
  if (!issueKey) return { result: false, why: 'no issue key', errorMessage: GATE_ISSUE_ERROR };
  let contract;
  let settings;
  try {
    [contract, settings] = await Promise.all([loadContract(issueKey), loadSettings()]);
  } catch (e) {
    return { result: false, why: `storage error: ${e?.message || e}`, errorMessage: GATE_STORAGE_ERROR };
  }
  if (!contract) {
    // No contract: outside protected projects Foreman isn't managing it (a workflow can be shared
    // with other projects). Inside one, that's a way around the gate, so it is blocked.
    if (!normalizePolicy(settings.policy).blockWithoutContract || !loadProjectSettings) return { result: true, why: 'no contract' };
    let project;
    try {
      project = await loadProjectSettings(projectOf(issueKey));
    } catch (e) {
      return { result: false, why: `storage error: ${e?.message || e}`, errorMessage: GATE_STORAGE_ERROR };
    }
    if (!project?.protected) return { result: true, why: 'no contract, project not protected' };
  }
  let r;
  try {
    r = contract ? readiness(contract) : null;
  } catch (e) {
    return { result: false, why: `unreadable contract: ${e?.message || e}`, errorMessage: GATE_STORAGE_ERROR };
  }
  if (r?.ready) return { result: true, why: 'ready', readiness: r };
  let fields = null;
  if (needsIssueFields(settings.policy)) {
    try {
      fields = await readIssueFields(issueKey);
    } catch (e) {
      return { result: false, why: `issue read error: ${e?.message || e}`, errorMessage: GATE_ISSUE_ERROR, readiness: r, contract };
    }
  }
  const p = shouldEnforce(settings.policy, fields);
  if (!p.enforce) return { result: true, why: `not enforced: ${p.why}`, readiness: r };
  if (!r) return { result: false, why: `enforced: no contract in a protected project; ${p.why}`, errorMessage: GATE_NO_CONTRACT };
  return { result: false, why: `enforced: ${p.why}`, errorMessage: gateMessage(r), readiness: r, contract };
};
