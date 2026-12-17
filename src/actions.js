import api, { route } from '@forge/api';
import { priorityOf, byPriority } from './priority.js';
import { loadContract, readiness, addEvidence, recordTestimony, editCriterion, challengeCriterion, describeActor, rerunCriterion, rerunStatus } from './contract.js';
import { adviseContract } from './advice.js';
import { makeIssueGraph } from './graph.js';
import { verificationStatus, verificationReason, ruleOf, isFresh, summarize, activeChallenge } from './verdicts.js';
import { transitionToDone } from './jira.js';
import { recordEvent, loadPassport } from './passport.js';
import { guard } from './access.js';
import { recordActivity, outcomeOf, loadActivity } from './activity.js';
import { rowsFor } from './contractRows.js';
import { lineFor, attackReport } from './replay/view.js';
import { loadReplay } from './replay/replayStore.js';
import { checkableFields } from './promiseCheck.js';

const keyFrom = (payload) => (payload?.issueKey || payload?.context?.jira?.issueKey || '').trim().toUpperCase();

const logCall = (name, payload, context) =>
  console.log(JSON.stringify({ action: name, payloadKeys: Object.keys(payload || {}), payloadContext: payload?.context, principal: context?.principal, moduleKey: context?.moduleKey }));

const getContractImpl = async (payload, context) => {
  logCall('get-contract', payload, context);
  const issueKey = keyFrom(payload);
  if (!issueKey) return { error: 'issueKey is required' };
  const denied = await guard('read', issueKey);
  if (denied) return denied;
  const contract = await loadContract(issueKey);
  if (!contract) return { issueKey, hasContract: false };
  return {
    issueKey,
    version: contract.version,
    criteria: contract.criteria.map((c) => {
      const ev = contract.evidence[c.id];
      return {
        id: c.id,
        text: c.text,
        version: c.version,
        proofRule: ruleOf(c),
        // checkable: false + rewriteHint when Foreman has nothing in the text it can break.
        ...checkableFields(c, ruleOf(c)),
        evidence: ev
          ? {
            url: ev.url,
            text: ev.text,
            by: ev.actor?.accountId,
            via: ev.actor?.via || null,
            at: ev.at,
            fresh: isFresh(c, ev),
            verification: { ...(ev.verification || {}), status: verificationStatus(c, ev), reason: verificationReason(c, ev) },
          }
          : null,
        challenge: activeChallenge(c)
          ? { reason: c.challenge.reason, at: c.challenge.at, by: c.challenge.challengedBy?.accountId || null }
          : null,
      };
    }),
    readiness: readiness(contract),
    // Who asked Foreman what about this item, newest first (src/activity.js).
    activity: await loadActivity(issueKey, 10),
  };
};

// Human reviewer only (wired to Rovo actions, not MCP tools).
const challengeCriterionActionImpl = async (payload, context) => {
  logCall('challenge-criterion', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId || !payload?.reason) return { error: 'issueKey, criterionId and reason are required' };
  const denied = await guard('write', issueKey);
  if (denied) return denied;
  return challengeCriterion(issueKey, criterionId, { reason: payload.reason }, describeActor(payload, context));
};

const submitEvidenceImpl = async (payload, context) => {
  logCall('submit-evidence', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId) return { error: 'issueKey and criterionId are required' };
  const denied = await guard('write', issueKey);
  if (denied) return denied;
  const actor = describeActor(payload, context);
  if (payload?.agentName) actor.selfReportedAgent = String(payload.agentName).slice(0, 80);
  // Rovo / MCP actions run as the user, so the linked-* rules can read Teamwork Graph here.
  const graph = makeIssueGraph(payload?.context?.cloudId || context?.cloudId, issueKey);
  const testimony = await recordTestimony(issueKey, criterionId, payload?.claim, actor);
  const r = await addEvidence(issueKey, criterionId, { url: payload?.evidenceUrl, text: payload?.evidenceText }, actor, { graph });
  return testimony && !r.error ? { ...r, testimony: { recorded: testimony.text, next: 'Foreman will attack the app where the promise is and check this statement. get-attack-report shows each attack and whether your test noticed.' } } : r;
};

