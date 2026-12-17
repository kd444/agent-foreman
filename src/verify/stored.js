// Stored runs: the demo must work for a judge on any Jira site, even when GitHub can't be reached
// (a token that expired, a rate limit, an outage). The real GitHub answers for every demo run were
// recorded once (scripts/record-demo-github.mjs) and ship with the app. Foreman always asks GitHub
// first. Only for the demo repos, and only when GitHub doesn't answer 200, does it read the stored
// answer instead, and the verdict then says so. The same checks run on the same bytes: nothing about
// the verdict is precomputed.
import { gunzipSync } from 'node:zlib';
import { DEMO_APP_REPO, DEMO_API_REPO } from '../demoRepos.js';

export const STORED_REPOS = [DEMO_APP_REPO, DEMO_API_REPO];
const API = 'https://api.github.com';

// The GitHub path a stored answer is keyed by, or null for anything that isn't a demo-repo GET.
export const storedPathOf = (url, opts = {}) => {
  if (opts.method && String(opts.method).toUpperCase() !== 'GET') return null;
  const u = String(url || '');
  if (!u.startsWith(`${API}/repos/`)) return null;
  const path = u.slice(API.length);
  const repo = path.split('/').slice(2, 4).join('/').toLowerCase();
  return STORED_REPOS.includes(repo) ? path : null;
};

// recordings: { recordedAt, answers: { [path]: { status, body } } }, body is the raw text.
const responseOf = (a) => ({
  status: a.status,
  ok: a.status >= 200 && a.status < 300,
  headers: { get: (h) => (String(h).toLowerCase() === 'content-type' ? 'application/json' : null) },
  text: async () => a.body ?? '',
  json: async () => JSON.parse(a.body ?? 'null'),
});

/**
 * Wraps `liveFetch`. Returns { fetch, stored } where stored() is null if every answer came from
 * GitHub, or { recordedAt, paths } if any came from the stored copy. Never throws more than the
 * live fetch would when nothing is stored.
 */
export const withStoredRuns = (liveFetch, recordings) => {
  const used = new Set();
  const answers = recordings?.answers || {};
  const fetchFn = async (url, opts = {}) => {
    const path = storedPathOf(url, opts);
    const saved = path ? answers[path] : null;
    if (!saved) return liveFetch(url, opts);
    try {
      const res = await liveFetch(url, opts);
      if (res.status === 200) return res;
    } catch {
      // Fall through to the stored answer.
    }
    used.add(path);
    return responseOf(saved);
  };
  fetchFn.servesStoredLogs = Object.keys(answers).length > 0;
  // GitHub went silent on a lookup the stored copy doesn't hold. A recorded demo run may go on without
  // it, and counts as stored from then on. False for every other run.
  fetchFn.leanOnStored = (path) => Boolean(answers[path]) && Boolean(used.add(path));
  return {
    fetch: fetchFn,
    stored: () => (used.size ? { recordedAt: recordings.recordedAt, paths: used.size } : null),
  };
};

// The generated module holds the answers gzipped and base64-encoded, to keep the bundle small.
export const unpackRecordings = (packed) => {
  if (!packed?.gz) return { recordedAt: null, answers: {} };
  try {
    return { recordedAt: packed.recordedAt, answers: JSON.parse(gunzipSync(Buffer.from(packed.gz, 'base64')).toString('utf8')) };
  } catch {
    return { recordedAt: null, answers: {} };
  }
};
