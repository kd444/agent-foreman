// Attach / detach / inspect the Done gate on a project's workflows, as the app
// (scope manage:jira-configuration). Same rule shape the spike proved in evidence/g1/install-gate.log.
import api, { route, getAppContext } from '@forge/api';
import { saveProjectSettings, loadSettings } from './settings.js';
import { GATE_MODULE, CONDITION_MODULE, extensionKey, patchTransition, describeTransition, conditionConfig } from './workflowRules.js';

// ari:cloud:ecosystem::extension/<appId>/<envId>/static/foreman-done-gate
export const gateExtensionKey = () => {
  const { appAri, environmentAri } = getAppContext();
  return extensionKey(appAri, environmentAri, GATE_MODULE);
};
// The hidden-Done condition (foreman-done-visible) of this environment.
export const conditionExtensionKey = () => {
  const { appAri, environmentAri } = getAppContext();
  return extensionKey(appAri, environmentAri, CONDITION_MODULE);
};

// Match only THIS environment's validator. Each environment (development, production) has its own
// storage, so another environment's gate on the same site checks other contracts: it must not count
// as "attached" here, and detaching here must leave it alone. (Found 2026-11-28: with the development
// gate on a project, production's attach was skipped and production contracts were never enforced.)

const asAppJson = async (path, init = {}) => {
  const res = await api.asApp().requestJira(path, {
    ...init,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text.slice(0, 500) };
  }
  return { status: res.status, body };
};

const jiraError = (r) =>
  [...(r.body?.errorMessages || []), ...Object.values(r.body?.errors || {})].join(' ').slice(0, 200) || `HTTP ${r.status}`;

// Read every workflow used by the project (all its issue types).
const readProjectWorkflows = async (projectKey) => {
  const p = await asAppJson(route`/rest/api/3/project/${projectKey}`);
  if (p.status !== 200) throw new Error(`Could not read project ${projectKey}: ${jiraError(p)}`);
  const pairs = (p.body.issueTypes || []).map((t) => ({ projectId: p.body.id, issueTypeId: t.id }));
  const w = await asAppJson(route`/rest/api/3/workflows?expand=values.transitions`, {
    method: 'POST',
    body: JSON.stringify({ projectAndIssueTypes: pairs }),
  });
  if (w.status !== 200) throw new Error(`Could not read workflows: ${jiraError(w)}`);
  const doneRefs = new Set((w.body.statuses || []).filter((s) => s.statusCategory === 'DONE').map((s) => s.statusReference));
  return { project: p.body, statuses: w.body.statuses || [], workflows: w.body.workflows || [], doneRefs };
};

const describe = (wf, doneRefs, keys) => {
  const done = wf.transitions.filter((t) => doneRefs.has(t.toStatusReference));
  return {
    name: wf.name,
    editable: wf.isEditable !== false,
    doneTransitions: done.map((t) => describeTransition(t, keys)),
  };
};

// Read-only. `ungated` lists every transition into Done that has no Foreman validator, for example a
// "Ship it" transition someone added after the project was protected: that is a way around the gate.
export const gateStatus = async (projectKey) => {
  const { project, workflows, doneRefs } = await readProjectWorkflows(projectKey);
  const keys = { validatorKey: gateExtensionKey(), conditionKey: conditionExtensionKey() };
  const list = workflows.map((wf) => describe(wf, doneRefs, keys));
  const all = list.flatMap((w) => w.doneTransitions);
  return {
    projectKey: project.key,
    projectName: project.name,
    workflows: list,
    attached: all.length > 0 && all.every((t) => t.gated),
    partial: all.some((t) => t.gated) && !all.every((t) => t.gated),
    hidden: all.length > 0 && all.every((t) => t.hidden),
    ungated: list.flatMap((w) => w.doneTransitions.filter((t) => !t.gated).map((t) => ({ workflow: w.name, id: t.id, name: t.name }))),
  };
};

// mode "attach": add our validator to every transition into a Done-category status.
// mode "detach": remove it from every transition.
const patchWorkflows = async (projectKey, mode) => {
  const { statuses, workflows, doneRefs } = await readProjectWorkflows(projectKey);
  const settings = await loadSettings();
  const opts = {
    mode,
    validatorKey: gateExtensionKey(),
    conditionKey: conditionExtensionKey(),
    config: conditionConfig(settings.policy),
    hideDone: settings.policy?.hideDone === true,
    newId: () => crypto.randomUUID(),
  };
  const skipped = [];
  const changed = [];
  for (const wf of workflows) {
    let touched = 0;
    const transitions = wf.transitions.map((t) => {
      const r = patchTransition(t, { ...opts, isDone: doneRefs.has(t.toStatusReference) });
      touched += r.touched;
      return r.transition;
    });
    if (!touched) continue;
    if (wf.isEditable === false) {
      skipped.push(`${wf.name} (read-only system workflow)`);
      continue;
    }
    changed.push({ wf, transitions, touched });
  }
  if (!changed.length) {
    // Every Done transition was in a read-only workflow: nothing could be attached, so say so.
    if (mode === 'attach' && skipped.length) return { ok: false, changed: 0, skipped, error: `Could not attach the gate: ${skipped.join(', ')}. Use a company-managed project with an editable workflow.` };
    return { ok: true, changed: 0, skipped, message: mode === 'attach' ? 'Gate already attached.' : 'Gate was not attached.' };
  }
  const update = {
    statuses: statuses.map(({ id, name, statusCategory, statusReference, description }) => ({ id, name, statusCategory, statusReference, description })),
    workflows: changed.map(({ wf, transitions }) => ({ id: wf.id, version: wf.version, statuses: wf.statuses, transitions, description: wf.description })),
  };
  const up = await asAppJson(route`/rest/api/3/workflows/update`, { method: 'POST', body: JSON.stringify(update) });
  if (up.status !== 200) return { ok: false, error: `Jira refused the workflow change: ${jiraError(up)}` };
  return {
    ok: true,
    changed: changed.reduce((n, c) => n + c.touched, 0),
    workflows: changed.map((c) => c.wf.name),
    skipped,
  };
};

// Keep Foreman's per-project record (settings:project:<KEY>) in step with the workflow change.
const patchAndRecord = async (projectKey, mode, accountId) => {
  const r = await patchWorkflows(projectKey, mode);
  if (r.ok) {
    await saveProjectSettings(projectKey, { protected: mode === 'attach', workflows: r.workflows || [], by: accountId || null });
  }
  return r;
};

export const attachGate = (projectKey, accountId) => patchAndRecord(projectKey, 'attach', accountId);
export const detachGate = (projectKey, accountId) => patchAndRecord(projectKey, 'detach', accountId);
