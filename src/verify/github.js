// GitHub checkers using the public, unauthenticated REST API (60 requests/hour per IP).
// Anything other than a clear answer from GitHub is "unverified", never "verified".

const PR_RE = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/i;
const RUN_RE = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/actions\/runs\/(\d+)(?:[/?#].*)?$/i;

const ghGet = async (fetchFn, path) =>
  fetchFn(`https://api.github.com${path}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-foreman-forge-app' },
  });

const unexpected = (res, what) => {
  if (res.status === 403 || res.status === 429) return { status: 'unverified', reason: 'GitHub rate limit hit; try again later' };
  return { status: 'unverified', reason: `GitHub returned HTTP ${res.status} for the ${what}` };
};

export const checkPrMerged = async ({ url }, { fetch: fetchFn }) => {
  const m = String(url || '').trim().match(PR_RE);
  if (!m) return { status: 'rejected', reason: 'Needs a GitHub pull request URL (github.com/owner/repo/pull/123)' };
  const [, owner, repo, num] = m;
  const res = await ghGet(fetchFn, `/repos/${owner}/${repo}/pulls/${num}`);
  if (res.status === 404) return { status: 'rejected', reason: 'PR not found (or the repo is private)' };
  if (res.status !== 200) return unexpected(res, 'PR');
  const pr = await res.json();
  if (pr.merged === true) return { status: 'verified', reason: `PR #${num} merged ${pr.merged_at || ''}`.trim() };
  return { status: 'rejected', reason: `PR #${num} is ${pr.state === 'closed' ? 'closed without merge' : 'not merged yet'}` };
};

export const checkBuildGreen = async ({ url }, { fetch: fetchFn }) => {
  const m = String(url || '').trim().match(RUN_RE);
  if (!m) {
    return { status: 'unverified', reason: 'Only GitHub Actions run URLs (github.com/owner/repo/actions/runs/123) are checked automatically' };
  }
  const [, owner, repo, runId] = m;
  const res = await ghGet(fetchFn, `/repos/${owner}/${repo}/actions/runs/${runId}`);
  if (res.status === 404) return { status: 'rejected', reason: 'Workflow run not found (or the repo is private)' };
  if (res.status !== 200) return unexpected(res, 'workflow run');
  const run = await res.json();
  if (run.status !== 'completed') return { status: 'unverified', reason: `Run is still ${run.status}` };
  if (run.conclusion === 'success') return { status: 'verified', reason: `Run ${runId} succeeded` };
  return { status: 'rejected', reason: `Run ${runId} finished with ${run.conclusion}` };
};
