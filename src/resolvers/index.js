// Resolver for the Done Contract issue panel.
import Resolver from '@forge/resolver';
import { recordActivity, loadActivity } from '../activity.js';
import api, { route } from '@forge/api';
import { loadContract, readiness, createContract, addEvidence, editCriterion, addCriterion, reverifyEvidence, approveTest, checkApprovedRun, previewTest, rerunCriterion, rerunStatus, challengeCriterion, ruleOnBreak, checkDependencies, startCriterionTrial, criterionTrialStatus } from '../contract.js';
import { TRIAL_REPO } from '../trials.js';
import { recordEvent } from '../passport.js';
import { rowsFor } from '../contractRows.js';
import { githubToken } from '../githubToken.js';
import { makeIssueGraph } from '../graph.js';
import { criterionHash } from '../verify/hash.js';
import { loadSettings } from '../settings.js';
import { templateForIssueType } from '../settingsModel.js';
import { kvs } from '@forge/kvs';
import { fetch as forgeFetch } from '@forge/api';
import { getSnap } from '../verify/snap.js';
import bundledSnaps from '../generated/demoSnaps.js';

const resolver = new Resolver();

const issueOf = (context) => context?.extension?.issue || {};
const actorOf = (context) => ({ accountId: context?.accountId || null, via: 'panel' });

