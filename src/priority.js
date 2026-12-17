// Which work item to look at first. Rules, not a model: the same inputs always give the same order,
// and every label says why. Shared by the project page, the dashboard and the find-unproven tool, so
// a lead and an agent see the same list in the same order.
//   Fix first: trust is already broken. Done without a proof that could fail, or a test that can't
//              fail (HOLLOW).
//   Next:      the proof says no. The test fails on the code, a reviewer challenged it, or what it
//              depends on changed since.
//   Waiting:   nothing is wrong yet. Proven on a branch, no proof yet, or Foreman couldn't confirm.
const P = {
  fix: { rank: 1, label: 'Fix first', appearance: 'removed' },
  next: { rank: 2, label: 'Next', appearance: 'moved' },
  wait: { rank: 3, label: 'Waiting', appearance: 'default' },
  ok: { rank: 4, label: 'Proven', appearance: 'success' },
};

const WHY = {
  hollow: [P.fix, "Its test missed it: it still passed with the promise broken"],
  rejected: [P.next, 'The test fails on the code: the promise isn’t met yet'],
  challenged: [P.next, 'A reviewer challenged the proof'],
  stale: [P.next, 'The code, the promise or the test changed since the last verdict'],
  'awaiting-merge': [P.wait, 'Proven on a branch; counts once merged'],
  inconclusive: [P.wait, 'Foreman couldn’t confirm its break; run it again'],
  unverified: [P.wait, 'The last proof couldn’t be checked; run it again'],
  missing: [P.wait, 'No proof yet'],
  proven: [P.ok, 'Every promise is proven'],
  replaced: [{ ...P.ok, label: 'Replaced', appearance: 'default' }, 'A newer work item replaced its promises'],
};

const DONE_BUT = {
  hollow: 'its test missed the break',
  rejected: 'its test fails on the code',
  challenged: 'a reviewer challenged the proof',
  stale: 'the proof predates a change',
  'awaiting-merge': 'the proof is only on a branch',
};

/** item: { state (lower-case Foreman state), done (Jira status category is Done) }. */
export const priorityOf = ({ state, done = false }) => {
  const s = String(state || 'missing').toLowerCase();
  if (done && !['proven', 'replaced'].includes(s)) return { ...P.fix, why: `Closed as Done, but ${DONE_BUT[s] || 'nothing proves it yet'}` };
  const [p, why] = WHY[s] || WHY.missing;
  return { ...p, why };
};

/** Sorts in place: priority first, then the caller's own order (stable sort). */
export const byPriority = (items, of = priorityOf) => items
  .map((it, i) => ({ it, i, p: of(it).rank }))
  .sort((a, b) => a.p - b.p || a.i - b.i)
  .map((x) => x.it);

/** "2 to fix first · 1 next": the line a lead reads before the table. */
export const priorityLine = (items, of = priorityOf) => {
  const n = (r) => items.filter((it) => of(it).rank === r).length;
  const bits = [[1, 'to fix first'], [2, 'next'], [3, 'waiting']].filter(([r]) => n(r)).map(([r, w]) => `${n(r)} ${w}`);
  return bits.length ? bits.join(' · ') : 'Nothing to fix: every work item is proven';
};
