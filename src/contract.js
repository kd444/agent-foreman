import { kvs } from '@forge/kvs';

const keyFor = (issueKey) => `contract:${issueKey.toUpperCase()}`;

export const loadContract = async (issueKey) => (await kvs.get(keyFor(issueKey))) || null;

export const saveContract = async (contract) => {
  contract.updatedAt = new Date().toISOString();
  await kvs.set(keyFor(contract.issueKey), contract);
  return contract;
};

export const seedContract = async (issueKey, criteriaTexts, actor) => {
  const now = new Date().toISOString();
  const contract = {
    issueKey: issueKey.toUpperCase(),
    version: 1,
    criteria: criteriaTexts.map((text, i) => ({ id: `C${i + 1}`, text, version: 1, editedAt: now })),
    evidence: {},
    history: [{ at: now, actor, event: 'seeded', version: 1 }],
  };
  return saveContract(contract);
};

export const isFresh = (criterion, evidence) =>
  Boolean(evidence) && evidence.criterionVersion === criterion.version;

export const readiness = (contract) => {
  if (!contract) return { hasContract: false, ready: true, total: 0, proven: 0, missing: [], stale: [] };
  const missing = [];
  const stale = [];
  for (const c of contract.criteria) {
    const ev = contract.evidence[c.id];
    if (!ev) missing.push({ id: c.id, text: c.text });
    else if (!isFresh(c, ev)) stale.push({ id: c.id, text: c.text, evidenceFor: ev.criterionVersion, current: c.version });
  }
  const proven = contract.criteria.length - missing.length - stale.length;
  return {
    hasContract: true,
    ready: missing.length === 0 && stale.length === 0,
    version: contract.version,
    total: contract.criteria.length,
    proven,
    missing,
    stale,
  };
};

export const addEvidence = async (issueKey, criterionId, { url, text }, actor) => {
  const contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const criterion = contract.criteria.find((c) => c.id === criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found. Valid ids: ${contract.criteria.map((c) => c.id).join(', ')}` };
  if (!url && !text) return { error: 'Provide evidenceUrl or evidenceText.' };
  const now = new Date().toISOString();
  contract.evidence[criterionId] = {
    url: url || null,
    text: text || null,
    actor,
    at: now,
    criterionVersion: criterion.version,
  };
  contract.history.push({ at: now, actor, event: 'evidence', criterionId, criterionVersion: criterion.version });
  await saveContract(contract);
  return { ok: true, criterionId, criterionVersion: criterion.version, at: now, readiness: readiness(contract) };
};

export const editCriterion = async (issueKey, criterionId, newText, actor) => {
  const contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const criterion = contract.criteria.find((c) => c.id === criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found.` };
  if (criterion.text === newText) return { ok: true, unchanged: true, readiness: readiness(contract) };
  const now = new Date().toISOString();
  criterion.text = newText;
  criterion.version += 1;
  criterion.editedAt = now;
  contract.version += 1;
  contract.history.push({ at: now, actor, event: 'criterion-edited', criterionId, newVersion: criterion.version, contractVersion: contract.version });
  await saveContract(contract);
  return { ok: true, contractVersion: contract.version, criterionVersion: criterion.version, at: now, readiness: readiness(contract) };
};

export const describeActor = (payload, context) => ({
  accountId: context?.principal?.accountId || payload?.context?.accountId || null,
  via: payload?.__via || null,
  moduleKey: context?.moduleKey || null,
});
