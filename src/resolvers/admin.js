// Resolver for the jira:adminPage (Agent Foreman settings).
// Jira only shows admin pages to Jira admins, but resolvers are plain functions, so every call
// re-checks the ADMINISTER global permission as the calling user.
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { loadSettings, saveSettings, loadProjectSettings } from '../settings.js';
import { gateStatus, attachGate, detachGate } from '../workflows.js';
import { createSampleIssues, loadDemo } from '../samples.js';
import { createContract, approveTest, addEvidence, sweepDependencies, republishAllSearchStates, storedRunsFetch } from '../contract.js';
import { transitionToDone } from '../jira.js';
import { rememberDemo, loadPassport, passportModel } from '../passport.js';
import { siteToken, setSiteToken, checkRepoAccess, githubToken } from '../githubToken.js';
import { kvs } from '@forge/kvs';
import { withDemoLimit } from '../demoLimit.js';
import { runAttacks } from '../attacks.js';
import { ruleChangeRefusal } from '../actions.js';
import { guard } from '../access.js';
import { fetch as forgeFetch } from '@forge/api';
import { DEMO_APP_REPO } from '../demoRepos.js';

const resolver = new Resolver();

const isJiraAdmin = async () => {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status !== 200) return false;
  return Boolean((await res.json()).permissions?.ADMINISTER?.havePermission);
};

// Wrap each handler: admin check + short, plain error messages instead of stack traces.
const adminOnly = (fn) => async (req) => {
  try {
    if (!(await isJiraAdmin())) return { ok: false, error: 'Only Jira admins can change Agent Foreman settings.' };
    return await fn(req);
  } catch (e) {
    console.error('admin resolver error', e);
    return { ok: false, error: String(e?.message || e).slice(0, 200) };
  }
};

const projectKeyOf = (payload) => String(payload?.projectKey || '').trim().toUpperCase();
const actorOf = (context) => ({ accountId: context?.accountId || null, via: 'admin-page' });

resolver.define('getAdminData', adminOnly(async () => {
  const settings = await loadSettings();
  const res = await api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=100&orderBy=key`, {
    headers: { Accept: 'application/json' },
  });
  const body = await res.json();
  const projects = (body.values || []).map((p) => ({ key: p.key, name: p.name, style: p.style }));
  const records = await Promise.all(projects.map((p) => loadProjectSettings(p.key)));
  const protectedKeys = projects.filter((p, i) => records[i]?.protected).map((p) => p.key);
  return { ok: true, settings, projects, protectedKeys };
}));

resolver.define('gateStatus', adminOnly(async ({ payload }) => ({ ok: true, status: await gateStatus(projectKeyOf(payload)) })));

resolver.define('protectProject', adminOnly(async ({ payload, context }) => {
  const key = projectKeyOf(payload);
  const r = await attachGate(key, actorOf(context).accountId);
  return { ...r, status: await gateStatus(key) };
}));

resolver.define('unprotectProject', adminOnly(async ({ payload, context }) => {
  const key = projectKeyOf(payload);
  const r = await detachGate(key, actorOf(context).accountId);
  return { ...r, status: await gateStatus(key) };
}));

resolver.define('createSamples', adminOnly(async ({ payload, context }) =>
  createSampleIssues(projectKeyOf(payload), await loadSettings(), actorOf(context))));

// One click: gate on the project + the password-reset hero case with real CI proof.
// "Try to cheat Foreman": runs the attack suite (src/attacks.js) through the app's own checks, against
// real CI runs of the demo repo. Read-only: no work item changes.
resolver.define('runAttacks', adminOnly(async () => runAttacks({
  fetch: storedRunsFetch().fetch,
  githubToken: await githubToken(DEMO_APP_REPO, forgeFetch),
  ruleChangeRefusal,
  guard,
})));

resolver.define('loadDemo', adminOnly(async ({ payload, context }) => {
  const res = await withDemoLimit(
    () => loadDemo(projectKeyOf(payload), actorOf(context), { attachGate, createContract, approveTest, addEvidence, transitionToDone }),
    { store: kvs },
  );
  // The Judge Passport follows this demo set: one stop per claim, stamped as the judge goes.
  if (res?.keys?.length) await rememberDemo(projectKeyOf(payload), res.keys);
  return res;
}));

// GitHub access: this site's own token (stored as a Forge secret, never sent back to the browser).
resolver.define('getGithubAccess', adminOnly(async () => ({ ok: true, siteTokenSet: Boolean(await siteToken()) })));
resolver.define('setGithubToken', adminOnly(async ({ payload }) => setSiteToken(payload?.token)));
resolver.define('checkRepoAccess', adminOnly(async ({ payload }) => checkRepoAccess(String(payload?.repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''), forgeFetch)));

// Judge Passport: the guided path through the latest demo set, with stamps.
resolver.define('getPassport', adminOnly(async ({ payload }) => ({ ok: true, passport: passportModel(await loadPassport(), String(payload?.site || '')) })));

// "Done isn't forever": check every item whose criteria depend on other repos, now.
resolver.define('checkDoneItems', adminOnly(async ({ context }) => sweepDependencies(actorOf(context))));

// Re-write the JQL search property ("foreman") for every stored contract.
resolver.define('refreshSearch', adminOnly(async () => republishAllSearchStates()));

resolver.define('saveSettings', adminOnly(async ({ payload, context }) => {
  const patch = {};
  if (payload?.policy) patch.policy = payload.policy;
  if (payload?.templates) patch.templates = payload.templates;
  if (payload?.voice) patch.voice = payload.voice;
  return { ok: true, settings: await saveSettings(patch, actorOf(context).accountId) };
}));

export const adminHandler = resolver.getDefinitions();
