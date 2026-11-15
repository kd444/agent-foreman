// "Create sample issues" for the admin page: 3 work items with Done Contracts, created as the admin.
import api, { route } from '@forge/api';
import { createContract } from './contract.js';
import { templateForIssueType } from './settingsModel.js';

const pickType = (types, wanted) =>
  types.find((t) => t.name.toLowerCase() === wanted.toLowerCase()) || types.find((t) => !t.subtask && t.name !== 'Epic') || types[0];

const SAMPLES = [
  { summary: '[Foreman sample] Add rate limiting to the public API', type: 'Story', agent: true },
  { summary: '[Foreman sample] Fix crash when saving an empty form', type: 'Bug', agent: true },
  {
    summary: '[Foreman sample] Update the onboarding checklist',
    type: 'Task',
    agent: false,
    criteria: [
      { text: 'Checklist reviewed by the team lead', proofRule: 'text' },
      { text: 'Link to the updated checklist page', proofRule: 'doc-link' },
    ],
  },
];

const createIssue = async (client, fields) => {
  const res = await client.requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
};

// The admin page creates as the admin (asUser). The test web trigger has no user, so it passes asApp.
export const createSampleIssues = async (projectKey, settings, actor, { asApp = false } = {}) => {
  const client = asApp ? api.asApp() : api.asUser();
  const pRes = await client.requestJira(route`/rest/api/3/project/${projectKey}`, { headers: { Accept: 'application/json' } });
  if (pRes.status !== 200) return { ok: false, error: `Could not read project ${projectKey} (HTTP ${pRes.status}).` };
  const project = await pRes.json();
  const types = project.issueTypes || [];
  const created = [];
  const notes = [];
  for (const s of SAMPLES) {
    const type = pickType(types, s.type);
    if (!type) return { ok: false, error: 'Project has no issue types.' };
    const fields = { project: { id: project.id }, issuetype: { id: type.id }, summary: s.summary };
    if (s.agent) fields.labels = [settings.policy.agentLabel];
    let r = await createIssue(client, fields);
    if (r.status === 400 && r.body?.errors?.labels) {
      // Labels not on the create screen: create without and say so.
      delete fields.labels;
      r = await createIssue(client, fields);
      notes.push(`${s.type}: labels field not available, created without "${settings.policy.agentLabel}"`);
    }
    if (r.status !== 201) {
      const msg = [...(r.body?.errorMessages || []), ...Object.values(r.body?.errors || {})].join(' ') || `HTTP ${r.status}`;
      return { ok: false, created, error: `Creating "${s.summary}" failed: ${msg.slice(0, 160)}` };
    }
    const tpl = templateForIssueType(settings.templates, type.name) || templateForIssueType(settings.templates, s.type);
    const criteria = s.criteria || tpl?.criteria || settings.templates[0]?.criteria || [];
    const c = await createContract(r.body.key, criteria, actor, s.criteria ? null : tpl?.id || null);
    created.push({ key: r.body.key, type: type.name, agentWork: Boolean(fields.labels), criteria: criteria.length, contract: c.ok ? 'created' : c.error });
  }
  return { ok: true, created, notes };
};
