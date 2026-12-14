// GitHub App runner (B4): replaces the developer's personal token with short-lived installation
// tokens. Behind a feature flag; when it is off, or anything fails, callers fall back to the
// personal-token path in src/githubToken.js.
//
// Forge variables (set with `forge variables set --encrypt` per environment):
//   FOREMAN_GITHUB_APP=on            the flag
//   GITHUB_APP_ID                    the App's numeric id
//   GITHUB_APP_PRIVATE_KEY_B64       base64 of the App's PEM private key (encrypted)
//
// Flow: sign an RS256 JWT with node:crypto (proven inside Forge on 2026-12-13), find the App's
// installation on the repo, exchange the JWT for an installation token narrowed to that one repo
// and the two permissions Foreman needs, cache it until shortly before it expires.
import { createPrivateKey, sign } from 'node:crypto';

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const API = 'https://api.github.com';
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
// Read run results and logs, start Foreman Verify, read test files. Nothing else.
// (metadata: read comes with every installation token.)
export const APP_PERMISSIONS = { actions: 'write', contents: 'read' };

/** GitHub's documented App JWT: iat 60 s back for clock drift, exp under 10 minutes, iss = app id. */
export const signAppJwt = (pem, appId, nowSec = Math.floor(Date.now() / 1000)) => {
  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = { iat: nowSec - 60, exp: nowSec + 540, iss: String(appId) };
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  return `${input}.${b64url(sign('sha256', Buffer.from(input), createPrivateKey(pem)))}`;
};

/** The App config from the environment, or null when the flag is off or something is missing. */
export const appConfig = (env = process.env) => {
  if (String(env.FOREMAN_GITHUB_APP || '').toLowerCase() !== 'on') return null;
  const appId = String(env.GITHUB_APP_ID || '').trim();
  const raw = String(env.GITHUB_APP_PRIVATE_KEY_B64 || '').trim();
  if (!/^\d+$/.test(appId) || !raw) return null;
  const pem = Buffer.from(raw, 'base64').toString('utf8');
  if (!/-----BEGIN (RSA )?PRIVATE KEY-----/.test(pem)) return null;
  return { appId, pem };
};

const cacheKey = (repo) => `ghapp:${String(repo).toLowerCase().replace(/[^a-z0-9._-]/g, ':')}`;
const SKEW_MS = 5 * 60 * 1000;

/**
 * An installation token for one repo, or { error } (never throws).
 * deps: { fetch, cache: { get, set }, env, nowMs }.
 */
export const installationToken = async (repo, deps = {}) => {
  const cfg = appConfig(deps.env || process.env);
  if (!cfg) return { error: 'GitHub App not configured' };
  if (!REPO_RE.test(String(repo || ''))) return { error: 'Repository must look like owner/repo.' };
  const now = deps.nowMs || Date.now;
  const key = cacheKey(repo);
  try {
    const hit = deps.cache ? await deps.cache.get(key) : null;
    if (hit?.token && Date.parse(hit.expiresAt) - SKEW_MS > now()) return { token: hit.token, cached: true };
  } catch {
    // A cache miss just means we ask GitHub.
  }
  let jwt;
  try {
    jwt = signAppJwt(cfg.pem, cfg.appId, Math.floor(now() / 1000));
  } catch (e) {
    return { error: `Could not sign the GitHub App JWT: ${String(e?.message || e).slice(0, 80)}` };
  }
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${jwt}`,
    'User-Agent': 'agent-foreman-forge-app',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  try {
    const inst = await deps.fetch(`${API}/repos/${repo}/installation`, { headers });
    if (inst.status === 404) return { error: `The Foreman GitHub App is not installed on ${repo}` };
    if (inst.status !== 200) return { error: `GitHub App installation lookup HTTP ${inst.status}` };
    const { id } = await inst.json();
    const res = await deps.fetch(`${API}/app/installations/${id}/access_tokens`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ repositories: [repo.split('/')[1]], permissions: APP_PERMISSIONS }),
    });
    if (res.status !== 201) return { error: `GitHub App token exchange HTTP ${res.status}` };
    const body = await res.json();
    if (!body?.token) return { error: 'GitHub App token exchange returned no token' };
    try {
      if (deps.cache) await deps.cache.set(key, { token: body.token, expiresAt: body.expires_at });
    } catch {
      // Caching is best effort.
    }
    return { token: body.token, expiresAt: body.expires_at, installationId: id };
  } catch (e) {
    return { error: `GitHub App unreachable: ${String(e?.message || e).slice(0, 80)}` };
  }
};