const checkDoneReadyImpl = async (payload, context) => {
  logCall('check-done-ready', payload, context);
  const issueKey = keyFrom(payload);
  if (!issueKey) return { error: 'issueKey is required' };
  const denied = await guard('read', issueKey);
  if (denied) return denied;
  await recordEvent(issueKey, 'agent-asked', { note: context?.moduleKey || null });
  const contract = await loadContract(issueKey);
  const r = readiness(contract);
  // advice: per unproven criterion, reasonCode + fixHint + allowedNextTools (never an approve tool).
  // Criteria whose promise Foreman can't break (no quoted text, no API promise, or an absence):
  // they can never be proven as written, so say how to reword them.
  const uncheckable = (contract?.criteria || []).map((c) => ({ id: c.id, ...checkableFields(c, ruleOf(c)) })).filter((c) => c.checkable === false);
  const hintFor = (id) => uncheckable.find((u) => u.id === id);
  const advice = adviseContract(contract).map((a) => (hintFor(a.id) ? { ...a, checkable: false, rewriteHint: hintFor(a.id).rewriteHint } : a));
  return { issueKey, summary: summarize(issueKey, r), ...r, advice, ...(uncheckable.length ? { uncheckable } : {}) };
};

// Starts a fresh Foreman Verify run for one criterion, on the commit its proof is about.
// Agents can ask for a run; they can't approve tests or decide the verdict.
const requestRerunImpl = async (payload, context) => {
  logCall('request-rerun', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId) return { error: 'issueKey and criterionId are required' };
  const denied = await guard('write', issueKey);
  if (denied) return denied;
  // An agent may name the branch with its fix. That can't help a weak proof: Foreman still pins the
  // approved test file and rejects a branch that changes its protected files.
  const branch = String(payload?.branch || '').trim();
  if (branch && !/^[A-Za-z0-9._/-]{1,100}$/.test(branch)) return { error: 'branch must be a plain git branch name.' };
  const actor = describeActor(payload, context);
  if (payload?.agentName) actor.selfReportedAgent = String(payload.agentName).slice(0, 80);
  await recordTestimony(issueKey, criterionId, payload?.claim, actor);
  const r = await rerunCriterion(issueKey, criterionId, actor, branch ? { ref: branch } : {});
  if (r.error) return r;
  return {
    ok: true, issueKey, criterionId, ref: r.ref, actionsUrl: r.actionsUrl, ...(r.onlyTest ? { onlyTest: r.onlyTest } : {}),
    next: 'Call rerun-status every 30 seconds or so; a run usually takes 2 to 3 minutes.',
    // Said up front, so an agent that just strengthened its test isn't surprised by REJECTED.
    ...(branch ? { note: 'Foreman runs the approved test. If your branch changes that test, the run is rejected until a person approves the new version in the Jira Done Contract panel; agents cannot approve tests.' } : {}),
  };
};

// Follows the run started by request-rerun (or Re-run in Jira). When it has finished, Foreman checks
// it exactly like pasted proof and returns the new verdict.
const rerunStatusActionImpl = async (payload, context) => {
  logCall('rerun-status', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId) return { error: 'issueKey and criterionId are required' };
  const denied = await guard('read', issueKey);
  if (denied) return denied;
  // Waits up to ~8 s for the run to finish before answering, so agents don't have to poll tightly,
  // and stays well inside Forge's 25 s limit even when GitHub is slow.
  const actor = describeActor(payload, context);
  const started = Date.now();
  let s = await rerunStatus(issueKey, criterionId, actor);
  while (['queued', 'running', 'waiting'].includes(s.phase) && Date.now() - started < 8000) {
    await new Promise((r) => setTimeout(r, 4000));
    s = await rerunStatus(issueKey, criterionId, actor);
  }
  if (s.phase !== 'done') {
    return { issueKey, criterionId, phase: s.phase, runUrl: s.runUrl || null, note: s.note || null, next: s.phase === 'none' ? 'No run is being followed; call request-rerun first.' : 'Still running. Call rerun-status again; each call waits up to ~10 seconds.' };
  }
  const contract = await loadContract(issueKey);
  const r = readiness(contract);
  return {
    issueKey, criterionId, phase: 'done', runUrl: s.runUrl,
    verification: s.verification ? { status: s.verification.status, reason: s.verification.reason } : null,
    summary: summarize(issueKey, r), ready: r.ready, advice: adviseContract(contract),
  };
};

/** Agents may never change a proof rule: a weaker rule would let them prove anything. */
export const ruleChangeRefusal = (payload) => (payload?.proofRule
  ? { error: 'Agents cannot change a proof rule. A person does that in the Done Contract panel in Jira.' }
  : null);

