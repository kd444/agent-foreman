// Pure Done Contract logic (no Forge imports) so it can be unit-tested with node:test.
import { openBreaks, breakGateMessage, breakName, replacedBy } from './brokenPromise.js';

export const PROOF_RULES = ['any', 'pr-merged', 'build-green', 'doc-link', 'text', 'linked-pr-merged', 'linked-build-green'];
// Rules whose proof is read from Jira's own links, so no URL or text is needed.
export const URL_LESS_RULES = ['linked-pr-merged', 'linked-build-green'];

// Bump a rule's version when its checker gets stricter: older "verified" results stop counting.
// build-green v3 (2026-11-28): a pass only counts if a counter-take also made the test fail.
// build-green v4 (2026-12-13): a pass only counts on a commit that is on the default branch
// (otherwise AWAITING-MERGE), and an attack the witness couldn't confirm is INCONCLUSIVE.
export const CHECKER_VERSIONS = { 'build-green': 4 };
const OUTDATED_REASON = 'Checked by an older, weaker checker; re-check this proof';
const isOutdated = (rule, v) => v?.status === 'verified' && (v.checkerVersion || 1) < (CHECKER_VERSIONS[rule] || 1);

// Older (spike) criteria have no proofRule; they behave like "any".
export const ruleOf = (criterion) => (PROOF_RULES.includes(criterion?.proofRule) ? criterion.proofRule : 'any');

// A NEW criterion without a rule gets the strict one: proven by an attacked test. "any" must be
// chosen on purpose, because a contract of "any" rules is a rubber stamp.
export const DEFAULT_RULE = 'build-green';
export const newRuleOf = (item) => (PROOF_RULES.includes(item?.proofRule) ? item.proofRule : DEFAULT_RULE);

// A build-green verdict was checked against one approved test blob. If a human has since
// approved a different test for this criterion version, that verdict no longer counts.
export const testChangedSince = (criterion, evidence) => {
  const checked = evidence?.verification?.details?.approvedTestHash;
  const a = criterion?.approvedTest;
  return Boolean(checked && a && a.criterionVersion === criterion.version && a.blobSha && a.blobSha !== checked);
};

// Fresh = proof for the current criterion text, from the currently approved test, and no repo the
// criterion depends on has changed since the proof ran (evidence.drift, set by src/drift.js).
export const isFresh = (criterion, evidence) =>
  Boolean(evidence) && evidence.criterionVersion === criterion.version && !testChangedSince(criterion, evidence) && !evidence.drift;

// The verification status that counts for readiness.
// Rule "any" never needs verification, even for old evidence stored before verification existed.
export const verificationStatus = (criterion, evidence) => {
  if (!evidence) return null;
  const rule = ruleOf(criterion);
  if (rule === 'any') return 'not-required';
  if (isOutdated(rule, evidence.verification)) return 'unverified';
  return evidence.verification?.status || 'unverified';
};

export const verificationReason = (criterion, evidence) =>
  isOutdated(ruleOf(criterion), evidence?.verification) ? OUTDATED_REASON : evidence?.verification?.reason || null;

export const isProven = (criterion, evidence) => {
  if (activeChallenge(criterion)) return false;
  if (!isFresh(criterion, evidence)) return false;
  const s = verificationStatus(criterion, evidence);
  return s === 'verified' || s === 'not-required';
};

// Open human challenge (reviewer overturns or disputes current proof). Cleared when new verified proof lands.
export const activeChallenge = (criterion) =>
  (criterion?.challenge?.at && !criterion.challenge.clearedAt) ? criterion.challenge : null;

// HOLLOW: the test passed, but also passed when Foreman sabotaged the behaviour, so it proves nothing.
export const isHollow = (criterion, evidence) =>
  verificationStatus(criterion, evidence) === 'rejected' && Boolean(evidence?.verification?.details?.hollow);

// The test passed every attack, on a commit that isn't on the default branch yet.
export const isAwaitingMerge = (criterion, evidence) => verificationStatus(criterion, evidence) === 'awaiting-merge';
// An attack ran but its breakage couldn't be confirmed (or couldn't run): neither HOLLOW nor PROVEN.
export const isInconclusive = (criterion, evidence) =>
  verificationStatus(criterion, evidence) === 'unverified' && Boolean(evidence?.verification?.details?.inconclusive);

