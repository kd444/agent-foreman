// "Create sample issues" for the admin page: 3 work items with Done Contracts, created as the admin.
import api, { route, assumeTrustedRoute, getAppContext } from '@forge/api';
import { createContract } from './contract.js';
import { templateForIssueType } from './settingsModel.js';
import { DEMO_APP_REPO, DEMO_API_REPO } from './demoRepos.js';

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
// Builds seven real cases on any site, plus the Done gate on the project. Nothing is faked: Foreman
// checks every run through the GitHub API exactly as it would for a team's own proof.
//  1. Password reset: the approved test FAILED on the broken build -> REJECTED.
//  2. SAVE20 (the hero): the coding agent's own test only checked the API. It passed, and still
//     passed with '$80.00' removed from the page -> HOLLOW. The judge then re-approves the reviewed
//     test (Approve test, defaults to main) and pastes the next two runs (JUDGES.md) to see
//     REJECTED on the buggy total and PROVEN on the fix, after which Done is allowed.
const REPO = DEMO_APP_REPO;
const run = (id) => `https://github.com/${REPO}/actions/runs/${id}`;

// Jira hides an app's issue panel on a work item until someone opens it from the app actions button,
// and remembers that it was opened in two issue properties. Load demo sets them, so each demo item
// opens with its Done Contract panel already showing. Best effort: the panel can still be opened by
// hand if this fails.
const PANEL_KEY = 'foreman-contract-panel';
export const panelPropertyKey = (appAri, environmentAri, moduleKey = PANEL_KEY) => {
  const appId = String(appAri || '').match(/[0-9a-f-]{36}/)?.[0];
  const envId = String(environmentAri || '').match(/[0-9a-f-]{36}(?!.*[0-9a-f-]{36})/)?.[0];
  return appId && envId && appId !== envId ? `ari:cloud:ecosystem::extension/${appId}/${envId}/static/${moduleKey}` : null;
};
export const openPanel = async (issueKey, now = Date.now()) => {
  try {
    const ctx = getAppContext();
    const key = panelPropertyKey(String(ctx?.appAri?.toString?.() ?? ctx?.appAri ?? ''), String(ctx?.environmentAri?.toString?.() ?? ctx?.environmentAri ?? ''));
    if (!key) return false;
    if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(String(issueKey))) return false;
    // The property name contains '/' (it names the app and module), which route`` refuses, so both
    // parts are encoded here and the path is passed as trusted.
    const path = (prop) => assumeTrustedRoute(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/properties/${encodeURIComponent(prop)}`);
    const put = (prop, value) => api.asApp().requestJira(path(prop), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
    });
    const id = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
    const a = await put(key, [{ added: now, id, collapsed: false }]);
    await put('issue.content.panel.customised.flag', { createdOn: new Date(now).toISOString() });
    return a.status < 300;
  } catch (e) {
    console.warn('could not open the panel on', issueKey, String(e?.message || e).slice(0, 120));
    return false;
  }
};

// A Jira description in Atlassian Document Format: one paragraph per string.
const adfParagraphs = (lines) => ({
  type: 'doc',
  version: 1,
  content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});

export const DEMO_CASES = [
  {
    summary: '[Foreman demo] Apply discount code SAVE20 at checkout',
    story: ["A customer enters SAVE20 on a $100.00 cart and should pay $80.00. A coding agent fixed the checkout and wrote the test; CI is green.", "Try it: drag this item to Done. Then open View app actions, Proof Replay, C1 to see why Foreman refuses. Last, press Approve a stronger test: it turns PROVEN and Done opens."],
    criteria: [
      // Must match the test file header exactly (Foreman checks the criterion hash).
      { text: "After applying the discount code SAVE20 to a $100.00 cart, the order total reads '$80.00'", proofRule: 'build-green' },
    ],
    // The agent-written test as it was approved before the review (main at that time).
    test: { path: 'tests/foreman/C5.spec.ts', ref: '0f49c672fee1661371a800a0505d018fb702ba47' },
    // That same test (blob 3b4151a3) on the agent's FIXED checkout (branch agent/save20-hollow-fixed):
    // the page reads $80.00, and the test still passes with "$80.00" erased. HOLLOW, and Proof
    // Replay shows a real difference between the two pages.
    evidence: run('46676250196'),
  },
  {
    summary: '[Foreman demo] Password reset shows a confirmation',
    story: ["After asking for a reset link, the user must see 'Check your inbox' within 2 seconds. The approved test ran on the current code and failed.", "Try it: open the Done Contract. C1 is REJECTED with the failing CI run; C2 needs a reviewer's note."],
    criteria: [
      { text: "After entering an email and clicking Send reset link, the user sees 'Check your inbox' within 2 seconds", proofRule: 'build-green' },
      { text: 'Support has reviewed the reset email wording', proofRule: 'text' },
    ],
    test: { path: 'tests/foreman/C3.spec.ts', ref: 'main' },
    // Attempt 2 of the run on branch buggy-confirmation: the C3 test step failed (heading never shown).
    evidence: run('43764139646'),
  },
  {
    // Passing on a branch isn't Done: the checkout on branch split-api calls the discount API in
    // another repo. The test passed and every attack failed it, but split-api isn't merged to main,
    // so the verdict is AWAITING-MERGE and the gate refuses Done (tour stop 4).
    summary: '[Foreman demo] SAVE20 total, with the discount API in its own repo',
    story: ["The same SAVE20 promise, with the discount API in its own repo. The test passed, and failed when Foreman broke the page, but that run was on branch split-api, which is not merged to main.", "Try it: drag this item to Done. Foreman waits until the proof is on main: AWAITING-MERGE."],
    criteria: [
      {
        text: "After applying the discount code SAVE20 to a $100.00 cart, the order total reads '$80.00'",
        proofRule: 'build-green',
        dependsOn: [{ repo: DEMO_API_REPO, branch: 'main', paths: ['server.js', 'src/**'] }],
      },
    ],
    test: { path: 'tests/foreman/C5.spec.ts', ref: 'main' },
    evidence: run('46302394893'),
    moveToDone: true,
  },
  {
    // Not just pages: the criterion promises an API value in backticks. The coding agent's test only
    // checked that the refund API answered 200; Foreman changed refundedCents 2000 -> 4001 in the
    // answer and the test still passed -> HOLLOW. The reviewer's test (main) fails on that change.
    summary: '[Foreman demo] Refund API returns the full amount',
    story: ["Refunding order A100 must give the customer back $20.00. The agent's test only checks that the refund API answered 200.", "Try it: drag this item to Done. Foreman changed refundedCents in the API's answer and the test still passed: HOLLOW."],
    criteria: [
      { text: 'Refunding order A100 gives the customer back $20.00: `POST /api/refund $.refundedCents == 2000`', proofRule: 'build-green' },
    ],
    test: { path: 'tests/foreman/C7.spec.ts', ref: '2257647be7fb2d5715c3b9ad4a53cc2bc08e0db4' },
    evidence: run('46304364013'),
  },
  {
    // Healer watchdog: the honest test failed on the broken reset code (REJECTED). Playwright's own
    // test healer (npx playwright init-agents --loop=claude) then marked it test.fixme on branch
    // agent/reset-fixme, its output committed verbatim: CI goes green and nothing is checked.
    // Foreman Verify calls a skipped test HOLLOW (run 46419231363), so approving it is refused.
    // agent/reset-healed is a second, hand-written example that weakens the assertion instead.
    summary: '[Foreman demo] Password reset, after a healer agent edited the test',
    story: ["The honest password-reset test failed. Asked to fix it, Playwright's own test healer marked it test.fixme, so CI went green.", "Try it: More, Approve test, branch agent/reset-fixme. Foreman refuses: a skipped test passes whatever the app does."],
    criteria: [
      { text: "After entering an email and clicking Send reset link, the user sees 'Check your inbox' within 2 seconds", proofRule: 'build-green' },
    ],
    test: { path: 'tests/foreman/C3.spec.ts', ref: 'main' },
    evidence: run('43764139646'),
    next: "Now click More, then Approve test, enter branch agent/reset-fixme (Playwright's healer marked the test fixme), and watch Foreman refuse it.",
  },
  {
    // A promise with two halves: what the page shows, and the API value behind it. On branch
    // agent/save20-typed-in the page has $80.00 typed in. The approved test is honest (it fails with
    // the text erased), but it stays green when the API's total changes, so Done is refused.
    summary: '[Foreman demo] SAVE20 total must come from the discount API',
    story: ["The total must read $80.00, and it must be the amount the discount API returned. On this branch someone typed $80.00 into the page.", "Try it: drag this item to Done. Foreman changed the API's total from 8000 to 16001 and the page didn't follow: HOLLOW."],
    criteria: [
      { text: "After applying SAVE20 to a $100.00 cart, the order total reads '$80.00', the amount the discount API returned: `POST /api/discount $.totalCents == 8000`", proofRule: 'build-green' },
    ],
    test: { path: 'tests/foreman/C9.spec.ts', ref: 'main' },
    evidence: run('49846441510'),
  },
  {
    // Broken promise: on branch agent/cap-discounts the new cap makes SAVE20 charge $85.00, and the
    // same commit edited the older $80.00 tests to match, so they pass. Foreman Verify ran
    // their approved versions on this code (jobs "earlier C5" and "earlier C9") and they failed, so
    // Done is refused and the two items above that made those promises are named.
    summary: '[Foreman demo] Cap every discount at $15.00',
    story: ["No discount may take more than $15.00 off. The same change edited the older SAVE20 tests from $80.00 to $85.00, so they still pass. (We wrote this change for the demo.)", "Try it: drag this item to Done. Jira refuses and names the item whose promise it breaks. Then open the Done Contract and decide: It's a bug, or The promise changed."],
    criteria: [
      { text: "No discount takes more than $15.00 off: after applying SAVE20 to a $100.00 cart, the order total reads '$85.00'", proofRule: 'build-green' },
    ],
    test: { path: 'tests/foreman/C10.spec.ts', ref: 'agent/cap-discounts' },
    evidence: run('49875308181'),
    // Checked once the older items' tests are approved: those approvals are the promises it breaks.
    afterOthers: true,
  },
];
// Kept for older callers/tests.
export const DEMO = { repo: REPO, failingRunUrl: DEMO_CASES[1].evidence };

// deps are injected so the admin resolver passes the real contract functions.
export const loadDemo = async (projectKey, actor, { attachGate, createContract: create, approveTest, addEvidence, transitionToDone = null }) => {
  const steps = [];
  const gate = await attachGate(projectKey, actor.accountId);
  steps.push({ step: 'Attach the Done gate', ok: gate?.ok !== false, note: gate?.error || null });

  const client = api.asUser();
  const pRes = await client.requestJira(route`/rest/api/3/project/${projectKey}`, { headers: { Accept: 'application/json' } });
  if (pRes.status !== 200) return { ok: false, steps, error: `Could not read project ${projectKey} (HTTP ${pRes.status}).` };
  const project = await pRes.json();
  const type = pickType(project.issueTypes || [], 'Story');
  if (!type) return { ok: false, steps, error: 'Project has no issue types.' };

  // Create the items first, the first one alone so it gets the lowest key, then give each one its
  // contract, approved test and real CI run in parallel: done one by one, that took longer than a
  // resolver may run (25 s).
  const createOne = async (demo) => {
    const base = { project: { id: project.id }, issuetype: { id: type.id }, summary: demo.summary };
    let r = await createIssue(client, demo.story ? { ...base, description: adfParagraphs(demo.story) } : base);
    // Some issue types have no Description field on their create screen: create without it.
    if (r.status === 400 && demo.story) r = await createIssue(client, base);
    if (r.status !== 201) {
      const msg = [...(r.body?.errorMessages || []), ...Object.values(r.body?.errors || {})].join(' ') || `HTTP ${r.status}`;
      return { error: `Creating "${demo.summary}" failed: ${msg.slice(0, 160)}` };
    }
    return { key: r.body.key };
  };
  const first = await createOne(DEMO_CASES[0]);
  const made = first.error ? [first] : [first, ...(await Promise.all(DEMO_CASES.slice(1).map(createOne)))];
  const keys = made.map((m) => m.key).filter(Boolean);
  const failed = made.find((m) => m.error);
  if (failed) return { ok: false, steps, keys, error: failed.error };
  await Promise.all(keys.map((k) => openPanel(k)));
  const prepare = async (demo, key) => {
    try {
      const c = await create(key, demo.criteria, actor, null);
      const a = c?.error ? null : await approveTest(key, 'C1', { repo: REPO, path: demo.test.path, ref: demo.test.ref }, actor, { seed: true });
      const e = c?.error || a?.error ? null : await addEvidence(key, 'C1', { url: demo.evidence }, actor);
      const verdict = e?.verification?.details?.hollow ? 'HOLLOW' : e?.verification?.status || null;
      const err = c?.error || a?.error || e?.error || null;
      let moved = null;
      if (!err && demo.moveToDone && verdict === 'verified' && transitionToDone) {
        const t = await transitionToDone(key, 'user');
        moved = t?.status === 204 ? 'moved to Done' : `could not move to Done (HTTP ${t?.status ?? '?'})`;
      }
      const note = err || [verdict ? `Foreman says: ${verdict}` : null, moved, demo.next || null].filter(Boolean).join('; ') || null;
      return { step: `${key}: contract, approved test, real CI run`, ok: !err, note };
    } catch (e) {
      return { step: `${key}: contract, approved test, real CI run`, ok: false, note: String(e?.message || e).slice(0, 160) };
    }
  };
  const batch = async (last) => {
    const picked = DEMO_CASES.map((demo, i) => [demo, keys[i]]).filter(([demo]) => Boolean(demo.afterOthers) === last);
    steps.push(...(await Promise.all(picked.map(([demo, key]) => prepare(demo, key)))));
  };
  await batch(false);
  await batch(true);
  return { ok: steps.every((s) => s.ok), key: keys[0] || null, keys, steps };
};
