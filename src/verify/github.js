// GitHub checkers using the GitHub REST API (unauthenticated, or with a token for private repos).
// Anything other than a clear answer from GitHub is "unverified", never "verified".
import { makeGh, ghTrouble } from './gh.js';
import { criterionHash, idOfPath } from './hash.js';
import { negativePromise } from '../promiseCheck.js';
import { EARLIER_JOB_RE, findBroken, breakName } from '../brokenPromise.js';

const PR_RE = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/i;
const RUN_RE = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/actions\/runs\/(\d+)(?:[/?#].*)?$/i;

export const WORKFLOW_NAME = 'Foreman Verify';
export const WORKFLOW_PATH = '.github/workflows/foreman-verify.yml';
export const TEST_STEP_NAME = 'Run criterion test';
// Last step of Foreman Verify: fails if Foreman's files changed while the job ran.
export const INTEGRITY_STEP_NAME = 'Integrity check';
// Counter-take steps in Foreman Verify: each one SUCCEEDS only when the passing test FAILS on purpose
// (the page with the criterion's promised text removed, the promised button doing nothing, or the
// code from before the test existed).
// A counter-take that FAILS printed FOREMAN-HOLLOW (the test still passed) or FOREMAN-COUNTER-TAKE-ERROR.
export const COUNTER_TAKES = [
  { step: 'Counter-take: sabotaged page', mode: 'sabotage', label: "with the criterion's promised text removed from the page" },
  { step: 'Counter-take: mutated response', mode: 'api', label: "with the API's promised value changed" },
  { step: 'Counter-take: dead control', mode: 'click', label: 'with the promised button doing nothing' },
  { step: 'Counter-take: base build', mode: 'base', label: 'on the code from before the test was written' },
];

// Pulls FOREMAN-HOLLOW / FOREMAN-COUNTER-TAKE-ERROR lines out of a job log. Pure; never throws.
export const extractCounterTakes = (log) => {
  const out = [];
  for (const raw of String(log || '').split('\n')) {
    // Modes: the original sabotage/api/base, plus the attack engine's kinds (erase, lookalike,
    // wrongline, crosswire). FOREMAN-INCONCLUSIVE: the attack's witness couldn't confirm the breakage.
    const m = raw.match(/(FOREMAN-HOLLOW|FOREMAN-COUNTER-TAKE-ERROR|FOREMAN-COUNTER-TAKE-CAUGHT|FOREMAN-BASE-INCONCLUSIVE|FOREMAN-INCONCLUSIVE): (C\d+|criterion) ([a-z][\w-]*): (.*)$/);
    const KIND = { 'FOREMAN-HOLLOW': 'hollow', 'FOREMAN-COUNTER-TAKE-ERROR': 'error', 'FOREMAN-COUNTER-TAKE-CAUGHT': 'caught', 'FOREMAN-BASE-INCONCLUSIVE': 'inconclusive', 'FOREMAN-INCONCLUSIVE': 'inconclusive' };
    if (m) out.push({ kind: KIND[m[1]], mode: m[3], message: m[4].trim().slice(0, 200) });
    // Commits of other repos the test ran against (foreman/start-deps.mjs).
    const d = raw.match(/FOREMAN-DEPENDS: ([\w.-]+\/[\w.-]+)@([0-9a-f]{40})\s*$/);
    if (d) out.push({ kind: 'depends', repo: d[1], sha: d[2] });
    // What the mutated-response counter-take changed (foreman/counter-take.mjs api).
    // The approved version of an edited test, and the file it was (job "earlier").
    const e = raw.match(/FOREMAN-EARLIER: (C\d+) (tests\/foreman\/\S+) blob=([0-9a-f]{40})\s*$/);
    if (e) out.push({ kind: 'earlier', path: e[2], blobSha: e[3] });
    // It failed on a check, not because the app or the runner fell over.
    if (/FOREMAN-EARLIER-BROKEN: C\d+ tests\/foreman\/\S+: .*expect\(/.test(raw)) out.push({ kind: 'earlier-broken' });
    const a = raw.match(/FOREMAN-API-MUTATION: (C\d+|criterion) (GET|POST|PUT|PATCH|DELETE) (\S+) (\$\S+) (.+) -> (.+?)\s*$/);
    if (a) out.push({ kind: 'api-mutation', method: a[2], path: a[3], jsonPath: a[4], from: a[5].slice(0, 80), to: a[6].slice(0, 80) });
  }
  return out;
};
// Anything that decides what gets tested or how the result is reported (from the G11 spike).
export const PROTECTED_PATHS = [
  /^tests\/foreman\//,
  /^\.github\/workflows\//,
  /^\.github\/actions\//,
  /^playwright\.config\.[cm]?[jt]s$/,
  /^foreman\//,
  /^package(-lock)?\.json$/,
  // Files that let an agent's commit run code inside the Foreman Verify job before the test
  // (npm/yarn/pnpm config can inject NODE_OPTIONS; tsconfig paths can remap @playwright/test).
  /^\.github\//,
  /^\.npmrc$/,
  /^\.yarnrc/,
  /^\.pnpmfile/,
  /^\.env/,
  /^\.nvmrc$/,
  /^tsconfig.*\.json$/,
  /^node_modules\//,
];
const JOB_RE = /^verify (C\d+) criterion:([0-9a-f]{12})$/;
export { idOfPath };
// A new test for another criterion may ride on the same branch: CI runs only this criterion's
// file, so a brand-new sibling spec can't change this run unless the approved test imports it.
const SIBLING_TEST_RE = /^tests\/foreman\/C\d+\.spec\.[cm]?[jt]s$/;
// "Non-admins don't see 'Delete project'": erasing the phrase leaves a correct test passing.
// Foreman can't attack a promise that something is absent, so it never calls that test hollow.
// The rule lives in src/promiseCheck.js, which the panel also uses to warn at writing time.
export { negativePromise };
// Foreman Verify takes what to break from the test file's criterion-text header, so that line has to be
// this work item's promise, not only sit above the right hash. Reads the header the way the CI kit
// does (foreman/criteria.mjs parseHeader); a repeated line is refused, because a reader that keeps the
// first and one that keeps the last would see two different promises. Returns null when it is fine.
const headerOf = (source) => {
  const seen = { 'criterion-id': [], 'criterion-hash': [], 'criterion-text': [] };
  for (const line of String(source || '').split('\n')) {
    const m = line.match(/^\/\/\s*foreman-([a-z-]+):\s*(.*)$/);
    if (m) seen[m[1]]?.push(m[2].trim());
    else if (line.trim() && !line.startsWith('//')) break;
  }
  return seen;
};
const idOfHeader = (source) => headerOf(source)['criterion-id'].find((id) => /^C\d+$/.test(id)) || null;
export const headerTrouble = (source, criterion) => {
  const seen = headerOf(source);
  if (seen['criterion-id'].length > 1) return 'Test file has more than one foreman-criterion-id line';
  const hash = criterionHash(criterion?.text);
  const [hashes, texts] = [seen['criterion-hash'], seen['criterion-text']];
  if (hashes.length > 1 || texts.length > 1) return 'Test file header states the criterion more than once';
  if (hashes[0] !== hash) return 'Test file header is for a different criterion text';
  if (!texts.length) return 'Test file header has no foreman-criterion-text line, so Foreman can\'t tell what it attacked';
  if (criterionHash(texts[0]) !== hash) return 'Test file header states a different promise than the work item, so the attack broke the wrong thing';
  return null;
};

// deps.githubToken (optional) lets the checker read private repos such as the demo app.
const ghFor = (deps) => deps.gh || makeGh({ fetch: deps.fetch, cache: deps.cache, now: deps.nowMs, token: deps.githubToken || null });

// Pulls the first Playwright assertion failure out of a GitHub Actions job log, so replies can say
// what actually went wrong ("'Check your inbox' didn't appear within 2 seconds") instead of just "failed".
// Pure and best effort: returns null when the log doesn't look like a Playwright failure.
export const extractPlaywrightFailure = (log) => {
  const lines = String(log || '').split('\n').map((l) => l.replace(/^\S+Z\s/, '').trim());
  const start = lines.findIndex((l) => /^Error: expect\(.+\)\.\w+\(\) failed/.test(l) || /^Error: Timed out/.test(l));
  if (start < 0) return null;
  const block = lines.slice(start, start + 12);
  const field = (name) => (block.find((l) => l.startsWith(`${name}:`)) || '').slice(name.length + 1).trim() || null;
  const locator = field('Locator');
  const timeoutMs = Number(String(field('Timeout') || '').replace(/ms$/, '')) || null;
  const expected = field('Expected');
  const secondError = block.slice(1).find((l) => l.startsWith('Error:'));
  // getByRole(..., { name: 'X' }) or getByText('X'): say 'X', not the whole locator.
  const named = locator && (locator.match(/name: '([^']+)'/) || locator.match(/getByText\('([^']+)'\)/));
  const what = named ? `'${named[1]}'` : locator;
  let summary = null;
  if (what && expected === 'visible') {
    const within = timeoutMs ? ` within ${timeoutMs % 1000 === 0 ? `${timeoutMs / 1000} second${timeoutMs === 1000 ? '' : 's'}` : `${timeoutMs} ms`}` : '';
    summary = `${what} didn't appear${within}`;
  } else if (what) {
    summary = `${what} was not ${expected || 'as expected'}`;
  }
  return {
    assertion: block[0].replace(/^Error:\s*/, '').slice(0, 120),
    locator: locator ? locator.slice(0, 160) : null,
    expected,
    timeoutMs,
    error: secondError ? secondError.replace(/^Error:\s*/, '').slice(0, 120) : null,
    summary: summary ? summary.slice(0, 160) : null,
  };
};

export const checkPrMerged = async ({ url }, deps) => {
  const m = String(url || '').trim().match(PR_RE);
  if (!m) return { status: 'rejected', reason: 'Needs a GitHub pull request URL (github.com/owner/repo/pull/123)' };
  const [, owner, repo, num] = m;
  const r = await ghFor(deps).get(`/repos/${owner}/${repo}/pulls/${num}`, {
    pick: (pr) => ({ merged: pr.merged, merged_at: pr.merged_at, state: pr.state }),
  });
  if (r.status === 404) return { status: 'rejected', reason: 'PR not found, or the repo is private and Foreman has no token for it' };
  if (r.status !== 200) return ghTrouble(r.status, 'PR');
  const pr = r.body;
  if (pr.merged === true) return { status: 'verified', reason: `PR #${num} merged ${pr.merged_at || ''}`.trim() };
  return { status: 'rejected', reason: `PR #${num} is ${pr.state === 'closed' ? 'closed without merge' : 'not merged yet'}` };
};

// The approval only counts for the criterion version it was given for.
export const currentApproval = (criterion) => {
  const a = criterion?.approvedTest;
  return a && a.criterionVersion === criterion.version && a.blobSha ? a : null;
};

const pickRun = (r) => ({
  name: r.name, path: r.path, status: r.status, conclusion: r.conclusion, head_sha: r.head_sha,
  head_branch: r.head_branch, event: r.event, run_started_at: r.run_started_at, run_attempt: r.run_attempt,
});
const pickJobs = (j) => ({
  total: j.total_count,
  jobs: (j.jobs || []).map((x) => ({
    id: x.id, name: x.name, conclusion: x.conclusion, html_url: x.html_url,
    steps: (x.steps || []).map((s) => ({ name: s.name, conclusion: s.conclusion })),
  })),
});
const pickCompare = (c) => ({
  // A rename counts as touching both its old and new path.
  ahead_by: c.ahead_by, behind_by: c.behind_by, status: c.status,
  files: (c.files || []).flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename])),
  // Brand-new criterion test files (another criterion's test on the same branch).
  added: (c.files || []).filter((f) => f.status === 'added' && SIBLING_TEST_RE.test(f.filename)).map((f) => f.filename),
});
const pickRuns = (j) => (j.workflow_runs || []).map((r) => ({ id: r.id, name: r.name, path: r.path, status: r.status, head_branch: r.head_branch }));
const pickTouches = (l) => l.map((c) => ({ sha: c.sha, parent: c.parents?.[0]?.sha || null }));
const pickDir = (l) => (Array.isArray(l) ? l : []).map((f) => ({ path: f.path, sha: f.sha }));
const pickPulls = (prs) => (Array.isArray(prs) ? prs : []).filter((p) => p.merged_at && p.head?.sha).map((p) => ({ head: p.head.sha, base: p.base?.sha || null }));
// Tests this change edited, deleted or renamed, as the kit lists them; null when GitHub cut the list short.
const pickEdits = (c) => ((c.files || []).length >= 300 ? null : (c.files || [])
  .filter((f) => f.status !== 'added').map((f) => f.previous_filename || f.filename).filter((f) => /^tests\/foreman\/.*\.spec\.[cm]?[jt]s$/.test(f)));

