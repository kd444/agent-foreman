// "Done isn't forever": a proven criterion can depend on code in other repos (criterion.dependsOn,
// for example the discount API behind a checkout). The proof run logs which commit of each one it
// tested against (details.depends). When that repo later changes files the criterion depends on,
// the proof no longer covers the code that ships: Foreman marks it STALE (evidence.drift) until
// someone re-runs it. Pure logic; GitHub access is injected.

const globToRe = (glob) =>
  new RegExp(`^${String(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*')}$`); // eslint-disable-line no-control-regex

/** Files in `files` matched by any of `globs` (default: every file). */
export const matchingFiles = (files, globs) => {
  const res = (globs && globs.length ? globs : ['**']).map(globToRe);
  return files.filter((f) => res.some((re) => re.test(f)));
};

/**
 * Checks one criterion's dependencies against GitHub. Returns a drift record, null (unchanged), or
 * { error } when it couldn't tell (which never marks anything stale).
 */
export const checkCriterionDrift = async (criterion, evidence, { fetch, token, now = () => new Date().toISOString() }) => {
  const deps = criterion?.dependsOn || [];
  const ran = evidence?.verification?.details?.depends || [];
  if (!deps.length || !ran.length || evidence?.verification?.status !== 'verified') return null;
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-foreman', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  for (const dep of deps) {
    const base = ran.find((r) => r.repo.toLowerCase() === String(dep.repo).toLowerCase());
    if (!base) continue;
    const branch = dep.branch || 'main';
    const res = await fetch(`https://api.github.com/repos/${dep.repo}/compare/${base.sha}...${encodeURIComponent(branch)}`, { headers });
    if (res.status !== 200) return { error: `compare ${dep.repo}: HTTP ${res.status}` };
    const cmp = await res.json();
    if (!cmp.ahead_by) continue;
    const changed = matchingFiles((cmp.files || []).map((f) => f.filename), dep.paths);
    if (!changed.length) continue;
    const head = (cmp.commits || []).slice(-1)[0];
    return {
      repo: dep.repo,
      from: base.sha,
      to: head?.sha || null,
      files: changed.slice(0, 10),
      message: head?.commit?.message ? head.commit.message.split('\n')[0].slice(0, 120) : null,
      compareUrl: cmp.html_url || `https://github.com/${dep.repo}/compare/${base.sha}...${branch}`,
      detectedAt: now(),
    };
  }
  return null;
};

/** Plain-language reason shown in the panel, the gate message and the Jira comment. */
export const driftReason = (criterionId, d) =>
  `${criterionId} was proven against ${d.repo}@${d.from.slice(0, 7)}, and ${d.repo} has changed since` +
  `${d.to ? ` (now ${d.to.slice(0, 7)}${d.message ? `: "${d.message}"` : ''})` : ''}, touching ${d.files.join(', ')}. Re-run ${criterionId} to prove it again.`;

/**
 * Same-repo staleness: a build-green proof is about one commit of its own repo. Once the default
 * branch has moved past that commit (a push after the proof), the proof no longer covers the code
 * that ships, whatever files changed. Returns a drift record ({ own: true }), null, or { error }.
 * criterion.paths (optional globs) narrows which files count.
 */
export const checkOwnRepoDrift = async (criterion, evidence, { fetch, token, now = () => new Date().toISOString() }) => {
  const d = evidence?.verification?.details || {};
  if (evidence?.verification?.status !== 'verified' || criterion?.proofRule !== 'build-green') return null;
  if (!d.repo || !/^[0-9a-f]{40}$/.test(String(d.headSha || ''))) return null;
  const branch = d.defaultBranch || 'main';
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-foreman', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const res = await fetch(`https://api.github.com/repos/${d.repo}/compare/${d.headSha}...${encodeURIComponent(branch)}`, { headers });
  if (res.status !== 200) return { error: `compare ${d.repo}: HTTP ${res.status}` };
  const cmp = await res.json();
  if (!cmp.ahead_by) return null;
  const changed = matchingFiles((cmp.files || []).map((f) => f.filename), criterion.paths);
  if (!changed.length) return null;
  const head = (cmp.commits || []).slice(-1)[0];
  return {
    own: true,
    repo: d.repo,
    from: d.headSha,
    to: head?.sha || null,
    files: changed.slice(0, 10),
    message: head?.commit?.message ? head.commit.message.split('\n')[0].slice(0, 120) : null,
    compareUrl: cmp.html_url || `https://github.com/${d.repo}/compare/${d.headSha}...${branch}`,
    detectedAt: now(),
  };
};
