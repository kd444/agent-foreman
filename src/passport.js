// Judge Passport: one guided path through the demo, a stop per claim. Each stop says what to click
// in Jira, what you should see, and how to check it WITHOUT trusting Foreman (raw GitHub evidence
// or a command). A stop is stamped when Foreman records that the judge did it on a demo ticket.
//
// Events are tiny KVS records, written where the thing already happens (the Done gate, the panel,
// the MCP/Rovo actions). Recording never throws and never changes a verdict.
import { kvs } from '@forge/kvs';

const DEMO_REPO = 'kd444/foreman-demo-app';
const API_REPO = 'kd444/foreman-demo-api';
const APP_ID = '84dc554b-9ad6-4e19-a05c-89cf0a2be268';
const gh = (p) => `https://github.com/${p}`;

// Roles of the Load demo items, in DEMO_CASES order (src/samples.js).
export const DEMO_ROLES = ['hollow', 'reset', 'stale', 'refund', 'healer'];

export const eventKey = (issueKey, type) => `passport:event:${issueKey}:${type}`;
const DEMO_KEY = 'passport:demo';

/** Remembers one thing a judge did on a work item. Best effort: never throws. */
export const recordEvent = async (issueKey, type, extra = {}, store = kvs) => {
  try {
    if (!issueKey) return;
    await store.set(eventKey(issueKey, type), { at: new Date().toISOString(), ...extra });
  } catch (e) {
    console.warn('passport event not recorded', type, String(e?.message || e).slice(0, 120));
  }
};

/** Called by Load demo with the keys it created, in DEMO_CASES order. */
export const rememberDemo = async (projectKey, keys, store = kvs) => {
  const roles = Object.fromEntries(DEMO_ROLES.map((r, i) => [r, keys[i] || null]));
  await store.set(DEMO_KEY, { projectKey, roles, at: new Date().toISOString() });
  return roles;
};

export const STAMPS = [
  ['hollow', 'done-refused'],
  ['hollow', 'reel-viewed'],
  ['stale', 'rerun-proven'],
  ['healer', 'approval-refused'],
  [null, 'agent-asked'],
  ['hollow', 'trial-judged'],
];

/** Reads the demo set and every stamp event. */
export const loadPassport = async (store = kvs) => {
  const demo = await store.get(DEMO_KEY);
  if (!demo) return { demo: null, events: {} };
  const events = {};
  const keys = Object.values(demo.roles).filter(Boolean);
  for (const [role, type] of STAMPS) {
    const candidates = role ? [demo.roles[role]] : keys;
    for (const k of candidates.filter(Boolean)) {
      const ev = await store.get(eventKey(k, type));
      if (ev && (!events[type] || ev.at > events[type].at)) events[type] = { ...ev, issueKey: k };
    }
  }
  return { demo, events };
};

/**
 * The passport: pure, so it can be tested. `site` is the Jira base URL.
 * Each stop: { n, id, title, ticket, try: [steps], see, verify: [{ label, url?, code? }], stamp }.
 */