// GitHub lists at most 100 jobs a page, and a test for every promise can be more than that.
// short: GitHub said there are more jobs than it listed, so one that matters may be missing.
const allJobs = async (read) => {
  const first = await read(1);
  const jobs = [...(first?.jobs || [])];
  for (let page = 2; first && first.total > jobs.length && page <= 10; page += 1) {
    const more = (await read(page))?.jobs || [];
    if (!more.length) break;
    jobs.push(...more);
  }
  return { jobs, short: Boolean(first) && first.total > jobs.length };
};
const jobsPath = (runId, page) => `/actions/runs/${runId}/jobs?per_page=100${page > 1 ? `&page=${page}` : ''}`;

const DISCOVER_JOB = 'discover criteria';
const TOUCHES = 30;
/**
 * The "earlier" jobs of the runs that checked this work item's change before it was merged. On the
 * default branch nothing looks edited any more, so a change merged before Foreman read its branch would
 * hide what it broke. Every commit that touched the approved test, or its merged pull request, may still
 * have that run: a later touch-up of the test must not hide what the first change did.
 * Returns { runs, unread, since, sinceOrder }. runs: the newest change first, each { order, jobs, edits, base }:
 * its "earlier" jobs, and the tests it edited since `base` (a run can stop before those jobs exist, and
 * finding the tests isn't running them). unread: GitHub didn't answer something. since: the commit on
 * main before the oldest change no such run covers (pushed straight to main, or CI never finished), or null.
 */
