# Agent Foreman

**Done means proven: by a test that could have failed.**

AI agents can mark Jira work Done. Agent Foreman makes them prove it. Each work item gets a **Done Contract**: acceptance criteria, each bound to a test a person approved, pinned by its git blob SHA. A Jira workflow validator blocks Done until every criterion is PROVEN, and it fails closed.

Before Foreman trusts a passing test, it attacks the proof. The **Foreman Verify** workflow reruns the test with the promise broken: the quoted text erased from the page, or the promised value changed in the API's answer. A test that still passes never checked the promise, so the proof is **HOLLOW** and Done stays blocked. Proofs that depend on another repo turn **STALE** when it changes. No LLM decides a verdict.

![Foreman reruns the agent's test on a page where "$80.00" can never appear. It still passes, so the proof is HOLLOW.](docs/images/hollow.gif)

**Judges:** start at [JUDGES.md](JUDGES.md). The public judge guide lives in the [foreman-demo-app README](https://github.com/kd444/foreman-demo-app) ("For judges").

## Security model
- **Agents act as the person who connected them.** Every MCP and Rovo action first checks, through Jira, that the caller can see the work item, and can edit it for anything that writes. If Jira can't be asked, the action does nothing.
- **Agents can ask, not approve.** No agent tool approves a test, changes a proof rule or moves an item to Done past the gate. A person does those in the Done Contract panel.
- **GitHub tokens.** A Jira admin can store the site's own fine-grained token as a Forge secret; it never reaches the browser. The app's own token is used only for its demo repos.

## Architecture

### High level

```mermaid
flowchart LR
  dev["Coding agent<br/>(Claude Code, Rovo Dev, …)"] -->|pushes code| gha
  dev -->|"asks: is it ready?<br/>(Atlassian MCP)"| actions
  subgraph forge["Agent Foreman (Forge app in Jira)"]
    panel["Done Contract panel<br/>+ sidebar lozenge"]
    gate["Workflow validator<br/>(Done gate, fail-closed)"]
    rovo["Rovo agent"]
    actions["Actions / MCP tools<br/>get-contract · check-done-ready<br/>submit-evidence"]
    verify["Verifier<br/>(reads runs via GitHub API)"]
    kvs[("Forge storage<br/>contracts · approvals · evidence")]
    panel --> kvs
    gate --> kvs
    rovo --> actions --> kvs
    verify --> kvs
  end
  reviewer["Human reviewer"] -->|approves test, pins blob| panel
  gha["GitHub Actions<br/>Foreman Verify"] -->|"run, jobs, logs, blobs"| verify
  gha -->|artifacts| evidence[("Screenshot · video · trace")]
```

### What happens when proof is added

```mermaid
sequenceDiagram
  autonumber
  participant J as Jira (Done Contract panel / MCP)
  participant F as Foreman verifier (Forge)
  participant G as GitHub API
  participant W as Foreman Verify job (CI)
  W->>W: Run approved test on the agent's commit
  W->>W: Counter-take: sabotaged page (quoted text erased)
  W->>W: Counter-take: base build (informational)
  W->>W: Integrity check, upload screenshot/video/trace
  J->>F: Add proof: run URL for criterion C1
  F->>G: Run → workflow is Foreman Verify?
  F->>G: Job "verify C1 criterion:<hash12>" matches current criterion text?
  F->>G: Test file blob at run commit == approved blob?
  F->>G: Protected Foreman files unchanged vs main?
  F->>G: Step conclusions + log markers (FOREMAN-HOLLOW, …)
  F-->>J: PROVEN · HOLLOW · REJECTED · UNVERIFIED (with the reason)
  J->>J: Done gate allows Done only when every criterion is PROVEN
```

## Where the evidence is

Each verdict links a real GitHub Actions run, and each run keeps the Playwright screenshot, video and trace as an artifact. The [foreman-demo-app README](https://github.com/kd444/foreman-demo-app#where-the-evidence-is) walks the path with screenshots: the Jira panel, then the CI run, then the artifact, then `npx playwright show-report`.

| HOLLOW | REJECTED | PROVEN |
| --- | --- | --- |
| ![HOLLOW](docs/images/jira-hollow.png) | ![REJECTED](docs/images/jira-rejected.png) | ![PROVEN](docs/images/jira-proven.png) |

**Proof Reel** plays inside the ticket: Foreman Verify stacks Playwright's two recordings of the approved test (real page | quoted text erased) into a small looping WebP (`foreman/proof-reel.mjs` in the demo app). **Show still frames** shows the stills. Both come from the run's CI artifact (`src/verify/snap.js`) and are saved, so they outlive GitHub's 30-day retention. The demo runs' reels are rebuilt by the same script from their saved artifacts (`scripts/build-snaps.mjs`).

| HOLLOW | PROVEN |
| --- | --- |
| ![Proof frames, HOLLOW](docs/images/proof-snap-hollow.png) | ![Proof frames, PROVEN](docs/images/proof-snap-proven.png) |

![Playwright report from CI, with the failing assertion and the screenshot at $100.00](docs/images/ci-report-failure.png)

## Layout

| Path | What it is |
| --- | --- |
| `manifest.yml` | Forge modules: issue panel, issue sidebar context, admin page, workflow validator, Rovo agent, actions, `rovo:mcp` |
| `src/contract.js` | Done Contract storage (Forge KVS), evidence, test approval, criterion versions / staleness |
| `src/readiness.js` | Pure readiness logic: verdicts, gate message |
| `src/gate.js`, `src/gateLogic.js` | The Done gate (`jira:workflowValidator`), fail-closed on read errors |
| `src/verify/` | Evidence verification, including Foreman Verify run parsing and Hollow Proof counter-takes |
| `src/verify/snap.js`, `src/snaps/` | Proof frames and Proof Reel: frames from the run's CI artifact, cropped and saved; bundled copies for the demo runs |
| `src/actions.js` | Rovo / MCP actions: get-contract, check-done-ready, submit-evidence, request-rerun, rerun-status, challenge-criterion, edit-criterion (text only), move-to-done. Each checks the caller's Jira permissions first (`src/access.js`). |
| `src/contextStatus.js` | Live lozenge for the issue sidebar item (e.g. `BLOCKED · C1 HOLLOW`, `READY 1/1`) |
| `src/samples.js` | Admin sample data; `loadDemo` attaches the gate and creates the SAVE20 and password-reset demo items |
| `src/workflows.js` | Attach / detach / inspect the Done gate on a project's workflows |
| `src/frontend/index.jsx` | UI Kit Done Contract panel |
| `src/frontend/context.jsx` | Compact Done Contract summary in the issue sidebar |
| `src/frontend/admin.jsx` | Admin page (settings, Sample data → Load demo, Search) |
| `src/drift.js`, `src/driftSweep.js` | Done isn't forever: compare proven criteria with later commits of repos they depend on (hourly) |
| `src/verify/snap.js` | Proof frames and Proof Reel from the run's CI artifact |
| `test/` | Unit tests (`node --test`) |

## Forge modules and permissions

| Module | Used for |
| --- | --- |
| `jira:issuePanel` | Done Contract panel: criteria, verdicts, Proof Reel, Approve test, Re-run, Try to fool Foreman |
| `jira:issueContext` | Live status in the issue sidebar (`BLOCKED · C1 HOLLOW`, `READY 1/1`) |
| `jira:workflowValidator` | The Done gate (fail-closed) |
| `jira:entityProperty` | JQL fields: `foremanState`, `foremanProven`, `foremanTotal`, `foremanCriteria`, `foremanUpdated` |
| `jira:projectPage` | The Agent Foreman project tab: every Done Contract worst first, verdict tiles, Done-but-not-proven, guided tour, Proof Reel per item |
| `jira:adminPage` | Guided tour (Load demo + guided stops), Protect projects, Search help, GitHub access (per-site token) |
| `rovo:agent` + actions | Agent Foreman in Rovo (the MCP tools plus challenge, reword and move-to-Done; none can approve a test) |
| `rovo:mcp` | `get-contract`, `check-done-ready` (with fix advice), `request-rerun`, `rerun-status`, `submit-evidence` over Atlassian MCP |
| `rovo:skill` | `foreman-prove-it`: the ask, fix, re-run, never-approve loop for the Rovo agent |
| `scheduledTrigger` | Hourly dependency check (Done isn't forever) |

Scopes: `read:jira-work`, `write:jira-work`, `read:jira-user`, `manage:jira-configuration`, `storage:app`.

External calls: `api.github.com` and `*.blob.core.windows.net` (GitHub's artifact and log storage). These are the only ones.

## States

- **PROVEN**: the approved test passed, and the sabotage counter-take made it fail on an assertion
- **HOLLOW**: the test passed, and still passed with the criterion's quoted text erased from the page. Done is blocked.
- **REJECTED** — the approved test failed; the reason is stored
- **STALE**: the proof no longer covers the current promise. Either the criterion changed, a different test was approved, or a repo the criterion depends on changed since the proof ran
- **NO PROOF** — nothing attached yet
- **UNVERIFIED** — proof attached but could not be checked
- **CHALLENGED** — a human reviewer challenged the proof in Jira

## Secrets

Secrets live in `.env` (gitignored). Copy `.env.example` and fill it in. Never commit `.env`.

## Run and deploy

Unit tests (104 tests, all passing):

```bash
npm test
```

Forge CLI. Two environments: `development` for testing, `production` for the shared install judges use.

```bash
source ~/.nvm/nvm.sh && nvm use 24
forge deploy -e development
forge install --site <site>.atlassian.net --product jira -e development
forge deploy -e production
```
