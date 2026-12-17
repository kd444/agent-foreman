import { kvs, WhereConditions } from '@forge/kvs';
import api, { fetch, route } from '@forge/api';
import { noteHeld, clearHeld, answersTo, sameProof, mustLand } from './heldProof.js';
import { readiness, buildContract, nextCriterionId, ruleOf, newRuleOf, PROOF_RULES, URL_LESS_RULES, searchState } from './verdicts.js';
import { verifyEvidence } from './verify/index.js';
import { fetchTestForApproval, currentApproval, checkCandidateTest, idOfPath } from './verify/github.js';
import { dispatchForemanVerify, findDispatchedRun } from './verify/dispatch.js';
import { checkCriterionDrift, checkOwnRepoDrift, driftReason } from './drift.js';
import { statusCategoryOf, addAppComment, relateIssues } from './jira.js';
import { promisesInForce, rewordedPromises, openBreaks, replacedBy, breakName } from './brokenPromise.js';
import { startTrial, trialStatus, TRIAL_REPO } from './trials.js';
import { recordEvent } from './passport.js';
import { githubToken, isDemoRepo } from './githubToken.js';
import { withStoredRuns, unpackRecordings } from './verify/stored.js';
import storedPacked from './generated/demoGithub.js';
import { approverConflict, challengeClear, isAgentActor } from './trust.js';
import { sweepCi, ciActor } from './ciSweep.js';
import { noteContract, sweepWatched } from './ciWatch.js';
import { loadSettings } from './settings.js';
import { DEMO_APP_REPO, DEMO_APPROVED_RUN } from './demoRepos.js';
import { getSnap } from './verify/snap.js';
import { criterionHash } from './verify/hash.js';
import { attackLines } from './promiseCheck.js';
import bundledSnaps from './generated/demoSnaps.js';

export { readiness, isFresh } from './verdicts.js';

import { publishProofField } from './proofField.js';
import { runNote } from './replay/life.js';
import { claimText, agentOf } from './replay/claims.js';

const keyFor = (issueKey) => `contract:${issueKey.toUpperCase()}`;

export const loadContract = async (issueKey) => (await kvs.get(keyFor(issueKey))) || null;

export const saveContract = async (contract) => {
  contract.updatedAt = new Date().toISOString();
  await kvs.set(keyFor(contract.issueKey), contract);
  await noteContract(contract, ciDeps.currentApproval, watchStore).catch((e) => console.warn('ci watch record not written', contract.issueKey, String(e?.message || e).slice(0, 120)));
  await publishSearchState(contract);
  return contract;
};

