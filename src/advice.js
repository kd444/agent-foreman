// Machine-readable next steps for agents (Rovo, Atlassian MCP): for each criterion, why it isn't
// proven (reasonCode), what would fix it (fixHint), and which Foreman tools may help next.
// Approving a test is never offered: only a human does that, in the Done Contract panel.
import { criterionState, activeChallenge, testChangedSince, verificationReason } from './verdicts.js';
import { lineFor } from './replay/view.js';
import { breakName, replacedBy } from './brokenPromise.js';
import { clickTargets, pageStoodStill } from './promiseCheck.js';
import { triage } from './triage.js';

// One line per attack the test missed (same text as Proof Replay's "Fix the test"), from the
// stored counter-takes or the run's replay.json. Deterministic: decided by which attack survived.
const attackFixes = (criterion, evidence) => {
  try {
    return lineFor({ id: criterion.id, text: criterion.text, state: 'hollow', evidence }, evidence?.verification?.details?.replay || null)
      .fixes.map((f) => ({ attack: f.attack, fix: f.fix }));
  } catch {
    return [];
  }
};

const quoted = (text) => {
  const m = String(text || '').replace(/`[^`]*`/g, ' ').match(/'([^']{3,80})'|"([^"]{3,80})"|“([^”]{3,80})”/);
  return m ? m[1] || m[2] || m[3] : null;
};
const apiPromise = (text) => {
  const m = String(text || '').match(/`(GET|POST|PUT|PATCH|DELETE) (\/[^\s`]*) \$((?:\.[A-Za-z_]\w*|\[\d+\])+) == ([^`]+)`/);
  return m ? { method: m[1], path: m[2], field: m[3].replace(/^\./, ''), value: m[4].trim() } : null;
};
const HUMAN_APPROVAL = 'A human must approve the stronger test in the Jira Done Contract panel before it counts; agents cannot approve tests.';

/** One criterion's advice. `rerunnable`: an approved test exists, so request-rerun can start CI. */
export const adviseCriterion = (criterion, evidence) => {
  const state = criterionState(criterion, evidence);
  const rerunnable = criterion.proofRule === 'build-green' && Boolean(criterion.approvedTest);
  const next = (...tools) => tools.filter((t) => t !== 'request-rerun' || rerunnable);
  const d = evidence?.verification?.details || {};
  const phrase = quoted(criterion.text);
  const api = apiPromise(criterion.text);
  const base = { id: criterion.id, text: criterion.text, state: state.toUpperCase() };

  if (state === 'proven') return { ...base, reasonCode: 'PROVEN', fixHint: null, allowedNextTools: [] };
  if (state === 'challenged') {
    const ch = activeChallenge(criterion);
    return { ...base, reasonCode: 'CHALLENGED', fixHint: `A reviewer challenged this proof: "${ch?.reason || 'no reason given'}". Address it, then submit new proof.${criterion.proofRule === 'build-green' ? ' It clears only once the reviewer approves a test again and that test is proven; re-running the same test does not clear it.' : ''}`, allowedNextTools: next('submit-evidence', 'request-rerun') };
  }
  if (state === 'missing') {
    return { ...base, reasonCode: 'NO_PROOF', fixHint: rerunnable ? 'Push your change, then call request-rerun to run the approved test in Foreman Verify, and rerun-status until it finishes.' : 'Attach proof with submit-evidence (for a build-green criterion, a human must approve a test first).', allowedNextTools: next('request-rerun', 'submit-evidence') };
  }
  if (state === 'stale') {
    if (evidence?.drift) {
      const dr = evidence.drift;
      return { ...base, reasonCode: 'DEPENDENCY_CHANGED', fixHint: `${dr.repo} changed since the proof ran (${(dr.files || []).join(', ')}). Call request-rerun to prove it again against today's code.`, allowedNextTools: next('request-rerun', 'rerun-status') };
    }
    if (testChangedSince(criterion, evidence)) {
      return { ...base, reasonCode: 'TEST_REAPPROVED', fixHint: 'A different test is approved now. Call request-rerun to run the approved test.', allowedNextTools: next('request-rerun', 'rerun-status') };
    }
    return { ...base, reasonCode: 'CRITERION_CHANGED', fixHint: 'The criterion text changed after the proof. The test must match the new text, and a human must approve it.', allowedNextTools: next('submit-evidence') };
  }
  if (state === 'hollow') {
    const fixes = attackFixes(criterion, evidence);
    if (d.hollow?.skipped) {
      return { ...base, reasonCode: 'HOLLOW_TEST_SKIPPED', fixHint: `The test is skipped (test.skip or test.fixme), so it passes whatever the app does. Fix the app so the test can run and pass, and remove the skip; don't skip a failing test. ${HUMAN_APPROVAL}`, allowedNextTools: next('request-rerun', 'rerun-status') };
    }
    if (d.hollow?.mode === 'api' || (d.apiMutation && api)) {
      const field = d.apiMutation?.jsonPath?.replace(/^\$\./, '') || api?.field || 'the promised field';
      const want = d.apiMutation?.from ?? api?.value ?? 'the promised value';
      if (pageStoodStill(d)) {
        return {
          ...base,
          reasonCode: 'HOLLOW_PAGE_IGNORED_API',
          fixHint: `Your test noticed the promised text erased, but still passed when Foreman changed ${field} in the ${api ? `${api.method} ${api.path}` : 'API'} answer${d.apiMutation ? ` to ${d.apiMutation.to}` : ''}. First check the app: the page must show ${field} from that answer, not a typed-in or separately computed value. If it does, scope the test to the element that shows it. ${HUMAN_APPROVAL}`,
          allowedNextTools: next('request-rerun', 'rerun-status'),
          fixes,
        };
      }
      return {
        ...base,
        reasonCode: 'HOLLOW_API_VALUE_CHANGED',
        fixHint: `Your test passed even when Foreman changed ${field} in the ${api ? `${api.method} ${api.path}` : 'API'} answer${d.apiMutation ? ` to ${d.apiMutation.to}` : ''}. Assert the value itself, e.g. expect((await res.json()).${field}).toBe(${want}). ${HUMAN_APPROVAL}`,
        allowedNextTools: next('request-rerun', 'rerun-status'),
        fixes,
      };
    }
    if (d.hollow?.mode === 'click') {
      const control = clickTargets(criterion?.text)[0];
      return {
        ...base,
        reasonCode: 'HOLLOW_CONTROL_DEAD',
        fixHint: `Your test passed even when Foreman made ${control ? `'${control}'` : 'the promised button'} do nothing, so it never checked what clicking it does. After the click, assert the result the criterion promises, e.g. that what it removes is hidden: await expect(page.getByText('...')).toBeHidden(). ${HUMAN_APPROVAL}`,
        allowedNextTools: next('request-rerun', 'rerun-status'),
        fixes,
      };
    }
    return {
      ...base,
      reasonCode: 'HOLLOW_PAGE_TEXT_ERASED',
      fixHint: `Your test passed even with ${phrase ? `'${phrase}'` : "the criterion's promised text"} erased from the page, so it never checked what the user sees. Assert it on the page, e.g. await expect(page.getByText(${JSON.stringify(phrase || '...')})).toBeVisible(). ${HUMAN_APPROVAL}`,
      allowedNextTools: next('request-rerun', 'rerun-status'),
      fixes,
    };
  }
  if (state === 'rejected') {
    // Not every rejection is a failing test: say which kind it is, so an agent doesn't "fix" code
    // that isn't broken.
    const why = String(verificationReason(criterion, evidence) || '');
    if (d.broken?.length) {
      const names = d.broken.map((b) => `${breakName(b)}${b.text ? ` ("${b.text}")` : ''}`).join('; ');
      const bug = d.broken.some((b) => b.bug);
      return {
        ...base,
        reasonCode: 'BREAKS_EARLIER_PROMISE',
        fixHint: bug
          ? `A person ruled this is a bug: your change breaks ${names}. Keep that promise working, restore its test exactly as it is on the default branch, and push.`
          : `Your change breaks a promise another work item made: ${names}. Editing its test doesn't settle it. If the promise should still hold, fix the code, restore that test as it is on the default branch, and push. If your task really replaces it, stop and tell the person: only they can rule "The promise changed", in this item's Done Contract panel in Jira.`,
        breaks: d.broken.map((b) => ({ issueKey: b.issueKey, criterionId: b.criterionId, text: b.text || null, test: b.path, failure: b.failure || null })),
        allowedNextTools: next('request-rerun', 'rerun-status'),
      };
    }
    if (/differs from the approved test|does not exist at the run's commit/.test(why)) {
      return { ...base, reasonCode: 'TEST_NOT_APPROVED', fixHint: `The test in that run isn't the approved version (${why}). A person approves this version in the Jira Done Contract panel (Approve test, with your branch); then call request-rerun. Agents cannot approve tests.`, allowedNextTools: next('get-contract') };
    }
    if (/protected Foreman files/.test(why)) {
      return { ...base, reasonCode: 'PROTECTED_FILES_CHANGED', fixHint: `${why}. Undo those changes on your branch, push, then call request-rerun.`, allowedNextTools: next('request-rerun', 'rerun-status') };
    }
    if (/different version of this criterion/.test(why)) {
      return { ...base, reasonCode: 'CRITERION_CHANGED', fixHint: 'The run tested an older wording of this criterion. The test must match the current text, and a human must approve it.', allowedNextTools: next('get-contract') };
    }
    if (/not the Foreman Verify workflow|approved test lives in|Run is from/.test(why)) {
      return { ...base, reasonCode: 'WRONG_RUN', fixHint: `${why}. Use a Foreman Verify run of the approved test's repo, or call request-rerun.`, allowedNextTools: next('request-rerun', 'rerun-status') };
    }
    const failure = d.failure?.summary ? ` CI said: ${d.failure.summary}.` : '';
    return { ...base, reasonCode: 'TEST_FAILED', fixHint: `The approved test failed on your code.${failure} Fix the code (not the test), push, then call request-rerun.`, allowedNextTools: next('request-rerun', 'rerun-status') };
  }
  if (state === 'awaiting-merge') {
    const branch = d.defaultBranch || 'the default branch';
    return { ...base, reasonCode: 'AWAITING_MERGE', fixHint: `The test passed every attack on ${String(d.headSha || '').slice(0, 7) || 'your commit'}, which is not on ${branch}. Merge the change, then call request-rerun with branch ${branch}, so the proof is about the code that ships.`, allowedNextTools: next('request-rerun', 'rerun-status') };
  }
  // A run that settled nothing: only offer another run when another run could settle it.
  const t = ['inconclusive', 'unverified'].includes(state) ? triage(criterion, evidence) : null;
  if (t && !t.rerun) {
    const reworded = t.cause === 'absent' || t.cause === 'nothing';
    return {
      ...base,
      reasonCode: reworded ? 'PROMISE_NOT_BREAKABLE' : 'BREAK_NEVER_APPLIED',
      fixHint: `This run proves nothing either way: ${t.why}. ${t.fix[0].toUpperCase()}${t.fix.slice(1)} ${reworded ? 'Stop and ask a person: changing a promise is their call.' : HUMAN_APPROVAL}`,
      allowedNextTools: next('get-contract'),
    };
  }
  if (state === 'inconclusive') {
    return { ...base, reasonCode: 'INCONCLUSIVE', fixHint: t?.cause === 'crashed' ? `This run proves nothing either way: ${t.why}. Open the CI job, find where it stopped, then call request-rerun. If the test has to change, a person must approve it again.` : `Foreman couldn't confirm its attack broke the app (${verificationReason(criterion, evidence) || 'no detail'}), so the run proves nothing either way. Call request-rerun once; if it stays inconclusive, stop and tell the person.`, allowedNextTools: next('request-rerun', 'rerun-status') };
  }
  return { ...base, reasonCode: 'UNVERIFIED', fixHint: `Foreman couldn't check the proof: ${verificationReason(criterion, evidence) || 'no reason recorded'}.`, allowedNextTools: next('request-rerun', 'submit-evidence') };
};

/** Advice for every criterion that isn't proven yet. */
export const adviseContract = (contract) =>
  (contract?.criteria || []).filter((c) => !replacedBy(c)).map((c) => adviseCriterion(c, contract.evidence?.[c.id])).filter((a) => a.reasonCode !== 'PROVEN');