const runsBeforeMerge = async (gh, base, path, headSha, defaultBranch) => {
  let unread = false;
  const ok = async (p, pick) => {
    const r = await gh.get(`${base}${p}`, { ttlSec: 3600, pick }).catch(() => null);
    if (r?.status === 200) return r.body;
    // "Not there" is an answer; anything else means Foreman doesn't know what this change broke.
    if (![404, 409, 422].includes(r?.status)) unread = true;
    return null;
  };
  const touches = [];
  for (let page = 1; page <= 10; page += 1) {
    const more = (await ok(`/commits?sha=${headSha}&path=${path}&per_page=${TOUCHES}${page > 1 ? `&page=${page}` : ''}`, pickTouches)) || [];
    touches.push(...more);
    if (more.length < TOUCHES) break;
    if (page === 10) unread = true; // more history than Foreman reads
  }
  // The newest few and the first one; the ones between count as not covered.
  const look = touches.length > 5 ? [...touches.slice(0, 4), touches[touches.length - 1]] : touches;
  const covered = new Set();
  const found = await Promise.all(look.map(async ({ sha: commit, parent }) => {
    const pulls = (await ok(`/commits/${commit}/pulls`, pickPulls)) || [];
    const heads = new Map([[commit, parent], ...pulls.map((p) => [p.head || p, p.base || null])]); // an answer remembered by an older version is just the sha
    const out = [];
    for (const [sha, from] of heads) {
      const runs = ((await ok(`/actions/runs?head_sha=${sha}&per_page=30`, pickRuns)) || [])
        .filter((r) => r.status === 'completed' && String(r.path || '').startsWith(WORKFLOW_PATH)).sort((x, y) => y.id - x.id);
      let newest = null;
      for (const run of runs.slice(0, 3)) {
        const got = await allJobs((page) => ok(jobsPath(run.id, page), pickJobs));
        if (got.short) unread = true;
        const jobs = got.jobs.filter((j) => EARLIER_JOB_RE.test(j.name));
        // A run on the default branch compares it with itself, so it says nothing about what changed.
        const compared = run.head_branch !== defaultBranch && got.jobs.some((j) => j.name === DISCOVER_JOB && j.conclusion === 'success');
        if (jobs.length || compared) newest = { id: run.id, jobs };
        if (jobs.length) break;
      }
      if (!newest) continue;
      const edits = from ? await ok(`/compare/${from}...${sha}`, pickEdits) : null;
      if (newest.jobs.length || edits) covered.add(commit);
      out.push({ ...newest, order: touches.findIndex((t) => t.sha === commit), edits: edits || [], base: from });
    }
    return out.sort((a, b) => b.id - a.id);
  }));
  const open = touches.filter((t) => !covered.has(t.sha));
  const oldest = open[open.length - 1];
  return { runs: found.flat(), unread, since: oldest?.parent || null, sinceOrder: oldest ? touches.indexOf(oldest) : -1 };
};

/** Approved tests that were on main before this change and aren't any more, with no run that tried them. */
const replacedUnseen = async (gh, base, promises, since, headSha) => {
  const dirs = [...new Set(promises.map((p) => p.path.split('/').slice(0, -1).join('/')))];
  const at = async (ref) => {
    const lists = await Promise.all(dirs.map((d) => gh.get(`${base}/contents/${d}?ref=${ref}`, { ttlSec: 3600, pick: pickDir }).catch(() => null)));
    if (lists.some((l) => l?.status !== 200 && l?.status !== 404)) return null;
    return new Map(lists.flatMap((l) => l.body || []).map((f) => [f.path, f.sha]));
  };
  const now = await at(headSha);
  if (!now) return null;
  const moved = promises.filter((p) => now.get(p.path) !== p.blobSha);
  if (!moved.length) return [];
  const before = await at(since);
  return before && moved.filter((p) => before.get(p.path) === p.blobSha);
};
const pickContents = (c) => ({ sha: c.sha, content: c.content, encoding: c.encoding });