const editCriterionActionImpl = async (payload, context) => {
  logCall('edit-criterion', payload, context);
  const issueKey = keyFrom(payload);
  const criterionId = (payload?.criterionId || '').trim().toUpperCase();
  if (!issueKey || !criterionId || !payload?.newText) return { error: 'issueKey, criterionId and newText are required' };
  // Agents may reword a criterion (which makes its proof stale and needs a person to re-approve the
  // test), but never change its proof rule: a weaker rule would let an agent prove it with anything.
  const ruleChange = ruleChangeRefusal(payload);
  if (ruleChange) return ruleChange;
  const denied = await guard('write', issueKey);
  if (denied) return denied;
  return editCriterion(issueKey, criterionId, { text: payload.newText }, describeActor(payload, context));
};

const moveToDoneImpl = async (payload, context) => {
  logCall('move-to-done', payload, context);
  const issueKey = keyFrom(payload);
  if (!issueKey) return { error: 'issueKey is required' };
  const denied = await guard('write', issueKey);
  if (denied) return denied;
  return transitionToDone(issueKey, 'user');
};


// Every agent action is logged on its work item: which tool, for which Jira user, through which route,
// and what came of it. Calls refused before the permission check passed are not logged on the item.
const NOT_LOGGED = /^(issueKey|You can't see|You need permission|Agent Foreman couldn't check your permissions)/;
const logged = (tool, fn) => async (payload, context) => {
  const result = await fn(payload, context);
  const issueKey = keyFrom(payload);
  if (issueKey && !(result?.error && NOT_LOGGED.test(result.error))) {
    const actor = describeActor(payload, context);
    await recordActivity(issueKey, { tool, via: actor.via, accountId: actor.accountId, outcome: outcomeOf(tool, result) });
  }
  return result;
};

// The counterexample behind each verdict, for the agent that wrote the test: what Foreman broke,
// whether the test noticed, where on the page, the one-line fix and who is accountable. Read-only.
const getAttackReportImpl = async (payload, context) => {
  logCall('get-attack-report', payload, context);
  const issueKey = keyFrom(payload);
  const only = (payload?.criterionId || '').trim().toUpperCase() || null;
  if (!issueKey) return { error: 'issueKey is required' };
  const denied = await guard('read', issueKey);
  if (denied) return denied;
  const contract = await loadContract(issueKey);
  if (!contract) return { issueKey, hasContract: false, criteria: [] };
  const rows = rowsFor(contract).filter((r) => !only || r.id === only);
  if (only && !rows.length) return { error: `No criterion ${only} on ${issueKey}` };
  const criteria = [];
  for (const row of rows) criteria.push(attackReport(row, lineFor(row, await loadReplay(issueKey, row))));
  const hollow = criteria.filter((c) => c.verdict === 'HOLLOW').map((c) => c.id);
  return {
    issueKey,
    summary: hollow.length ? `${hollow.join(', ')} ${hollow.length === 1 ? 'is' : 'are'} HOLLOW: the test stayed green while Foreman broke the promise. See counterexamples and fixes.` : `No hollow tests on ${issueKey}.`,
    criteria,
  };
};

export const getAttackReport = logged('get-attack-report', getAttackReportImpl);
export const getContract = logged('get-contract', getContractImpl);
export const challengeCriterionAction = logged('challenge-criterion', challengeCriterionActionImpl);
export const submitEvidence = logged('submit-evidence', submitEvidenceImpl);
export const checkDoneReady = logged('check-done-ready', checkDoneReadyImpl);
export const requestRerun = logged('request-rerun', requestRerunImpl);
export const rerunStatusAction = logged('rerun-status', rerunStatusActionImpl);
export const editCriterionAction = logged('edit-criterion', editCriterionActionImpl);
export const moveToDone = logged('move-to-done', moveToDoneImpl);