// Per-criterion state: 'challenged' | 'missing' | 'stale' | 'hollow' | 'rejected' | 'awaiting-merge'
// | 'inconclusive' | 'unverified' | 'proven'.
export const criterionState = (criterion, evidence) => {
  if (activeChallenge(criterion)) return 'challenged';
  if (!evidence) return 'missing';
  if (!isFresh(criterion, evidence)) return 'stale';
  const s = verificationStatus(criterion, evidence);
  if (s === 'verified' || s === 'not-required') return 'proven';
  if (isHollow(criterion, evidence)) return 'hollow';
  if (s === 'awaiting-merge') return 'awaiting-merge';
  if (isInconclusive(criterion, evidence)) return 'inconclusive';
  return s === 'rejected' ? 'rejected' : 'unverified';
};

// `ready` answers "may this item move to Done?" (items without a contract are never gated).
// `verified` answers "has every criterion been proven?" and is false when there is no contract,
// so an agent can't read an ungated item as checked work.
export const readiness = (contract) => {
  if (!contract) {
    return {
      hasContract: false, ready: true, verified: false, total: 0, proven: 0,
      missing: [], stale: [], rejected: [], hollow: [], unverified: [], challenged: [], awaitingMerge: [], inconclusive: [],
    };
  }
  const missing = [];
  const stale = [];
  const rejected = [];
  const hollow = [];
  const unverified = [];
  const challenged = [];
  const awaitingMerge = [];
  const inconclusive = [];
  // A promise a person ruled was replaced by a newer work item no longer has to be proven here.
  const live = contract.criteria.filter((c) => !replacedBy(c));
  const breaks = openBreaks(contract);
  for (const c of live) {
    const ch = activeChallenge(c);
    if (ch) {
      challenged.push({ id: c.id, text: c.text, reason: ch.reason || null });
      continue;
    }
    const ev = contract.evidence?.[c.id];
    if (!ev) {
      missing.push({ id: c.id, text: c.text });
    } else if (!isFresh(c, ev)) {
      stale.push({ id: c.id, text: c.text, evidenceFor: ev.criterionVersion, current: c.version, ...(ev.drift ? { drift: ev.drift } : {}) });
    } else {
      const s = verificationStatus(c, ev);
      if (isHollow(c, ev)) hollow.push({ id: c.id, text: c.text, reason: verificationReason(c, ev) });
      else if (s === 'rejected') rejected.push({ id: c.id, text: c.text, reason: verificationReason(c, ev) });
      else if (s === 'awaiting-merge') awaitingMerge.push({ id: c.id, text: c.text, reason: verificationReason(c, ev) });
      else if (isInconclusive(c, ev)) inconclusive.push({ id: c.id, text: c.text, reason: verificationReason(c, ev) });
      else if (s !== 'verified' && s !== 'not-required') unverified.push({ id: c.id, text: c.text, reason: verificationReason(c, ev) });
    }
  }
  const blocked = missing.length + stale.length + rejected.length + hollow.length + unverified.length + challenged.length
    + awaitingMerge.length + inconclusive.length;
  return {
    hasContract: true,
    ready: blocked === 0 && !breaks.length,
    verified: blocked === 0 && !breaks.length && live.length > 0,
    version: contract.version,
    total: live.length,
    proven: live.length - blocked,
    missing,
    stale,
    rejected,
    hollow,
    unverified,
    challenged,
    awaitingMerge,
    inconclusive,
    // Earlier work items' promises this one breaks, waiting for a person (src/brokenPromise.js).
    ...(breaks.length ? { breaks } : {}),
  };
};

// One-line summary used by check-done-ready and the panel.
export const summarize = (issueKey, r) => {
  if (!r.hasContract) return `${issueKey} has no Done Contract, so Foreman isn't gating it and nothing about it is verified.`;
  if (r.ready && !r.total) return `${issueKey} has no promise left to prove: a person ruled that newer work replaced each one. Nothing about it is verified.`;
  if (r.ready) return `${issueKey} is ready for Done: ${r.proven} of ${r.total} criteria proven.`;
  const parts = [
    ...((r.breaks || []).length ? [`breaks ${r.breaks.map(breakName).join(', ')}`] : []),
    `${r.missing.length} missing`,
    `${r.stale.length} stale`,
    `${r.rejected.length} rejected`,
    ...((r.hollow || []).length ? [`${r.hollow.length} hollow`] : []),
    ...((r.awaitingMerge || []).length ? [`${r.awaitingMerge.length} awaiting merge`] : []),
    ...((r.inconclusive || []).length ? [`${r.inconclusive.length} inconclusive`] : []),
    `${r.unverified.length} unverified`,
    `${(r.challenged || []).length} challenged`,
  ];
  return `${issueKey} is NOT ready: ${r.proven} of ${r.total} proven (${parts.join(', ')}).`;
};

