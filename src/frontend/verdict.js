// Verdict wording shared by the Done Contract panel and the project page.
import { pageStoodStill, sabotagePhrases, clickTargets } from '../promiseCheck.js';
import { triage } from '../triage.js';

export const STATE = {
  proven: { label: 'PROVEN', appearance: 'success' },
  missing: { label: 'NO PROOF', appearance: 'default' },
  stale: { label: 'STALE', appearance: 'moved' },
  rejected: { label: 'REJECTED', appearance: 'removed' },
  // The test passed but also passed when Foreman sabotaged the behaviour: the proof can't fail.
  hollow: { label: 'HOLLOW', appearance: 'removed' },
  unverified: { label: 'UNVERIFIED', appearance: 'default' },
  challenged: { label: 'CHALLENGED', appearance: 'moved' },
  // Proven on a commit that isn't on the default branch yet: it proves code that doesn't ship.
  'awaiting-merge': { label: 'AWAITING-MERGE', appearance: 'default' },
  // An attack's breakage couldn't be confirmed: neither hollow nor proven.
  inconclusive: { label: 'INCONCLUSIVE', appearance: 'default' },
  // Every promise on the item was replaced by a newer work item (a person ruled so).
  replaced: { label: 'REPLACED', appearance: 'default' },
};


// Read exactly as the attack reads them: the words it erased, or else the button it broke.
export const quotedPhrase = (text) => sabotagePhrases(text)[0] || clickTargets(text)[0] || null;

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
        if (pageStoodStill(row.evidence?.verification?.details)) {
          const change = m?.from != null ? `${m.jsonPath || 'the value'} in the API's answer from ${String(m.from).replace(/^"|"$/g, '')} to ${String(m.to).replace(/^"|"$/g, '')}` : "the promised value in the API's answer";
          return `The page didn't follow its data: Foreman changed ${change}, and the test still passed. Either the page doesn't use that answer, or the test looks somewhere else.`;
        }
        return m?.from != null
          ? `This test missed it: Foreman changed ${m.jsonPath || 'the value'} in the API's answer from ${String(m.from).replace(/^"|"$/g, '')} to ${String(m.to).replace(/^"|"$/g, '')}, and it still passed.`
          : "This test missed it: it still passed when Foreman changed the promised value in the API's answer.";
      }
      if (row.hollow?.mode === 'click') return `This test missed it: it still passed when Foreman made ${phrase ? `\u201c${phrase}\u201d` : 'the promised button'} do nothing.`;
      return `This test missed it: it still passed on a page without ${phrase ? `\u201c${phrase}\u201d` : 'the promised text'}.`;
    case 'rejected':
      if (row.broken?.length) return row.broken.length > 1 ? `This change breaks ${row.broken.length} promises earlier work items made.` : `This change breaks a promise ${row.broken[0].issueKey} made.`;
      return row.failure?.summary ? `The test failed on this code: ${row.failure.summary}.` : `The test failed on this code. ${row.verificationReason || ''}`.trim();
    case 'proven': {
      const takes = (row.evidence?.verification?.details?.counterTakes || []).filter((c) => c.conclusion === 'success').map((c) => c.mode);
      const how = takes.includes('click') && !takes.some((m) => m === 'sabotage' || m === 'erase')
        ? (phrase ? `\u201c${phrase}\u201d made to do nothing` : 'the promised button made to do nothing')
        : takes.includes('api') && !takes.some((m) => m === 'sabotage' || m === 'erase')
          ? "the API's promised value changed"
          : phrase ? erased : null;
      return `Passed, and failed when Foreman broke the promise${how ? ` (${how})` : ''}. A test that could fail, and didn't.`;
    }
    case 'stale':
      return row.evidence?.drift ? `${row.evidence.drift.repo} changed since this was proven. Re-run to prove it on today's code.` : row.evidence?.verification?.status === 'verified' ? 'Proven for an earlier version of this promise or test. Prove it again.' : 'The last verdict was for an earlier version of this promise or test. Run the current test to get a new one.';
    case 'missing':
      if (row.proofRule === 'build-green') return row.approvedTest ? 'No proof yet. Re-run starts the approved test in GitHub Actions.' : 'No proof yet. First approve the test that judges this promise.';
      return 'No proof yet.';
    case 'challenged':
      return `A reviewer challenged this proof: ${row.challenge?.reason || 'no reason given'}.`;
    case 'awaiting-merge': {
      const d = row.evidence?.verification?.details || {};
      return `Passed every attack on ${String(d.headSha || '').slice(0, 7) || 'its commit'}, but that commit isn't on ${d.defaultBranch || 'the default branch'} yet, so it proves code that doesn't ship.`;
    }
    case 'inconclusive': {
      const t = triage(row, row.evidence);
      if (t && t.cause !== 'not-run') return `This run proves nothing either way: ${t.why}.`;
      return `Foreman couldn't confirm its attack really broke the page, so this run proves nothing either way. ${row.verificationReason || ''}`.trim();
    }
    default:
      return `Foreman couldn't check this proof: ${row.verificationReason || 'no reason recorded'}.`;
  }
};

// What a person does next, by verdict.
export const nextStep = (row) => {
  const bg = row.proofRule === 'build-green';
  switch (row.state) {
    case 'hollow':
      if (pageStoodStill(row.evidence?.verification?.details)) return "make the page show the API's value, then push: Foreman picks up the CI run by itself. If it already does, approve a test that looks where it is shown.";
      return bg ? `approve a test that checks ${quotedPhrase(row.text) ? `\u201c${quotedPhrase(row.text)}\u201d` : 'what the promise says'} (button below). CI then re-checks it by itself.` : 'add proof that actually checks the promise.';
    case 'rejected':
      if (row.broken?.length) return row.broken.some((b) => b.bug) ? 'fix the code so the earlier promise holds again, put its test back, and push.' : 'decide above whether this is a bug or the earlier promise changed.';
      return bg ? 'fix the code and push: Foreman picks up the CI run by itself. The test is doing its job.' : 'fix it and add new proof.';
    case 'stale': return bg && row.approvedTest ? 'Re-run, or push: the next CI run is picked up by itself.' : 'add fresh proof.';
    case 'missing': return bg && !row.approvedTest ? 'Approve test, then Re-run.' : bg ? 'Re-run.' : 'add proof (Add proof by URL).';
    case 'challenged': return 'add new proof that answers the challenge.';
    case 'awaiting-merge': return 'merge the change: the default branch\'s CI run is picked up by itself.';
    case 'inconclusive':
    case 'unverified': {
      const t = triage(row, row.evidence);
      return t ? t.fix : 'Re-check, or Re-run for a fresh run.';
    }
    default: return null;
  }
};

// What the approve form says once Foreman has looked for the approved test's CI run.
export const afterApproval = (ci) => {
  if (ci?.found && ci.status === 'verified') return 'Foreman found its CI run: PROVEN. The test passed, and failed when Foreman broke the promise. '
    + 'Once every criterion is proven, Done opens.';
  if (ci?.found && ci.status === 'awaiting-merge') return 'Foreman found its CI run on a branch: AWAITING-MERGE. It counts once merged.';
  if (ci?.found) return 'Foreman found its CI run; the verdict is above.';
  if (ci?.error) return 'Foreman could not look for its CI run just now. Press Re-run, or add the run by URL.';
  return 'It has no finished CI run yet. Foreman looks every five minutes, so the verdict arrives by itself; Re-run if you don\'t want to wait.';
};
