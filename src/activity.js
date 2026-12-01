// Agent activity: what was asked of Foreman about one work item, by whom, and through which route.
// The account always comes from the call's own context (the Jira user the agent acts for), never from
// its inputs, so the log can't be written in someone else's name. Newest first, last 30 kept.
import { kvs } from '@forge/kvs';

const MAX = 30;
const keyOf = (issueKey) => `activity:${String(issueKey).toUpperCase()}`;

export const ROUTES = {
  mcp: 'Agent over MCP',
  rovo: 'Rovo agent',
  panel: 'Done Contract panel',
  gate: 'Move to Done',
};

/** Appends one entry. Best effort: a failure here never changes what the action returns. */
export const recordActivity = async (issueKey, { tool, via, accountId, outcome }, store = kvs, now = () => new Date().toISOString()) => {
  try {
    if (!issueKey || !tool) return;
    const list = (await store.get(keyOf(issueKey))) || [];
    const entry = { at: now(), tool: String(tool), via: via || 'mcp', accountId: accountId || null, outcome: String(outcome || '').slice(0, 200) };
    await store.set(keyOf(issueKey), [entry, ...list].slice(0, MAX));
  } catch (e) {
    console.warn('activity not recorded', tool, String(e?.message || e).slice(0, 120));
  }
};

export const loadActivity = async (issueKey, limit = MAX, store = kvs) => {
  try {
    return ((await store.get(keyOf(issueKey))) || []).slice(0, limit);
  } catch {
    return [];
  }
};

// The verdict word people see: a rejected check whose reason starts with HOLLOW is HOLLOW.
const verdictWord = (v) => {
  if (!v) return 'CHECKED';
  if (/^HOLLOW/.test(String(v.reason || ''))) return 'HOLLOW';
  return { verified: 'PROVEN', rejected: 'REJECTED', unverified: 'UNVERIFIED' }[v.status] || String(v.status || 'checked').toUpperCase();
};

/** A one-line outcome for the log, from what an action returned. */
export const outcomeOf = (tool, result) => {
  if (!result) return 'no answer';
  if (result.error) return `refused: ${result.error}`;
  switch (tool) {
    case 'get-contract':
      return result.hasContract === false ? 'no Done Contract' : 'read the Done Contract';
    case 'check-done-ready': {
      if (result.hasContract === false) return 'no Done Contract';
      const open = (result.advice || []).map((a) => `${a.id} ${a.state}`).join(', ');
      return result.ready ? 'ready for Done' : `not ready${open ? `: ${open}` : ''}`;
    }
    case 'request-rerun':
      return result.ok ? `re-run started on ${result.ref || 'its branch'}` : 'no re-run started';
    case 'rerun-status':
      return result.phase === 'done' ? `run finished: ${verdictWord(result.verification)}` : `run ${result.phase || 'pending'}`;
    case 'submit-evidence':
      return `${result.criterionId || 'proof'} proof submitted: ${verdictWord(result.verification)}`;
    case 'move-to-done': {
      if (result.ok) return 'moved to Done';
      let why = '';
      try { why = (JSON.parse(result.body || '{}').errorMessages || [])[0] || ''; } catch { /* not JSON */ }
      return `refused: ${why.replace(/ See Done Contract panel\.?$/, '') || 'blocked by the Done gate'}`;
    }
    case 'challenge-criterion':
      return 'challenged a criterion';
    case 'edit-criterion':
      return 'reworded a criterion (its proof is now stale)';
    default:
      return 'done';
  }
};