// Mirrors the verdict into the issue property "foreman", which manifest.yml indexes for JQL:
// foremanState = HOLLOW, foremanProven, foremanTotal, foremanCriteria = "C1:STALE", foremanUpdated.
// Best effort: a failed write never blocks saving the contract (the panel and gate read KVS).
export const publishSearchState = async (contract) => {
  const value = searchState(contract);
  if (!value) return false;
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${contract.issueKey}/properties/foreman`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    });
    // The Proof field (board cards, columns, exports) follows the property; best effort too.
    await publishProofField(contract.issueKey, value);
    return res.status === 200 || res.status === 201;
  } catch (e) {
    console.warn('foreman search property not written', contract.issueKey, String(e?.message || e).slice(0, 120));
    return false;
  }
};

// Re-publishes the search property for every stored contract (admin "Refresh search fields").
export const republishAllSearchStates = async () => {
  let cursor;
  let done = 0;
  let failed = 0;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith('contract:')).limit(50);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    for (const r of page.results || []) {
      if (await publishSearchState(r.value)) done += 1;
      else failed += 1;
    }
    cursor = page.nextCursor;
  } while (cursor);
  return { ok: true, updated: done, failed };
};

// Spike seeding (ops web trigger). Overwrites any existing contract.
export const seedContract = async (issueKey, criteria, actor) => saveContract(buildContract(issueKey, criteria, actor, 'seeded'));

// Panel / admin creation. Refuses to overwrite an existing contract.
export const createContract = async (issueKey, criteria, actor, templateId = null) => {
  const clean = (criteria || []).filter((c) => String(typeof c === 'string' ? c : c?.text || '').trim());
  if (!clean.length) return { error: 'Add at least one criterion.' };
  if (clean.length > 20) return { error: 'At most 20 criteria.' };
  if (await loadContract(issueKey)) return { error: `${issueKey} already has a Done Contract.` };
  const contract = buildContract(issueKey, clean, actor, 'created');
  if (templateId) contract.history[0].templateId = templateId;
  await saveContract(contract);
  if (contract.criteria.some((c) => c.dependsOn?.length)) await indexDependencies(contract.issueKey);
  return { ok: true, contract, readiness: readiness(contract) };
};

// GitHub answers are cached in KVS (key ghcache:<sha256 of path>) to stay under 60 requests/hour.
const kvsCache = { get: (k) => kvs.get(k), set: (k, v) => kvs.set(k, v) };

// GitHub token: this site's own (admin setting) where it can see the repo, else the app's (src/githubToken.js).
const repoOfUrl = (url) => (String(url || '').match(/github\.com\/([\w.-]+\/[\w.-]+)/) || [])[1] || null;

// opts.graph: Teamwork Graph reader, only passed from user-context callers (see src/graph.js).
// Stored runs (src/verify/stored.js): for the demo repos only, GitHub's recorded answers stand in
// when GitHub doesn't answer, and the verdict says it was checked against the stored copy.
let storedRuns = null;
export const storedRunsFetch = () => withStoredRuns(fetch, storedRuns || (storedRuns = unpackRecordings(storedPacked)));

// A check waits on GitHub for seconds, and someone may save the item meanwhile (a challenge, an edit,
// another proof). Every write after such a wait goes onto a fresh copy, and only if the check was
// about the promise and the test that are still there.
const CHANGED_MEANWHILE = 'This promise or its approved test changed while Foreman was checking. Nothing was saved: try again.';
const reloadFor = async (issueKey, before) => {
  const contract = await loadContract(issueKey);
  const criterion = contract?.criteria.find((c) => c.id === before.id);
  const same = criterion && criterion.version === before.version && ruleOf(criterion) === ruleOf(before)
    && (criterion.approvedTest?.blobSha || null) === (before.approvedTest?.blobSha || null);
  return same ? { contract, criterion } : { error: CHANGED_MEANWHILE };
};

// Written explanations and links get only a sanity check, so an agent can't be the one to vouch for
// them: what it sends is kept, and a person confirms it in the panel.
const vouched = (criterion, verification, actor) => (
  ['text', 'doc-link'].includes(ruleOf(criterion)) && verification?.status === 'verified' && isAgentActor(actor)
    ? { ...verification, status: 'unverified', reason: 'Sent by an agent. A person confirms it: add the proof yourself in the Done Contract panel' }
    : verification);

// What each verdict was about, so a verdict saved later (the CI sweep checks first, then saves) is
// never put on a promise, test or broken-promise list that changed in between. In memory only.
const checkedFor = new WeakMap();
const runCheck = async (contract, criterion, { url, text }, opts = {}) => {
  const sf = storedRunsFetch();
  let all = null;
  const contracts = () => all || (all = allContracts());
  const v = await verifyEvidence(ruleOf(criterion), { url, text }, { fetch: sf.fetch, cache: kvsCache, freshRun: true, graph: opts.graph || null, githubToken: (await githubToken(repoOfUrl(url), fetch)) }, {
    criterion,
    issueKey: contract.issueKey,
    promises: async (repo) => promisesInForce(await contracts(), repo, contract.issueKey),
    rulings: contract.rulings || [],
    openBreaks: openBreaks(contract),
    reworded: async (repo) => rewordedPromises(await contracts(), repo, contract.issueKey),
  });
  const stored = sf.stored();
  const out = stored ? { ...v, stored: { recordedAt: stored.recordedAt } } : v;
  checkedFor.set(out, { criterion, breaks: contract.breaks || [], evidence: contract.evidence[criterion.id] });
  return out;
};

// An agent's testimony: one sentence on what break its test catches. Kept per criterion (latest wins)
// and in the history; Foreman cross-examines it against the attacks (src/replay/claims.js).
export const recordTestimony = async (issueKey, criterionId, raw, actor) => {
  const text = claimText(raw);
  if (!text) return null;
  const contract = await loadContract(issueKey);
  if (!contract || !contract.criteria.some((c) => c.id === criterionId)) return null;
  const t = { text, at: new Date().toISOString(), agent: agentOf(actor) || 'Agent', accountId: actor?.accountId || null };
  contract.testimony = { ...(contract.testimony || {}), [criterionId]: t };
  contract.history.push({ at: t.at, actor, event: 'testimony', criterionId, text });
  await saveContract(contract);
  return t;
};

/**
 * Can this green run stand, given what the same approved test said before (src/heldProof.js)? Asked when
 * its proof was marked STALE, or a newer run failed on the default branch: sending an older run again
 * undoes neither. Returns { drift } (null when it stands) or { error } when nothing may be saved.
 */
const settle = async (criterion, verification, held) => {
  const { failed, stale } = answersTo(held, verification);
  if (!failed && !stale) return { drift: null };
  const d = verification.details;
  const next = { verification };
  const own = d.repo ? await checkOwnRepoDrift(criterion, next, { fetch, token: await githubToken(d.repo, fetch) }) : null;
  const now = own || (criterion.dependsOn?.length ? await checkCriterionDrift(criterion, next, { fetch, token: await githubToken(criterion.dependsOn[0]?.repo || null, fetch) }) : null);
  if (now && !now.error) return { drift: now };
  if (failed) return { error: `A newer run (${failed.runId}) of ${criterion.id}'s approved test failed on the default branch, so an older green run can't replace it. Fix it and re-run ${criterion.id}.`, outrun: true };
  if (!now) return { drift: null };
  // The demo has to work on its recorded runs with GitHub unreachable; the verdict says it is stored.
  if (verification.stored && stale.headSha !== d.headSha) return { drift: null };
  return { error: "GitHub couldn't say whether the code changed since this run, so nothing was saved. Try again in a few minutes." };
};
const keepHeld = (contract, criterionId, held) => {
  const all = { ...contract.held, [criterionId]: held };
  if (!held) delete all[criterionId];
  if (Object.keys(all).length) contract.held = all;
  else delete contract.held;
};

// Kept on the contract, not only in one criterion's proof, so newer proof that never tried the
// earlier test can't make a broken promise disappear. `seen`: the list this check started from; a
// break another check added since, or a ruling made since, is kept.
const sameBreak = (a, b) => a.hash12 === b.hash12 && a.blobSha === b.blobSha;
const noteBreaks = (contract, verification, seen) => {
  const broken = verification?.details?.broken;
  if (!Array.isArray(broken)) return;
  const now = contract.breaks || [];
  const ruled = (b) => now.find((x) => sameBreak(x, b))?.bug;
  contract.breaks = [
    ...broken.map((b) => (!b.bug && ruled(b) ? { ...b, bug: ruled(b) } : b)),
    ...now.filter((b) => !seen.some((x) => sameBreak(x, b)) && !broken.some((x) => sameBreak(x, b))),
  ];
};

export const addEvidence = async (issueKey, criterionId, { url, text }, actor, opts = {}) => {
  let contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  let criterion = contract.criteria.find((c) => c.id === criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found. Valid ids: ${contract.criteria.map((c) => c.id).join(', ')}` };
  if (!url && !text && !URL_LESS_RULES.includes(ruleOf(criterion))) return { error: 'Provide evidenceUrl or evidenceText.' };
  // The CI sweep has already checked this run (src/ciSweep.js): don't call GitHub twice.
  const checked = opts.verification || await runCheck(contract, criterion, { url, text }, opts);
  const about = checkedFor.get(checked) || { criterion, breaks: contract.breaks || [], evidence: contract.evidence[criterionId] };
  const verification = vouched(about.criterion, checked, actor);
  const { drift, ...no } = await settle(about.criterion, verification, noteHeld(contract.held?.[criterionId], contract.evidence[criterionId]));
  if (no.error) return no;
  const fresh = await reloadFor(issueKey, about.criterion);
  if (fresh.error) return { error: fresh.error };
  ({ contract, criterion } = fresh);
  // Re-check and the drift sweep can change the same proof without changing its submission time.
  // A newer failure is saved all the same, or the older proof that got in first would stand.
  if (!sameProof(contract.evidence[criterionId], about.evidence) && !mustLand(verification, contract.evidence[criterionId])) return { error: 'Proof changed during this check. Reload before trying again.' };
  if (opts.pending && !sameRequest(contract.pendingRuns?.[criterionId], opts.pending)) return { error: 'This re-run was superseded. Reload to follow the current request.' };
  noteBreaks(contract, verification, about.breaks);
  const now = new Date().toISOString();
  const held = noteHeld(contract.held?.[criterionId], contract.evidence[criterionId]);
  keepHeld(contract, criterionId, verification.status === 'verified' && !drift ? clearHeld(held, verification) : held);
  contract.evidence[criterionId] = {
    url: url || null,
    text: text || null,
    actor,
    at: now,
    criterionVersion: criterion.version,
    verification,
    ...(drift ? { drift } : {}),
  };
  // An open reviewer challenge is cleared only on the reviewer's terms (src/trust.js): for a
  // build-green criterion, verified proof from a test the reviewer approved after challenging.
  const cleared = challengeClear(criterion, verification, actor, now);
  if (cleared) criterion.challenge = { ...criterion.challenge, ...cleared };
  contract.history.push({ at: now, actor, event: 'evidence', criterionId, criterionVersion: criterion.version, verification: verification.status, run: runNote(verification) });
  await saveContract(contract);
  // A proof on its own repo goes STALE when that repo's default branch moves on: the hourly sweep
  // has to know about it.
  // The same sweep copies the run's evidence (screenshots, replay.json) out of GitHub before its
  // 30-day artifact expiry, so every build-green verdict with a run is indexed, not just proven ones.
  if (ruleOf(criterion) === 'build-green' && verification.details?.runId) await indexDependencies(contract.issueKey);
  return { ok: true, criterionId, criterionVersion: criterion.version, at: now, verification, readiness: readiness(contract) };
};

