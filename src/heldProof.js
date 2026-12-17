// What an approved test last said on the default branch, kept apart from the criterion's latest
// submission. That slot holds one answer, so a submission that proves nothing (a mistyped run, say)
// used to wipe out a failure or a STALE mark, and an older green run could then open Done again.
// Pure (no Forge imports) so it is unit-tested.
//
// held: { [approved test's git blob]: { failed?: { runId, runAttempt }, stale?: { headSha } } }. Keyed by the
// test file itself: its header carries the promise, so another blob is another test or another promise.
import { isDeepStrictEqual } from 'node:util';

const KEEP = 5; // tests remembered per criterion

const runOf = (d) => ({ runId: Number(d?.runId) || 0, runAttempt: Number(d?.runAttempt) || 1 });
/** Run ids only go up, and "Re-run failed jobs" keeps the id and counts the attempt up. */
const isAfter = (a, b) => (a.runId !== b.runId ? a.runId > b.runId : a.runAttempt > b.runAttempt);
const failedOnMain = (v) => v?.status === 'rejected' && v.details?.onDefaultBranch === true && Boolean(v.details.approvedTestHash);

/** `held` with what this evidence says added. Evidence that settles nothing changes nothing. */
export const noteHeld = (held, ev) => {
  const v = ev?.verification;
  const test = v?.details?.approvedTestHash;
  if (!test || !(failedOnMain(v) || ev.drift)) return held || null;
  const { [test]: was = {}, ...others } = held || {};
  const now = { ...was };
  if (failedOnMain(v) && (!was.failed || isAfter(runOf(v.details), was.failed))) now.failed = runOf(v.details);
  if (ev.drift) now.stale = { headSha: v.details.headSha || null };
  return Object.fromEntries([...Object.entries(others).slice(1 - KEEP), [test, now]]);
};

/** `held` once this proof was accepted as current: nothing about its test is open any more. */
export const clearHeld = (held, verification) => {
  const others = { ...held };
  delete others[verification?.details?.approvedTestHash];
  return Object.keys(others).length ? others : null;
};

/** What this green result has to answer for: { failed, stale }. failed: the newer run that failed, or null. */
export const answersTo = (held, verification) => {
  const d = verification?.details || {};
  const h = verification?.status === 'verified' ? held?.[d.approvedTestHash] : null;
  return { failed: h?.failed && isAfter(h.failed, runOf(d)) ? h.failed : null, stale: h?.stale || null };
};

// Copying a run's screenshots marks the evidence too, and says nothing about the proof.
const proofOf = ({ persisted: _persisted, ...rest }) => rest;
export const sameProof = (a, b) => (a && b ? isDeepStrictEqual(proofOf(a), proofOf(b)) : !a === !b);

/** A failure from a newer run than the proof stored meanwhile: it is saved, whoever finished first. */
export const mustLand = (verification, stored) => {
  const d = verification?.details || {};
  return verification?.status === 'rejected' && (failedOnMain(verification) || Boolean(d.broken?.length))
    && isAfter(runOf(d), runOf(stored?.verification?.details));
};
