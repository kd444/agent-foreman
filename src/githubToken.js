// Which GitHub token Foreman uses on this Jira site.
// A Jira admin can store the site's own token (Agent Foreman settings → GitHub access), kept as a
// Forge KVS secret (encrypted, never returned to the browser). It is needed for private repos and
// for Re-run (starting Foreman Verify needs Actions write on the repo). Without one, Foreman uses
// the app's own token, which only reaches the demo repos; public repos can be read either way.
// The token is only ever sent to api.github.com.
import { kvs, WhereConditions } from '@forge/kvs';

const SECRET_KEY = 'github-token';
const appToken = () => process.env.GITHUB_TOKEN || process.env.GITHUB_PAT || null;

export const siteToken = async () => {
  try {
    return (await kvs.getSecret(SECRET_KEY)) || null;
  } catch {
    return null;
  }
};

// Which token can see a repo: this site's own if it can (checked once an hour per repo, cached),
// else the app's. A site token for your repos must not cut off the demo repos, which only the app's
// token reaches, and the reverse.
// KVS keys can't contain '/': owner/repo becomes owner:repo.
const seesKey = (repo) => `ghsees:${String(repo).toLowerCase().replace(/[^a-z0-9._-]/g, ':')}`;
const canSee = async (token, repo, fetchFn) => {
  const r = await fetchFn(`https://api.github.com/repos/${repo}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-foreman-forge-app', Authorization: `Bearer ${token}` },
  });
  return r.status === 200;
};

/**
 * The token for GitHub calls about `repo`: this site's own token when it can see that repo, else the
 * app's. Without a repo (or a site token), the site's token if set, else the app's.
 */
export const githubToken = async (repo = null, fetchFn = null) => {
  const site = await siteToken();
  if (!site) return appToken();
  if (!repo || !fetchFn || !appToken()) return site;
  const cached = await kvs.get(seesKey(repo)).catch(() => null);
  if (cached && Date.now() - cached.at < 60 * 60 * 1000) return cached.site ? site : appToken();
  let ok = true;
  try {
    ok = await canSee(site, repo, fetchFn);
  } catch {
    return site; // GitHub unreachable: keep the admin's choice.
  }
  await kvs.set(seesKey(repo), { site: ok, at: Date.now() }).catch(() => {});
  return ok ? site : appToken();
};

// Forget which repos the old token could see.
const clearSeen = async () => {
  try {
    const { results } = await kvs.query().where('key', WhereConditions.beginsWith('ghsees:')).limit(100).getMany();
    await Promise.all(results.map((r) => kvs.delete(r.key)));
  } catch {
    // Entries expire after an hour anyway.
  }
};

export const setSiteToken = async (token) => {
  const t = String(token || '').trim();
  if (!t) {
    await kvs.deleteSecret(SECRET_KEY);
    await clearSeen();
    return { ok: true, set: false };
  }
  if (!/^(github_pat_|ghp_|gho_|ghs_)[A-Za-z0-9_]{20,}$/.test(t)) return { ok: false, error: "That doesn't look like a GitHub token (github_pat_… or ghp_…)." };
  await kvs.setSecret(SECRET_KEY, t);
  await clearSeen();
  return { ok: true, set: true };
};

/**
 * What the token can do on one repo, without changing anything: read it, list its Foreman Verify
 * runs, and whether it may start runs (GitHub reports push/admin permission on the repo).
 */
export const checkRepoAccess = async (repo, fetchFn) => {
  const site = await siteToken();
  const token = await githubToken(repo, fetchFn);
  const usingSite = Boolean(site) && token === site;
  const gh = (path) => fetchFn(`https://api.github.com${path}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-foreman-forge-app', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (!/^[\w.-]+\/[\w.-]+$/.test(String(repo || ''))) return { ok: false, error: 'Repository must look like owner/repo.' };
  const r = await gh(`/repos/${repo}`);
  if (r.status !== 200) {
    return { ok: true, usingSite, read: false, note: usingSite ? 'This site\'s token cannot see that repository.' : 'No access. If the repository is private, add this site\'s own GitHub token.' };
  }
  const body = await r.json();
  const w = await gh(`/repos/${repo}/actions/workflows/foreman-verify.yml`);
  const canStart = Boolean(body.permissions?.push || body.permissions?.admin);
  return {
    ok: true, usingSite, read: true, private: Boolean(body.private), workflow: w.status === 200, canStart,
    note: [
      w.status === 200 ? 'Foreman Verify workflow found.' : 'No .github/workflows/foreman-verify.yml yet: add the Foreman kit first.',
      canStart ? 'Re-run can start runs here.' : usingSite ? 'Re-run needs Actions read and write on this token.' : "Re-run needs this site's own token (Actions read and write).",
    ].join(' '),
  };
};
