// Resolver for the "Agent Foreman" project tab (jira:projectPage): every Done Contract in the project
// at a glance, worst first. Work items come from a Jira search run as the viewing user, so the page
// never shows an item that person can't see.
import { recordOf } from '../replay/claims.js';
import { priorityOf, byPriority, priorityLine } from '../priority.js';
import Resolver from '@forge/resolver';
import api, { route, fetch as forgeFetch } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { readiness } from '../verdicts.js';
import { rowsFor, worstState, STATE_ORDER } from '../contractRows.js';
import { loadContract } from '../contract.js';
import { getSnap } from '../verify/snap.js';
import { criterionHash } from '../verify/hash.js';
import { pageStoodStill } from '../promiseCheck.js';
import { githubToken } from '../githubToken.js';
import { loadPassport, passportModel } from '../passport.js';
import bundledSnaps from '../generated/demoSnaps.js';
import { loadActivity } from '../activity.js';
import { caughtCounts } from '../caught.js';

const resolver = new Resolver();
const projectOf = (context) => context?.extension?.project?.key || null;

const projectContracts = async (projectKey) => {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(`contract:${projectKey}-`)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    out.push(...page.results.map((r) => r.value).filter(Boolean));
    cursor = page.nextCursor;
  } while (cursor && out.length < 500);
  return out;
};

const toRow = (it) => ({ summary: it.fields?.summary || '', status: it.fields?.status?.name || '', done: it.fields?.status?.statusCategory?.key === 'done' });

