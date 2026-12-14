// What it caught: a real count, for one project, read only from what Foreman stored. No estimates.
//   hollow tests caught: distinct (criterion, run) pairs Foreman judged HOLLOW, from the contract's
//     history (proof checked, re-checked, or a test refused at approval) and the current verdict.
//   Done attempts refused: moves to Done the Done gate refused, from each item's activity log
//     (which keeps an item's last 30 entries, so this never counts more than was stored).
// Pure.

const runOfUrl = (url) => (String(url || '').match(/\/actions\/runs\/(\d+)/) || [])[1] || null;

/** Keys of the hollow verdicts stored on one contract, one per criterion and run. */
export const hollowCatches = (contract) => {
  const keys = new Set();
  const add = (cid, run) => { if (cid && run) keys.add(`${cid}:${run}`); };
  for (const h of contract?.history || []) {
    if ((h.event === 'evidence' || h.event === 'reverified') && h.run?.verdict === 'HOLLOW') add(h.criterionId, h.run.runId || h.run.headSha);
    if (h.event === 'test-approval-refused') add(h.criterionId, runOfUrl(h.runUrl) || `blob:${h.blobSha || h.at}`);
  }
  for (const [cid, ev] of Object.entries(contract?.evidence || {})) {
    const d = ev?.verification?.details;
    if (d?.hollow) add(cid, d.runId ? String(d.runId) : d.headSha || `at:${ev.at}`);
  }
  return [...keys];
};

/** Moves to Done that the Done gate refused, from one item's activity log. */
export const doneRefusals = (activity) => (activity || []).filter((a) => a?.via === 'gate' && /^refused/.test(String(a.outcome || ''))).length;

/** { hollowCaught, doneRefused } for a set of contracts and their activity logs ({ [issueKey]: entries }). */
export const caughtCounts = (contracts, activityByKey = {}) => ({
  hollowCaught: (contracts || []).reduce((n, c) => n + hollowCatches(c).length, 0),
  doneRefused: (contracts || []).reduce((n, c) => n + doneRefusals(activityByKey[c?.issueKey]), 0),
});

/** "3 hollow tests caught · 5 Done attempts refused" */
export const caughtLine = ({ hollowCaught = 0, doneRefused = 0 } = {}) =>
  `${hollowCaught} hollow ${hollowCaught === 1 ? 'test' : 'tests'} caught · ${doneRefused} Done ${doneRefused === 1 ? 'attempt' : 'attempts'} refused`;