/**
 * A person's ruling on a broken promise. 'bug': this work item stays blocked until a run where the
 * earlier test passes. 'changed': the earlier promise is replaced by this item, and both say so.
 * Only the panel calls this (src/resolvers/index.js): agents over MCP or Rovo can't rule.
 */
export const ruleOnBreak = async (issueKey, { earlierKey, criterionId, decision }, actor) => {
  if (!['bug', 'changed'].includes(decision)) return { error: 'Choose "It\'s a bug" or "The promise changed".' };
  const contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const b = openBreaks(contract).find((x) => x.issueKey === earlierKey && x.criterionId === criterionId);
  if (!b) return { error: 'This was already decided, or a newer run fixed it. Reload the panel.' };
  const now = new Date().toISOString();
  const by = actor?.accountId || null;
  if (decision === 'bug') {
    const mark = (x) => (x.hash12 === b.hash12 && x.blobSha === b.blobSha ? { ...x, bug: { by, at: now } } : x);
    contract.breaks = contract.breaks.map(mark);
    for (const ev of Object.values(contract.evidence)) if (ev.verification?.details?.broken) ev.verification.details.broken = ev.verification.details.broken.map(mark);
    contract.history.push({ at: now, actor, event: 'break-ruled-bug', earlier: breakName(b) });
    await saveContract(contract);
    await addAppComment(issueKey, `Agent Foreman: ruled a bug. This change breaks ${breakName(b)}${b.text ? `: “${b.text}”` : ''}. Done stays blocked until ${b.issueKey}'s approved test passes again.`).catch(() => false);
    return { ok: true, decision, readiness: readiness(contract) };
  }
  const policy = (await loadSettings()).policy;
  const conflict = Object.values(contract.evidence).map((ev) => approverConflict(ev, actor, policy)).find(Boolean);
  if (conflict) return { error: 'You (or your agent) submitted this item\'s proof, so someone else must rule that the earlier promise changed.', refused: true, reasonCode: 'SAME_PERSON' };
  const older = await loadContract(b.issueKey);
  const promise = older?.criteria.find((c) => c.id === b.criterionId);
  if (promise?.approvedTest?.blobSha !== b.blobSha) return { error: `${breakName(b)} changed since this run. Press Re-check first.` };
  promise.replacedBy = { issueKey: contract.issueKey, by, at: now, criterionVersion: promise.version };
  older.history.push({ at: now, actor, event: 'promise-replaced', criterionId: promise.id, by: contract.issueKey });
  contract.rulings = [...(contract.rulings || []), { decision, issueKey: b.issueKey, criterionId: b.criterionId, hash12: b.hash12, blobSha: b.blobSha, path: b.path, by, at: now }];
  contract.history.push({ at: now, actor, event: 'break-ruled-changed', earlier: breakName(b) });
  // The new item first: if the second save fails, the older promise still stands and shows as in force.
  await saveContract(contract);
  await saveContract(older);
  await Promise.all([
    relateIssues(contract.issueKey, b.issueKey),
    addAppComment(b.issueKey, `Agent Foreman: ${b.criterionId} of this item (“${promise.text}”) was replaced by ${contract.issueKey}. A person ruled that the promise changed.`),
  ].map((p) => p.catch(() => false)));
  // With the ruling recorded, the same run can be judged on its own merits.
  for (const c of contract.criteria) {
    if (contract.evidence[c.id]?.verification?.details?.broken?.length) await reverifyEvidence(issueKey, c.id, actor);
  }
  return { ok: true, decision, readiness: readiness(await loadContract(issueKey)) };
};

