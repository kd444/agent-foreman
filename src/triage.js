// Triage for a run that settled nothing: why Foreman's break didn't count, and what would change
// that. Pure, so the panel and the agent tools say the same thing. It never changes a verdict.
//
//   absent       the promise says something is NOT there, so there is nothing to erase
//   nothing      the criterion names nothing Foreman can break
//   not-applied  the run finished, but the break never reached what the test looks at
//   crashed      the test fell over before it checked anything
//   not-run      the attack itself didn't run: the one case where running it again is the fix
//
// `known` matches the messages the Foreman kit prints (foreman/counter-take.mjs). Only our own words
// are shown, never the log line: whoever wrote the pull request controls the log.
import { promiseCheck } from './promiseCheck.js';

const NOT_APPLIED = [
  [/never passed through Foreman/, "the promised API answer never reached the browser through Foreman (the test may mock it, or call it another way)", 'have the test use the real API through the page, not a mock'],
  [/promised value never appeared/, "the API's answer didn't hold the promised value, so there was nothing to change", 'check the field and value in the criterion against the real API answer'],
  [/still visible after sabotage/, 'the promised text was still on the page (for example, split across two elements)', 'quote a phrase that one element shows in full'],
  [/promised text never appeared/, 'the promised text never appeared while the test ran, so the test failed on something else', 'have the test do what makes that text appear, then check it'],
  [/with nothing broken/, "the test also fails through Foreman's proxy with nothing broken, so its failure proves nothing", "check the page itself rather than its full address (Foreman's copy runs on another port)"],
  [/never clicked "/, 'the test never clicked the promised button', 'have the test click the button the criterion names'],
  [/sabotage script never ran/, "the test never opened a page Foreman could change", 'have the test open the page that shows the promise'],
];
const AGAIN = "Running it again won't change that.";

/** { cause, why, fix, rerun } for an inconclusive verdict, or an unverified one that had nothing to attack; else null. */
export const triage = (criterion, evidence) => {
  const v = evidence?.verification;
  const inc = v?.details?.inconclusive;
  if (inc) {
    if (inc.negative) {
      return { cause: 'absent', rerun: false, why: 'this promise says something is absent, so there is nothing on the page for Foreman to take away', fix: `reword the promise as what the page does show, and quote it. ${AGAIN}` };
    }
    if (inc.mode === 'earlier') {
      return { cause: 'earlier', rerun: false, why: String(inc.message || "an earlier work item's approved test was changed"), fix: `put that test back and push, or have a person approve the new version on ${String(inc.earlier || 'the earlier work item').split(' ')[0]}. Then press Re-check` };
    }
    const msg = String(inc.message || '');
    const hit = NOT_APPLIED.find(([re]) => re.test(msg));
    if (hit) return { cause: 'not-applied', rerun: false, why: hit[1], fix: `${hit[2]}. ${AGAIN}` };
    if (/failed before any assertion/.test(msg)) {
      return { cause: 'crashed', rerun: true, why: 'the test fell over before it checked anything', fix: 'open the CI job to see where it stopped, and fix the test' };
    }
    return { cause: 'not-run', rerun: true, why: "its attack didn't finish, or couldn't be confirmed", fix: 'Re-run. If it stays inconclusive, open the CI job to see why' };
  }
  if (v?.status === 'unverified' && /found nothing to attack/.test(v.reason || '')) {
    const p = promiseCheck(criterion?.text, criterion?.proofRule);
    return { cause: 'nothing', rerun: false, why: 'this promise names nothing Foreman can break', fix: `${p?.rewriteHint || 'Quote the on-screen text, or write the API promise in backticks.'} ${AGAIN}` };
  }
  return null;
};