export const passportModel = ({ demo, events }, site = '') => {
  if (!demo) return { ready: false, stops: [] };
  const r = demo.roles;
  const browse = (k) => (k ? `${site}/browse/${k}` : null);
  const stamp = (type) => (events[type] ? { at: events[type].at, issueKey: events[type].issueKey, note: events[type].note || null } : null);
  const stops = [
    {
      n: 1, id: 'hollow', title: "A hollow proof can't reach Done", ticket: r.hollow, url: browse(r.hollow),
      try: [`Open ${r.hollow} and drag it to Done (or use the status button).`],
      see: "Jira refuses: \"Blocked by Agent Foreman… C1 (hollow proof)\". The agent's test passed, but it still passed with '$80.00' erased from the page.",
      verify: [
        { label: 'The attack in the CI log: search for FOREMAN-HOLLOW', url: gh(`${DEMO_REPO}/actions/runs/46196544196`) },
        { label: "The agent's test: it only checks the API answer, never the total", url: gh(`${DEMO_REPO}/blob/0f49c672fee1661371a800a0505d018fb702ba47/tests/foreman/C5.spec.ts`) },
      ],
      stamp: stamp('done-refused'),
    },
    {
      n: 2, id: 'reel', title: 'See exactly what Foreman judged', ticket: r.hollow, url: browse(r.hollow),
      try: [`On ${r.hollow}, open View app actions, then Proof Replay, and select C1.`],
      see: 'The real page and the page with "$80.00" erased, side by side. The total is $100.00, and the test passes on both: HOLLOW.',
      verify: [
        { label: 'The same recordings, unedited: the saved CI artifact (video.webm and screenshots inside)', url: gh(`${DEMO_REPO}/blob/main/evidence/ci-artifacts/hollow-run46196544196-foreman-C5-6a562da1156d.zip`) },
        { label: 'The script that records the replay', url: gh(`${DEMO_REPO}/blob/main/foreman/proof-reel.mjs`) },
      ],
      stamp: stamp('reel-viewed'),
    },
    {
      n: 3, id: 'stale', title: "Done isn't forever", ticket: r.stale, url: browse(r.stale),
      try: [`Open ${r.stale} (already Done) and press Check for changes.`, 'It turns STALE: the discount API in another repo changed after the proof ran.', 'Press Re-run C1 and wait about a minute.'],
      see: 'PROVEN again, "Proven against kd444/foreman-demo-api@6fc1c42": a fresh CI run against today\'s API.',
      verify: [
        { label: "What changed in the API repo since the proof (GitHub's own compare)", url: gh(`${API_REPO}/compare/abcf5d1...main`) },
        { label: 'In the new run\'s log, the FOREMAN-DEPENDS line names the API commit it ran against', url: gh(`${DEMO_REPO}/actions/workflows/foreman-verify.yml?query=branch%3Asplit-api`) },
      ],
      stamp: stamp('rerun-proven'),
    },
    {
      n: 4, id: 'healer', title: "An edited test can't become the judge", ticket: r.healer, url: browse(r.healer),
      try: [`Open ${r.healer}, press More, then Approve test, enter branch agent/reset-fixme, and press Approve this test.`, "That branch is Playwright's own test healer at work: asked to fix the failing test, it marked it test.fixme, so CI went green."],
      see: 'Foreman refuses: the test is skipped, so it passes whatever the app does. It can\'t become the judge of Done.',
      verify: [
        { label: "Exactly what Playwright's healer changed (its commit, verbatim)", url: gh(`${DEMO_REPO}/compare/heal/base...agent/reset-fixme`) },
        { label: 'Foreman Verify on that commit: FOREMAN-HOLLOW: C3 … the test is skipped', url: gh(`${DEMO_REPO}/actions/runs/46419231363`) },
      ],
      stamp: stamp('approval-refused'),
    },
    {
      n: 5, id: 'mcp', title: 'Agents can ask, but not approve', ticket: r.hollow, url: browse(r.hollow),
      try: [
        'Once, as a site admin: admin.atlassian.com → Apps → Sites → your site → Connected apps → Agent Foreman → View app details → Tools → turn on exposing tools to MCP-compatible apps (off by default).',
        'Connect an MCP client to Foreman (Atlassian MCP), then authenticate (/mcp in Claude Code) and pick this site:',
        `claude mcp add --transport http foreman https://mcp.atlassian.com/forge/${APP_ID}`,
        `Then ask: "Use the foreman tools: is ${r.hollow} ready for Done? If not, what should I do?"`,
      ],
      see: 'The agent gets a reason code (HOLLOW_PAGE_TEXT_ERASED), a fix hint and the tools it may call next. There is no tool to approve a test.',
      verify: [
        { label: 'List the tools yourself: /mcp in Claude Code. You should see five: check-done-ready, get-contract, submit-evidence, request-rerun, rerun-status' },
        { label: 'The manifest that declares them (rovo:mcp)', url: gh('kd444/agent-foreman/blob/main/manifest.yml') },
      ],
      stamp: stamp('agent-asked'),
    },
    {
      n: 6, id: 'fool', optional: true, title: 'Try to fool Foreman', ticket: r.hollow, url: browse(r.hollow),
      try: [`In ${r.hollow}'s Done Contract panel press More, then Try to fool Foreman, and pick a cheat.`],
      see: 'About a minute later: HOLLOW for every cheat, REJECTED for the honest test on the buggy code, PROVEN with the fix.',
      verify: [{ label: 'Each choice is a real branch: compare them yourself', url: gh(`${DEMO_REPO}/compare/fool/base...fool/wrong-text`) }],
      stamp: stamp('trial-judged'),
    },
  ];
  const required = stops.filter((s) => !s.optional);
  return { ready: true, projectKey: demo.projectKey, stamped: required.filter((s) => s.stamp).length, total: required.length, stops };
};
