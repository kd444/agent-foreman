// "linked-pr-merged" / "linked-build-green": read what Jira itself has linked to the work item
// (GitHub for Atlassian or any dev-info provider) through Teamwork Graph. No URL needed.
// Teamwork Graph caps "first" at 25 (it errors above that).
// Teamwork Graph only works as the signed-in user, so deps.graph exists only in user-context calls
// (panel resolvers, Rovo / MCP actions), never in the validator or web triggers.

export const DEV_ARTIFACTS_QUERY = `query foreman_devArtifacts($id: ID!) {
  jiraWorkItemDevelopmentArtifacts(id: $id, first: 25) {
    edges { node { __typename
      ... on ExternalPullRequest { id title status url displayId lastUpdatedAt }
      ... on ExternalBuild { id displayName state url buildNumber pipelineId lastUpdatedAt }
    } }
    pageInfo { hasNextPage }
  }
}`;

// Turn a raw Teamwork Graph HTTP answer into { prs, builds, hasNextPage } or { error }.
export const parseDevArtifacts = (status, body) => {
  if (status !== 200) return { error: `Teamwork Graph returned HTTP ${status}` };
  if (body?.errors?.length) return { error: `Teamwork Graph error: ${String(body.errors[0]?.message || 'unknown').slice(0, 120)}` };
  const conn = body?.data?.jiraWorkItemDevelopmentArtifacts;
  if (!conn) return { error: 'Teamwork Graph returned no development data' };
  const nodes = (conn.edges || []).map((e) => e?.node).filter(Boolean);
  return {
    prs: nodes.filter((n) => n.__typename === 'ExternalPullRequest'),
    builds: nodes.filter((n) => n.__typename === 'ExternalBuild'),
    hasNextPage: Boolean(conn.pageInfo?.hasNextPage),
  };
};

const NO_USER = 'Needs a signed-in user (Teamwork Graph). Check it from the Done Contract panel or a Rovo/MCP action.';
const newestFirst = (a, b) => String(b.lastUpdatedAt || '').localeCompare(String(a.lastUpdatedAt || ''));

const readGraph = async (deps) => {
  if (typeof deps.graph !== 'function') return { error: NO_USER };
  return deps.graph();
};

export const checkLinkedPrMerged = async (_evidence, deps) => {
  const g = await readGraph(deps);
  if (g.error) return { status: 'unverified', reason: g.error };
  const prs = [...g.prs].sort(newestFirst);
  if (!prs.length) return { status: 'unverified', reason: 'No PR linked to this work item in Jira yet' };
  const merged = prs.find((p) => p.status === 'MERGED');
  const details = { prs: prs.slice(0, 5).map((p) => ({ id: p.displayId, status: p.status, url: p.url })) };
  if (merged) return { status: 'verified', reason: `Linked PR ${merged.displayId || ''} merged: ${merged.title || merged.url}`.slice(0, 200), details };
  if (prs.every((p) => p.status === 'DECLINED')) return { status: 'rejected', reason: 'Every linked PR was declined', details };
  return { status: 'unverified', reason: `Linked PR ${prs[0].displayId || ''} is ${prs[0].status}, not merged yet`, details };
};

export const checkLinkedBuildGreen = async (_evidence, deps) => {
  const g = await readGraph(deps);
  if (g.error) return { status: 'unverified', reason: g.error };
  const builds = [...g.builds].sort(newestFirst);
  if (!builds.length) return { status: 'unverified', reason: 'No build linked to this work item in Jira yet' };
  const latest = builds[0];
  const details = { builds: builds.slice(0, 5).map((b) => ({ name: b.displayName, state: b.state, url: b.url, at: b.lastUpdatedAt })) };
  const label = `${latest.displayName || 'build'}${latest.buildNumber ? ` #${latest.buildNumber}` : ''}`;
  if (latest.state === 'SUCCESSFUL') return { status: 'verified', reason: `Latest linked build ${label} succeeded`.slice(0, 200), details };
  if (latest.state === 'FAILED') return { status: 'rejected', reason: `Latest linked build ${label} failed`.slice(0, 200), details };
  return { status: 'unverified', reason: `Latest linked build ${label} is ${latest.state}`.slice(0, 200), details };
};
