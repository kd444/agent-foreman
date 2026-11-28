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

// ---- "Load the Foreman demo": one click for judges -------------------------------------------
// Builds the hero case on any site: the Done gate attached to the project, one password-reset work
// item whose criterion is bound to the real, human-approved Playwright test in the public demo repo,
// and the real Foreman Verify run where that test FAILED on the broken build. Nothing is faked:
// Foreman checks the run through the GitHub API exactly as it would for a team's own proof.
export const DEMO = {
  repo: 'kd444/foreman-demo-app',
  testPath: 'tests/foreman/C3.spec.ts',
  // Attempt 2 of the run on branch buggy-confirmation: the C3 test step failed (heading never shown).
  failingRunUrl: 'https://github.com/kd444/foreman-demo-app/actions/runs/43764139646',
  summary: '[Foreman demo] Password reset shows a confirmation',
  criteria: [
    // Must match the test file header exactly (Foreman checks the criterion hash).
    { text: "After entering an email and clicking Send reset link, the user sees 'Check your inbox' within 2 seconds", proofRule: 'build-green' },
    { text: 'Support has reviewed the reset email wording', proofRule: 'text' },
  ],
};

// deps are injected so the admin resolver can pass the real contract functions (and tests could fakes).
export const loadDemo = async (projectKey, actor, { attachGate, createContract: create, approveTest, addEvidence }) => {
  const steps = [];
  const gate = await attachGate(projectKey, actor.accountId);
  steps.push({ step: 'Attach the Done gate', ok: gate?.ok !== false, note: gate?.error || null });

  const client = api.asUser();
  const pRes = await client.requestJira(route`/rest/api/3/project/${projectKey}`, { headers: { Accept: 'application/json' } });
  if (pRes.status !== 200) return { ok: false, steps, error: `Could not read project ${projectKey} (HTTP ${pRes.status}).` };
  const project = await pRes.json();
  const type = pickType(project.issueTypes || [], 'Story');
  if (!type) return { ok: false, steps, error: 'Project has no issue types.' };
  const r = await createIssue(client, { project: { id: project.id }, issuetype: { id: type.id }, summary: DEMO.summary });
  if (r.status !== 201) {
    const msg = [...(r.body?.errorMessages || []), ...Object.values(r.body?.errors || {})].join(' ') || `HTTP ${r.status}`;
    return { ok: false, steps, error: `Creating the demo work item failed: ${msg.slice(0, 160)}` };
  }
  const key = r.body.key;
  steps.push({ step: `Create ${key}`, ok: true });

  const c = await create(key, DEMO.criteria, actor, null);
  steps.push({ step: 'Add the Done Contract', ok: !c?.error, note: c?.error || null });
  const a = await approveTest(key, 'C1', { repo: DEMO.repo, path: DEMO.testPath, ref: 'main' }, actor);
  steps.push({ step: 'Pin the approved Playwright test (blob SHA)', ok: !a?.error, note: a?.error || null });
  const e = await addEvidence(key, 'C1', { url: DEMO.failingRunUrl }, actor);
  const verdict = e?.verification?.status || null;
  steps.push({ step: 'Attach the real Foreman Verify run', ok: !e?.error, note: e?.error || (verdict ? `Foreman says: ${verdict}` : null) });
  return { ok: steps.every((s) => s.ok), key, steps };
};