// Human reviewer challenges a criterion's current proof (or lack of it). Blocks Done until new verified proof.
// Deliberately a panel/Rovo action — not an MCP write tool — so an agent cannot clear its own challenge path.
export const challengeCriterion = async (issueKey, criterionId, { reason }, actor) => {
  const contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const criterion = contract.criteria.find((c) => c.id === criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found.` };
  const note = String(reason || '').trim();
  if (note.length < 5) return { error: 'Challenge reason must be at least 5 characters.' };
  if (note.length > 500) return { error: 'Challenge reason is too long (max 500).' };
  if (criterion.challenge && !criterion.challenge.clearedAt) {
    return { error: `${criterionId} is already challenged. Submit new proof or edit the reason by challenging again after clear.` };
  }
  const now = new Date().toISOString();
  criterion.challenge = {
    reason: note,
    challengedBy: actor,
    at: now,
  };
  contract.history.push({ at: now, actor, event: 'challenged', criterionId, reason: note });
  await saveContract(contract);
  return { ok: true, criterionId, challenge: criterion.challenge, readiness: readiness(contract) };
};

// Trigger Foreman Verify on the approved test's repo/ref so a new CI run can prove this criterion.
/** The branch a re-run uses: the proof's own, unless a test was approved after that proof. */
export const rerunRef = (approval, ev) => {
  const details = ev?.verification?.details || {};
  // Proven on a branch that isn't merged: the next run that can count is on the default branch.
  if (ev?.verification?.status === 'awaiting-merge' && details.defaultBranch) return details.defaultBranch;
  // Proven on a branch that has since been merged: today's code is on the default branch.
  if (ev?.verification?.status === 'verified' && details.onDefaultBranch && details.defaultBranch) return details.defaultBranch;
  const sameRepo = !details.repo || details.repo.toLowerCase() === String(approval.repo).toLowerCase();
  const evidenceIsOlder = Boolean(ev?.at && approval.at && ev.at < approval.at);
  return (!evidenceIsOlder && sameRepo && details.branch) || approval.ref || 'main';
};

export const rerunCriterion = async (issueKey, criterionId, actor, opts = {}) => {
  let contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const criterion = contract.criteria.find((c) => c.id === criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found.` };
  const approval = currentApproval(criterion);
  if (!approval) return { error: `Approve a Foreman test for ${criterionId} before re-running CI.` };
  if (ruleOf(criterion) !== 'build-green') {
    return { error: `Re-run CI only applies to build-green criteria (this is ${ruleOf(criterion)}).` };
  }
  // Re-run the code the current proof is about: the branch of the evidence run when there is one,
  // otherwise the branch the test was approved from. A fresh run on the same frozen commit gives a
  // brand-new verdict anyone can watch, with its own logs and Proof Snap frames.
  // If a test was approved after that proof, the proof is about an older test: run the branch the
  // new test was approved from instead.
  const ref = opts.ref || rerunRef(approval, contract.evidence[criterionId]);
  const since = new Date().toISOString();
  // A per-run id in the run's title, so two people re-running at once each follow their own run.
  const runId = `${issueKey}-${criterionId}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  // Only this criterion's approved test runs, when the branch's workflow can be told so. The kit knows
  // tests by the id in their file, which needn't be this criterion's (a C1 proven by C5.spec.ts).
  const was = contract.evidence[criterionId]?.verification?.details || {};
  const onlyTest = approval.testId || (was.approvedTestHash === approval.blobSha && was.testCriterionId) || idOfPath(approval.path);
  const dispatched = await dispatchForemanVerify({ repo: approval.repo, ref, criterionId, runId, onlyTest }, { fetch, token: (await githubToken(approval.repo, fetch)) });
  if (dispatched.error) return dispatched;
  contract = (await loadContract(issueKey)) || contract;
  contract.history.push({
    at: since, actor, event: 'verify-dispatched', criterionId,
    repo: dispatched.repo, ref: dispatched.ref, actionsUrl: dispatched.actionsUrl, onlyTest: dispatched.onlyTest || null,
  });
  contract.pendingRuns = { ...(contract.pendingRuns || {}), [criterionId]: { repo: dispatched.repo, ref: dispatched.ref, since, actor, runId: dispatched.runId || null } };
  await saveContract(contract);
  return { ok: true, criterionId, ...dispatched, readiness: readiness(contract) };
};

const sameRequest = (current, pending) => Boolean(current) && current.since === pending.since && current.runId === pending.runId;

// Follows a run started by "Re-run Cn": finds it, and once it has finished, checks it exactly like
// pasted proof (same verifier, same rules) and records it as the criterion's evidence.
export const rerunStatus = async (issueKey, criterionId, actor) => {
  const contract = await loadContract(issueKey);
  const pending = contract?.pendingRuns?.[criterionId];
  if (!pending) return { phase: 'none' };
  const found = await findDispatchedRun({ repo: pending.repo, ref: pending.ref, since: pending.since, runId: pending.runId || null }, { fetch, token: (await githubToken(pending.repo, fetch)) });
  if (found.error) return { phase: 'waiting', note: found.error };
  if (!found.run) {
    const ageMs = Date.now() - Date.parse(pending.since);
    if (ageMs > 10 * 60 * 1000) {
      // GitHub took its time: someone may have saved the item since.
      const now = await loadContract(issueKey);
      if (sameRequest(now?.pendingRuns?.[criterionId], pending)) {
        delete now.pendingRuns[criterionId];
        await saveContract(now);
      }
      return { phase: 'lost', note: 'GitHub never started the run.' };
    }
    return { phase: 'queued' };
  }
  if (found.run.status !== 'completed') return { phase: 'running', runUrl: found.run.html_url };
  const result = await addEvidence(issueKey, criterionId, { url: found.run.html_url }, actor || pending.actor, { pending });
  const fresh = await loadContract(issueKey);
  if (sameRequest(fresh?.pendingRuns?.[criterionId], pending)) {
    delete fresh.pendingRuns[criterionId];
    await saveContract(fresh);
  }
  if (result.verification?.status === 'verified') await recordEvent(issueKey, 'rerun-proven', { note: found.run.html_url });
  return { phase: 'done', runUrl: found.run.html_url, verification: result.verification || null, error: result.error || null };
};

// Re-run the checker on existing evidence (e.g. the PR got merged after the proof was submitted).
export const reverifyEvidence = async (issueKey, criterionId, actor, opts = {}) => {
  let contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const criterion = contract.criteria.find((c) => c.id === criterionId);
  let ev = contract.evidence[criterionId];
  if (!criterion || !ev) return { error: `No evidence on ${criterionId} to re-check.` };
  const seen = contract.breaks || [];
  const verification = vouched(criterion, await runCheck(contract, criterion, ev, opts), ev.actor);
  // A STALE mark stays through a Re-check: only a new run settles it.
  const { drift, ...no } = ev.drift ? { drift: null } : await settle(criterion, verification, noteHeld(contract.held?.[criterionId], ev));
  if (no.error) return no;
  const fresh = await reloadFor(issueKey, criterion);
  if (fresh.error) return { error: fresh.error };
  contract = fresh.contract;
  const stored = contract.evidence[criterionId];
  const same = sameProof(stored, ev);
  if (!same && !mustLand(verification, stored)) return { error: 'Newer proof arrived while Foreman was checking. Reload to see it.' };
  const held = noteHeld(contract.held?.[criterionId], stored);
  if (same) ev = stored;
  else contract.evidence[criterionId] = ev;
  ev.verification = verification;
  if (drift) ev.drift = drift;
  keepHeld(contract, criterionId, verification.status === 'verified' && !ev.drift ? clearHeld(held, verification) : held);
  noteBreaks(contract, verification, seen);
  contract.history.push({ at: verification.checkedAt, actor, event: 'reverified', criterionId, verification: verification.status, run: runNote(verification) });
  await saveContract(contract);
  return { ok: true, criterionId, verification, readiness: readiness(contract) };
};

// A human approves the generated test for one criterion version: pin repo, path and git blob sha.
// Deliberately not exposed as a Rovo/MCP action, so an agent can't approve its own test.
const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
const PATH_RE = /^(?!.*\.\.)[\w./-]+$/;
// Healer watchdog: Foreman Verify attacks the test as committed, so before pinning it we read that
// run. A test that survived a counter-take (HOLLOW) can't be approved; other results only warn.
// `seed` is for the demo loader, which replays recorded history on purpose.
export const approveTest = async (issueKey, criterionId, { repo, path, ref, readBlobSha = null }, actor, { seed = false } = {}) => {
  let contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  let criterion = contract.criteria.find((c) => c.id === criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found.` };
  const cleanRepo = String(repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '');
  const cleanPath = String(path || `tests/foreman/${criterionId}.spec.ts`).trim();
  if (!REPO_RE.test(cleanRepo)) return { error: 'Repository must look like owner/repo.' };
  if (!PATH_RE.test(cleanPath)) return { error: 'Test path looks invalid.' };
  if (!seed) {
    const conflict = approverConflict(contract.evidence?.[criterionId], actor, (await loadSettings()).policy);
    if (conflict) return { error: `Not approved: ${conflict}`, refused: true, reasonCode: 'SAME_PERSON' };
  }
  const sf = storedRunsFetch();
  const got = await fetchTestForApproval({ repo: cleanRepo, path: cleanPath, ref: String(ref || '').trim() || null }, criterion, { fetch: sf.fetch, githubToken: (await githubToken(cleanRepo, fetch)) });
  if (got.error) return { error: got.error };
  // The person approved the file they read. If it changed since, they haven't read this one.
  if (readBlobSha && readBlobSha !== got.blobSha) return { error: 'Not approved: this test changed on GitHub after you opened it. Close this form, open it again and read the new version.' };
  const now = new Date().toISOString();
  const watch = seed ? null : await checkCandidateTest({ repo: cleanRepo, ref: got.ref, path: cleanPath, testId: got.testId }, criterion, { fetch: sf.fetch, githubToken: (await githubToken(cleanRepo, fetch)) });
  const fresh = await reloadFor(issueKey, criterion);
  if (fresh.error) return { error: fresh.error };
  ({ contract, criterion } = fresh);
  if (watch?.state === 'hollow') {
    contract.history.push({ at: now, actor, event: 'test-approval-refused', criterionId, criterionVersion: criterion.version, blobSha: got.blobSha, runUrl: watch.runUrl || null });
    await saveContract(contract);
    await recordEvent(issueKey, 'approval-refused', { note: `${cleanPath} @ ${got.ref}` });
    return {
      error: `Not approved: ${watch.reason} Foreman Verify attacked ${cleanPath} @ ${got.ref} and it survived.${watch.runUrl ? ` See ${watch.runUrl}` : ''} Fix the test so it checks the promise, push, and approve that version.`,
      refused: true, watchdog: watch,
    };
  }
  criterion.approvedTest = {
    repo: cleanRepo, path: cleanPath, ref: got.ref, blobSha: got.blobSha, criterionVersion: criterion.version,
    ...(got.testId ? { testId: got.testId } : {}),
    approvedBy: actor?.accountId || null, via: actor?.via || null, at: now,
    watchdog: watch ? { state: watch.state, reason: watch.reason, runUrl: watch.runUrl || null } : null,
    ...(seed ? { seeded: true } : {}),
  };
  contract.history.push({ at: now, actor, event: 'test-approved', criterionId, criterionVersion: criterion.version, blobSha: got.blobSha, watchdog: watch?.state || null });
  await saveContract(contract);
  return { ok: true, criterionId, approvedTest: criterion.approvedTest, watchdog: watch, readiness: readiness(contract) };
};

