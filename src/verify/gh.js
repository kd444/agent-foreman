// Small GitHub REST client for checkers: unauthenticated (60 requests/hour per IP, shared across
// Forge egress), so every 200/404 answer is cached (in KVS when running in Forge) for a few minutes.
import { sha256Hex } from './hash.js';

export const DEFAULT_TTL_SEC = 300;

export const makeGh = ({ fetch: fetchFn, cache = null, now = () => Date.now() }) => {
  let calls = 0;
  const get = async (path, { ttlSec = DEFAULT_TTL_SEC, pick = (b) => b, noCache = false } = {}) => {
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
    const res = await fetchFn(`https://api.github.com${path}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-foreman-forge-app' },
    });
    const status = res.status;
    const body = status === 200 ? pick(await res.json()) : null;
    if (cache && (status === 200 || status === 404)) {
      try {
        await cache.set(key, { status, body, expiresAt: now() + ttlSec * 1000 });
      } catch {
        // Caching is best effort.
      }
    }
    return { status, body, cached: false };
  };
  return { get, calls: () => calls };
};

// For any non-200/404 answer: never "verified".
export const ghTrouble = (status, what) =>
  status === 403 || status === 429
    ? { status: 'unverified', reason: 'GitHub rate limit hit (60/hour without a token); try again later' }
    : { status: 'unverified', reason: `GitHub returned HTTP ${status} for the ${what}` };
