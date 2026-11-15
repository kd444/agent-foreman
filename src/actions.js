import { loadContract, readiness, addEvidence, editCriterion, describeActor } from './contract';
import { transitionToDone } from './jira';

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
        evidence: ev ? { url: ev.url, text: ev.text, by: ev.actor?.accountId, at: ev.at, fresh: ev.criterionVersion === c.version } : null,
      };
    }),
    readiness: readiness(contract),
  };
};

export const submitEvidence = async (payload, context) => {
  logCall('submit-evidence', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId) return { error: 'issueKey and criterionId are required' };
  return addEvidence(issueKey, criterionId, { url: payload?.evidenceUrl, text: payload?.evidenceText }, describeActor(payload, context));
};

export const checkDoneReady = async (payload, context) => {
  logCall('check-done-ready', payload, context);
  const issueKey = keyFrom(payload);
  if (!issueKey) return { error: 'issueKey is required' };
  const r = readiness(await loadContract(issueKey));
  const summary = !r.hasContract
    ? `${issueKey} has no Done Contract.`
    : r.ready
      ? `${issueKey} is ready for Done: ${r.proven} of ${r.total} criteria proven.`
      : `${issueKey} is NOT ready: ${r.missing.length} of ${r.total} missing evidence, ${r.stale.length} stale.`;
  return { issueKey, summary, ...r };
};

export const editCriterionAction = async (payload, context) => {
  logCall('edit-criterion', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId || !payload?.newText) return { error: 'issueKey, criterionId and newText are required' };
  return editCriterion(issueKey, criterionId, payload.newText, describeActor(payload, context));
};

export const moveToDone = async (payload, context) => {
  logCall('move-to-done', payload, context);
  const issueKey = keyFrom(payload);
  if (!issueKey) return { error: 'issueKey is required' };
  return transitionToDone(issueKey, 'user');
};
