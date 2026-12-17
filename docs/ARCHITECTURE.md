# Agent Foreman: how it is built

The [README](../README.md) says what Foreman does. This page is for reading the code.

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
  W->>W: Attack: sabotaged page (quoted text erased)
  W->>W: Attack: base build (informational)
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

## Forge modules

| Module | Used for |
| --- | --- |
| `jira:issuePanel` (×2) | The Done Contract panel (verdicts, one next step per criterion) and Proof Replay (the flip, the recording, the attacks, the timeline) |
| `jira:issueContext` | Live status in the work item sidebar (`BLOCKED · C1 HOLLOW`, `READY 1/1`) |
| `jira:workflowValidator` | The Done gate: refuses Done until every criterion is PROVEN, and fails closed |
| `jira:workflowCondition` | Optional, off by default: hides the Done transition from people while the gate would refuse it |
| `jira:customField` | **Proof**, a read-only field with the work item's verdict, for lists and boards |
| `jira:entityProperty` | JQL fields: `foremanState`, `foremanProven`, `foremanTotal`, `foremanCriteria`, `foremanUpdated` |
| `jira:projectPage` | Project tab: every Done Contract worst first, and Done items without a proof that could fail |
| `jira:dashboardGadget` | **Done, but not proven**: work items that reached Done without a test that could fail |
| `jira:adminPage` | Guided tour and Load demo, protected projects, search help, GitHub access, the attack suite |
| `automation:actionProvider` | Jira Automation actions **Check Foreman proof** and **Send back**: Foreman supplies the facts, the rule decides. Neither changes a verdict |
| `rovo:agent`, `rovo:skill`, `action` | The Rovo agent, its skill and actions |
| `rovo:mcp` | The seven agent tools over Atlassian MCP |
| `macro` (Confluence, optional) | Promise spec: a work item's promises as a document, each with its verdict |
| `scheduledTrigger` | Two. Every five minutes: new Foreman Verify runs become verdicts; a quiet pass reads one small record per watched item, never the contracts. Hourly: check the repos that proven criteria depend on |
| `preUninstall` | Takes the Done gate back out of every workflow Foreman added it to |

Scopes: `read:jira-work`, `write:jira-work`, `read:jira-user`, `manage:jira-configuration`, `storage:app`. `manage:jira-configuration` is the broad one: the app needs it to attach the Done gate to a project's workflows from the admin page. Nothing else uses it.

## Security model
- **Agents act as the person who connected them.** Every MCP and Rovo action first checks, through Jira, that the caller can see the work item, and can edit it for anything that writes. If Jira can't be asked, the action does nothing.
- **Agents ask, a person approves.** No Foreman tool for agents approves a test, changes a proof rule or moves an item past the gate.
- **GitHub tokens.** A Jira admin can store the site's own fine-grained token as a Forge secret; it never reaches the browser. The app's own token is used only for the demo repos.
- **Outside calls:** `api.github.com` and GitHub's artifact storage, nothing else.

## Agents over Atlassian MCP: a real answer

A real `check-done-ready` answer on the hollow demo item:


```json
{
  "summary": "FMN-52 is NOT ready: 0 of 1 proven (... 1 hollow ...).",
  "ready": false,
  "advice": [{
    "id": "C1",
    "state": "HOLLOW",
    "reasonCode": "HOLLOW_PAGE_TEXT_ERASED",
    "fixHint": "Your test passed even with '$80.00' erased from the page, so it never checked what the user sees. Assert it on the page, e.g. await expect(page.getByText(\"$80.00\")).toBeVisible(). A human must approve the stronger test in the Jira Done Contract panel before it counts; agents cannot approve tests.",
    "allowedNextTools": ["request-rerun", "rerun-status"]
  }]
}
```

## Code layout

| Path | What it is |
| --- | --- |
| `src/contract.js` | Done Contracts in Forge storage: criteria, evidence, test approval, versions |
| `src/verdicts.js`, `src/contractRows.js` | Verdicts and whether Done is allowed (pure) |
| `src/gate.js`, `src/gateLogic.js`, `src/workflows.js` | The Done gate and attaching it to a project's workflows |
| `src/verify/` | Reads Foreman Verify runs from GitHub: jobs, logs, blobs, attacks, recordings (`snap.js`), dispatch for Re-run |
| `src/actions.js`, `src/access.js`, `src/advice.js`, `src/activity.js` | Agent actions, their permission check, the fix advice, and the activity log |
| `src/githubToken.js` | Which GitHub token a call uses |
| `src/drift.js`, `src/driftSweep.js` | Done isn't forever: re-check when a dependency repo changes |
| `src/trials.js` | Try to fool Foreman |
| `src/attacks.js`, `scripts/attacks.mjs` | Try to cheat Foreman: the twelve-attack suite (admin page and `npm run attacks`) |
| `src/passport.js`, `src/samples.js` | Guided tour and Load demo |
| `src/policy.js`, `src/settings*.js` | Admin settings and contract templates |
| `src/frontend/` | UI Kit: panel, sidebar item, project tab, admin page, dashboard gadget |
| `src/replay/`, `static/replay/` | Proof Replay: the attack list, the flip between real and broken app, the recording and the timeline (Custom UI) |
| `src/spec/`, `static/spec/` | The Confluence Promise spec macro (Custom UI) |
| `src/generated/` | Committed, generated data for the demo: recordings of the demo runs (`demoSnaps.js`, from the saved CI artifacts) and stored GitHub answers for Load demo (`demoGithub.js`). `static/*/build` is the built Custom UI that Forge deploys. Both are committed so a fresh clone deploys without a build step. |
| `test/` | Unit tests (`node --test`) |

## Develop

```bash
npm ci
npm test         # unit tests
npm run lint
npm run attacks  # eleven of the twelve attacks, five using real CI runs (the twelfth needs Jira); no token needed, GITHUB_TOKEN reads job logs live
forge deploy -e development
forge install --site <site>.atlassian.net --product jira -e development
```
