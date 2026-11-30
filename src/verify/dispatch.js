// Trigger a Foreman Verify workflow run from Jira ("Re-run Cn").
// Uses GitHub workflow_dispatch on .github/workflows/foreman-verify.yml.
import { WORKFLOW_PATH } from './github.js';

const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
const REF_RE = /^[\w./-]+$/;

/**
 * `runId` (optional) is sent as the workflow's foreman_run_id input and ends up in the run's title,
 * so findDispatchedRun can pick out exactly this run. Branches whose workflow predates that input
 * reject it (422); then the dispatch is retried without it and `runId` is dropped from the result.
 * @param {{ repo: string, ref?: string, criterionId?: string, runId?: string }} args
 * @param {{ fetch?: typeof fetch, token?: string|null }} deps
 * @returns {Promise<{ ok: true, repo: string, ref: string, workflow: string, criterionId?: string, actionsUrl: string } | { error: string }>}
 */
export const dispatchForemanVerify = async ({ repo, ref, criterionId, runId, onlyTest }, deps = {}) => {
  const cleanRepo = String(repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '');
  const cleanRef = String(ref || 'main').trim() || 'main';
  const id = criterionId ? String(criterionId).trim().toUpperCase() : null;
  if (!REPO_RE.test(cleanRepo)) return { error: 'Repository must look like owner/repo.' };
  if (!REF_RE.test(cleanRef)) return { error: 'Git ref looks invalid.' };
  const token = deps.token || null;
  if (!token) return { error: "No GitHub token: a Jira admin can add this site's own token in Agent Foreman settings → GitHub access." };

  const fetchFn = deps.fetch || fetch;
  const [owner, name] = cleanRepo.split('/');
  const url = `https://api.github.com/repos/${owner}/${name}/actions/workflows/${encodeURIComponent(WORKFLOW_PATH.split('/').pop())}/dispatches`;
  // Full matrix run; criterionId is only for the panel message / history.
  const cleanRunId = runId && /^[\w-]{1,64}$/.test(String(runId)) ? String(runId) : null;
  const post = (body) => fetchFn(url, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'agent-foreman-forge-app',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify(body),
  });
  // GitHub occasionally answers a dispatch with a 5xx; try once more. A duplicate run is harmless:
  // runs are matched by their id, and both test the same commit.
  const send = async (body) => {
    const first = await post(body);
    return first.status >= 500 ? post(body) : first;
  };
  let sentRunId = cleanRunId;
  // onlyTest (for example "C5") narrows the run to one criterion test (workflow input `criterion`).
  const only = onlyTest && /^C\d{1,3}$/i.test(String(onlyTest)) ? String(onlyTest).toUpperCase() : null;
  const inputs = { ...(cleanRunId ? { foreman_run_id: cleanRunId } : {}), ...(only ? { criterion: only } : {}) };
  let res = await send(Object.keys(inputs).length ? { ref: cleanRef, inputs } : { ref: cleanRef });
  if (res.status === 422 && Object.keys(inputs).length) {
    sentRunId = null;
    res = await send({ ref: cleanRef });
  }

  if (res.status === 204 || res.status === 200) {
    return {
      ok: true,
      repo: cleanRepo,
      ref: cleanRef,
      workflow: WORKFLOW_PATH,
      criterionId: id || undefined,
      runId: sentRunId || undefined,
      actionsUrl: `https://github.com/${cleanRepo}/actions/workflows/${WORKFLOW_PATH.split('/').pop()}`,
    };
  }
  if (res.status === 404) {
    return { error: `Workflow ${WORKFLOW_PATH} not found on ${cleanRepo}, or the token cannot see it. Add the Foreman kit to the repo (docs: Add Foreman to your repo), or, for a private repo, add this site's GitHub token in Agent Foreman settings → GitHub access.` };
  }
  if (res.status === 422) {
    return { error: `The Foreman Verify workflow on ${cleanRef} can't be started from Jira (that branch predates the Re-run trigger). Attach a run URL with Add proof instead.` };
  }
  if (res.status === 401 || res.status === 403) {
    return { error: "GitHub refused to start the run: the token needs Actions read and write on this repository. A Jira admin can add this site's own token in Agent Foreman settings → GitHub access." };
  }
  const text = await res.text().catch(() => '');
  return { error: `GitHub dispatch HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}` };
};

/**
 * Finds the Foreman Verify run that a dispatch started (GitHub's dispatch call doesn't return a run
 * id). With `runId`, it is the run whose title carries that id. Without it (older branches), it is
 * the newest workflow_dispatch run on that branch created at or after `since`.
 * Returns { run: { id, status, conclusion, html_url, head_sha } | null } or { error }.
 */
export const findDispatchedRun = async ({ repo, ref, since, runId }, deps = {}) => {
  const fetchFn = deps.fetch || fetch;
  const token = deps.token || null;
  const workflow = encodeURIComponent(WORKFLOW_PATH.split('/').pop());
  const url = `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/runs?event=workflow_dispatch&branch=${encodeURIComponent(ref)}&per_page=10`;
  const res = await fetchFn(url, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-foreman-forge-app', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (res.status !== 200) return { error: `GitHub runs list HTTP ${res.status}` };
  const sinceMs = Date.parse(since) - 15000; // allow small clock differences
  const runs = ((await res.json()).workflow_runs || [])
    .filter((r) => Date.parse(r.created_at) >= sinceMs)
    .filter((r) => !runId || String(r.display_title || '').split(/\s+/).includes(runId))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const r = runs[0];
  return { run: r ? { id: r.id, status: r.status, conclusion: r.conclusion, html_url: r.html_url, head_sha: r.head_sha } : null };
};
