// Proof that flows by itself: every few minutes, Foreman looks for new Foreman Verify runs on each
// approved test's repo and checks them with the same verifier as pasted proof. Nobody presses
// Re-run: push the fix, merge it, and the verdict on the Jira item follows.
//
// Which runs count for a criterion:
//   - runs on the repo's default branch (where Done is decided), and
//   - runs on a branch whose name carries the work item's key as a whole word (FMN-57-fix, not
//     FMN-570), which can at most be AWAITING-MERGE until merged.
// A run a person dispatched for another criterion of this item ("Re-run C2") is not C1's.
// Guards, so a new run never makes things look better or worse than they are:
//   - only runs newer than everything already seen for the criterion, with one run-id high-water
//     mark for the default branch and one for branches: never walks back to an older run, and a
//     slow merge run isn't lost behind a faster branch run;
//   - a proof verified on the default branch is only replaced by another default-branch run, and a
//     proof waiting for its merge only by the merged proof or its own branch;
//   - only verdicts about the approved test are taken (shouldAdopt): a run that doesn't carry that
//     test, or never ran it, changes nothing, unless it is a new attempt of the very run the stored
//     verdict is about;
//   - the marks belong to one approved test: approving another starts them over, so a run that
//     finished before its test was approved still counts (push, CI, then approval is the usual order);
//   - one failure is recorded and skipped, never stops the sweep; a sweep stops at its budget or
//     deadline and the next one starts where it left off.

