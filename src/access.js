// Who may do what through Agent Foreman's Rovo and MCP actions. Every action runs as the calling
// user: reading a work item's Done Contract needs permission to see that work item, and anything
// that writes (proof, edits, challenges, re-runs, Done) needs permission to edit it. When Jira can't
// confirm either, the action is refused: fail closed, like the Done gate.
import api, { route } from '@forge/api';

const canSee = async (issueKey) => {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary`, { headers: { Accept: 'application/json' } });
  return res.status === 200;
};

const canEdit = async (issueKey) => {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=EDIT_ISSUES`, { headers: { Accept: 'application/json' } });
  if (res.status !== 200) return false;
  return Boolean((await res.json()).permissions?.EDIT_ISSUES?.havePermission);
};

/** Returns null when allowed, or { error } to hand straight back to the agent. */
export const guard = async (kind, issueKey, deps = { canSee, canEdit }) => {
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(String(issueKey || ''))) return { error: 'issueKey must look like PROJ-123.' };
  try {
    if (!(await deps.canSee(issueKey))) return { error: `You can't see ${issueKey} in Jira, so Agent Foreman won't show or change it.` };
    if (kind === 'write' && !(await deps.canEdit(issueKey))) return { error: `You need permission to edit ${issueKey} to do that.` };
    return null;
  } catch {
    return { error: `Agent Foreman couldn't check your permissions on ${issueKey}, so it did nothing.` };
  }
};
