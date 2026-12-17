// Broken promises: new work that makes an earlier work item's approved test fail. Pure (no Forge
// imports) so it is unit-tested.
//
// An agent whose change breaks an older test often edits that test to match, and CI goes green.
// Foreman Verify therefore runs the default branch's version of every test a change edited (job
// "earlier Cn criterion:<hash>"). When that fails, Foreman finds the work item whose approved test it
// is and refuses Done on the new one until a person rules: it's a bug, or the promise changed.
// Whether a failing test means a bug or an obsolete test: Hao et al., ECOOP 2013.
import { criterionHash, idOfPath } from './verify/hash.js';

export const EARLIER_JOB_RE = /^earlier (C\d+) criterion:([0-9a-f]{12})$/;
export const EARLIER_STEP_NAME = 'Run approved test';
const projectOf = (key) => String(key || '').split('-')[0].toUpperCase();
const short = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1).trimEnd()}…` : String(s));

/** A person ruled that this promise was replaced by a newer work item, for this version of its text. */
export const replacedBy = (criterion) => {
  const r = criterion?.replacedBy;
  return r?.issueKey && r.criterionVersion === criterion.version ? r : null;
};

/** The approved promises on one repo that are still in force, over all contracts but this work item's. */
export const promisesInForce = (contracts, repo, exceptIssue) => (contracts || [])
  .filter((c) => c?.issueKey && c.issueKey !== String(exceptIssue || '').toUpperCase())
  .flatMap((c) => (c.criteria || []).map((k) => ({ c, k, a: k.approvedTest })))
  .filter(({ k, a }) => a?.blobSha && a.criterionVersion === k.version && !replacedBy(k)
    && String(a.repo).toLowerCase() === String(repo).toLowerCase())
  .map(({ c, k, a }) => ({
    issueKey: c.issueKey, criterionId: k.id, text: k.text, hash12: criterionHash(k.text).slice(0, 12),
    path: a.path, blobSha: a.blobSha, approvedBy: a.approvedBy || null, approvedAt: a.at || null, ...(a.seeded ? { seeded: true } : {}),
  }));

/**
 * Promises whose text was edited after their test was approved, with no new approval yet. Rewording the
 * older ticket is not a ruling: a break already found stays open until a person rules, approves a test
 * for the new text, or the approved test passes again.
 */
export const rewordedPromises = (contracts, repo, exceptIssue) => (contracts || [])
  .filter((c) => c?.issueKey && c.issueKey !== String(exceptIssue || '').toUpperCase())
  .flatMap((c) => (c.criteria || []).filter((k) => k.approvedTest?.blobSha && k.approvedTest.criterionVersion !== k.version && !replacedBy(k)
    && String(k.approvedTest.repo).toLowerCase() === String(repo).toLowerCase())
    .map((k) => ({ issueKey: c.issueKey, criterionId: k.id, text: k.text, path: k.approvedTest.path, blobSha: k.approvedTest.blobSha,
      approvedBy: k.approvedTest.approvedBy || null, approvedAt: k.approvedTest.at || null, ...(k.approvedTest.seeded ? { seeded: true } : {}) })));

/** Whose promise a test run was about: the exact approved file, this project first, then the latest approval. */
export const ownerOf = (promises, { hash12, blobSha }, issueKey) => {
  const same = (p) => (projectOf(p.issueKey) === projectOf(issueKey) ? 1 : 0);
  return promises
    .filter((p) => p.hash12 === hash12 && (!blobSha || p.blobSha === blobSha))
    .sort((a, b) => same(b) - same(a) || String(b.approvedAt || '').localeCompare(String(a.approvedAt || '')))[0] || null;
};

const sameTest = (a, b) => a.hash12 === b.hash12 && a.blobSha === b.blobSha;
export const ruledChanged = (rulings, b) => (rulings || []).some((r) => r.decision === 'changed' && sameTest(r, b));

/** Broken promises on a work item nobody has settled yet. "It's a bug" keeps them open until a run passes. */
export const openBreaks = (contract) => (contract?.breaks || []).filter((b) => !ruledChanged(contract.rulings, b));

// Another project's wording may not be everyone's to read, so only its key is kept.
export const breakRecord = (owner, issueKey, run) => ({
  issueKey: owner.issueKey, criterionId: owner.criterionId, hash12: owner.hash12, path: owner.path, blobSha: owner.blobSha,
  ...(projectOf(owner.issueKey) === projectOf(issueKey) ? { text: owner.text, approvedBy: owner.approvedBy, approvedAt: owner.approvedAt } : {}),
  ...run,
});

/** "FMN-1 C1" */
export const breakName = (b) => `${b.issueKey} ${b.criterionId}`;

/** Jira cuts long text in its refusal message: whose promise, the words, and who decides. */
export const breakGateMessage = (breaks, maxLen = 150) => {
  const [b] = breaks;
  const more = breaks.length > 1 ? ` and ${breaks.length - 1} more` : '';
  const head = `Blocked by Agent Foreman: this breaks ${breakName(b)}${more}`;
  const tail = '. Decide in the Done Contract panel.';
  const quote = String(b.text || '').match(/[^,:]*'[^']{3,80}'/)?.[0]?.trim() || b.text;
  const room = maxLen - head.length - tail.length - 4;
  return `${head}${quote && room > 20 ? `: “${short(quote, room)}”` : ''}${tail}`;
};

/**
 * Which earlier promises this run breaks.
 *   jobs: the run's jobs; readRan(job): { path, blobSha, checkFailed } from
 *   the job's log, {} when the log is gone or names no file, null when GitHub didn't answer; blobAt(path):
 *   the file's blob at the run's commit; summaryOf(job): one line on what failed, or null.
 *   promises: promisesInForce(); rulings, open: from the contract being checked.
 * Returns { broken: [record], settled: [paths of edited tests a person ruled on], unread: jobs whose log
 * GitHub didn't show, unclear: [promises whose approved test stopped without
 * reaching a failed check, was cancelled, or whose log is gone], passed: [promises whose approved test passed] }.
 * An open break is only cleared by a run where that same approved test passed, so merging first, or
 * pasting a run that never tried it, clears nothing.
 */
export const findBroken = async ({ issueKey, jobs, promises, rulings = [], open = [], reworded = [], readRan, blobAt, summaryOf }) => {
  const broken = [];
  const settled = [];
  const passed = [];
  const unclear = [];
  let unread = 0;
  // Rewording the older ticket after its test was approved doesn't free anyone to break it.
  const ownerFor = (hash12, blobSha) => ownerOf(promises, { hash12, blobSha }, issueKey)
    || (blobSha && reworded.filter((r) => r.blobSha === blobSha).map((r) => ({ ...r, hash12 }))[0]) || null;
  // Without the file's blob, the job's name is all there is: the words' hash, and the test's id for a
  // promise reworded since (a person's approvals before the ones Load demo replays).
  const couldBe = ([, id, hash12], blobSha) => {
    if (blobSha) return [ownerFor(hash12, blobSha)].filter(Boolean);
    const named = [...promises.filter((p) => p.hash12 === hash12), ...reworded.filter((p) => [id, null].includes(idOfPath(p.path))).map((p) => ({ ...p, hash12 }))];
    const people = named.filter((p) => !p.seeded);
    return people.length ? people : [ownerFor(hash12, null)].filter(Boolean);
  };
  for (const job of jobs) {
    const m = String(job.name).match(EARLIER_JOB_RE);
    if (!m) continue;
    const outcome = job.steps.find((s) => s.name === EARLIER_STEP_NAME)?.conclusion;
    const ended = outcome === 'failure' || outcome === 'success';
    const ran = await readRan(job);
    // GitHub may show the log later. Only a person's approved file can be at stake, so a log that is gone
    // for good counts against the promises it could have been about (below), not against every check.
    if (ended && !ran) { unread += 1; continue; }
    // A crash, a cancelled job or a log that names no file is never reported as a broken promise, and
    // never as a kept one either.
    if (!ended || !ran?.blobSha || (outcome === 'failure' && !ran.checkFailed)) {
      for (const p of couldBe(m, ran?.blobSha)) if (!ruledChanged(rulings, p)) unclear.push(p);
      continue;
    }
    const owner = ownerFor(m[2], ran.blobSha);
    if (!owner) {
      const ruled = rulings.find((r) => r.decision === 'changed' && r.hash12 === m[2] && r.blobSha === ran.blobSha);
      if (ruled) settled.push(ruled.path);
      continue;
    }
    if (outcome === 'success') passed.push(owner);
    else if (ruledChanged(rulings, owner)) settled.push(owner.path);
    else {
      const before = open.find((b) => sameTest(b, owner));
      broken.push(breakRecord(owner, issueKey, { jobUrl: job.html_url || null, failure: await summaryOf(job), ...(before?.bug ? { bug: before.bug } : {}) }));
    }
  }
  for (const b of open) {
    if (broken.some((x) => sameTest(x, b)) || passed.some((x) => sameTest(x, b)) || ruledChanged(rulings, b)) continue;
    const justReworded = reworded.some((r) => r.issueKey === b.issueKey && r.criterionId === b.criterionId && r.blobSha === b.blobSha);
    if (!justReworded && !promises.some((p) => sameTest(p, b))) continue; // withdrawn, approved anew, or already replaced
    const own = jobs.find((j) => new RegExp(`^verify C\\d+ criterion:${b.hash12}$`).test(j.name));
    const ok = own?.steps.find((s) => s.name === 'Run criterion test')?.conclusion === 'success';
    if (ok && (await blobAt(b.path)) === b.blobSha) continue;
    broken.push(b);
  }
  return { broken, settled, unread, unclear, passed };
};
