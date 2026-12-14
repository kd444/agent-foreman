// Server side only (uses node:crypto through hash.js): the approved test's git history for the
// promise timeline in life.js.
import { sha256Hex } from '../verify/hash.js';
import { strengthOf } from './life.js';

// ---------- the test file's git history (network, cached) ----------

const CACHE_MS = 15 * 60 * 1000;

/**
 * Up to 8 most recent commits that touched the approved test, oldest first, each with the test's
 * strength at that commit. `get(path)` is a GitHub GET returning { status, body }. Never throws.
 */
export const testCommits = async ({ repo, path, ref }, { get, cache, now = Date.now }) => {
  if (!repo || !path) return [];
  // KVS keys allow no '/', so the location is hashed.
  const key = `life:${sha256Hex(`${repo}|${path}|${ref || ''}`).slice(0, 32)}`;
  const hit = cache ? await cache.get(key).catch(() => null) : null;
  if (hit && now() - hit.at < CACHE_MS) return hit.commits;
  try {
    const list = await get(`/repos/${repo}/commits?path=${encodeURIComponent(path)}${ref ? `&sha=${encodeURIComponent(ref)}` : ''}&per_page=8`);
    if (list.status !== 200 || !Array.isArray(list.body)) return hit?.commits || [];
    const commits = [];
    for (const c of list.body.slice(0, 8).reverse()) {
      const f = await get(`/repos/${repo}/contents/${encodeURIComponent(path).replace(/%2F/g, '/')}?ref=${c.sha}`);
      const src = f.status === 200 && f.body?.content ? Buffer.from(f.body.content, 'base64').toString('utf8') : null;
      commits.push({
        sha: c.sha,
        at: c.commit?.author?.date || c.commit?.committer?.date || null,
        author: c.author?.login || c.commit?.author?.name || null,
        message: String(c.commit?.message || '').split('\n')[0].slice(0, 100) || null,
        url: c.html_url || null,
        strength: src == null ? null : strengthOf(src),
      });
    }
    if (cache) await cache.set(key, { at: now(), commits }).catch(() => {});
    return commits;
  } catch {
    return hit?.commits || [];
  }
};
