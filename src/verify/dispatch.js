// Trigger a Foreman Verify workflow run from Jira ("Re-run Cn").
// Uses GitHub workflow_dispatch on .github/workflows/foreman-verify.yml.
import { WORKFLOW_PATH } from './github.js';

const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
const REF_RE = /^[\w./-]+$/;

/**
 * @param {{ repo: string, ref?: string, criterionId?: string }} args
 * @param {{ fetch?: typeof fetch, token?: string|null }} deps
 * @returns {Promise<{ ok: true, repo: string, ref: string, workflow: string, criterionId?: string, actionsUrl: string } | { error: string }>}
 */
export const dispatchForemanVerify = async ({ repo, ref, criterionId }, deps = {}) => {
  const cleanRepo = String(repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '');
  const cleanRef = String(ref || 'main').trim() || 'main';
  const id = criterionId ? String(criterionId).trim().toUpperCase() : null;
  if (!REPO_RE.test(cleanRepo)) return { error: 'Repository must look like owner/repo.' };
  if (!REF_RE.test(cleanRef)) return { error: 'Git ref looks invalid.' };
  const token = deps.token || null;
  if (!token) return { error: 'GitHub token is not configured (GITHUB_TOKEN).' };

  const fetchFn = deps.fetch || fetch;
  const [owner, name] = cleanRepo.split('/');
  const url = `https://api.github.com/repos/${owner}/${name}/actions/workflows/${encodeURIComponent(WORKFLOW_PATH.split('/').pop())}/dispatches`;
  // Full matrix run; criterionId is only for the panel message / history (workflow has no inputs yet).
  const body = { ref: cleanRef };

  const res = await fetchFn(url, {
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

  if (res.status === 204 || res.status === 200) {
    return {
      ok: true,
      repo: cleanRepo,
      ref: cleanRef,
      workflow: WORKFLOW_PATH,
      criterionId: id || undefined,
      actionsUrl: `https://github.com/${cleanRepo}/actions/workflows/${WORKFLOW_PATH.split('/').pop()}`,
    };
  }
  if (res.status === 404) {
    return { error: `Workflow ${WORKFLOW_PATH} not found on ${cleanRepo} (or the token cannot see it).` };
  }
  if (res.status === 401 || res.status === 403) {
    return { error: 'GitHub refused the dispatch (check Actions write on the token).' };
  }
  const text = await res.text().catch(() => '');
  return { error: `GitHub dispatch HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}` };
};
