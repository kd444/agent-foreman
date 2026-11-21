import { kvs } from '@forge/kvs';
import { fetch } from '@forge/api';
import { readiness, buildContract, nextCriterionId, ruleOf, PROOF_RULES, URL_LESS_RULES } from './readiness.js';
import { verifyEvidence } from './verify/index.js';
import { fetchTestForApproval } from './verify/github.js';

export { readiness, isFresh } from './readiness.js';

const keyFor = (issueKey) => `contract:${issueKey.toUpperCase()}`;

export const loadContract = async (issueKey) => (await kvs.get(keyFor(issueKey))) || null;

export const saveContract = async (contract) => {
  contract.updatedAt = new Date().toISOString();
  await kvs.set(keyFor(contract.issueKey), contract);
  return contract;
};

// Spike seeding (ops web trigger). Overwrites any existing contract.
export const seedContract = async (issueKey, criteria, actor) => saveContract(buildContract(issueKey, criteria, actor, 'seeded'));

// Panel / admin creation. Refuses to overwrite an existing contract.
export const createContract = async (issueKey, criteria, actor, templateId = null) => {
  const clean = (criteria || []).filter((c) => String(typeof c === 'string' ? c : c?.text || '').trim());
  if (!clean.length) return { error: 'Add at least one criterion.' };
  if (clean.length > 20) return { error: 'At most 20 criteria.' };
  if (await loadContract(issueKey)) return { error: `${issueKey} already has a Done Contract.` };
  const contract = buildContract(issueKey, clean, actor, 'created');
  if (templateId) contract.history[0].templateId = templateId;
  await saveContract(contract);
  return { ok: true, contract, readiness: readiness(contract) };
};

// GitHub answers are cached in KVS (key ghcache:<sha256 of path>) to stay under 60 requests/hour.
const kvsCache = { get: (k) => kvs.get(k), set: (k, v) => kvs.set(k, v) };

// Optional GitHub token (Forge encrypted variable GITHUB_TOKEN) so checkers can read private repos.
const githubToken = () => process.env.GITHUB_TOKEN || null;

// opts.graph: Teamwork Graph reader, only passed from user-context callers (see src/graph.js).
const runCheck = (criterion, { url, text }, opts = {}) =>
  verifyEvidence(ruleOf(criterion), { url, text }, { fetch, cache: kvsCache, graph: opts.graph || null, githubToken: githubToken() }, { criterion });

export const addEvidence = async (issueKey, criterionId, { url, text }, actor, opts = {}) => {
  const contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const criterion = contract.criteria.find((c) => c.id === criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found. Valid ids: ${contract.criteria.map((c) => c.id).join(', ')}` };
  if (!url && !text && !URL_LESS_RULES.includes(ruleOf(criterion))) return { error: 'Provide evidenceUrl or evidenceText.' };
  const verification = await runCheck(criterion, { url, text }, opts);
  const now = new Date().toISOString();
  contract.evidence[criterionId] = {
    url: url || null,
    text: text || null,
    actor,
    at: now,
    criterionVersion: criterion.version,
    verification,
  };
  contract.history.push({ at: now, actor, event: 'evidence', criterionId, criterionVersion: criterion.version, verification: verification.status });
  await saveContract(contract);
  return { ok: true, criterionId, criterionVersion: criterion.version, at: now, verification, readiness: readiness(contract) };
};

// Re-run the checker on existing evidence (e.g. the PR got merged after the proof was submitted).
export const reverifyEvidence = async (issueKey, criterionId, actor, opts = {}) => {
  const contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const criterion = contract.criteria.find((c) => c.id === criterionId);
  const ev = contract.evidence[criterionId];
  if (!criterion || !ev) return { error: `No evidence on ${criterionId} to re-check.` };
  const verification = await runCheck(criterion, ev, opts);
  ev.verification = verification;
  contract.history.push({ at: verification.checkedAt, actor, event: 'reverified', criterionId, verification: verification.status });
  await saveContract(contract);
  return { ok: true, criterionId, verification, readiness: readiness(contract) };
};

// A human approves the generated test for one criterion version: pin repo, path and git blob sha.
// Deliberately not exposed as a Rovo/MCP action, so an agent can't approve its own test.
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
const PATH_RE = /^(?!.*\.\.)[\w./-]+$/;
export const approveTest = async (issueKey, criterionId, { repo, path, ref }, actor) => {
  const contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const criterion = contract.criteria.find((c) => c.id === criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found.` };
  const cleanRepo = String(repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '');
  const cleanPath = String(path || `tests/foreman/${criterionId}.spec.ts`).trim();
  if (!REPO_RE.test(cleanRepo)) return { error: 'Repository must look like owner/repo.' };
  if (!PATH_RE.test(cleanPath)) return { error: 'Test path looks invalid.' };
  const got = await fetchTestForApproval({ repo: cleanRepo, path: cleanPath, ref: String(ref || '').trim() || null }, criterion, { fetch, githubToken: githubToken() });
  if (got.error) return { error: got.error };
  const now = new Date().toISOString();
  criterion.approvedTest = {
    repo: cleanRepo, path: cleanPath, ref: got.ref, blobSha: got.blobSha, criterionVersion: criterion.version,
    approvedBy: actor?.accountId || null, via: actor?.via || null, at: now,
  };
  contract.history.push({ at: now, actor, event: 'test-approved', criterionId, criterionVersion: criterion.version, blobSha: got.blobSha });
  await saveContract(contract);
  return { ok: true, criterionId, approvedTest: criterion.approvedTest, readiness: readiness(contract) };
};

