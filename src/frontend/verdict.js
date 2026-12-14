// Verdict wording shared by the Done Contract panel and the project page.

export const STATE = {
  proven: { label: 'PROVEN', appearance: 'success' },
  missing: { label: 'NO PROOF', appearance: 'removed' },
  stale: { label: 'STALE', appearance: 'moved' },
  rejected: { label: 'REJECTED', appearance: 'removed' },
  // The test passed but also passed when Foreman sabotaged the behaviour: the proof can't fail.
  hollow: { label: 'HOLLOW', appearance: 'removed' },
  unverified: { label: 'UNVERIFIED', appearance: 'moved' },
  challenged: { label: 'CHALLENGED', appearance: 'removed' },
  // Proven on a commit that isn't on the default branch yet: it proves code that doesn't ship.
  'awaiting-merge': { label: 'AWAITING-MERGE', appearance: 'inprogress' },
  // An attack's breakage couldn't be confirmed: neither hollow nor proven.
  inconclusive: { label: 'INCONCLUSIVE', appearance: 'moved' },
};

// The colour of the verdict box for each state (SectionMessage appearance).
export const BOX = { proven: 'success', hollow: 'error', rejected: 'error', challenged: 'error', stale: 'warning', unverified: 'warning', missing: 'information', 'awaiting-merge': 'information', inconclusive: 'warning' };

export const quotedPhrase = (text) => {
  const m = String(text || '').match(/'([^']{3,80})'|"([^"]{3,80})"|\u201c([^\u201d]{3,80})\u201d/);
  return m ? (m[1] || m[2] || m[3]) : null;
};

// Strike the promise: for a HOLLOW criterion, the promise split around the words the agent's test never
// defended, and one plain line saying what the run showed. Null when there is nothing to strike.
// Page attack: the headline already says the test passed on a page without the phrase (whether or
// not the page ever had it), so there is no extra note.
// API attack: the promised value, and what Foreman changed it to.
export const strikeOf = (row) => {
  if (row?.state !== 'hollow' || row.evidence?.verification?.details?.hollow?.skipped) return null;
  const text = String(row.text || '');
  const api = row.evidence?.verification?.details?.apiMutation;
  if (row.hollow?.mode === 'api' && api?.from != null) {
    const from = String(api.from).replace(/^"|"$/g, '');
    const to = String(api.to).replace(/^"|"$/g, '');
    const i = text.lastIndexOf(from);
    if (i < 0) return null;
    return { before: text.slice(0, i), words: from, after: text.slice(i + from.length), note: null, to };
  }
  const phrase = quotedPhrase(text);
  const i = phrase ? text.indexOf(phrase) : -1;
  if (i < 0) return null;
  return { before: text.slice(0, i), words: phrase, after: text.slice(i + phrase.length), note: null };
};

// "3 hours ago" instead of an ISO timestamp.
export const ago = (iso) => {
  const t = Date.parse(iso || '');
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return `${Math.round(h / 24)} days ago`;
};

// One plain sentence: what this verdict means for this promise.
export const headline = (row) => {
  const phrase = quotedPhrase(row.text);
  const erased = phrase ? `\u201c${phrase}\u201d erased from the page` : "the promised text erased from the page";
  switch (row.state) {
    case 'hollow':
      if (row.evidence?.verification?.details?.hollow?.skipped) return "This test can't fail: it is skipped (test.skip or test.fixme), so it passes whatever the app does.";
      if (row.hollow?.mode === 'api') {
        const m = row.evidence?.verification?.details?.apiMutation;
        return m?.from != null
          ? `This test can't fail: Foreman changed ${m.jsonPath || 'the value'} in the API's answer from ${String(m.from).replace(/^"|"$/g, '')} to ${String(m.to).replace(/^"|"$/g, '')}, and it still passed.`
          : "This test can't fail: it still passed when Foreman changed the promised value in the API's answer.";
      }
      return `This test can't fail: it still passed on a page without ${phrase ? `\u201c${phrase}\u201d` : 'the promised text'}.`;
    case 'rejected':
      return row.failure?.summary ? `The test failed on this code: ${row.failure.summary}.` : `The test failed on this code. ${row.verificationReason || ''}`.trim();
    case 'proven': {
      const takes = (row.evidence?.verification?.details?.counterTakes || []).filter((c) => !c.conclusion || c.conclusion === 'success').map((c) => c.mode);
      const how = takes.includes('click') && !takes.some((m) => m === 'sabotage' || m === 'erase')
        ? (phrase ? `\u201c${phrase}\u201d made to do nothing` : 'the promised button made to do nothing')
        : takes.includes('api') && !takes.some((m) => m === 'sabotage' || m === 'erase')
          ? "the API's promised value changed"
          : phrase ? erased : null;
      return `Passed, and failed when Foreman broke the promise${how ? ` (${how})` : ''}. A test that could fail, and didn't.`;
    }
    case 'stale':
      return row.evidence?.drift ? `${row.evidence.drift.repo} changed since this was proven. Re-run to prove it on today's code.` : 'Proven for an earlier version of this promise or test. Prove it again.';
    case 'missing':
      if (row.proofRule === 'build-green') return row.approvedTest ? 'No proof yet. Re-run starts the approved test in GitHub Actions.' : 'No proof yet. First approve the test that judges this promise.';
      return 'No proof yet.';
    case 'challenged':
      return `A reviewer challenged this proof: ${row.challenge?.reason || 'no reason given'}.`;
    case 'awaiting-merge': {
      const d = row.evidence?.verification?.details || {};
      return `Passed every attack on ${String(d.headSha || '').slice(0, 7) || 'its commit'}, but that commit isn't on ${d.defaultBranch || 'the default branch'} yet, so it proves code that doesn't ship.`;
    }
    case 'inconclusive':
      return `Foreman couldn't confirm its attack really broke the page, so this run proves nothing either way. ${row.verificationReason || ''}`.trim();
    default:
      return `Foreman couldn't check this proof: ${row.verificationReason || 'no reason recorded'}.`;
  }
};

// What a person does next, by verdict.
export const nextStep = (row) => {
  const bg = row.proofRule === 'build-green';
  switch (row.state) {
    case 'hollow': return bg ? 'a person approves a stronger test that checks what the promise says (More, then Approve test), then Re-run.' : 'add proof that actually checks the promise.';
    case 'rejected': return bg ? 'fix the code, push, then Re-run. The test is doing its job.' : 'fix it and add new proof.';
    case 'stale': return bg && row.approvedTest ? 'Re-run to prove it again.' : 'add fresh proof.';
    case 'missing': return bg && !row.approvedTest ? 'Approve test, then Re-run.' : bg ? 'Re-run.' : 'add proof (Add proof by URL).';
    case 'challenged': return 'add new proof that answers the challenge.';
    case 'awaiting-merge': return 'merge the change, then Re-run on the default branch.';
    case 'inconclusive': return 'Re-run; if it stays inconclusive, quote a promise Foreman can visibly break.';
    case 'unverified': return 'Re-check, or Re-run for a fresh run.';
    default: return null;
  }
};