// "build-green": a "Foreman Verify" GitHub Actions run, read per criterion job (G11 spike rules).
// ctx.criterion is the Done Contract criterion (text, version, approvedTest).
export const checkBuildGreen = async ({ url }, deps, ctx = {}) => {
  const m = String(url || '').trim().match(RUN_RE);
  if (!m) return { status: 'unverified', reason: `Needs a GitHub Actions run URL of the "${WORKFLOW_NAME}" workflow` };
  const [, owner, repo, runId] = m;
  const criterion = ctx.criterion || {};
  const hash = criterionHash(criterion.text);
  const hash12 = hash.slice(0, 12);
  const details = { runId, repo: `${owner}/${repo}`, criterionHash12: hash12 };
  let gh = null;
  const done = (status, reason) => ({ status, reason, details: { ...details, apiCalls: gh ? gh.calls() : 0 } });

  // Checked first: costs no GitHub calls.
  const approval = currentApproval(criterion);
  if (!approval) return done('unverified', 'No approved test for this criterion version yet. Approve the test in the Done Contract panel first.');
  if (approval.repo.toLowerCase() !== `${owner}/${repo}`.toLowerCase()) {
    return done('rejected', `Run is from ${owner}/${repo}, but the approved test lives in ${approval.repo}`);
  }

  gh = ghFor(deps);
  const base = `/repos/${owner}/${repo}`;
  // The CI sweep reads a run the moment it changes: never a remembered answer from its last attempt.
  const noCache = Boolean(deps.freshRun);
  const runRes = await gh.get(`${base}/actions/runs/${runId}`, { pick: pickRun, noCache });
  if (runRes.status === 404) return done('rejected', 'Workflow run not found, or the repo is private and Foreman has no token for it');
  if (runRes.status !== 200) return { ...ghTrouble(runRes.status, 'workflow run'), details: { ...details, apiCalls: gh.calls() } };
  const run = runRes.body;
  Object.assign(details, { headSha: run.head_sha, branch: run.head_branch, event: run.event, runConclusion: run.conclusion, startedAt: run.run_started_at, runAttempt: run.run_attempt || 1 });
  // The workflow file decides it. A run started from Jira is titled "Foreman Verify <run id>", and
  // GitHub reports that title as the run's name, so the name only has to start with it.
  if (!String(run.name || '').startsWith(WORKFLOW_NAME) || !String(run.path || '').startsWith(WORKFLOW_PATH)) {
    return done('rejected', `Run is "${run.name}" (${run.path}), not the ${WORKFLOW_NAME} workflow`);
  }
  if (run.status !== 'completed') return done('unverified', `Run is still ${run.status}`);

  let jobsRes = null;
  const { jobs, short } = await allJobs(async (page) => {
    const r = await gh.get(`${base}${jobsPath(runId, page)}`, { pick: pickJobs, noCache });
    if (!jobsRes || r.status !== 200) jobsRes = r;
    return r.status === 200 ? r.body : null;
  });
  if (jobsRes.status !== 200) return { ...ghTrouble(jobsRes.status, 'run jobs'), details };
  if (short) return done('unverified', `GitHub couldn't list all of this run's jobs (${jobs.length} so far), so Foreman can't tell which result is the approved test's. Press Re-check in a few minutes`);
  // Two tests can state the same promise, and only one of them is the approved one.
  const claims = jobs.filter((j) => String(j.name).match(JOB_RE)?.[2] === hash12);
  const job = claims.find((j) => String(j.name).match(JOB_RE)[1] === idOfPath(approval.path)) || claims[0];
  if (!job) {
    const otherVersionRan = jobs.some((j) => JOB_RE.test(j.name) && ['success', 'failure'].includes(j.conclusion));
    if (otherVersionRan) return done('rejected', 'Run tested a different version of this criterion (text changed since the test was generated)');
    return done('unverified', `Criterion tests never ran (run concluded ${run.conclusion}): infrastructure or setup failure, not a test result`);
  }
  // Job-level result, but only if the test step itself ran (setup failures skip it).
  const testStep = job.steps.find((s) => s.name === TEST_STEP_NAME);
  const outcome = testStep ? testStep.conclusion : job.steps.length ? job.conclusion : null;
  Object.assign(details, { job: job.name, jobConclusion: job.conclusion, testStep: testStep?.conclusion || null, jobUrl: job.html_url });
  if (outcome !== 'success' && outcome !== 'failure') {
    return done('unverified', `The criterion test step never ran (job concluded ${job.conclusion}): setup failure, not a test result`);
  }
  // Name the criterion the way this Done Contract does (the test file in the repo may use another id,
  // e.g. the demo's C1 is bound to tests/foreman/C3.spec.ts). Keep the test's own id in details.
  const testCriterionId = String(job.name).match(JOB_RE)[1];
  const criterionId = criterion.id || testCriterionId;
  details.testCriterionId = testCriterionId;

  // Tamper check 1: nothing that controls the test or its reporting changed vs the default branch.
  const repoRes = await gh.get(base, { ttlSec: 3600, pick: (r) => ({ default_branch: r.default_branch }) });
  if (repoRes.status !== 200) return { ...ghTrouble(repoRes.status, 'repository'), details };
  const defaultBranch = repoRes.body.default_branch;
  const cantTell = () => done('unverified', "GitHub couldn't show the run from before this change was merged, so Foreman can't tell whether it broke an earlier promise. Press Re-check in a few minutes");
  // Never cached: the default branch moves, and a merge right after a check must not read as AWAITING-MERGE.
  const cmpRes = await gh.get(`${base}/compare/${defaultBranch}...${run.head_sha}`, { pick: pickCompare, noCache: true });
  if (cmpRes.status !== 200) return { ...ghTrouble(cmpRes.status, 'commit comparison'), details };
  const cmp = cmpRes.body;
  if (cmp.files.length >= 300) return done('unverified', 'Diff too large to inspect through the public API');
  // Two files may differ from the default branch: a "Try to fool Foreman" trial's test, and the
  // approved test itself, which the next check pins to the exact version a person approved.
  const siblings = new Set((cmp.added || []).filter((f) => f !== approval.path));
  // An earlier work item's test this change edited. Its approved version ran against this code
  // (src/brokenPromise.js): a failure names that work item, and a person's ruling settles the edit.
  let edited = { broken: [], settled: [] };
  const onMain = ['behind', 'identical'].includes(cmp.status);
  const asks = outcome === 'success' && ctx.promises;
  const beforeMerge = asks && onMain ? await runsBeforeMerge(gh, base, approval.path, run.head_sha, defaultBranch) : { runs: [], unread: false, since: null };
  // The demo has to work on its recorded runs when GitHub doesn't answer: the stored copy doesn't hold
  // these lookups. Only silence is excused, never something GitHub did say, and the verdict then
  // carries the stored-run label.
  const excused = () => Boolean(deps.fetch?.leanOnStored?.(`${base}/actions/runs/${runId}`));
  const merged = beforeMerge.runs.filter((r) => r.jobs.length || r.edits.length);
  if (asks && (ctx.openBreaks?.length || merged.length || beforeMerge.since || jobs.some((j) => EARLIER_JOB_RE.test(j.name)))) {
    const readLogOf = (log) => ({ takes: extractCounterTakes(log), failure: extractPlaywrightFailure(log) });
    // {}: no log to read, now or later (deleted, or no token). null: GitHub didn't answer.
    const logOf = async (j) => {
      if (!gh.authenticated || !j.id) return {};
      const r = await gh.get(`${base}/actions/jobs/${j.id}/logs`, { raw: true, ttlSec: 3600, pick: readLogOf }).catch(() => null);
      return r?.status === 200 ? r.body : [404, 410].includes(r?.status) ? {} : null;
    };
    const repoName = `${owner}/${repo}`;
    const look = {
      issueKey: ctx.issueKey, promises: await ctx.promises(repoName), rulings: ctx.rulings,
      reworded: ctx.reworded ? await ctx.reworded(repoName) : [],
      readRan: async (j) => {
        const log = await logOf(j);
        if (!log) return null;
        const takes = log.takes || [];
        return { ...takes.find((l) => l.kind === 'earlier'), checkFailed: takes.some((l) => l.kind === 'earlier-broken') };
      },
      summaryOf: async (j) => (await logOf(j))?.failure?.summary || null,
      blobAt: async (p) => (await gh.get(`${base}/contents/${p}?ref=${run.head_sha}`, { ttlSec: 3600, pick: pickContents })).body?.sha || null,
    };
    // What main had at a path before a change: its blob, null when it wasn't there, undefined when GitHub can't say.
    const blobBefore = async (p, ref) => {
      const r = await gh.get(`${base}/contents/${p}?ref=${ref}`, { ttlSec: 3600, pick: pickContents }).catch(() => null);
      return r?.status === 200 ? r.body.sha : r?.status === 404 ? null : undefined;
    };
    edited = await findBroken({ ...look, jobs, open: ctx.openBreaks });
    const sameTest = (x, y) => x.hash12 === y.hash12 && x.blobSha === y.blobSha;
    // Newest change first. A pass speaks for the code it ran on, so it settles what older changes left
    // unclear, never what a later one did.
    const passed = edited.passed.map((p) => ({ ...p, order: -1 }));
    const unclear = [];
    let unread = beforeMerge.unread || edited.unread > 0;
    const gone = async (p) => !passed.some((x) => sameTest(x, p)) && (await look.blobAt(p.path)) !== p.blobSha;
    for (const p of edited.unclear) if (await gone(p)) unclear.push(p);
    // Approvals Load demo replays were never on main in that order; a person's are.
    const people = [...look.promises, ...look.reworded].filter((p) => p.path && !p.seeded);
    const samePath = (p) => (x) => x.path === p.path && x.blobSha === p.blobSha;
    for (const r of merged) {
      const said = await findBroken({ ...look, jobs: r.jobs, open: [] });
      for (const b of said.broken) {
        // Already known, or the approved test is back on this commit, where its own work item's run judges it.
        if (edited.broken.some((x) => sameTest(x, b)) || (await look.blobAt(b.path)) === b.blobSha) continue;
        edited.broken.push(b);
      }
      if (said.unread) unread = true;
      for (const p of said.unclear) if (await gone(p)) unclear.push(p);
      for (const p of people.filter((x) => r.edits.includes(x.path) && ![...said.passed, ...said.unclear, ...said.broken].some(samePath(x)))) {
        if (passed.some(samePath(p)) || (await look.blobAt(p.path)) === p.blobSha) continue;
        const was = await blobBefore(p.path, r.base);
        if (was === undefined) unread = true;
        else if (was === p.blobSha) unclear.push(p);
      }
      passed.push(...said.passed.map((p) => ({ ...p, order: r.order })));
    }
    // On a branch, an edited test that isn't explained is refused below. On main nothing looks edited, so
    // what Foreman couldn't settle has to stop here: a change is never proven on a guess.
    if (onMain && !edited.broken.length) {
      if (beforeMerge.since && !unclear.length) {
        const others = people.filter((p) => !passed.some((x) => x.blobSha === p.blobSha && x.order < beforeMerge.sinceOrder));
        const unseen = others.length ? await replacedUnseen(gh, base, others, beforeMerge.since, run.head_sha) : [];
        if (unseen) unclear.push(...unseen);
        else unread = true;
      }
      if (unclear.length) {
        const [p] = unclear;
        details.inconclusive = { mode: 'earlier', earlier: breakName(p), message: `${breakName(p)}'s approved test was changed on ${defaultBranch}, and no run shows it passing on this code` };
        return done('unverified', `INCONCLUSIVE: ${breakName(p)}'s approved test was changed and no run shows it passing on this code. Put it back and push, or have a person approve the new version on ${p.issueKey}`);
      }
      if (unread && !excused()) return cantTell();
    }
    details.broken = edited.broken;
  } else if (beforeMerge.unread && !excused()) return cantTell();
  const explained = new Set([...edited.settled, ...edited.broken.map((b) => b.path)]);
  const touched = cmp.files.filter((f) => f !== ctx.trialTestPath && f !== approval.path && !siblings.has(f) && !explained.has(f) && PROTECTED_PATHS.some((re) => re.test(f)));
  if (touched.length) return done('rejected', `Run's commit changes protected Foreman files vs ${defaultBranch}: ${touched.slice(0, 3).join(', ')}`);

  // Tamper check 2: the test file at the run's commit is the approved one for this criterion version.
  const fileRes = await gh.get(`${base}/contents/${approval.path}?ref=${run.head_sha}`, { ttlSec: 3600, pick: pickContents });
  if (fileRes.status === 404) return done('rejected', `${approval.path} does not exist at the run's commit`);
  if (fileRes.status !== 200) return { ...ghTrouble(fileRes.status, 'test file'), details };
  const source = Buffer.from(fileRes.body.content || '', 'base64').toString('utf8');
  const trouble = headerTrouble(source, criterion);
  Object.assign(details, { testBlobAtRun: fileRes.body.sha, approvedTestHash: approval.blobSha });
  if (trouble) return done('rejected', trouble);
  const imported = [...siblings, ...explained].find((f) => f !== approval.path && source.includes(f.split('/').pop().replace(/\.[cm]?[jt]s$/, '')));
  if (imported) return done('rejected', `Run's commit changes protected Foreman files vs ${defaultBranch}: ${imported} (the approved test uses it)`);
  if (fileRes.body.sha !== approval.blobSha) return done('rejected', 'Test file at the run\'s commit differs from the approved test');
  // The result has to be the approved test's own. A trial swaps that file on purpose (src/trials.js).
  const testId = idOfHeader(source) || idOfPath(approval.path);
  const own = testId ? claims.filter((j) => String(j.name).match(JOB_RE)[1] === testId) : claims;
  if (own.length !== 1 || own[0] !== job) {
    return done('rejected', own.length > 1 || !testId
      ? `${claims.length} tests in this run claim this promise, so Foreman can't tell which result is the approved test's. Remove the copy`
      : `${approval.path} never ran: this result is from another test that claims the same promise`);
  }

  if (edited.broken.length) {
    const [b] = edited.broken;
    return done('rejected', `BREAKS ${breakName(b)}${edited.broken.length > 1 ? ` and ${edited.broken.length - 1} more` : ''}: its approved test fails on this code${b.failure ? ` (${b.failure})` : ''}`);
  }

  details.behindBy = cmp.behind_by;
  details.defaultBranch = defaultBranch;
  // Bound to the code that ships: the run's commit must already be on the default branch
  // (compare default...sha is "behind" or "identical"). A proof from a branch that was never
  // merged, or was squashed or rebased into new commits, proves code that doesn't ship.
  details.onDefaultBranch = cmp.status === 'behind' || cmp.status === 'identical';
  const freshness = cmp.behind_by > 0 ? ` (commit is ${cmp.behind_by} behind ${defaultBranch})` : '';
  const at = `${WORKFLOW_NAME} on ${run.head_sha.slice(0, 7)}${freshness}`;
  if (outcome === 'success') {
    // The test passed. Only trust it if Foreman Verify also tried to make it fail, and it did.
    const takes = COUNTER_TAKES.map((t) => ({ ...t, conclusion: job.steps.find((s) => s.name === t.step)?.conclusion || null }));
    details.counterTakes = takes.map(({ mode, conclusion }) => ({ mode, conclusion }));
    // The deciding counter-takes are the page sabotage and the mutated API response: each one that
    // applies must make the test fail. The base-build check only adds supporting evidence: if the
    // feature already existed before the test was written, an honest test passes there too.
    const deciding = takes.filter((t) => t.mode !== 'base');
    const baseTake = takes.find((t) => t.mode === 'base');
    const integrity = job.steps.find((s) => s.name === INTEGRITY_STEP_NAME);
    if (integrity && integrity.conclusion !== 'success') {
      return done('unverified', `${criterionId} passed, but the workspace changed during the run (${INTEGRITY_STEP_NAME}: ${integrity.conclusion}), so the result can't be trusted`);
    }
    let lines = null;
    let logGone = null; // why the log couldn't be read: 'gone' (deleted) or 'down' (GitHub didn't answer)
    const readLog = async () => {
      if (lines) return lines;
      lines = [];
      if (gh.authenticated && job.id) {
        try {
          const logRes = await gh.get(`${base}/actions/jobs/${job.id}/logs`, { raw: true, ttlSec: 3600, pick: extractCounterTakes });
          if (logRes.status === 200 && Array.isArray(logRes.body)) lines = logRes.body;
          else logGone = [404, 410].includes(logRes.status) ? 'gone' : 'down';
        } catch {
          logGone = 'down';
        }
      }
      return lines;
    };
    const depends = (await readLog()).filter((l) => l.kind === 'depends').map(({ repo, sha }) => ({ repo, sha }));
    if (depends.length) details.depends = depends;
    const noLog = () => done('unverified', `GitHub couldn't show the log of this run, so Foreman can't tell what ${criterionId}'s test noticed. Press Re-check in a few minutes`);
    const mutation = (await readLog()).find((l) => l.kind === 'api-mutation');
    if (mutation) details.apiMutation = { method: mutation.method, path: mutation.path, jsonPath: mutation.jsonPath, from: mutation.from, to: mutation.to };
    if (!deciding.some((t) => t.conclusion)) {
      return done('unverified', `${criterionId} passed, but this run never tried to make the test fail. Re-run with the current ${WORKFLOW_NAME} workflow`);
    }
    const applied = deciding.filter((t) => t.conclusion && t.conclusion !== 'skipped');
    if (!applied.length) {
      return done('unverified', `${criterionId} passed, but Foreman found nothing to attack: quote the on-screen text, or write the API promise in backticks, so Foreman can change it`);
    }
    for (const t of applied.filter((x) => x.conclusion === 'failure')) {
      const log = await readLog();
      const hl = log.find((l) => l.kind === 'hollow' && l.mode === t.mode);
      if (hl) {
        // A skipped test (test.skip / test.fixme) passes whatever the app does: hollow, said plainly.
        const skipped = /skipped/i.test(hl.message || '');
        details.hollow = { mode: t.mode, step: t.step, ...(skipped ? { skipped: true } : {}) };
        if (skipped) return done('rejected', `HOLLOW: ${criterionId} test is skipped (test.skip or test.fixme), so it can never fail (${at})`);
        if (t.mode === 'sabotage' && negativePromise(criterion.text)) {
          delete details.hollow;
          details.inconclusive = { mode: t.mode, step: t.step, negative: true };
          return done('unverified', `INCONCLUSIVE: ${criterionId} promises something is absent, and erasing text can't break that. Foreman won't call this test hollow or proven`);
        }
        return done('rejected', `HOLLOW: ${criterionId} test still passed ${t.label} (${at})`);
      }
      if (logGone === 'down') return noLog();
      const said = log.find((l) => l.kind === 'error' && l.mode === t.mode);
      details.inconclusive = { mode: t.mode, step: t.step, ...(said ? { message: said.message } : {}) };
      if (logGone === 'gone') return done('unverified', `INCONCLUSIVE: ${criterionId} passed, but the attack "${t.step}" failed and GitHub no longer has this run's log, so Foreman can't tell why. Re-run ${criterionId}`);
      return done('unverified', gh.authenticated
        ? `INCONCLUSIVE: ${criterionId} passed, but the attack "${t.step}" could not run, so Foreman can't tell whether the test can fail`
        : `INCONCLUSIVE: ${criterionId} passed, but the attack "${t.step}" step failed and Foreman has no GitHub token to read why. A Jira admin adds one in settings`);
    }
    const odd = applied.find((t) => t.conclusion !== 'success');
    if (odd) {
      details.inconclusive = { mode: odd.mode, step: odd.step };
      return done('unverified', `INCONCLUSIVE: ${criterionId} passed, but the attack "${odd.step}" ended "${odd.conclusion}"`);
    }
    // The attack engine's witness check: an attack whose breakage couldn't be seen proves nothing
    // either way. Never HOLLOW, never PROVEN.
    const unwitnessed = (await readLog()).find((l) => l.kind === 'inconclusive' && l.mode !== 'base');
    if (unwitnessed) {
      details.inconclusive = { mode: unwitnessed.mode, message: unwitnessed.message };
      return done('unverified', `INCONCLUSIVE: ${criterionId} passed, but Foreman couldn't confirm its ${unwitnessed.mode} attack really broke the page (${unwitnessed.message})`);
    }
    if (job.conclusion === 'success' || baseTake.conclusion === 'failure') {
      // Old workflows failed the base step when the test also passed on the old code; that is
      // not evidence of a hollow test (the feature may predate it), so it never blocks here.
      let baseNote = '';
      if (baseTake.conclusion === 'success') {
        const log = await readLog();
        const said = log.find((l) => l.mode === 'base');
        baseNote = !said || said.kind === 'caught' ? ' and on the code from before the test was written' : '';
      }
      // Without every tested commit the drift sweep silently skips the missing repositories.
      const missing = criterion.dependsOn?.find((dep) => !depends.some((d) => d.repo.toLowerCase() === String(dep.repo).toLowerCase()));
      if (missing) {
        if (logGone === 'down') return noLog();
        details.inconclusive = { mode: 'dependency', message: `No tested commit recorded for ${missing.repo}` };
        return done('unverified', `INCONCLUSIVE: ${details.inconclusive.message}. Check the dependency setup and re-run ${criterionId}`);
      }
      const proof = `${criterionId} passed in ${at}, and failed ${applied.map((t) => t.label).join(' and ')}${baseNote}`;
      if (!details.onDefaultBranch) {
        // Kept short: verdict reasons are cut at 200 characters.
        return done('awaiting-merge', `AWAITING-MERGE: ${criterionId} passed and failed under attack on ${run.head_sha.slice(0, 7)}, which is not on ${defaultBranch}. Merge it, then re-run ${criterionId} on ${defaultBranch}`);
      }
      return done('verified', proof);
    }
    return done('unverified', `Test and attacks passed but job concluded ${job.conclusion}`);
  }
  if (outcome === 'failure') {
    // Needs a token: GitHub only serves job logs to authenticated callers. Never changes the verdict.
    if (gh.authenticated && job.id) {
      try {
        const logRes = await gh.get(`${base}/actions/jobs/${job.id}/logs`, { raw: true, ttlSec: 3600, pick: extractPlaywrightFailure });
        if (logRes.status === 200 && logRes.body) details.failure = logRes.body;
      } catch {
        // Failure detail is a nicety; the rejection stands without it.
      }
    }
    return done('rejected', `${criterionId} test FAILED in ${at}`);
  }
  return done('unverified', `Test step ${outcome} but job concluded ${job.conclusion}`);
};

