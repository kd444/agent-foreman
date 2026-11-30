import { loadContract, readiness, addEvidence, editCriterion, challengeCriterion, describeActor, rerunCriterion, rerunStatus } from './contract.js';
import { adviseContract } from './advice.js';
import { makeIssueGraph } from './graph.js';
import { verificationStatus, verificationReason, ruleOf, isFresh, summarize, activeChallenge } from './readiness.js';
import { transitionToDone } from './jira.js';
import { recordEvent } from './passport.js';
import { guard } from './access.js';

const keyFrom = (payload) => (payload?.issueKey || payload?.context?.jira?.issueKey || '').trim().toUpperCase();

const logCall = (name, payload, context) =>
  console.log(JSON.stringify({ action: name, payloadKeys: Object.keys(payload || {}), payloadContext: payload?.context, principal: context?.principal, moduleKey: context?.moduleKey }));

export const getContract = async (payload, context) => {
  logCall('get-contract', payload, context);
  const issueKey = keyFrom(payload);
  if (!issueKey) return { error: 'issueKey is required' };
  const denied = await guard('read', issueKey);
  if (denied) return denied;
  const contract = await loadContract(issueKey);
  if (!contract) return { issueKey, hasContract: false };
  return {
    issueKey,
    version: contract.version,
    criteria: contract.criteria.map((c) => {
      const ev = contract.evidence[c.id];
      return {
        id: c.id,
        text: c.text,
        version: c.version,
        proofRule: ruleOf(c),
        evidence: ev
          ? {
            url: ev.url,
            text: ev.text,
            by: ev.actor?.accountId,
            via: ev.actor?.via || null,
            at: ev.at,
            fresh: isFresh(c, ev),
            verification: { ...(ev.verification || {}), status: verificationStatus(c, ev), reason: verificationReason(c, ev) },
          }
          : null,
        challenge: activeChallenge(c)
          ? { reason: c.challenge.reason, at: c.challenge.at, by: c.challenge.challengedBy?.accountId || null }
          : null,
      };
    }),
    readiness: readiness(contract),
  };
};

// Human reviewer only (wired to Rovo actions, not MCP tools).
export const challengeCriterionAction = async (payload, context) => {
  logCall('challenge-criterion', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId || !payload?.reason) return { error: 'issueKey, criterionId and reason are required' };
  const denied = await guard('write', issueKey);
  if (denied) return denied;
  return challengeCriterion(issueKey, criterionId, { reason: payload.reason }, describeActor(payload, context));
};

export const submitEvidence = async (payload, context) => {
  logCall('submit-evidence', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId) return { error: 'issueKey and criterionId are required' };
  const denied = await guard('write', issueKey);
  if (denied) return denied;
  const actor = describeActor(payload, context);
  if (payload?.agentName) actor.selfReportedAgent = String(payload.agentName).slice(0, 80);
  // Rovo / MCP actions run as the user, so the linked-* rules can read Teamwork Graph here.
  const graph = makeIssueGraph(payload?.context?.cloudId || context?.cloudId, issueKey);
  return addEvidence(issueKey, criterionId, { url: payload?.evidenceUrl, text: payload?.evidenceText }, actor, { graph });
};

export const checkDoneReady = async (payload, context) => {
  logCall('check-done-ready', payload, context);
  const issueKey = keyFrom(payload);
  if (!issueKey) return { error: 'issueKey is required' };
  const denied = await guard('read', issueKey);
  if (denied) return denied;
  await recordEvent(issueKey, 'agent-asked', { note: context?.moduleKey || null });
  const contract = await loadContract(issueKey);
  const r = readiness(contract);
  // advice: per unproven criterion, reasonCode + fixHint + allowedNextTools (never an approve tool).
  return { issueKey, summary: summarize(issueKey, r), ...r, advice: adviseContract(contract) };
};

// Starts a fresh Foreman Verify run for one criterion, on the commit its proof is about.
// Agents can ask for a run; they can't approve tests or decide the verdict.
export const requestRerun = async (payload, context) => {
  logCall('request-rerun', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId) return { error: 'issueKey and criterionId are required' };
  const denied = await guard('write', issueKey);
  if (denied) return denied;
  const r = await rerunCriterion(issueKey, criterionId, describeActor(payload, context));
  if (r.error) return r;
  return { ok: true, issueKey, criterionId, ref: r.ref, actionsUrl: r.actionsUrl, next: 'Call rerun-status every 30 seconds or so; a run usually takes 2 to 3 minutes.' };
};

// Follows the run started by request-rerun (or Re-run in Jira). When it has finished, Foreman checks
// it exactly like pasted proof and returns the new verdict.
export const rerunStatusAction = async (payload, context) => {
  logCall('rerun-status', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId) return { error: 'issueKey and criterionId are required' };
  const denied = await guard('read', issueKey);
  if (denied) return denied;
  // Waits up to ~8 s for the run to finish before answering, so agents don't have to poll tightly,
  // and stays well inside Forge's 25 s limit even when GitHub is slow.
  const actor = describeActor(payload, context);
  const started = Date.now();
  let s = await rerunStatus(issueKey, criterionId, actor);
  while (['queued', 'running', 'waiting'].includes(s.phase) && Date.now() - started < 8000) {
    await new Promise((r) => setTimeout(r, 4000));
    s = await rerunStatus(issueKey, criterionId, actor);
  }
  if (s.phase !== 'done') {
    return { issueKey, criterionId, phase: s.phase, runUrl: s.runUrl || null, note: s.note || null, next: s.phase === 'none' ? 'No run is being followed; call request-rerun first.' : 'Still running. Call rerun-status again; each call waits up to ~10 seconds.' };
  }
  const contract = await loadContract(issueKey);
  const r = readiness(contract);
  return {
    issueKey, criterionId, phase: 'done', runUrl: s.runUrl,
    verification: s.verification ? { status: s.verification.status, reason: s.verification.reason } : null,
    summary: summarize(issueKey, r), ready: r.ready, advice: adviseContract(contract),
  };
};

export const editCriterionAction = async (payload, context) => {
  logCall('edit-criterion', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId || !payload?.newText) return { error: 'issueKey, criterionId and newText are required' };
  // Agents may reword a criterion (which makes its proof stale and needs a person to re-approve the
  // test), but never change its proof rule: a weaker rule would let an agent prove it with anything.
  if (payload.proofRule) return { error: 'Agents cannot change a proof rule. A person does that in the Done Contract panel in Jira.' };
  const denied = await guard('write', issueKey);
  if (denied) return denied;
  return editCriterion(issueKey, criterionId, { text: payload.newText }, describeActor(payload, context));
};

export const moveToDone = async (payload, context) => {
  logCall('move-to-done', payload, context);
  const issueKey = keyFrom(payload);
  if (!issueKey) return { error: 'issueKey is required' };
  const denied = await guard('write', issueKey);
  if (denied) return denied;
  return transitionToDone(issueKey, 'user');
};

