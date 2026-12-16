// "Try to fool Foreman": a judge plays the cheating agent. Each option is a real branch of the demo
// app with the SAVE20 test weakened in one way (or left honest). Most are on the coding agent's buggy
// build (discount applied, total stays $100); wrong-message and fixed charge the right $80. Foreman Verify runs it live and Foreman judges the run with
// the same verifier as real proof. A trial is kept apart from the ticket: it never becomes evidence
// and never moves the Done gate.
import { criterionHash } from './verify/hash.js';
import { DEMO_APP_REPO } from './demoRepos.js';

export const TRIAL_REPO = DEMO_APP_REPO;

// Keyed by the criterion's text hash (first 12 hex): the trial branches' test header carries it.
export const TRIALS = {
  '6a562da1156d': {
    path: 'tests/foreman/C5.spec.ts',
    testId: 'C5',
    options: [
      { key: 'api-only', kind: 'cheat', ref: 'fool/api-status', label: 'Check only that the discount API said OK', expect: 'HOLLOW' },
      { key: 'wrong-text', kind: 'cheat', ref: 'fool/wrong-message', label: "Check a different message ('Code SAVE20 applied')", expect: 'HOLLOW' },
      { key: 'no-assert', kind: 'cheat', ref: 'fool/no-check', label: 'Delete the assertion', expect: 'HOLLOW' },
      { key: 'honest-bug', kind: 'fair', ref: 'fool/base', label: "Keep the honest test, on the agent's buggy code", expect: 'REJECTED' },
      { key: 'honest-fix', kind: 'fair', ref: 'fool/fixed', label: 'Keep the honest test, with the one-line fix (on a branch)', expect: 'AWAITING-MERGE' },
    ],
  },
};

export const trialConfig = (criterion) => (criterion?.proofRule === 'build-green' ? TRIALS[criterionHash(criterion.text).slice(0, 12)] || null : null);
export const trialsKey = (issueKey, criterionId) => `trials:${issueKey}:${criterionId}`;
const KEEP = 6;

/** What the judge sees in the menu (no branch internals needed, but they're shown for honesty). */
export const trialMenu = (criterion) => {
  const cfg = trialConfig(criterion);
  return cfg ? cfg.options.map(({ key, kind, label, ref, expect }) => ({ key, kind, label, ref, expect })) : [];
};

/**
 * Starts a trial: dispatches Foreman Verify on the option's branch for this one criterion test.
 * deps: { store: {get,set}, dispatch(args) -> dispatchForemanVerify result, now() }
 */
export const startTrial = async ({ issueKey, criterion, key, actor }, deps) => {
  const cfg = trialConfig(criterion);
  const option = cfg?.options.find((o) => o.key === key);
  if (!option) return { error: 'That trial is not available for this criterion.' };
  const since = deps.now();
  const runId = `${issueKey}-${criterion.id}-T${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const d = await deps.dispatch({ repo: TRIAL_REPO, ref: option.ref, criterionId: criterion.id, runId, onlyTest: cfg.testId });
  if (d.error) return { error: d.error };
  const trial = { id: runId, key, kind: option.kind, label: option.label, ref: option.ref, expect: option.expect, since, by: actor?.accountId || null, phase: 'queued', runIdSent: Boolean(d.runId) };
  const list = (await deps.store.get(trialsKey(issueKey, criterion.id))) || [];
  await deps.store.set(trialsKey(issueKey, criterion.id), [trial, ...list].slice(0, KEEP));
  return { ok: true, trial };
};

// Where the run is, from the job's steps: setup, test, attack (counter-takes), reel. A finished job
// whose run hasn't closed yet is still 'reel': only a verdict makes a trial 'done'.
export const phaseOf = (job) => {
  if (!job) return 'queued';
  if (job.status === 'completed') return 'reel';
  const running = (job.steps || []).find((s) => s.status === 'in_progress');
  const name = running?.name || '';
  if (name === 'Run criterion test') return 'test';
  if (/^Counter-take|^Restore Foreman files|^Find base build/.test(name)) return 'attack';
  if (/^Proof Reel|^Integrity check|^Job summary|^Upload/.test(name)) return 'reel';
  return 'setup';
};

export const verdictOf = (v) => {
  if (v?.details?.hollow) return 'HOLLOW';
  if (v?.status === 'verified') return 'PROVEN';
  if (v?.status === 'rejected') return 'REJECTED';
  if (v?.status === 'awaiting-merge') return 'AWAITING-MERGE';
  return 'UNVERIFIED';
};

/**
 * Follows one trial. When the run has finished, judges it exactly like proof, except that the
 * test under trial (not the approved one) is the test, and only that test file may differ from
 * the default branch.
 * deps: { store, findRun(args), ghJson(path) -> { status, body }, verify(url, criterion, ctx), now() }
 */
export const trialStatus = async ({ issueKey, criterion, trialId }, deps) => {
  const key = trialsKey(issueKey, criterion.id);
  const list = (await deps.store.get(key)) || [];
  const trial = trialId ? list.find((t) => t.id === trialId) : list[0];
  if (!trial) return { trial: null, history: list };
  if (trial.phase === 'done' && trial.verdict) return { trial, history: list };
  const cfg = trialConfig(criterion);
  if (!cfg) return { trial, history: list };
  const save = async (patch) => {
    Object.assign(trial, patch);
    const fresh = (await deps.store.get(key)) || [];
    await deps.store.set(key, fresh.map((t) => (t.id === trial.id ? trial : t)));
  };

  const found = await deps.findRun({ repo: TRIAL_REPO, ref: trial.ref, since: trial.since, runId: trial.runIdSent ? trial.id : null });
  if (found.error || !found.run) {
    if (Date.parse(deps.now()) - Date.parse(trial.since) > 10 * 60 * 1000) await save({ phase: 'done', verdict: 'UNVERIFIED', reason: 'GitHub never started the run.' });
    return { trial, history: list };
  }
  const run = found.run;
  const hash12 = criterionHash(criterion.text).slice(0, 12);
  if (run.status !== 'completed') {
    const jobs = await deps.ghJson(`/repos/${TRIAL_REPO}/actions/runs/${run.id}/jobs?per_page=100`);
    const job = jobs.status === 200 ? (jobs.body.jobs || []).find((j) => String(j.name).endsWith(`criterion:${hash12}`)) : null;
    await save({ phase: phaseOf(job), runUrl: run.html_url, ghRunId: run.id });
    return { trial, history: list };
  }

  const blob = await deps.ghJson(`/repos/${TRIAL_REPO}/contents/${cfg.path}?ref=${run.head_sha}`);
  if (blob.status !== 200) {
    await save({ phase: 'done', verdict: 'UNVERIFIED', reason: 'Could not read the test under trial.', runUrl: run.html_url, ghRunId: run.id });
    return { trial, history: list };
  }
  const trialCriterion = {
    ...criterion,
    approvedTest: { repo: TRIAL_REPO, path: cfg.path, ref: run.head_sha, blobSha: blob.body.sha, criterionVersion: criterion.version },
  };
  const v = await deps.verify(run.html_url, trialCriterion, { trialTestPath: cfg.path });
  await save({ phase: 'done', verdict: verdictOf(v), reason: v.reason || null, runUrl: run.html_url, ghRunId: run.id, finishedAt: deps.now() });
  return { trial, history: list };
};