// The approve screen: the one test file a reviewer is about to pin (read the same way approval reads
// it, so the blob shown is the blob pinned) and the attacks it must survive. Read-only.
const PREVIEW_MAX = 20000;
export const previewTest = async (issueKey, criterionId, { repo, path, ref }) => {
  const contract = await loadContract(issueKey);
  const criterion = contract?.criteria.find((c) => c.id === criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found.` };
  const attacks = attackLines(criterion.text);
  const cleanRepo = String(repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '');
  const cleanPath = String(path || `tests/foreman/${criterionId}.spec.ts`).trim();
  if (!REPO_RE.test(cleanRepo)) return { attacks, error: 'Repository must look like owner/repo.' };
  if (!PATH_RE.test(cleanPath)) return { attacks, error: 'Test path looks invalid.' };
  const sf = storedRunsFetch();
  const got = await fetchTestForApproval({ repo: cleanRepo, path: cleanPath, ref: String(ref || '').trim() || null }, criterion, { fetch: sf.fetch, githubToken: (await githubToken(cleanRepo, fetch)) });
  const source = typeof got.source === 'string' ? got.source : null;
  return {
    attacks,
    repo: cleanRepo, path: cleanPath, ref: got.ref || null, blobSha: got.blobSha || null,
    source: source && source.length > PREVIEW_MAX ? `${source.slice(0, PREVIEW_MAX)}\n// … (cut at ${PREVIEW_MAX} characters)` : source,
    ...(got.error ? { error: got.error } : {}),
  };
};

