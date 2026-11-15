// Teamwork Graph reader for the linked-* proof rules. Runs ONLY as the signed-in user
// (Teamwork Graph has no asApp), so callers create it from a user context: panel resolvers and
// Rovo / MCP actions. The validator and web triggers never get one.
import api, { route } from '@forge/api';
import { DEV_ARTIFACTS_QUERY, parseDevArtifacts } from './verify/graph.js';

export const makeIssueGraph = (cloudId, issueKey) => {
  if (!cloudId || !issueKey) return null;
  return async () => {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary`, {
      headers: { Accept: 'application/json' },
    });
    if (res.status !== 200) return { error: `Could not read ${issueKey} as you (HTTP ${res.status})` };
    const { id } = await res.json();
    const ari = `ari:cloud:jira:${cloudId}:issue/${id}`;
    const g = await api.asUser().requestTeamworkGraph(DEV_ARTIFACTS_QUERY, { id: ari }, 'foreman_devArtifacts');
    const text = await g.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return parseDevArtifacts(g.status, body);
  };
};