// Short gate message. Jira's "Transition failed" flag truncates long text, so stay under ~150 chars.
export const gateMessage = (r, maxLen = 150) => {
  if (r.breaks?.length) return breakGateMessage(r.breaks, maxLen);
  const items = [
    ...r.missing.map((c) => `${c.id} (no proof)`),
    ...r.stale.map((c) => `${c.id} (stale)`),
    ...(r.hollow || []).map((c) => `${c.id} (hollow proof)`),
    ...r.rejected.map((c) => `${c.id} (rejected)`),
    ...(r.awaitingMerge || []).map((c) => `${c.id} (not merged)`),
    ...(r.inconclusive || []).map((c) => `${c.id} (inconclusive)`),
    ...r.unverified.map((c) => `${c.id} (unverified)`),
    ...(r.challenged || []).map((c) => `${c.id} (challenged)`),
  ];
  const head = 'Blocked by Agent Foreman: ';
  const tail = '. See Done Contract panel.';
  for (let n = items.length; n >= 1; n -= 1) {
    const more = items.length - n;
    const list = items.slice(0, n).join(', ') + (more ? `, +${more} more` : '');
    const msg = head + list + tail;
    if (msg.length <= maxLen) return msg;
  }
  return `Blocked by Agent Foreman: ${items.length} criteria not proven. See Done Contract panel.`;
};

export const GATE_STORAGE_ERROR = 'Agent Foreman could not read the Done Contract. Please try again.';
export const GATE_ISSUE_ERROR = 'Agent Foreman could not read this work item. Please try again.';
export const GATE_NO_CONTRACT = 'Blocked by Agent Foreman: this project is protected and this work item has no Done Contract. Add one in the Done Contract panel.';

// Build a contract record from [{text, proofRule}] (or plain strings, as the spike seeding used).
export const buildContract = (issueKey, criteria, actor, event = 'created', now = new Date().toISOString()) => ({
  issueKey: issueKey.toUpperCase(),
  version: 1,
  criteria: criteria.map((c, i) => {
    // A bare string is the old spike seeding format and keeps its old meaning ("any"). A criterion
    // object without a rule gets the strict default.
    const item = typeof c === 'string' ? { text: c, proofRule: 'any' } : c;
    return {
      id: `C${i + 1}`, text: String(item.text).trim(), proofRule: newRuleOf(item), version: 1, editedAt: now,
      ...(Array.isArray(item.dependsOn) && item.dependsOn.length ? { dependsOn: item.dependsOn } : {}),
    };
  }),
  evidence: {},
  history: [{ at: now, actor, event, version: 1 }],
});

export const nextCriterionId = (contract) => {
  const max = contract.criteria.reduce((m, c) => Math.max(m, Number(String(c.id).replace(/\D/g, '')) || 0), 0);
  return `C${max + 1}`;
};

// One overall state per work item, for JQL (`foremanState = HOLLOW`), gadgets and filters.
// The most serious open problem wins; PROVEN only when every criterion is proven.
const SEVERITY = ['hollow', 'rejected', 'challenged', 'stale', 'inconclusive', 'awaiting-merge', 'unverified', 'missing'];
export const searchState = (contract) => {
  if (!contract || !contract.criteria?.length) return null;
  const r = readiness(contract);
  const states = contract.criteria.map((c) => criterionState(c, contract.evidence?.[c.id]));
  const replaced = contract.criteria.map((c) => Boolean(replacedBy(c)));
  const live = states.filter((_, i) => !replaced[i]);
  const worst = SEVERITY.find((s) => live.includes(s)) || (r.breaks?.length ? 'rejected' : null);
  return {
    state: worst ? worst.toUpperCase() : live.length ? 'PROVEN' : 'REPLACED',
    proven: r.proven,
    total: r.total,
    criteria: contract.criteria.map((c, i) => `${c.id}:${replaced[i] ? 'REPLACED' : states[i].toUpperCase()}`),
    updated: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
};