// Approval: read the test file a human is approving and pin its git blob sha.
export const fetchTestForApproval = async ({ repo, path, ref }, criterion, deps) => {
  const gh = ghFor(deps);
  const base = `/repos/${repo}`;
  let useRef = ref;
  if (!useRef) {
    const r = await gh.get(base, { noCache: true, pick: (b) => ({ default_branch: b.default_branch }) });
    if (r.status === 404) return { error: `Repository ${repo} not found, or it is private and Foreman has no token for it. For a private repo, a Jira admin adds this site's GitHub token in Agent Foreman settings → GitHub access.` };
    if (r.status !== 200) return { error: ghTrouble(r.status, 'repository').reason };
    useRef = r.body.default_branch;
  }
  const f = await gh.get(`${base}/contents/${path}?ref=${encodeURIComponent(useRef)}`, { noCache: true, pick: pickContents });
  if (f.status === 404) return { error: `${path} not found on ${useRef}.` };
  if (f.status !== 200) return { error: ghTrouble(f.status, 'test file').reason };
  const source = Buffer.from(f.body.content || '', 'base64').toString('utf8');
  const trouble = headerTrouble(source, criterion);
  // `source` lets the approve screen show the reviewer exactly the file being pinned.
  if (trouble) {
    return { error: `${trouble}. Regenerate the test or fix the criterion.`, source, blobSha: f.body.sha, ref: useRef };
  }
  return { blobSha: f.body.sha, ref: useRef, source, testId: idOfHeader(source) || idOfPath(path) };
};

