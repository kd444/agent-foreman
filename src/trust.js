// Pure trust rules (no Forge imports, unit-tested): who may approve a test, and what clears a
// reviewer's challenge.
import { ruleOf } from './verdicts.js';
import { normalizePolicy } from './policy.js';

// Proof recorded by the admin page's Load demo replays history on purpose; nobody "authored" it.
const REPLAYED = ['admin-page'];

/**
 * Separation of duties: the person approving the test that judges a criterion can't be the
 * author of that criterion's latest proof. Rovo and MCP calls run as the signed-in human, so "their
 * agent's proof" counts as theirs. Returns a refusal message, or null when approval may go ahead.
 */
export const approverConflict = (evidence, actor, policy) => {
  if (!normalizePolicy(policy).separateApprover) return null;
  const author = evidence?.actor;
  if (!author?.accountId || !actor?.accountId || REPLAYED.includes(author.via)) return null;
  if (author.accountId !== actor.accountId) return null;
  const how = author.via === 'mcp' || author.via === 'rovo' ? `through ${author.via === 'mcp' ? 'an MCP agent' : 'Rovo'} ` : '';
  return 'You submitted the latest proof for this criterion ' + how + 'yourself, so someone else must approve the test that judges it. '
    + '(A Jira admin can turn this off for a single-person trial site: Agent Foreman settings, policy separateApprover.)';
};

// Routes an agent's (or CI's) proof comes through. Only the panel is a person at the keyboard.
const AGENT_VIA = ['mcp', 'rovo', 'automation', 'ci'];
export const isAgentActor = (actor) => Boolean(actor?.agentId) || AGENT_VIA.includes(actor?.via);

/**
 * Does new proof clear an open challenge? For a build-green criterion, only verified proof from a
 * test the challenging reviewer approved AFTER the challenge: the agent re-running the same test it
 * was challenged on proves nothing new. For the other rules a person has to add the proof: an agent
 * sending the same pull request again doesn't answer the reviewer. Returns { clearedAt, clearedBy, via } or null.
 */
export const challengeClear = (criterion, verification, actor, now) => {
  const ch = criterion?.challenge;
  if (!ch?.at || ch.clearedAt) return null;
  const rule = ruleOf(criterion);
  if (rule === 'build-green') {
    if (verification?.status !== 'verified') return null;
    const t = criterion.approvedTest;
    const reviewer = ch.challengedBy?.accountId || null;
    const reapproved = t && t.criterionVersion === criterion.version && t.at && t.at > ch.at && (!reviewer || t.approvedBy === reviewer);
    const checkedThatTest = verification?.details?.approvedTestHash === t?.blobSha;
    if (!reapproved || !checkedThatTest) return null;
    return { clearedAt: now, clearedBy: actor, via: 'reviewer-reapproved-test' };
  }
  if (!isAgentActor(actor) && (verification?.status === 'verified' || rule === 'any')) return { clearedAt: now, clearedBy: actor, via: 'new-proof' };
  return null;
};

/** Why an open challenge is still open, for the panel and for agents. */
export const challengeHint = (criterion) => (ruleOf(criterion) === 'build-green'
  ? 'Cleared only by verified proof from a test the reviewer who challenged it approves again.'
  : 'Cleared by verified proof a person adds in the Done Contract panel.');
