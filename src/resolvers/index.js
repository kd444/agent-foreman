// Resolver for the Done Contract issue panel.
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { loadContract, readiness, createContract, addEvidence, editCriterion, addCriterion, reverifyEvidence, approveTest, rerunCriterion, rerunStatus, challengeCriterion, checkDependencies, startCriterionTrial, criterionTrialStatus } from '../contract.js';
import { trialMenu, TRIAL_REPO } from '../trials.js';
import { recordEvent } from '../passport.js';
import { githubToken } from '../githubToken.js';
import { makeIssueGraph } from '../graph.js';
import { currentApproval } from '../verify/github.js';
import { criterionHash } from '../verify/hash.js';
import { loadSettings } from '../settings.js';
import { templateForIssueType } from '../settingsModel.js';
import { ruleOf, criterionState, verificationStatus, verificationReason, activeChallenge } from '../readiness.js';
import { converse, confirmProposal, cancelProposal, listPendingProposals, makeForgeDeps } from '../converse/index.js';
import { kvs } from '@forge/kvs';
import { fetch as forgeFetch } from '@forge/api';
import { getSnap } from '../verify/snap.js';
import bundledSnaps from '../snaps/bundled.js';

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
    return { available: false, reason: 'Frames could not be loaded right now.' };
  }
});

resolver.define('getContract', async ({ context }) => {
  const issue = issueOf(context);
  const contract = issue.key ? await loadContract(issue.key) : null;
  const out = { issueKey: issue.key, issueType: issue.type || null, contract, readiness: readiness(contract) };
  if (contract) {
    out.rows = contract.criteria.map((c) => {
      const ev = contract.evidence[c.id] || null;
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
        approvedTest: currentApproval(c),
        hash12: criterionHash(c.text).slice(0, 12),
        challenge: activeChallenge(c),
        pendingRun: contract.pendingRuns?.[c.id] ? { ref: contract.pendingRuns[c.id].ref, since: contract.pendingRuns[c.id].since } : null,
        trials: trialMenu(c),
      };
    });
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
    return { available: false, reason: 'The reel could not be loaded right now.' };
  }
});

resolver.define('createContract', writer((key, p, actor) => createContract(key, p.criteria, actor, p.templateId || null)));
// Teamwork Graph (linked-* rules) only works as the user, which a resolver call is.
const graphFor = (key, context) => ({ graph: makeIssueGraph(context?.cloudId, key) });

resolver.define('submitEvidence', writer((key, p, actor, context) =>
  addEvidence(key, String(p.criterionId || '').toUpperCase(), { url: p.url?.trim() || null, text: p.text?.trim() || null }, actor, graphFor(key, context))));
resolver.define('editCriterion', writer((key, p, actor) =>
  editCriterion(key, String(p.criterionId || '').toUpperCase(), { text: p.text, proofRule: p.proofRule }, actor)));
resolver.define('addCriterion', writer((key, p, actor) => addCriterion(key, { text: p.text, proofRule: p.proofRule }, actor)));
resolver.define('reverify', writer((key, p, actor, context) =>
  reverifyEvidence(key, String(p.criterionId || '').toUpperCase(), actor, graphFor(key, context))));
resolver.define('approveTest', writer((key, p, actor) =>
  approveTest(key, String(p.criterionId || '').toUpperCase(), { repo: p.repo, path: p.path, ref: p.ref }, actor)));
resolver.define('rerunCriterion', writer((key, p, actor) =>
  rerunCriterion(key, String(p.criterionId || '').toUpperCase(), actor)));

resolver.define('rerunStatus', writer((key, p, actor) =>
  rerunStatus(key, String(p.criterionId || '').toUpperCase(), actor)));

resolver.define('checkDependencies', writer((key, p, actor) => checkDependencies(key, actor)));
resolver.define('challengeCriterion', writer((key, p, actor) =>
  challengeCriterion(key, String(p.criterionId || '').toUpperCase(), { reason: p.reason }, actor)));

// ---- "Ask Foreman" chat (src/converse). Runs as the signed-in user: Jira enforces what they can see/create.

// The session id is derived on the server from who is asking and where, never taken from the browser.
const sessionIdFor = (context) => `jira:${context?.accountId || 'anon'}:${issueOf(context).key}`;
const speakerOf = (context) => ({ accountId: context?.accountId || null, name: null, verified: Boolean(context?.accountId) });
const convDeps = (context) => makeForgeDeps({ actor: { mode: 'user', accountId: context?.accountId || null }, siteUrl: context?.siteUrl || null });
const validTimeZone = (tz) => {
  try {
    return tz && new Intl.DateTimeFormat('en-US', { timeZone: tz }) ? tz : null;
  } catch {
    return null;
  }
};
const timeZoneOf = (payload, context) => validTimeZone(payload?.timeZone) || validTimeZone(context?.timezone) || 'America/Chicago';

const chat = (fn) => async ({ payload, context }) => {
  const issueKey = issueOf(context).key;
  if (!issueKey) return { error: 'No work item in context.' };
  if (!context?.accountId) return { error: 'Sign in to use Ask Foreman.' };
  try {
    return await fn(issueKey, payload || {}, context);
  } catch (e) {
    console.error('converse resolver error', e);
    return { error: String(e?.message || e).slice(0, 200) };
  }
};

resolver.define('converse', chat((issueKey, p, context) => converse({
  text: String(p.text || '').slice(0, 1000),
  channel: 'jira',
  speaker: speakerOf(context),
  issueKey,
  sessionId: sessionIdFor(context),
  now: new Date(),
  timeZone: timeZoneOf(p, context),
}, convDeps(context))));

resolver.define('listProposals', chat(async (issueKey, p, context) => ({ proposals: await listPendingProposals(issueKey, convDeps(context), new Date()) })));

resolver.define('confirmProposal', chat((issueKey, p, context) => confirmProposal({
  proposalId: String(p.proposalId || ''), sessionId: sessionIdFor(context), speaker: speakerOf(context), now: new Date(), timeZone: timeZoneOf(p, context),
}, convDeps(context))));

resolver.define('cancelProposal', chat((issueKey, p, context) => cancelProposal({
  proposalId: String(p.proposalId || ''), sessionId: sessionIdFor(context), speaker: speakerOf(context), now: new Date(),
}, convDeps(context))));

export const handler = resolver.getDefinitions();