// Looks the keys up as the viewing user, 100 at a time. Jira rejects a whole `key in (...)` search
// if one key was deleted or moved, so a failed batch is retried one item at a time.
const searchIssues = async (keys) => {
  const found = {};
  const one = async (key) => {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary,status`, { headers: { Accept: 'application/json' } });
    if (res.status === 200) found[key] = toRow(await res.json());
  };
  for (let i = 0; i < keys.length; i += 100) {
    const batch = keys.slice(i, i + 100);
    const jql = `key in (${batch.join(',')})`;
    const res = await api.asUser().requestJira(route`/rest/api/3/search/jql?jql=${jql}&fields=summary,status&maxResults=100`, { headers: { Accept: 'application/json' } });
    if (res.status === 200) {
      for (const it of (await res.json()).issues || []) found[it.key] = toRow(it);
    } else {
      for (let j = 0; j < batch.length; j += 10) await Promise.all(batch.slice(j, j + 10).map((k) => one(k).catch(() => {})));
    }
  }
  return found;
};

// Every Done Contract in one project, worst first. Shared by the project page and the dashboard gadget.
const overviewFor = async (projectKey) => {
  {
    const contracts = await projectContracts(projectKey);
    const issues = await searchIssues(contracts.map((c) => c.issueKey));
    // Only the newest demo set is shown: each "Load demo" makes fresh copies of the same items.
    const { demo } = await loadPassport().catch(() => ({ demo: null }));
    const current = new Set(Object.values(demo?.roles || {}).filter(Boolean));
    const oldDemo = (c) => demo && String(issues[c.issueKey]?.summary || '').startsWith('[Foreman demo]') && !current.has(c.issueKey);
    const shown = contracts.filter((c) => issues[c.issueKey] && !oldDemo(c));
    const items = shown.map((c) => {
      // A promise a newer work item replaced is neither proven nor open here.
      const rows = rowsFor(c).filter((x) => !x.replacedBy);
      const r = readiness(c);
      const state = !r.ready ? worstState(rows) : r.total ? 'proven' : 'replaced';
      const last = Object.values(c.evidence || {}).map((e) => e?.verification?.checkedAt || e?.at).filter(Boolean).sort().pop() || null;
      return {
        issueKey: c.issueKey, ...issues[c.issueKey], state, proven: r.proven, total: r.total,
        doneNotProven: issues[c.issueKey].done && !r.ready, updated: last,
        open: rows.filter((x) => x.state !== 'proven').map((x) => `${x.id} ${x.state.toUpperCase()}`),
      };
    });
    items.sort((a, b) => (b.doneNotProven - a.doneNotProven) || (STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state)) || a.issueKey.localeCompare(b.issueKey, undefined, { numeric: true }));
    // Which to look at first, with the reason (src/priority.js): the order is the rules', not a guess.
    const ranked = byPriority(items, (i) => priorityOf({ state: i.state, done: i.done })).map((i) => ({ ...i, priority: priorityOf({ state: i.state, done: i.done }) }));
    items.splice(0, items.length, ...ranked);
    const count = (s) => items.filter((i) => i.state === s).length;
    // What it caught, counted only from stored verdicts and activity (src/caught.js).
    const activity = {};
    for (let i = 0; i < shown.length; i += 10) {
      await Promise.all(shown.slice(i, i + 10).map(async (c) => { activity[c.issueKey] = await loadActivity(c.issueKey); }));
    }
    return {
      projectKey,
      items,
      priorityLine: priorityLine(items, (i) => i.priority),
      // Per agent: what it handed in, and how its testimony fared under attack.
      record: recordOf(shown.map((c) => ({ contract: c, rows: rowsFor(c) }))),
      caught: caughtCounts(shown, activity),
      hiddenDemo: contracts.filter((c) => issues[c.issueKey] && oldDemo(c)).length,
      tiles: {
        proven: count('proven'), hollow: count('hollow'), rejected: count('rejected'),
        stale: count('stale'), missing: count('missing') + count('unverified') + count('challenged') + count('inconclusive'),
        awaitingMerge: count('awaiting-merge'),
        doneNotProven: items.filter((i) => i.doneNotProven).length,
      },
    };
  }
};

resolver.define('getOverview', async ({ context }) => {
  try {
    const projectKey = projectOf(context);
    if (!projectKey) return { error: 'No project in context.' };
    return await overviewFor(projectKey);
  } catch (e) {
    console.error('project overview error', e);
    return { error: 'Could not load the Done Contracts for this project right now.' };
  }
});

// Dashboard gadget: the same overview for the project chosen in the gadget's settings.
resolver.define('getGadget', async ({ context }) => {
  const projectKey = String(context?.extension?.gadgetConfiguration?.projectKey || '').trim().toUpperCase();
  if (!projectKey) return { needsConfig: true };
  if (!/^[A-Z][A-Z0-9_]{0,9}$/.test(projectKey)) return { error: 'That is not a project key.' };
  try {
    return await overviewFor(projectKey);
  } catch (e) {
    console.error('gadget overview error', e);
    return { error: 'Could not load the Done Contracts for this project right now.' };
  }
});

// One work item's promises, with the reel of the first one that has a CI run.
resolver.define('getItem', async ({ payload, context }) => {
  try {
    const projectKey = projectOf(context);
    const issueKey = String(payload?.issueKey || '');
    if (!projectKey || !issueKey.startsWith(`${projectKey}-`)) return { error: 'That work item is not in this project.' };
    const seen = await searchIssues([issueKey]);
    if (!seen[issueKey]) return { error: 'You cannot see that work item.' };
    const contract = await loadContract(issueKey);
    if (!contract) return { error: 'No Done Contract.' };
    const rows = rowsFor(contract);
    const withRun = rows.find((r) => r.evidence?.verification?.details?.runId);
    let snap = null;
    if (withRun) {
      const d = withRun.evidence.verification.details;
      snap = await getSnap(
        { runId: String(d.runId), repo: d.repo, hash12: d.criterionHash12 || criterionHash(withRun.text).slice(0, 12) },
        { storage: kvs, bundled: bundledSnaps, fetch: forgeFetch, token: await githubToken(d.repo, forgeFetch) },
      );
      snap = snap?.reel && !pageStoodStill(d) ? { criterionId: withRun.id, reel: snap.reel, runId: snap.runId } : null;
    }
    return { issueKey, rows: rows.map(({ id, text, state, evidence, hollow, failure, verificationReason, proofRule, approvedTest, challenge }) => ({ id, text, state, evidence: evidence ? { drift: evidence.drift || null, verification: { details: { hollow: evidence.verification?.details?.hollow || null, counterTakes: evidence.verification?.details?.counterTakes || null } } } : null, hollow, failure, verificationReason, proofRule, approvedTest: Boolean(approvedTest), challenge })), snap };
  } catch (e) {
    console.error('project item error', e);
    return { error: 'Could not load that work item right now.' };
  }
});

// The Guided tour, for the guided path on this page.
resolver.define('getPassport', async ({ payload }) => ({ passport: passportModel(await loadPassport(), String(payload?.site || '')) }));

export const projectHandler = resolver.getDefinitions();
