// Promise spec (Confluence macro): a Jira work item's promises, read as a document. Each sentence
// carries its verdict, the attacks Foreman ran on it, and the agent's testimony with Foreman's
// ruling. Pure: the same lines (src/replay/view.js lineFor) the Jira panel shows.

import { sabotagePhrases, clickTargets } from '../promiseCheck.js';

// The text a promise quotes ('$80.00'): what Foreman erased or changed on the page.
export const quotedPhrase = (text) => sabotagePhrases(text)[0] || clickTargets(text)[0] || (String(text || '').match(/`([^`]{3,120})`/) || [])[1] || null;

const STAMP = { PROVEN: 'Proven', HOLLOW: 'Hollow', FAILING: 'Rejected', UNVERIFIED: 'Unverified', STALE: 'Stale', INCONCLUSIVE: 'Inconclusive', 'AWAITING-MERGE': 'Awaiting merge', 'NO PROOF': 'No proof', CHALLENGED: 'Challenged', REJECTED: 'Rejected' };

/** One spec sentence from a strip line (lineFor). */
export const sentenceOf = (line) => {
  const attacks = (line.attacks || []).filter((a) => !a.supporting).map((a) => ({ kind: a.kind, label: a.label, result: a.result }));
  const survived = attacks.find((a) => a.result === 'missed') || null;
  const phrase = quotedPhrase(line.text);
  return {
    id: line.id,
    text: line.text,
    phrase,
    verdict: line.verdict,
    stamp: STAMP[line.verdict] || line.verdict,
    reason: line.reason || null,
    attacks,
    // The words the promise quotes were removed or changed, and the test never noticed.
    erasedUnnoticed: Boolean(survived && phrase && ['erase', 'page', 'sabotage', 'lookalike'].includes(survived.kind)),
    survived: survived ? survived.label : null,
    testimony: line.testimony ? { claim: line.testimony.claim, agent: line.testimony.agent, verdict: line.testimony.verdict, finding: line.testimony.text } : null,
    commit: line.commit || null,
  };
};

/** The whole spec block for one work item. */
export const specModel = ({ issueKey, summary, url, lines, replaced = 0 }) => {
  const sentences = (lines || []).map(sentenceOf);
  const n = (v) => sentences.filter((s) => s.verdict === v).length;
  const contradicted = sentences.filter((s) => s.testimony?.verdict === 'CONTRADICTED').length;
  return {
    issueKey, summary: summary || null, url: url || null,
    sentences,
    tally: { total: sentences.length, proven: n('PROVEN'), hollow: n('HOLLOW'), contradicted, sworn: sentences.filter((s) => s.testimony).length },
    // One line a reader takes away.
    headline: !sentences.length ? (replaced ? 'A newer work item replaced every promise here.' : 'No promises yet.')
      : n('HOLLOW') ? `${n('HOLLOW')} of ${sentences.length} promises ${n('HOLLOW') === 1 ? 'has' : 'have'} a test that missed the break.`
        : n('PROVEN') === sentences.length ? `${sentences.length === 1 ? 'The promise is proven: Foreman broke it' : `All ${sentences.length} promises proven: Foreman broke each one`} and its test caught it.`
          : `${n('PROVEN')} of ${sentences.length} ${sentences.length === 1 ? 'promise' : 'promises'} proven.`,
  };
};

/** "FMN-70, FMN-71 fmn-72" -> ["FMN-70", "FMN-71", "FMN-72"] (at most 5, deduplicated). */
export const keysFrom = (raw) => [...new Set(String(raw || '').toUpperCase().match(/\b[A-Z][A-Z0-9_]{0,9}-\d{1,7}\b/g) || [])].slice(0, 5);