// Change text and/or proof rule. Any real change bumps the version, so old evidence goes stale.
export const editCriterion = async (issueKey, criterionId, change, actor) => {
  const { text: newText, proofRule } = typeof change === 'string' ? { text: change } : change || {};
  const contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const criterion = contract.criteria.find((c) => c.id === criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found.` };
  if (proofRule && !PROOF_RULES.includes(proofRule)) return { error: `Unknown proof rule ${proofRule}.` };
  const textChanged = newText != null && String(newText).trim() && String(newText).trim() !== criterion.text;
  const ruleChanged = proofRule && proofRule !== ruleOf(criterion);
  if (!textChanged && !ruleChanged) return { ok: true, unchanged: true, readiness: readiness(contract) };
  const now = new Date().toISOString();
  if (textChanged) criterion.text = String(newText).trim();
  if (ruleChanged) criterion.proofRule = proofRule;
  criterion.version += 1;
  criterion.editedAt = now;
  contract.version += 1;
  contract.history.push({ at: now, actor, event: 'criterion-edited', criterionId, newVersion: criterion.version, contractVersion: contract.version });
  await saveContract(contract);
  return { ok: true, contractVersion: contract.version, criterionVersion: criterion.version, at: now, readiness: readiness(contract) };
};

export const addCriterion = async (issueKey, { text, proofRule }, actor) => {
  const contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  if (!String(text || '').trim()) return { error: 'Criterion text is required.' };
  if (contract.criteria.length >= 20) return { error: 'At most 20 criteria.' };
  const now = new Date().toISOString();
  const id = nextCriterionId(contract);
  contract.criteria.push({ id, text: String(text).trim(), proofRule: ruleOf({ proofRule }), version: 1, editedAt: now });
  contract.version += 1;
  contract.history.push({ at: now, actor, event: 'criterion-added', criterionId: id, contractVersion: contract.version });
  await saveContract(contract);
  return { ok: true, criterionId: id, readiness: readiness(contract) };
};

// Who did it, and through which route. Rovo action payloads carry context.agentId; MCP calls don't
// (both run as the signed-in human), so "mcp" means "action call without a Rovo agent id".
export const describeActor = (payload, context, via) => ({
  accountId: context?.principal?.accountId || context?.accountId || payload?.context?.accountId || null,
  via: via || payload?.__via || (payload?.context?.agentId ? 'rovo' : 'mcp'),
  agentId: payload?.context?.agentId || null,
  moduleKey: context?.moduleKey || payload?.context?.moduleKey || null,
});