// Storage is written as the app, so check the user may edit this work item before any write.
const canEdit = async (issueKey) => {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=EDIT_ISSUES`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status !== 200) return false;
  return Boolean((await res.json()).permissions?.EDIT_ISSUES?.havePermission);
};

const writer = (fn) => async ({ payload, context }) => {
  const issueKey = issueOf(context).key;
  if (!issueKey) return { error: 'No work item in context.' };
  try {
    if (!(await canEdit(issueKey))) return { error: 'You need edit permission on this work item.' };
    return await fn(issueKey, payload || {}, actorOf(context), context);
  } catch (e) {
    console.error('panel resolver error', e);
    return { error: String(e?.message || e).slice(0, 200) };
  }
};

// People's actions in the panel go in the same activity log as agents' (src/activity.js).
// "(agent/mcp-save20, file a0db179)": where the test was read from, and the blob it is pinned to.
const p_ref = (r) => {
  const t = r?.approvedTest;
  if (!t) return '';
  const ref = /^[0-9a-f]{40}$/.test(String(t.ref)) ? String(t.ref).slice(0, 7) : String(t.ref || 'default branch').slice(0, 60);
  return ` (${ref}${t.blobSha ? `, file ${String(t.blobSha).slice(0, 7)}` : ''})`;
};
const logged = (tool, ok, fn) => async (key, p, actor, context) => {
  const r = await fn(key, p, actor, context);
  const cid = String(p.criterionId || '').toUpperCase();
  await recordActivity(key, { tool, via: 'panel', accountId: actor?.accountId, outcome: r?.error ? `refused: ${r.error}` : ok(r, cid) });
  return r;
};

// Proof Snap: the frames behind a criterion's Foreman Verify verdict. Read-only; never changes a verdict.
resolver.define('getProofSnap', async ({ payload, context }) => {
  try {
    const issueKey = issueOf(context).key;
    const contract = issueKey ? await loadContract(issueKey) : null;
    const c = contract?.criteria.find((x) => x.id === payload?.criterionId);
    const d = c ? contract.evidence[c.id]?.verification?.details : null;
    if (!d?.runId) return { available: false, reason: 'No Foreman Verify run is attached to this criterion.' };
    const hash12 = d.criterionHash12 || criterionHash(c.text).slice(0, 12);
    const snap = await getSnap(
      { runId: String(d.runId), repo: d.repo, hash12 },
      { storage: kvs, bundled: bundledSnaps, fetch: forgeFetch, token: await githubToken(d.repo, forgeFetch) },
    );
    if (snap?.reel) await recordEvent(issueKey, 'reel-viewed');
    return snap;
  } catch (e) {
    console.error('getProofSnap error', e);
    return { available: false, reason: 'Screenshots could not be loaded right now.' };
  }
});

resolver.define('getContract', async ({ context }) => {
  const issue = issueOf(context);
  const contract = issue.key ? await loadContract(issue.key) : null;
  const out = { issueKey: issue.key, issueType: issue.type || null, contract, readiness: readiness(contract), activity: issue.key ? await loadActivity(issue.key, 10) : [] };
  if (contract) {
    out.rows = rowsFor(contract);
  }
  if (!contract) {
    const settings = await loadSettings();
    out.templates = settings.templates;
    out.suggestedTemplateId = templateForIssueType(settings.templates, issue.type)?.id || settings.templates[0]?.id || null;
  }
  return out;
});

// Try to fool Foreman: start a trial (it runs CI, so it needs edit permission), follow it, and show its reel.
resolver.define('startTrial', writer((key, p, actor) => startCriterionTrial(key, String(p.criterionId || '').toUpperCase(), String(p.key || ''), actor)));
resolver.define('trialStatus', async ({ payload, context }) => {
  try {
    const issueKey = issueOf(context).key;
    if (!issueKey) return { error: 'No work item in context.' };
    return await criterionTrialStatus(issueKey, String(payload?.criterionId || '').toUpperCase(), payload?.trialId || null);
  } catch (e) {
    console.error('trialStatus error', e);
    return { error: 'Could not read the trial right now.' };
  }
});
resolver.define('getTrialReel', async ({ payload, context }) => {
  try {
    const issueKey = issueOf(context).key;
    const contract = issueKey ? await loadContract(issueKey) : null;
    const c = contract?.criteria.find((x) => x.id === payload?.criterionId);
    if (!c || !payload?.ghRunId) return { available: false, reason: 'No trial run.' };
    return await getSnap(
      { runId: String(payload.ghRunId), repo: TRIAL_REPO, hash12: criterionHash(c.text).slice(0, 12) },
      { storage: kvs, bundled: bundledSnaps, fetch: forgeFetch, token: await githubToken(TRIAL_REPO, forgeFetch) },
    );
  } catch (e) {
    console.error('getTrialReel error', e);
    return { available: false, reason: 'The recording could not be loaded right now.' };
  }
});

resolver.define('createContract', writer((key, p, actor) => createContract(key, p.criteria, actor, p.templateId || null)));
// Teamwork Graph (linked-* rules) only works as the user, which a resolver call is.
const graphFor = (key, context) => ({ graph: makeIssueGraph(context?.cloudId, key) });

resolver.define('submitEvidence', writer(logged('add proof', (r, c) => `${c} proof added`, (key, p, actor, context) =>
  addEvidence(key, String(p.criterionId || '').toUpperCase(), { url: p.url?.trim() || null, text: p.text?.trim() || null }, actor, graphFor(key, context)))));
resolver.define('editCriterion', writer((key, p, actor) =>
  editCriterion(key, String(p.criterionId || '').toUpperCase(), { text: p.text, proofRule: p.proofRule }, actor)));
resolver.define('addCriterion', writer((key, p, actor) => addCriterion(key, { text: p.text, proofRule: p.proofRule }, actor)));
resolver.define('reverify', writer((key, p, actor, context) =>
  reverifyEvidence(key, String(p.criterionId || '').toUpperCase(), actor, graphFor(key, context))));
resolver.define('approveTest', writer(logged('approve test', (r, c) => `${c} test approved${p_ref(r)}`, (key, p, actor) =>
  approveTest(key, String(p.criterionId || '').toUpperCase(), { repo: p.repo, path: p.path, ref: p.ref, readBlobSha: p.readBlobSha || null }, actor))));
// Called by the approve form once a test is approved: if CI already ran it, the verdict is there now.
resolver.define('checkApprovedRun', writer((key, p) => checkApprovedRun(key, String(p.criterionId || '').toUpperCase())));
// Read-only, but it reads the repo with the site's GitHub token, so only people who may approve see it.
resolver.define('previewTest', writer((key, p) => previewTest(key, String(p.criterionId || '').toUpperCase(), { repo: p.repo, path: p.path, ref: p.ref })));
resolver.define('rerunCriterion', writer(logged('re-run', (r, c) => `${c} re-run started`, (key, p, actor) =>
  rerunCriterion(key, String(p.criterionId || '').toUpperCase(), actor))));

resolver.define('rerunStatus', writer((key, p, actor) =>
  rerunStatus(key, String(p.criterionId || '').toUpperCase(), actor)));

resolver.define('checkDependencies', writer((key, p, actor) => checkDependencies(key, actor)));
resolver.define('challengeCriterion', writer(logged('challenge', (r, c) => `${c} challenged`, (key, p, actor) =>
  challengeCriterion(key, String(p.criterionId || '').toUpperCase(), { reason: p.reason }, actor))));

// Ruling that an earlier promise changed also edits that earlier item, so it takes permission on both.
resolver.define('ruleOnBreak', writer(logged('rule on a broken promise', (r) => (r.decision === 'bug' ? "it's a bug" : 'the promise changed'), async (key, p, actor) => {
  const earlierKey = String(p.earlierKey || '').toUpperCase();
  if (p.decision === 'changed' && !(await canEdit(earlierKey))) return { error: `You need edit permission on ${earlierKey} to say its promise changed.` };
  return ruleOnBreak(key, { earlierKey, criterionId: String(p.earlierCriterionId || '').toUpperCase(), decision: p.decision }, actor);
})));

export const handler = resolver.getDefinitions();