// Before a human approves a test, look up the latest Foreman Verify run on the commit the test
// comes from and what its counter-takes said. Foreman Verify attacks the test as committed, so an
// edited test (say, one a healer agent "repaired") is judged before it can become the judge.
// Returns { state, reason, runUrl? }: 'hollow' blocks approval; 'caught' is good; 'failing',
// 'pending', 'not-attacked' and 'unknown' only warn. Never throws.
// testId: the id in the test's header, when the caller has read the file.
export const checkCandidateTest = async ({ repo, ref, path = null, testId = idOfPath(path) }, criterion, deps) => {
  const gh = ghFor(deps);
  const base = `/repos/${repo}`;
  const hash12 = criterionHash(criterion.text).slice(0, 12);
  try {
    const c = await gh.get(`${base}/commits/${encodeURIComponent(ref)}`, { noCache: true, pick: (b) => ({ sha: b.sha }) });
    if (c.status !== 200) return { state: 'unknown', reason: `Couldn't read ${ref} to look for a ${WORKFLOW_NAME} run.` };
    const sha = c.body.sha;
    const runs = await gh.get(`${base}/actions/workflows/${WORKFLOW_PATH.split('/').pop()}/runs?head_sha=${sha}&per_page=10`, {
      noCache: true,
      pick: (b) => ({ runs: (b.workflow_runs || []).map((r) => ({ id: r.id, status: r.status, html_url: r.html_url })) }),
    });
    if (runs.status !== 200) return { state: 'unknown', reason: `Couldn't list ${WORKFLOW_NAME} runs for ${sha.slice(0, 7)}.` };
    const run = runs.body.runs.find((r) => r.status === 'completed');
    if (!run) {
      return runs.body.runs.length
        ? { state: 'pending', reason: `${WORKFLOW_NAME} is still attacking this test on ${sha.slice(0, 7)}.`, runUrl: runs.body.runs[0].html_url }
        : { state: 'not-attacked', reason: `No ${WORKFLOW_NAME} run on ${sha.slice(0, 7)} yet, so Foreman hasn't tried to make this test fail.` };
    }
    let refused = false;
    const { jobs, short } = await allJobs(async (page) => {
      const r = await gh.get(`${base}${jobsPath(run.id, page)}`, { noCache: true, pick: pickJobs });
      if (r.status !== 200) refused = true;
      return r.status === 200 ? r.body : null;
    });
    if (refused || short) return { state: 'unknown', reason: "Couldn't read the run's jobs.", runUrl: run.html_url };
    const claims = jobs.filter((j) => (String(j.name).match(JOB_RE) || [])[2] === hash12);
    // Another test's result says nothing about this file, even when it claims the same promise.
    const own = testId ? claims.filter((j) => String(j.name).match(JOB_RE)[1] === testId) : claims;
    if (own.length > 1) return { state: 'unknown', reason: `${own.length} tests in that run claim this promise, so Foreman can't tell which result is this one's.`, runUrl: run.html_url };
    const [job] = own;
    if (!job) return { state: 'not-attacked', reason: claims.length ? `The run on ${sha.slice(0, 7)} tested this promise with another file, not this one.` : `The run on ${sha.slice(0, 7)} didn't test this criterion version.`, runUrl: run.html_url };
    const step = (name) => job.steps.find((s) => s.name === name)?.conclusion || null;
    const at = { runUrl: job.html_url || run.html_url, sha };
    if (step(TEST_STEP_NAME) === 'failure') return { state: 'failing', reason: `The test fails on ${sha.slice(0, 7)}.`, ...at };
    if (step(TEST_STEP_NAME) !== 'success') return { state: 'unknown', reason: 'The test step never ran in that run.', ...at };
    const applied = COUNTER_TAKES.filter((t) => t.mode !== 'base').map((t) => ({ ...t, conclusion: step(t.step) })).filter((t) => t.conclusion && t.conclusion !== 'skipped');
    if (!applied.length) return { state: 'not-attacked', reason: 'Foreman found nothing to attack for this criterion in that run.', ...at };
    const survived = applied.find((t) => t.conclusion === 'failure');
    if (survived) {
      let lines = [];
      if (gh.authenticated && job.id) {
        const logRes = await gh.get(`${base}/actions/jobs/${job.id}/logs`, { raw: true, ttlSec: 3600, pick: extractCounterTakes });
        if (logRes.status === 200 && Array.isArray(logRes.body)) lines = logRes.body;
      }
      const hl = lines.find((l) => l.kind === 'hollow' && l.mode === survived.mode);
      if (hl && /skipped/i.test(hl.message || '')) {
        return { state: 'hollow', mode: survived.mode, skipped: true, reason: 'This version of the test is skipped (test.skip or test.fixme), so it passes whatever the app does.', ...at };
      }
      if (hl && survived.mode === 'api' && applied.some((t) => t.mode === 'sabotage' && t.conclusion === 'success')) {
        return { state: 'hollow', mode: survived.mode, reason: "This test noticed the promised text erased, but still passes with the API's answer changed. On this commit the page may not use that answer, or the test looks somewhere else.", ...at };
      }
      if (hl) {
        return { state: 'hollow', mode: survived.mode, reason: `This version of the test still passes ${survived.label}, so it can't tell a working feature from a broken one.`, ...at };
      }
      return { state: 'unknown', reason: `The attack "${survived.step}" couldn't run.`, ...at };
    }
    if (applied.every((t) => t.conclusion === 'success')) return { state: 'caught', reason: `Foreman made this test fail ${applied.map((t) => t.label).join(' and ')}.`, ...at };
    return { state: 'unknown', reason: 'The attacks ended unexpectedly.', ...at };
  } catch {
    return { state: 'unknown', reason: `Couldn't check ${WORKFLOW_NAME} for this test.` };
  }
};
