import { loadContract, readiness, addEvidence, editCriterion, challengeCriterion, describeActor } from './contract.js';
import { makeIssueGraph } from './graph.js';
import { verificationStatus, verificationReason, ruleOf, isFresh, summarize, activeChallenge } from './readiness.js';
import { loadSettings } from './settings.js';
import { publicSettings } from './settingsModel.js';
import { transitionToDone } from './jira.js';

const keyFrom = (payload) => (payload?.issueKey || payload?.context?.jira?.issueKey || '').trim().toUpperCase();

const logCall = (name, payload, context) =>
  console.log(JSON.stringify({ action: name, payloadKeys: Object.keys(payload || {}), payloadContext: payload?.context, principal: context?.principal, moduleKey: context?.moduleKey }));

export const getContract = async (payload, context) => {
  logCall('get-contract', payload, context);
  const issueKey = keyFrom(payload);
  if (!issueKey) return { error: 'issueKey is required' };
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
  return challengeCriterion(issueKey, criterionId, { reason: payload.reason }, describeActor(payload, context));
};

export const submitEvidence = async (payload, context) => {
  logCall('submit-evidence', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId) return { error: 'issueKey and criterionId are required' };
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
  const r = readiness(await loadContract(issueKey));
  return { issueKey, summary: summarize(issueKey, r), ...r };
};

export const editCriterionAction = async (payload, context) => {
  logCall('edit-criterion', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId || !payload?.newText) return { error: 'issueKey, criterionId and newText are required' };
  return editCriterion(issueKey, criterionId, { text: payload.newText, proofRule: payload.proofRule || undefined }, describeActor(payload, context));
};

export const moveToDone = async (payload, context) => {
  logCall('move-to-done', payload, context);
  const issueKey = keyFrom(payload);
  if (!issueKey) return { error: 'issueKey is required' };
  return transitionToDone(issueKey, 'user');
};

// Read-only: voice persona + policy, so any voice agent / MCP client can configure itself.
export const getForemanSettings = async (payload, context) => {
  logCall('get-foreman-settings', payload, context);
  return publicSettings(await loadSettings());
};
