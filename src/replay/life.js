// A promise's whole life, for Proof Replay: every time Foreman tested it, every version of its test
// (with any weakening flagged), who approved which version, challenges, edits to the promise, and
// changes to the app after it was proven. Stored records plus the test file's git history; nothing
// is inferred, and nothing here changes a verdict.

// ---------- how strong is a test (pure, by reading the source) ----------

// Matchers that pin a value vs. matchers that only say "something is there".
const STRONG = /\.(toBe|toEqual|toStrictEqual|toHaveText|toContainText|toHaveValue|toHaveURL|toHaveAttribute|toHaveCount|toMatch|toHaveProperty)\(/g;
const WEAK = /\.(toBeDefined|toBeTruthy|toBeVisible|toBeAttached|toBeGreaterThan\(\s*0\s*\)|not\.toBeNull|not\.toBeUndefined)\b/g;
const SKIP = /\b(test|it|describe)\.(skip|fixme|only)\b|\btest\.fail\(/g;
const count = (src, re) => (String(src || '').match(re) || []).length;

// expect(page.getByText('$80.00')).toBeVisible() pins the value on the page: an exact check, not a
// vague one. Counting it as vague called the fix for a hollow test "weakened".
const PINNED = /\bgetByText\(\s*(['"`])[^'"`]*\d[^'"`]*\1[^;\n]*\)\s*\.toBeVisible\b/g;
// Says only that the call was accepted, so it isn't an exact check of any promise.
const STATUS_ONLY = /\bexpect\([^;\n]*(?:\.status\(\)|\.ok(?:\(\))?)\s*\)\s*\.toBe\(\s*(?:2\d\d|true)\s*\)/g;

export const strengthOf = (src) => {
  const pinned = count(src, PINNED);
  const accepted = count(src, STATUS_ONLY);
  return {
    expects: count(src, /\bexpect(\.soft)?\(/g),
    strong: count(src, STRONG) - accepted + pinned,
    weak: count(src, WEAK) - pinned + accepted,
    skips: count(src, SKIP),
  };
};

/** Plain reasons the newer version checks less than the older one; [] when it doesn't. */
export const weakenedBy = (before, after) => {
  if (!before || !after) return [];
  const out = [];
  if (after.skips > before.skips) out.push('a test was skipped');
  if (after.strong < before.strong) out.push(`exact checks went from ${before.strong} to ${after.strong}`);
  // Fewer checks that pin more is not a weaker test.
  if (after.expects < before.expects && after.strong <= before.strong) out.push(`assertions went from ${before.expects} to ${after.expects}`);
  if (after.weak > before.weak && after.strong <= before.strong) out.push('a vaguer check was added');
  return out;
};

// ---------- the timeline (pure) ----------

const STATUS = { verified: 'Proven', rejected: 'Rejected', unverified: "Couldn't verify", 'awaiting-merge': 'Awaiting merge', inconclusive: 'Inconclusive' };
// What Foreman found when it attacked a test version before the approval (src/verify/github.js).
const WATCHDOG = {
  caught: 'Foreman attacked this version first, and it caught the break',
  'not-attacked': 'Approved without an attack run on this version',
  pending: 'Approved while the attack run was still going',
  failing: 'This version failed on the code when it was approved',
  unknown: "Foreman couldn't tell what the attack run found",
};
const sha7 = (s) => (s ? String(s).slice(0, 7) : null);
const who = (actor) => (actor?.accountId || actor?.selfReportedAgent ? { accountId: actor.accountId || null, via: actor.via || null, agent: actor.selfReportedAgent || null } : null);

/**
 * Newest first. `history` is the contract's history, `commits` the test file's commits oldest first
 * (from testCommits), `row` the criterion row. Also returns counts for the summary line.
 */
export const lifeOf = (row, history = [], commits = []) => {
  const id = row?.id;
  const mine = history.filter((h) => h && h.criterionId === id);
  const events = [];
  for (const h of mine) {
    const base = { at: h.at || null, who: who(h.actor) };
    if (h.event === 'evidence' || h.event === 'reverified') {
      const verdict = h.run?.verdict || null;
      const label = verdict || STATUS[h.verification] || h.verification || 'Checked';
      events.push({ ...base, kind: 'run', title: `Tested: ${label}`, detail: h.run?.reason || null, sha: sha7(h.run?.headSha), runId: h.run?.runId || null, bad: verdict === 'HOLLOW' || h.verification === 'rejected', good: verdict === 'PROVEN' || (h.verification === 'verified' && !verdict) });
    } else if (h.event === 'test-approved') {
      events.push({ ...base, kind: 'approved', title: 'Test approved', detail: WATCHDOG[h.watchdog] || null, sha: sha7(h.blobSha), good: true });
    } else if (h.event === 'test-approval-refused') {
      events.push({ ...base, kind: 'refused', title: 'Approval refused', detail: 'Foreman attacked this version and it stayed green', sha: sha7(h.blobSha), url: h.runUrl || null, bad: true });
    } else if (h.event === 'testimony') {
      events.push({ ...base, kind: 'testimony', title: 'Agent claimed', detail: `“${h.text}”` });
    } else if (h.event === 'challenged') {
      events.push({ ...base, kind: 'challenged', title: 'Challenged', detail: h.reason || null, bad: true });
    } else if (h.event === 'criterion-edited') {
      events.push({ ...base, kind: 'edited', title: `Promise edited (v${h.newVersion})`, detail: 'Earlier proof no longer counts' });
    } else if (h.event === 'criterion-added') {
      events.push({ ...base, kind: 'added', title: 'Promise added' });
    } else if (h.event === 'dependency-changed') {
      events.push({ ...base, kind: 'changed', title: `${h.repo || 'A dependency'} changed`, detail: 'After the proof', sha: sha7(h.to), bad: true });
    }
  }
  commits.forEach((c, i) => {
    const weakened = i > 0 ? weakenedBy(commits[i - 1].strength, c.strength) : [];
    events.push({
      at: c.at || null, kind: 'commit', who: c.author ? { name: c.author } : null,
      title: i === 0 ? 'Test written' : weakened.length ? 'Test weakened' : 'Test changed',
      detail: [c.message, weakened.length ? weakened.join('; ') : null].filter(Boolean).join(' · ') || null,
      sha: sha7(c.sha), url: c.url || null, bad: weakened.length > 0, weakened,
    });
  });
  events.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  const runs = events.filter((e) => e.kind === 'run');
  return {
    events: events.slice(0, 40),
    counts: {
      runs: runs.length,
      hollow: runs.filter((e) => e.title.includes('HOLLOW')).length,
      versions: commits.length,
      weakened: events.filter((e) => e.kind === 'commit' && e.bad).length,
      approvals: events.filter((e) => e.kind === 'approved').length,
    },
  };
};

/** What one verification run said, short enough to keep in the contract history. */
export const runNote = (verification) => {
  const d = verification?.details || {};
  if (!d.runId && !d.headSha) return null;
  const hollow = verification?.reason === 'HOLLOW' || Boolean(d.hollow);
  const verdict = hollow ? 'HOLLOW' : verification?.status === 'verified' ? 'PROVEN' : verification?.status === 'awaiting-merge' ? 'AWAITING-MERGE' : null;
  return { runId: d.runId ? String(d.runId) : null, headSha: d.headSha || null, verdict, reason: verification?.reason ? String(verification.reason).slice(0, 160) : null };
};

// ---------- one timeline (pure) ----------

const CHAIN_TITLE = { approved: 'Test approved', submitted: 'Proof sent', tested: 'Tested', attacked: 'Attacked', challenged: 'Challenged', changed: 'Changed after the proof' };
const RULING = { CONTRADICTED: 'Contradicted', ADMITTED: 'Gap admitted', UPHELD: 'Upheld', OPEN: 'Not yet tested' };

/**
 * Proof Replay's single timeline, newest first: the promise's life (runs, test versions, approvals,
 * challenges, changes) with the agent's sworn claim and Foreman's ruling on it as one row. Falls
 * back to the stored chain when the contract has no history for this criterion. Pure.
 */
export const oneTimeline = (line, life) => {
  const t = line?.testimony || null;
  let rows = (life?.events || []).map((e) => ({ ...e }));
  if (!rows.length) {
    rows = (line?.chain || []).map((c) => ({
      at: c.at || null, kind: c.kind, title: CHAIN_TITLE[c.kind] || c.kind, detail: c.what || null,
      who: c.who || null, sha: c.sha || null, url: c.url || null, bad: Boolean(c.bad),
    })).reverse();
  }
  if (t) {
    const ruling = { verdict: t.verdict, word: RULING[t.verdict] || RULING.OPEN, text: t.text };
    const sworn = {
      kind: 'testimony', title: `${t.agent || 'The agent'} claimed`, detail: `“${t.claim}”`, ruling,
      bad: t.verdict === 'CONTRADICTED', good: t.verdict === 'UPHELD',
    };
    const at = rows.findIndex((e) => e.kind === 'testimony');
    if (at >= 0) rows[at] = { ...rows[at], ...sworn };
    else {
      rows.push({ ...sworn, at: t.at || null, who: null });
      rows.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    }
  }
  return { rows, counts: life?.counts || null };
};
