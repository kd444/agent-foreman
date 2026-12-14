// Pure policy logic: which work items the Done gate enforces.

export const DEFAULT_POLICY = {
  // "everyone": every work item with a Done Contract is gated.
  // "agents-only": only "agent work" is gated (see isAgentWork).
  mode: 'everyone',
  agentLabel: 'ai-agent',
  // Optional extra account ids treated as agents (e.g. a dedicated bot user that is not an app account).
  agentAccountIds: [],
  // Safe defaults (2026-12-13). In a protected project, a work item with no Done Contract can't
  // reach Done: otherwise deleting or never writing the contract is the way around the gate.
  blockWithoutContract: true,
  // The person approving a test can't be the one whose proof (their own, or their agent's, since
  // Rovo and MCP calls run as the signed-in human) is the latest on that criterion.
  separateApprover: true,
};

export const POLICY_MODES = ['everyone', 'agents-only'];

export const normalizePolicy = (p = {}) => ({
  mode: POLICY_MODES.includes(p.mode) ? p.mode : DEFAULT_POLICY.mode,
  agentLabel: typeof p.agentLabel === 'string' && p.agentLabel.trim() ? p.agentLabel.trim() : DEFAULT_POLICY.agentLabel,
  agentAccountIds: Array.isArray(p.agentAccountIds)
    ? p.agentAccountIds.map((s) => String(s).trim()).filter(Boolean)
    : [],
  blockWithoutContract: p.blockWithoutContract !== false,
  separateApprover: p.separateApprover !== false,
  // Off by default (2026-12-14): with Done visible, Jira says why it refuses ("Blocked by Agent
  // Foreman: C1 (hollow proof)"). Hidden, people just see Done missing and don't know why.
  hideDone: p.hideDone === true,
});

// Rovo and MCP actions run as the signed-in human, so the caller can't tell us it's an agent.
// Instead we look at the work item: assigned to an app/agent account, or labelled as agent work.
// `fields` is the Jira issue "fields" object (assignee, labels).
export const isAgentWork = (fields, policy) => {
  const p = normalizePolicy(policy);
  const assignee = fields?.assignee;
  if (assignee?.accountType === 'app') return { agent: true, why: 'assignee is an app account' };
  if (assignee?.accountId && p.agentAccountIds.includes(assignee.accountId)) return { agent: true, why: 'assignee is a listed agent account' };
  const labels = (fields?.labels || []).map((l) => String(l).toLowerCase());
  if (labels.includes(p.agentLabel.toLowerCase())) return { agent: true, why: `label ${p.agentLabel}` };
  return { agent: false, why: 'not agent work' };
};

export const needsIssueFields = (policy) => normalizePolicy(policy).mode === 'agents-only';

export const shouldEnforce = (policy, fields) => {
  const p = normalizePolicy(policy);
  if (p.mode === 'everyone') return { enforce: true, why: 'policy: everyone' };
  const a = isAgentWork(fields, p);
  return { enforce: a.agent, why: a.why };
};