// ---- find-unproven: the project-wide view for agents ------------------------------------------
// Searches as the calling user (Jira decides what they can see), using the foremanState property
// Foreman keeps on every work item with a Done Contract. Items already Done come first.
const STATE_RANK = { HOLLOW: 0, REJECTED: 1, CHALLENGED: 2, STALE: 3, INCONCLUSIVE: 4, 'AWAITING-MERGE': 5, UNVERIFIED: 6, MISSING: 7 };
const NEXT = {
  HOLLOW: 'Strengthen the test so it checks the promise; a person approves it. Its next CI run is picked up by itself (request-rerun to go sooner).',
  REJECTED: 'Fix the code and push: the CI run is picked up by itself (request-rerun to go sooner).',
  STALE: 'request-rerun to prove it again on today\'s code.',
  CHALLENGED: 'A reviewer challenged it: read get-contract and answer the challenge in Jira.',
  UNVERIFIED: 'request-rerun; if it repeats, read the reason in check-done-ready.',
  MISSING: 'Run the approved test in CI, then submit-evidence or request-rerun.',
  'AWAITING-MERGE': 'Merge the change: the default branch\'s CI run is picked up by itself.',
  INCONCLUSIVE: 'Read the advice in check-done-ready: it says whether another run can settle it, or the promise or test has to change.',
};
const hasContracts = async (projectKey) => {
  const jql = `project = "${projectKey}" AND foremanState is not EMPTY`;
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql?jql=${jql}&fields=summary&maxResults=1`, { headers: { Accept: 'application/json' } });
  return res.status === 200 && ((await res.json()).issues || []).length > 0;
};
export const findUnproven = async (payload, context) => {
  logCall('find-unproven', payload, context);
  const projectKey = String(payload?.projectKey || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]+$/.test(projectKey)) return { error: 'projectKey must look like PROJ.' };
  const jql = `project = "${projectKey}" AND foremanState != PROVEN ORDER BY updated DESC`;
  // Jira answers a page at a time. An all-clear needs every page, so `more` says when Foreman stopped early.
  const found = [];
  let more = null;
  for (let page = 0; page < 5; page += 1) {
    const path = more
      ? route`/rest/api/3/search/jql?jql=${jql}&fields=summary,status&properties=foreman&maxResults=50&nextPageToken=${more}`
      : route`/rest/api/3/search/jql?jql=${jql}&fields=summary,status&properties=foreman&maxResults=50`;
    const res = await api.asUser().requestJira(path, { headers: { Accept: 'application/json' } });
    if (res.status !== 200) return { error: `Jira search failed (HTTP ${res.status}). Check the project key and that you can browse it.` };
    const body = await res.json();
    found.push(...(body.issues || []));
    more = body.nextPageToken || null;
    if (!more) break;
  }
  // Like the project tab, only the newest demo set counts: each Load demo makes fresh copies.
  const { demo } = await loadPassport().catch(() => ({ demo: null }));
  const current = new Set(Object.values(demo?.roles || {}).filter(Boolean));
  const oldDemo = (i) => demo && String(i.fields?.summary || '').startsWith('[Foreman demo]') && !current.has(i.key);
  const items = found.filter((i) => !oldDemo(i) && i.properties?.foreman?.state !== 'REPLACED').map((i) => {
    const p = i.properties?.foreman || {};
    const state = String(p.state || 'MISSING').toUpperCase();
    const done = i.fields?.status?.statusCategory?.key === 'done';
    return {
      issueKey: i.key,
      summary: i.fields?.summary || '',
      status: i.fields?.status?.name || '',
      state,
      criteria: p.criteria || [],
      doneButNotProven: done,
      next: NEXT[state] || NEXT.MISSING,
      // The same rules as the project page (src/priority.js), so an agent and a lead agree on the order.
      priority: (({ label, why }) => ({ label, why }))(priorityOf({ state: state === 'MISSING' ? 'missing' : state.toLowerCase(), done })),
    };
  });
  // Nothing found is only good news if there is something to prove that this person can see.
  const anyContract = items.length > 0 || await hasContracts(projectKey);
  items.sort((a, b) => (b.doneButNotProven - a.doneButNotProven) || ((STATE_RANK[a.state] ?? 9) - (STATE_RANK[b.state] ?? 9)));
  const ordered = byPriority(items, (i) => priorityOf({ state: i.state.toLowerCase(), done: i.doneButNotProven }));
  items.splice(0, items.length, ...ordered);
  const flagged = items.filter((i) => i.doneButNotProven).length;
  return {
    projectKey,
    summary: items.length
      ? `${more ? 'At least ' : ''}${items.length} work item${items.length === 1 ? '' : 's'} in ${projectKey} not proven${flagged ? `, ${flagged} already Done` : ''}.`
      : more
        ? `Foreman read the ${found.length} most recently changed work items in ${projectKey} and there are more, so this is not an all-clear. The project page in Jira has the full list.`
        : anyContract
        ? `Nothing left to prove in ${projectKey}: no work item you can see has an unproven Done Contract.`
        : `No work item with a Done Contract in ${projectKey} that you can see, so nothing there is proven. Check the project key and your Jira access.`,
    items,
  };
};
