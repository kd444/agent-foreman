// Small GitHub REST client for checkers: unauthenticated (60 requests/hour per IP, shared across
// Forge egress), or with a token (deps.githubToken) so private repos can be read. Every 200/404
// answer is cached (in KVS when running in Forge) for a few minutes.
import { sha256Hex } from './hash.js';

export const DEFAULT_TTL_SEC = 300;

export const makeGh = ({ fetch: fetchFn, cache = null, now = () => Date.now(), token = null }) => {
  let calls = 0;
  const keepOut = (b) => Boolean(b?.head_sha && b.status && b.status !== 'completed');
  // opts.raw: read the body as text (job logs) instead of JSON.
  const get = async (path, { ttlSec = DEFAULT_TTL_SEC, pick = (b) => b, noCache = false, raw = false } = {}) => {
    const key = `ghcache:${sha256Hex(path)}`;
    if (cache && !noCache) {
      try {
        const hit = await cache.get(key);
        if (hit && hit.expiresAt > now()) return { status: hit.status, body: hit.body, cached: true };
      } catch {
        // A cache miss or error just means we ask GitHub.
      }
    }
    calls += 1;
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-foreman-forge-app' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetchFn(`https://api.github.com${path}`, { headers });
    const status = res.status;
    const body = status === 200 ? pick(raw ? await res.text() : await res.json()) : null;
    // A run that hasn't finished changes by the minute: never remembered.
    if (cache && (status === 200 || status === 404) && !keepOut(body)) {
      try {
        await cache.set(key, { status, body, expiresAt: now() + ttlSec * 1000 });
      } catch {
        // Caching is best effort.
      }
    }
    return { status, body, cached: false };
  };
  // Job logs need a token, or the stored demo answers (src/verify/stored.js), which include them.
  return { get, calls: () => calls, authenticated: Boolean(token) || Boolean(fetchFn?.servesStoredLogs) };
};

// For any non-200/404 answer: never "verified".
export const ghTrouble = (status, what) =>
  status === 403 || status === 429
    ? { status: 'unverified', reason: 'GitHub rate limit hit (60/hour without a token); try again later' }
    : { status: 'unverified', reason: `GitHub returned HTTP ${status} for the ${what}` };