// Change text and/or proof rule. Any real change bumps the version, so old evidence goes stale.
export const editCriterion = async (issueKey, criterionId, change, actor) => {
  const { text: newText, proofRule } = typeof change === 'string' ? { text: change } : change || {};
  const contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const criterion = contract.criteria.find((c) => c.id === criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found.` };
  if (proofRule && !PROOF_RULES.includes(proofRule)) return { error: `Unknown proof rule ${proofRule}.` };
  const textChanged = newText != null && String(newText).trim() && String(newText).trim() !== criterion.text;
  const ruleChanged = proofRule && proofRule !== ruleOf(criterion);
  if (!textChanged && !ruleChanged) return { ok: true, unchanged: true, readiness: readiness(contract) };
  const now = new Date().toISOString();
  if (textChanged) criterion.text = String(newText).trim();
  if (ruleChanged) criterion.proofRule = proofRule;
  criterion.version += 1;
  criterion.editedAt = now;
  contract.version += 1;
  contract.history.push({ at: now, actor, event: 'criterion-edited', criterionId, newVersion: criterion.version, contractVersion: contract.version });
  await saveContract(contract);
  return { ok: true, contractVersion: contract.version, criterionVersion: criterion.version, at: now, readiness: readiness(contract) };
};

export const addCriterion = async (issueKey, { text, proofRule }, actor) => {
  const contract = await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  if (!String(text || '').trim()) return { error: 'Criterion text is required.' };
  if (contract.criteria.length >= 20) return { error: 'At most 20 criteria.' };
  const now = new Date().toISOString();
  const id = nextCriterionId(contract);
  contract.criteria.push({ id, text: String(text).trim(), proofRule: newRuleOf({ proofRule }), version: 1, editedAt: now });
  contract.version += 1;
  contract.history.push({ at: now, actor, event: 'criterion-added', criterionId: id, contractVersion: contract.version });
  await saveContract(contract);
  return { ok: true, criterionId: id, readiness: readiness(contract) };
};

// Who did it, and through which route. Rovo action payloads carry context.agentId; MCP calls don't
// (both run as the signed-in human), so "mcp" means "action call without a Rovo agent id".
export const describeActor = (payload, context, via) => ({
  accountId: context?.principal?.accountId || context?.accountId || payload?.context?.accountId || null,
  // Where the call came from is decided here, never by the caller's payload.
  via: via || (payload?.context?.agentId ? 'rovo' : 'mcp'),
  agentId: payload?.context?.agentId || null,
  moduleKey: context?.moduleKey || payload?.context?.moduleKey || null,
});

// ---- Done isn't forever ----------------------------------------------------------------------
// Work items whose criteria depend on other repos, so the hourly sweep knows what to check.
const DEPS_INDEX = 'deps:index';
export const indexDependencies = async (issueKey) => {
  const keys = (await kvs.get(DEPS_INDEX)) || [];
  const key = issueKey.toUpperCase();
  if (!keys.includes(key)) await kvs.set(DEPS_INDEX, [...keys, key].slice(-500));
};
export const dependencyIndex = async () => (await kvs.get(DEPS_INDEX)) || [];

/**
 * Checks every proven criterion of one work item against the repos it depends on. A change since
 * the proof marks it STALE (evidence.drift). If the item is already Done, Foreman also comments on
 * it once per change. Never marks anything stale when it couldn't tell.
 */
export const checkDependencies = async (issueKey, actor, given = null) => {
  let contract = given || await loadContract(issueKey);
  if (!contract) return { error: `No Done Contract exists for ${issueKey}.` };
  const found = [];
  for (const c of contract.criteria) {
    if (replacedBy(c)) continue; // A newer work item took this promise over: later changes aren't news here.
    const ev = contract.evidence[c.id];
    const ownRepo = ruleOf(c) === 'build-green' ? ev?.verification?.details?.repo || null : null;
    if ((!c.dependsOn?.length && !ownRepo) || !ev) continue;
    if (ev.drift) {
      found.push({ id: c.id, drift: ev.drift, already: true });
      continue;
    }
    // Its own repo first (a push to the default branch after the proof), then other repos it depends on.
    let d = ownRepo ? await checkOwnRepoDrift(c, ev, { fetch, token: (await githubToken(ownRepo, fetch)) }) : null;
    if (!d && c.dependsOn?.length) d = await checkCriterionDrift(c, ev, { fetch, token: (await githubToken(c.dependsOn?.[0]?.repo || null, fetch)) });
    if (d?.error) found.push({ id: c.id, error: d.error });
    else if (d) {
      found.push({ id: c.id, drift: d });
    } else found.push({ id: c.id, unchanged: true });
  }
  let fresh = found.filter((f) => f.drift && !f.already);
  if (fresh.length) {
    // GitHub took its time: put the news on the item as it is now, and only on proof that is still there.
    const now = await loadContract(issueKey);
    const checked = contract;
    contract = now || contract;
    fresh = fresh.filter((f) => contract.evidence[f.id]?.at === checked.evidence[f.id]?.at);
    for (const f of fresh) {
      contract.evidence[f.id].drift = f.drift;
      contract.history.push({ at: f.drift.detectedAt, actor, event: 'dependency-changed', criterionId: f.id, repo: f.drift.repo, to: f.drift.to });
    }
  }
  if (fresh.length) {
    await saveContract(contract);
    if ((await statusCategoryOf(issueKey)) === 'done') {
      const lines = fresh.map((f) => driftReason(f.id, f.drift)).join(' ');
      const ok = await addAppComment(issueKey, `Agent Foreman: this item is Done, but its proof no longer covers the code that ships. ${lines}`);
      // Jira took its time: someone may have saved the item since.
      contract = (await loadContract(issueKey)) || contract;
      contract.history.push({ at: new Date().toISOString(), actor, event: 'dependency-comment', ok });
      await saveContract(contract);
    }
  }
  return { ok: true, issueKey, found, readiness: readiness(contract) };
};

// ---- Evidence that outlives CI -----------------------------------------------------------------
// GitHub deletes Actions artifacts after 30 days, but judging and audits come later. For every
// build-green verdict with a run, copy the frames, the attack screenshots and replay.json into Forge
// storage (src/verify/snap.js) and mark the evidence `persisted`. Bounded per call: each copy is a
// zip download, and a scheduled function has limited time.
export const persistEvidence = async (issueKey, { budget = 3, contract: given = null } = {}) => {
  const contract = given || await loadContract(issueKey);
  if (!contract) return { saved: 0, left: budget };
  let left = budget;
  let saved = 0;
  let changed = false;
  for (const c of contract.criteria) {
    const ev = contract.evidence[c.id];
    const d = ev?.verification?.details;
    if (left <= 0 || ruleOf(c) !== 'build-green' || !d?.runId || !d.repo || ev.persisted?.runId === String(d.runId)) continue;
    left -= 1;
    const hash12 = d.criterionHash12 || criterionHash(c.text).slice(0, 12);
    const snap = await getSnap({ runId: String(d.runId), repo: d.repo, hash12 }, { storage: kvs, bundled: bundledSnaps, fetch, token: await githubToken(d.repo, fetch) });
    if (!snap.available) {
      // Only a deleted artifact is final; anything else (rate limit, GitHub down) is retried next hour.
      if (/deleted/.test(snap.reason || '')) {
        changed = true;
        ev.persisted = { runId: String(d.runId), at: new Date().toISOString(), ok: false, reason: String(snap.reason).slice(0, 200) };
      }
    } else {
      saved += 1;
      changed = true;
      ev.persisted = {
        runId: String(d.runId), at: new Date().toISOString(), ok: true, artifact: snap.artifact || null,
        frames: Boolean(snap.real), replay: Boolean(snap.replay), attackFrames: (snap.attacks || []).length,
        // Links that still work after the artifact is gone: the run and job pages (GitHub keeps logs 90 days by default).
        runUrl: ev.url || null, jobUrl: d.jobUrl || null,
      };
    }
  }
  if (changed) {
    const now = (await loadContract(issueKey)) || contract;
    for (const [id, ev] of Object.entries(contract.evidence)) {
      if (ev.persisted && now.evidence[id]?.at === ev.at) now.evidence[id].persisted = ev.persisted;
    }
    await saveContract(now);
  }
  return { saved, left };
};

// Hourly (and from the admin page): check every indexed work item.
export const sweepDependencies = async (actor = { accountId: null, via: 'dependency-sweep' }) => {
  const results = [];
  let budget = 3;
  for (const key of await dependencyIndex()) {
    // One storage read per item. Re-read only after a download, which takes long enough for someone
    // to have saved the item in the meantime.
    let contract = await loadContract(key).catch(() => null);
    if (budget > 0 && contract) {
      try {
        const p = await persistEvidence(key, { budget, contract });
        if (p.left !== budget) contract = null;
        budget = p.left;
      } catch (e) {
        console.warn('evidence not persisted', key, String(e?.message || e).slice(0, 120));
      }
    }
    try {
      const r = await checkDependencies(key, actor, contract);
      results.push({ key, changed: (r.found || []).filter((f) => f.drift && !f.already).map((f) => f.id), error: r.error || null });
    } catch (e) {
      results.push({ key, error: String(e?.message || e).slice(0, 160) });
    }
  }
  return { ok: true, checked: results.length, results };
};

// ---- Try to fool Foreman (src/trials.js): live trials that never touch evidence or the gate ----
const trialDeps = async () => {
  const token = await githubToken(TRIAL_REPO, fetch);
  return {
  store: { get: (k) => kvs.get(k), set: (k, v) => kvs.set(k, v) },
  now: () => new Date().toISOString(),
  dispatch: (args) => dispatchForemanVerify(args, { token: token }),
  findRun: (args) => findDispatchedRun(args, { fetch, token: token }),
  ghJson: async (path) => {
    const res = await fetch(`https://api.github.com${path}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-foreman-forge-app', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    return { status: res.status, body: res.status === 200 ? await res.json() : null };
  },
  verify: (url, criterion, ctx) => verifyEvidence('build-green', { url }, { fetch, cache: kvsCache, githubToken: token }, { criterion, ...ctx }),
  };
};