const COUNTS = new Set(['verified', 'rejected', 'awaiting-merge']);
export const STUCK_RERUN_MS = 15 * 60 * 1000;
const MAX_FAILS = 3;
// GitHub being down says nothing about the run, so it gets about three hours, not fifteen minutes.
const MAX_NO_ANSWER = 36;
// GitHub didn't answer, or not yet: says nothing about the run, so it is tried again, not passed over.
const noAnswer = (v) => v?.status === 'unverified' && /^(Check failed|GitHub (rate limit|returned|couldn't)|Run is still)/.test(String(v.reason || ''));
const marks = (m) => (typeof m === 'object' && m ? { main: Number(m.main) || 0, branch: Number(m.branch) || 0, tries: m.tries || {}, fails: m.fails || {} } : { main: Number(m) || 0, branch: Number(m) || 0, tries: {}, fails: {} });
const tryOf = (r) => Number(r?.run_attempt) || 1;
// "Re-run failed jobs" keeps the run's id: the new attempt replaces the one the stored verdict is about,
// so whatever it says, the old answer no longer is this run's.
const isRetry = (current, run) => Boolean(run) && Number(current?.details?.runId) === Number(run.id) && tryOf(run) > (Number(current.details.runAttempt) || 1);
// What a verdict is about: this test file, for this version of the promise.
const testOf = (criterion, approval) => `${approval?.blobSha || ''}:${criterion?.version ?? ''}`;
// The stored proof judged another test (or another version of the promise): its run id says nothing
// about which runs the current test has had.
const judgedAnother = (criterion, approval, ev) => {
  const checked = ev?.verification?.details?.approvedTestHash;
  return Boolean(ev) && ((checked && approval?.blobSha && checked !== approval.blobSha) || (ev.criterionVersion != null && criterion?.version != null && ev.criterionVersion !== criterion.version));
};
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A branch named after the work item: FMN-57-fix is FMN-57's, not FMN-570's or XFMN-57's. */
export const onItsBranch = (issueKey, branch) =>
  new RegExp(`(^|[^A-Z0-9])${esc(String(issueKey).toUpperCase())}(?![0-9])`).test(String(branch || '').toUpperCase());

/** The newest run worth checking for one criterion, or null. `mark`: { main, branch } highest run
 * ids already handled (a number means both). */
export const pickRun = (runs, { issueKey, criterionId, defaultBranch, ev = null, mark = 0 }) => {
  const key = String(issueKey).toUpperCase();
  const current = ev?.verification || null;
  const currentRunId = Number(current?.details?.runId) || 0;
  const currentOnMain = current?.details?.onDefaultBranch ?? (current?.details?.branch ? current.details.branch === defaultBranch : true);
  const m = marks(mark);
  const floor = { main: Math.max(m.main, currentOnMain ? currentRunId : 0), branch: Math.max(m.branch, currentOnMain ? 0 : currentRunId) };
  const evAt = !currentRunId && ev?.at ? Date.parse(ev.at) : 0;
  const lockedOnMain = current?.status === 'verified' && current?.details?.onDefaultBranch !== false;
  const ownDispatch = new RegExp(`\\b${esc(key)}-(C\\d+)-[a-z0-9]+\\b`, 'i');
  const ok = (r) => {
    if (r.status !== 'completed' || !String(r.name || '').startsWith('Foreman Verify')) return false;
    const onMain = r.head_branch === defaultBranch;
    const last = onMain ? floor.main : floor.branch;
    if (Number(r.id) < last) return false;
    // GitHub's "Re-run failed jobs" keeps the run's id and counts the attempt up.
    const seenTry = Math.max(Number(m.tries[r.id]) || 0, currentRunId === Number(r.id) ? Number(current.details.runAttempt) || 1 : 0) || 1;
    if (Number(r.id) === last && tryOf(r) <= seenTry) return false;
    if (evAt && Date.parse(r.created_at || 0) <= evAt) return false;
    // Only a run Foreman dispatched carries a re-run id; a commit title can't hide a push run.
    const other = r.event === 'workflow_dispatch' ? String(r.display_title || '').match(ownDispatch)?.[1] : null;
    if (other && other.toUpperCase() !== criterionId.toUpperCase()) return false;
    if (lockedOnMain && !onMain) return false;
    return onMain || onItsBranch(key, r.head_branch);
  };
  const newest = (list) => list.sort((a, b) => Number(b.id) - Number(a.id))[0] || null;
  const fit = runs.filter(ok);
  // Main first: that's where Done is decided. A branch run only when main has nothing new.
  return newest(fit.filter((r) => r.head_branch === defaultBranch)) || newest(fit);
};

/**
 * Whether a freshly checked run should become the criterion's evidence. Only results about the
 * approved test count: PROVEN, AWAITING-MERGE, HOLLOW, the test failing, or INCONCLUSIVE filling a
 * gap. A run whose commit doesn't carry the approved test (another branch, a changed file, a
 * protected-file edit) isn't proof for this criterion at all: pasted, it is refused; found by the
 * sweep, it is passed over, so it can't flip a verdict.
 */
export const shouldAdopt = (current, next, run = null) => {
  if (!next) return false;
  if (isRetry(current, run)) return true;
  // It breaks an earlier work item's promise: always news, whatever this item had before.
  if (next.status === 'rejected' && String(next.reason || '').startsWith('BREAKS ')) return true;
  // Nobody can say whether it kept an earlier promise: an older green verdict doesn't answer that.
  if (next.details?.inconclusive?.mode === 'earlier') return true;
  // Proven on a branch and waiting for its merge: a run elsewhere that isn't PROVEN is not news
  // (main without the fix still fails); only the merged proof, or the same branch again, replaces it.
  const waitingOn = current?.status === 'awaiting-merge' ? current.details?.branch : null;
  if (waitingOn && run && run.head_branch !== waitingOn && next.status !== 'verified') return false;
  const reason = String(next.reason || '');
  if (next.status === 'verified' || next.status === 'awaiting-merge') return true;
  if (next.status === 'rejected') return reason.startsWith('HOLLOW') || / test FAILED in /.test(reason);
  if (next.status === 'unverified' && reason.startsWith('INCONCLUSIVE')) return !current || !COUNTS.has(current.status);
  return false;
};

/** Who a swept proof belongs to: CI, on behalf of the previous proof's author, so separation of
 * duties still holds (pushing instead of pasting can't let you approve your own agent's test). */
export const ciActor = (prev) => {
  const a = prev?.actor;
  const keep = a?.accountId && a.via !== 'admin-page';
  return { accountId: keep ? a.accountId : null, via: 'ci', ...(keep ? { onBehalfOf: a.via || 'person' } : {}) };
};

/** The criteria a sweep looks at: build-green ones with a current approved test. A person's
 * Re-run in progress is left to the Re-run, unless it's stuck (nobody followed it for 15 min). */
export const watched = (contract, currentApproval, now = Date.now()) => (contract?.criteria || [])
  .filter((c) => {
    if ((c.proofRule || 'build-green') !== 'build-green' || !currentApproval(c)) return false;
    const p = contract.pendingRuns?.[c.id];
    return !p || now - Date.parse(p.since || 0) > STUCK_RERUN_MS;
  })
  .map((c) => ({ contract, criterion: c, approval: currentApproval(c) }));

/**
 * One sweep. deps:
 *   contracts(): array of contracts
 *   currentApproval(criterion)
 *   repoInfo(repo): { defaultBranch, runs } or { error }
 *   check(contract, criterion, url): verification, without saving
 *   adopt(issueKey, criterionId, url, verification, prevEvidence): records it as evidence
 *   markGet(issueKey, criterionId) / markSet(issueKey, criterionId, { main, branch, fails })
 *   cursorGet() / cursorSet(n): where the last sweep stopped (round robin)
 *   now(): ms clock (deadline)
 */
const advance = (mark, run) => {
  const side = run.onMain ? 'main' : 'branch';
  const next = { ...mark, [side]: Math.max(mark[side], Number(run.id)), fails: {} };
  const tries = { ...mark.tries, [run.id]: tryOf(run) };
  next.tries = Object.fromEntries(Object.entries(tries).filter(([id]) => [next.main, next.branch].includes(Number(id))));
  return next;
};

export const sweepCi = async (deps, { budget = 3, deadlineMs = 18000 } = {}) => {
  const now = deps.now || Date.now;
  const started = now();
  const repos = new Map();
  const info = async (repo) => {
    const k = String(repo).toLowerCase();
    if (!repos.has(k)) repos.set(k, await deps.repoInfo(repo));
    return repos.get(k);
  };
  // busy: items this sweep hasn't finished with (a run was checked or failed, or the budget ran out).
  const out = { checked: 0, adopted: [], skipped: [], errors: [], busy: [] };
  const all = (await deps.contracts()).flatMap((c) => watched(c, deps.currentApproval, now()));
  if (!all.length) return out;
  const start = ((Number(await deps.cursorGet?.()) || 0) % all.length + all.length) % all.length;
  let i = 0;
  for (; i < all.length; i += 1) {
    if (out.checked >= budget || now() - started > deadlineMs) { out.budgetSpent = true; break; }
    const { contract, criterion, approval } = all[(start + i) % all.length];
    const tag = { issueKey: contract.issueKey, criterionId: criterion.id };
    let mark = null;
    let run = null;
    let giveUp = null; // saves what is known of a run GitHub never managed to show
    try {
      const r = await info(approval.repo);
      if (r?.error) { out.errors.push({ ...tag, error: r.error }); out.busy.push(tag.issueKey); continue; }
      const ev = contract.evidence?.[criterion.id];
      const test = testOf(criterion, approval);
      const stored = await deps.markGet(contract.issueKey, criterion.id);
      mark = { ...marks(stored?.test === test ? stored : 0), test };
      const past = judgedAnother(criterion, approval, ev) ? null : ev;
      run = pickRun(r.runs || [], { issueKey: contract.issueKey, criterionId: criterion.id, defaultBranch: r.defaultBranch, ev: past, mark });
      if (run) run.onMain = run.head_branch === r.defaultBranch;
      if (!run) continue;
      out.checked += 1;
      out.busy.push(tag.issueKey);
      const v = await deps.check(contract, criterion, run.html_url);
      if (noAnswer(v) && isRetry(past?.verification, run)) giveUp = () => deps.adopt(contract.issueKey, criterion.id, run.html_url, v, ev || null);
      if (noAnswer(v)) throw Object.assign(new Error(v.reason), { noAnswer: true });
      const seen = { ...tag, run: run.html_url, status: v?.status || null };
      if (shouldAdopt(past?.verification, v, run)) {
        const saved = await deps.adopt(contract.issueKey, criterion.id, run.html_url, v, ev || null);
        // The promise, its test or its proof changed while this run was being checked: nothing was saved,
        // and the next sweep looks again at what is there now.
        // A newer failure settles it for good (src/heldProof.js): this run isn't looked at again.
        if ((saved?.error && !saved.outrun) || saved?.skipped) { out.skipped.push({ ...seen, why: saved.error || saved.skipped }); continue; }
        if (saved?.error) out.skipped.push({ ...seen, why: saved.error });
        else out.adopted.push(seen);
      } else out.skipped.push(seen);
      // Marked only once handled, so a failure part-way is retried next sweep, not lost.
      await deps.markSet(contract.issueKey, criterion.id, advance(mark, run));
    } catch (e) {
      out.errors.push({ ...tag, error: String(e?.message || e).slice(0, 160) });
      out.busy.push(tag.issueKey);
      // A run that keeps failing is given up after a few sweeps, so it can't eat the budget forever.
      if (run && mark) {
        const n = (mark.fails[run.id] || 0) + 1;
        const done = n >= (e?.noAnswer ? MAX_NO_ANSWER : MAX_FAILS);
        // Never quietly passed over: its first attempt's green would stand for good.
        if (done && giveUp) {
          const saved = await giveUp().catch((x) => ({ error: String(x?.message || x) }));
          if (saved?.error || saved?.skipped) continue;
        }
        const next = done ? advance(mark, run) : { ...mark, fails: { ...mark.fails, [run.id]: n } };
        await deps.markSet(contract.issueKey, criterion.id, next).catch(() => {});
      }
    }
  }
  for (let j = i; j < all.length; j += 1) out.busy.push(all[(start + j) % all.length].contract.issueKey);
  await deps.cursorSet?.((start + i) % all.length);
  return out;
};
