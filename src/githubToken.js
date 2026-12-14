// Which GitHub token Foreman uses on this Jira site.
// A Jira admin can store the site's own token (Agent Foreman settings → GitHub access), kept as a
// Forge KVS secret (encrypted, never returned to the browser). It is needed for private repos and
// for Re-run (starting Foreman Verify needs Actions write on the repo). Without one, Foreman uses
// the app's own token, and only for the demo repos; public repos can be read either way.
// The token is only ever sent to api.github.com.
import { kvs, WhereConditions } from '@forge/kvs';
import { installationToken, appConfig } from './githubApp.js';

const SECRET_KEY = 'github-token';
const patToken = () => process.env.GITHUB_TOKEN || process.env.GITHUB_PAT || null;

// Installation tokens are secrets: cached in KVS's encrypted secret store.
const secretCache = { get: (k) => kvs.getSecret(k), set: (k, v) => kvs.setSecret(k, v) };

/**
 * The app's own token for `repo` (the demo repos only, see pickToken). With the GitHub App flag on
 * (src/githubApp.js) it is a one-hour installation token scoped to that repo; if the App isn't
 * configured, isn't installed there, or GitHub fails, it falls back to the personal token.
 * Exported for tests: deps = { env, fetch, cache, log }.
 */
export const appTokenFor = async (repo, fetchFn, deps = {}) => {
  const env = deps.env || process.env;
  const pat = env.GITHUB_TOKEN || env.GITHUB_PAT || null;
  if (!appConfig(env) || !fetchFn || !repo) return pat;
  const r = await installationToken(repo, { fetch: fetchFn, cache: deps.cache || secretCache, env });
  if (r.token) return r.token;
  (deps.log || console.warn)('github app token unavailable, using the personal token', String(r.error || '').slice(0, 120));
  return pat;
};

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

// The app's own token is only ever used for the demo repos. Any other repo gets this site's token,
// or none (public repos can be read without one), so one Jira site can never reach another's repos
// through the app.
export const DEMO_REPOS = ['kd444/foreman-demo-app', 'kd444/foreman-demo-api', 'kd444/foreman-todomvc'];
export const isDemoRepo = (repo) => DEMO_REPOS.includes(String(repo || '').trim().toLowerCase());

/**
 * Pure choice, given what is known: the site token if it can see the repo (or nothing better
 * exists), else the app token for a demo repo, else null.
 */
export const pickToken = ({ site, app, repo, siteSees }) => {
  const demoApp = isDemoRepo(repo) ? app || null : null;
  if (!site) return demoApp;
  if (!demoApp || siteSees !== false) return site;
  return demoApp;
};

/**
 * The token for GitHub calls about `repo`: this site's own token when it can see that repo, else the
 * app's token for the demo repos only.
 */
export const githubToken = async (repo = null, fetchFn = null) => {
  const site = await siteToken();
  // The app's own credential only ever serves the demo repos, so only mint App tokens for them.
  const app = isDemoRepo(repo) ? await appTokenFor(String(repo).toLowerCase(), fetchFn) : patToken();
  if (!site || !isDemoRepo(repo) || !app || !fetchFn) return pickToken({ site, app, repo });
  const cached = await kvs.get(seesKey(repo)).catch(() => null);
  if (cached && Date.now() - cached.at < 60 * 60 * 1000) return pickToken({ site, app, repo, siteSees: cached.site });
  let ok;
  try {
    ok = await canSee(site, repo, fetchFn);
  } catch {
    return site; // GitHub unreachable: keep the admin's choice.
  }
  await kvs.set(seesKey(repo), { site: ok, at: Date.now() }).catch(() => {});
  return pickToken({ site, app, repo, siteSees: ok });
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