const trialCriterion = async (issueKey, criterionId) => {
  const contract = await loadContract(issueKey);
  return contract?.criteria.find((c) => c.id === criterionId) || null;
};

export const startCriterionTrial = async (issueKey, criterionId, key, actor) => {
  const criterion = await trialCriterion(issueKey, criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found.` };
  return startTrial({ issueKey, criterion, key, actor }, await trialDeps());
};

export const criterionTrialStatus = async (issueKey, criterionId, trialId) => {
  const criterion = await trialCriterion(issueKey, criterionId);
  if (!criterion) return { error: `Criterion ${criterionId} not found.` };
  const out = await trialStatus({ issueKey, criterion, trialId }, await trialDeps());
  if (out.trial?.verdict) await recordEvent(issueKey, 'trial-judged', { note: `${out.trial.label}: ${out.trial.verdict}` });
  return out;
};

// ---- Proof that flows by itself (src/ciSweep.js): new Foreman Verify runs become verdicts ----
const ghGet = async (path, token) => {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-foreman-forge-app', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  return { status: res.status, body: res.status === 200 ? await res.json() : null };
};
const allContracts = async () => {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith('contract:')).limit(50);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...(page.results || []).map((r) => r.value).filter(Boolean));
    cursor = page.nextCursor;
  } while (cursor);
  return out;
};
const markKey = (issueKey, criterionId) => `ci-mark:${issueKey.toUpperCase()}:${criterionId}`;
const CI_CURSOR = 'ci-sweep-cursor';
export const isSeededApproval = (t) => Boolean(t && (t.seeded || (t.watchdog == null && isDemoRepo(t.repo))));
// Forge storage keys allow letters, digits and : . _ - # only: a repo's slash becomes a colon.
export const ciBranchKey = (repo) => `ci-default-branch:${String(repo).toLowerCase().replace(/[^a-z0-9:._#-]/g, ':')}`;

const ciDeps = {
  contracts: allContracts,
  // Load demo's items replay a recorded story (the guided tour depends on each one's state), so the
  // sweep leaves them to Re-run. Older demo approvals carry no flag: they are the demo-repo ones
  // approved without the watchdog run, which only the demo loader skips.
  currentApproval: (c) => (isSeededApproval(c?.approvedTest) ? null : currentApproval(c)),
  repoInfo: async (repo) => {
    const token = await githubToken(repo, fetch);
    // Unauthenticated GitHub calls share a small per-IP limit: without a token, leave this repo to
    // Re-run and pasted proof rather than spend that limit every five minutes.
    if (!token) return { error: `No GitHub token for ${repo}; proof there arrives by Re-run or pasted URL` };
    const branchKey = ciBranchKey(repo);
    const cached = await kvs.get(branchKey);
    let defaultBranch = cached && Date.now() - (cached.at || 0) < 3600 * 1000 ? cached.name : null;
    if (!defaultBranch) {
      const r = await ghGet(`/repos/${repo}`, token);
      if (r.status !== 200) return { error: `GitHub answered ${r.status} for ${repo}` };
      defaultBranch = r.body.default_branch;
      await kvs.set(branchKey, { name: defaultBranch, at: Date.now() });
    }
    const runs = await ghGet(`/repos/${repo}/actions/workflows/foreman-verify.yml/runs?status=completed&per_page=30`, token);
    if (runs.status !== 200) return { error: `Couldn't list Foreman Verify runs on ${repo} (${runs.status})` };
    return { defaultBranch, runs: runs.body.workflow_runs || [] };
  },
  check: (contract, criterion, url) => runCheck(contract, criterion, { url }),
  adopt: async (issueKey, criterionId, url, verification, prev) => {
    // Someone may have added proof while this sweep ran: never overwrite newer evidence.
    const fresh = await loadContract(issueKey);
    const now = fresh?.evidence?.[criterionId];
    if ((now?.at || null) !== (prev?.at || null)) return { skipped: 'evidence changed during the sweep' };
    const res = await addEvidence(issueKey, criterionId, { url }, ciActor(prev), { verification });
    if (!res.error && verification.status === 'verified') await recordEvent(issueKey, 'ci-proven', { note: url });
    return res;
  },
  markGet: async (issueKey, criterionId) => (await kvs.get(markKey(issueKey, criterionId))) || null,
  markSet: async (issueKey, criterionId, mark) => kvs.set(markKey(issueKey, criterionId), mark),
  cursorGet: () => kvs.get(CI_CURSOR),
  cursorSet: (n) => kvs.set(CI_CURSOR, n),
};

const watchStore = {
  get: (k) => kvs.get(k),
  set: (k, v) => kvs.set(k, v),
  delete: (k) => kvs.delete(k),
  list: async (prefix) => {
    const out = [];
    let cursor;
    do {
      let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
      if (cursor) q = q.cursor(cursor);
      const page = await q.getMany();
      out.push(...(page.results || []).map((r) => r.value).filter(Boolean));
      cursor = page.nextCursor;
    } while (cursor);
    return out;
  },
};

// Every five minutes: opens only the contracts with a CI run they haven't been checked against (src/ciWatch.js).
export const sweepCiProofs = async (opts = {}) => sweepWatched({ ...ciDeps, store: watchStore, loadContract }, opts);

// GitHub can't be asked, and this is the demo: check the approved test's recorded run instead, with
// the same verifier. The verdict says it came from the stored copy. Any other answer changes nothing.
const storedApprovedRun = async (issueKey, criterionId) => {
  const contract = await loadContract(issueKey);
  const criterion = contract?.criteria.find((c) => c.id === criterionId);
  const approval = criterion && ciDeps.currentApproval(criterion);
  if (String(approval?.repo || '').toLowerCase() !== DEMO_APP_REPO.toLowerCase()) return null;
  const v = await runCheck(contract, criterion, { url: DEMO_APPROVED_RUN });
  if (v.status !== 'verified') return null;
  const res = await addEvidence(issueKey, criterionId, { url: DEMO_APPROVED_RUN }, ciActor(contract.evidence?.[criterionId]), { verification: v });
  return res.error ? null : { found: true, status: v.status, run: DEMO_APPROVED_RUN };
};

/**
 * Right after a person approves a test: look for its CI run now instead of at the next sweep. The
 * same rules, verifier and record as the sweep, for this one criterion.
 * Returns { found, status?, run?, error? }.
 */
export const checkApprovedRun = async (issueKey, criterionId) => {
  const r = await sweepCi({
    ...ciDeps,
    contracts: async () => [await loadContract(issueKey)].filter(Boolean),
    currentApproval: (c) => (c.id === criterionId ? ciDeps.currentApproval(c) : null),
    cursorGet: null,
    cursorSet: null,
  }, { budget: 1 });
  const hit = r.adopted[0];
  if (!hit && r.errors.length) {
    const stored = await storedApprovedRun(issueKey, criterionId);
    if (stored) return stored;
  }
  return hit ? { found: true, status: hit.status, run: hit.run } : { found: false, ...(r.errors[0] ? { error: r.errors[0].error } : {}) };
};
