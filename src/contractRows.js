// One row per criterion, as the Done Contract panel and the project page show it.
import { ruleOf, criterionState, verificationStatus, verificationReason, activeChallenge } from './verdicts.js';
import { currentApproval } from './verify/github.js';
import { replacedBy } from './brokenPromise.js';
import { criterionHash } from './verify/hash.js';
import { trialMenu } from './trials.js';

export const rowsFor = (contract) => (contract?.criteria || []).map((c) => {
  const ev = contract.evidence?.[c.id] || null;
  return {
    ...c,
    proofRule: ruleOf(c),
    evidence: ev,
    state: criterionState(c, ev),
    verification: verificationStatus(c, ev),
    verificationReason: verificationReason(c, ev),
    failure: ev?.verification?.details?.failure || null,
    jobUrl: ev?.verification?.details?.jobUrl || null,
    hollow: ev?.verification?.details?.hollow || null,
    // Checked against GitHub's stored answers for a demo run (src/verify/stored.js), not live.
    stored: ev?.verification?.stored || null,
    approvedTest: currentApproval(c),
    hash12: criterionHash(c.text).slice(0, 12),
    challenge: activeChallenge(c),
    broken: ev?.verification?.details?.broken || [],
    replacedBy: replacedBy(c),
    pendingRun: contract.pendingRuns?.[c.id] ? { ref: contract.pendingRuns[c.id].ref, since: contract.pendingRuns[c.id].since } : null,
    trials: trialMenu(c),
    testimony: contract.testimony?.[c.id] || null,
  };
});

// Worst first: what a lead should look at before anything else.
export const STATE_ORDER = ['hollow', 'rejected', 'challenged', 'stale', 'inconclusive', 'awaiting-merge', 'unverified', 'missing', 'proven', 'replaced'];
export const worstState = (rows) => rows.map((r) => r.state).sort((a, b) => STATE_ORDER.indexOf(a) - STATE_ORDER.indexOf(b))[0] || 'missing';
