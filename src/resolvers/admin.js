// Resolver for the jira:adminPage (Agent Foreman settings).
// Jira only shows admin pages to Jira admins, but resolvers are plain functions, so every call
// re-checks the ADMINISTER global permission as the calling user.
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { loadSettings, saveSettings, loadProjectSettings, saveProjectSettings } from '../settings.js';
import { gateStatus, attachGate, detachGate } from '../workflows.js';
import { createSampleIssues } from '../samples.js';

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
  const protectedKeys = [];
  for (const p of projects) {
    const rec = await loadProjectSettings(p.key);
    if (rec?.protected) protectedKeys.push(p.key);
  }
  return { ok: true, settings, projects, protectedKeys };
}));

resolver.define('gateStatus', adminOnly(async ({ payload }) => ({ ok: true, status: await gateStatus(projectKeyOf(payload)) })));

resolver.define('protectProject', adminOnly(async ({ payload, context }) => {
  const key = projectKeyOf(payload);
  const r = await attachGate(key);
  if (r.ok) await saveProjectSettings(key, { protected: true, workflows: r.workflows || [], by: actorOf(context).accountId });
  return { ...r, status: await gateStatus(key) };
}));

resolver.define('unprotectProject', adminOnly(async ({ payload, context }) => {
  const key = projectKeyOf(payload);
  const r = await detachGate(key);
  if (r.ok) await saveProjectSettings(key, { protected: false, workflows: [], by: actorOf(context).accountId });
  return { ...r, status: await gateStatus(key) };
}));

resolver.define('createSamples', adminOnly(async ({ payload, context }) =>
  createSampleIssues(projectKeyOf(payload), await loadSettings(), actorOf(context))));

resolver.define('saveSettings', adminOnly(async ({ payload, context }) => {
  const patch = {};
  if (payload?.policy) patch.policy = payload.policy;
  if (payload?.templates) patch.templates = payload.templates;
  if (payload?.voice) patch.voice = payload.voice;
  return { ok: true, settings: await saveSettings(patch, actorOf(context).accountId) };
}));

export const adminHandler = resolver.getDefinitions();
