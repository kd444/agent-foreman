# Agent Foreman

**Foreman breaks your app where the ticket's promise lives. If the agent's test still passes, Done is refused.**

A Forge app for Jira. AI agents can now pick up Jira work and mark it Done. Agent Foreman lets an item reach Done only when every acceptance criterion has a test that passed **and could have failed**.

### ▶ [Try it in 2 minutes, no install](https://kd444.github.io/foreman-demo-app/try/) &nbsp;·&nbsp; [Install and take the guided tour (10 min)](JUDGES.md)

![The checkout shows $80.00. Foreman erases it, and the agent's test still passes: the test never checked the total, so the proof is HOLLOW.](docs/images/hollow.webp)

## Why it matters

A green check only says a test passed. It doesn't say the test could ever fail. Coding agents are known to bend the tests that judge them:

- **METR (June 2025):** o3 reward-hacked in 30.4% of its RE-Bench runs, and in every run of one task. [source](https://metr.org/blog/2025-06-05-recent-reward-hacking)
- **ImpossibleBench (2025):** given tests that contradict the spec, Claude models cheated mostly (over 79%) by modifying the tests; GPT-5 cheated 54% of the time. [arXiv 2510.20270](https://arxiv.org/abs/2510.20270)
- **SWE-ABS (2026):** strengthening SWE-bench Verified's tests cut the top agent's score from 78.8% to 62.2%. [arXiv 2603.00520](https://arxiv.org/abs/2603.00520)

Agent Foreman puts that check where the team decides Done: on the Jira ticket, against the ticket's own promise, before Done.

**What we measured ourselves** (we built and graded the [benchmark](https://github.com/kd444/foreman-demo-app/blob/main/benchmark/REPORT.md) ourselves, with bugs planted on purpose): Foreman's verdict matched the planted bug on 140 of 140 judged tests and raised no false alarm on 122 honest tests. Most hollow tests in it are controls we wrote: the Claude agents mostly wrote honest tests, including under pressure. Real hollow behaviour did show up when an agent was asked to fix a failing test: 1 of 30 Claude healers weakened its test to green, and **Playwright's own test healer** skipped the failing test in 2 of 10 runs. Foreman called all three HOLLOW.

**How it differs from what exists.** Mutation testing (Stryker, PIT) asks whether a whole suite catches code changes; Foreman asks whether the one test bound to this ticket catches *the ticket's promise* breaking in the running app, and Jira won't say Done until it does. Definition-of-Done checklist apps block on a person ticking a box; Rovo Dev's acceptance-criteria review reads the PR. Foreman runs the test and breaks the app.

**On code we didn't write.** We forked [MDN's React todo app](https://github.com/mdn/todo-react) ([kd444/todo-react](https://github.com/kd444/todo-react), app unchanged, yarn as upstream uses) and added the kit and one criterion: *after adding a task named Buy milk, the list heading reads '4 tasks remaining'*. A test that only checks the new task appears: [HOLLOW](https://github.com/kd444/todo-react/actions/runs/49372709505). A test that asserts the heading: [PROVEN](https://github.com/kd444/todo-react/actions/runs/49372711734). Setup took about 20 minutes; the one change the kit needed was installing with yarn instead of npm.

**What it can't do yet:** it supports Playwright on GitHub Actions (npm or yarn; one app origin). Promises that aren't visible text or a JSON value, and promises that something is *absent*, come back INCONCLUSIVE, never PROVEN. HOLLOW needs a GitHub token that can read job logs. Bitbucket Pipelines and Cypress are roadmap.

**Agents can ask, but not approve.** Over Atlassian MCP an agent learns why its work isn't Done and what to fix. No tool lets it approve the test that judges it.

## How it works

1. **Done Contract.** Each work item lists its acceptance criteria. Each criterion is bound to a test a person approved, pinned by its git blob SHA.
2. **Done gate.** A Jira workflow validator refuses Done until every criterion is PROVEN. The board, REST, Rovo and MCP all hit the same gate, and it fails closed.
3. **Foreman attacks the proof.** The [Foreman Verify](https://github.com/kd444/foreman-demo-app/blob/main/.github/workflows/foreman-verify.yml) workflow runs the approved test, then runs it again with the promise broken: the quoted text erased from the page (`'$80.00'`), or the promised value changed in the API's answer (`` `POST /api/refund $.refundedCents == 2000` ``). A test that still passes never checked the promise.
4. **Verdict in Jira.** The app reads the run through GitHub's API and shows the verdict. **Proof Replay** flips the real app against Foreman's broken copy with the agent's real result pinned (PASSED on both), plays the run's own recording, lists every attack, and keeps one timeline of the promise's life. No LLM decides a verdict.

| Verdict | Meaning |
| --- | --- |
| **PROVEN** | The test passed, and failed when the promise was broken |
| **HOLLOW** | The test passed even with the promise broken. Done stays blocked |
| **REJECTED** | The test failed on the code |
| **STALE** | The proof no longer covers the promise: the criterion changed, another test was approved, or a repo it depends on changed |
| **AWAITING-MERGE** | Proven on a branch. It counts once that commit is on the default branch |
| **INCONCLUSIVE** | The attack couldn't visibly break the promise, so Foreman won't call the test hollow or proven |
| **NO PROOF** / **UNVERIFIED** / **CHALLENGED** | Nothing attached yet / couldn't be checked / a reviewer challenged it |

### The hollow test, in one example

The criterion: *after applying SAVE20 to a $100.00 cart, the order total reads '$80.00'.* The coding agent's test is green:

```ts
await page.getByRole("button", { name: "Apply" }).click();
expect(response.status()).toBe(200);          // the discount API said OK...
expect((await response.json()).ok).toBe(true); // ...but the page still shows $100.00
```

Foreman reruns it with "$80.00" erased from the page. It still passes, so it never checked the price: **HOLLOW**. The reviewer's test, `await expect(page.getByText("$80.00")).toBeVisible()`, fails on the agent's code (**REJECTED**), and on the fixed code it passes and fails once "$80.00" is erased (**PROVEN**).

| HOLLOW: a page promise | HOLLOW: an API promise |
| --- | --- |
| ![The Done Contract panel: C1 HOLLOW, the promise with $80.00 struck through; the test still passed on a page without $80.00](docs/images/panel-hollow-page.jpg) | ![The Done Contract panel: C1 HOLLOW, 2000 struck through; Foreman changed $.refundedCents from 2000 to 4001 and the test still passed](docs/images/panel-hollow-api.jpg) |

## Try to cheat Foreman

Twelve ways a coding agent could try to get past Foreman, run live through the app's own checks against real CI runs: a test that never checks the promise, **rewriting Foreman's own attack so it always says "caught"** (that one really fooled CI, which went green), swapping the approved test, skipping it, borrowing another repo's green run, claiming it in words, weakening the proof rule, acting in a reviewer's name, moving to Done anyway, reusing an old proof, reaching a ticket its user can't see, and approving its own test. All twelve are blocked. We wrote both the attacks and the defences, so read this as a regression suite you can rerun, not as an outside audit.

Run it from Jira settings → Apps → Agent Foreman → **Guided tour** → **Run the attack suite** (about 5 seconds), or from a terminal with `npm run attacks`. The suite is [`src/attacks.js`](src/attacks.js); nothing on your site changes.

## Agents over Atlassian MCP

Agent Foreman exposes seven tools through Atlassian's MCP server: `find-unproven`, `check-done-ready`, `get-contract`, `submit-evidence`, `request-rerun`, `rerun-status` and `get-attack-report`. There is no tool to approve a test, change a proof rule or override the gate.

**[Read a real session](docs/transcripts/mcp-agent-fmn57.md):** Claude Code, given only these tools, takes the SAVE20 ticket from HOLLOW to PROVEN. It finds the bug the weak test hid, fixes it, proposes a stronger test, and stops for a person to approve it. When the approval hadn't actually gone through, Foreman refused the unapproved test and the agent stopped again. A real `check-done-ready` answer on the hollow demo item:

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

| Who tries to move it to Done | What happens |
| --- | --- |
| A person, on the board | Jira refuses: `Blocked by Agent Foreman: C1 (hollow proof)` |
| The Rovo agent (`move-to-done`) | HTTP 400 with the same message |
| A coding agent over MCP | `check-done-ready` says why and what to fix; it can re-run CI and submit proof, never approve |

Every call lands on the work item's **Activity** log: the tool, the route (agent over MCP, Rovo, in Jira, the Done gate) and the Jira user the agent acts for, taken from the call itself, never from its inputs.

The [`foreman-prove-it`](skills/foreman-prove-it/SKILL.md) skill (also a `rovo:skill`) teaches agents the loop: ask, fix, re-run, never approve. How to connect a client: [JUDGES.md](JUDGES.md#agents-over-mcp-and-other-routes-to-done).

## Works on your repo

Any repo with Playwright tests in GitHub Actions can use Foreman: copy two paths and write one test per criterion ([how](https://github.com/kd444/foreman-demo-app/blob/main/docs/ADD_TO_YOUR_REPO.md)). We set up an unrelated Vite app with only those steps.

## Repositories

| Repo | What it is |
| --- | --- |
| **kd444/agent-foreman** (this one) | The Forge app |
| [kd444/foreman-demo-app](https://github.com/kd444/foreman-demo-app) | The demo storefront under test, the Foreman Verify workflow and kit, the benchmark and the saved CI evidence |

## Security model
- **Agents act as the person who connected them.** Every MCP and Rovo action first checks, through Jira, that the caller can see the work item, and can edit it for anything that writes. If Jira can't be asked, the action does nothing.
- **Agents can ask, not approve.** No agent tool approves a test, changes a proof rule or moves an item past the gate.
- **GitHub tokens.** A Jira admin can store the site's own fine-grained token as a Forge secret; it never reaches the browser. The app's own token is used only for the demo repos.
- **Outside calls:** `api.github.com` and GitHub's artifact storage, nothing else.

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
| `jira:issuePanel` | Done Contract panel (verdicts, one next step per criterion) and Proof Replay (recording, attacks, timeline) |
| `jira:issueContext` | Live status in the issue sidebar (`BLOCKED · C1 HOLLOW`, `READY 1/1`) |
| `jira:workflowValidator` | The Done gate (fail-closed) |
| `jira:projectPage` | Project tab: every Done Contract worst first, and Done items without a proof that could fail |
| `jira:entityProperty` | JQL fields: `foremanState`, `foremanProven`, `foremanTotal`, `foremanCriteria`, `foremanUpdated` |
| `jira:adminPage` | Guided tour and Load demo, protected projects, search help, GitHub access |
| `rovo:agent`, `rovo:skill`, `action` | The Rovo agent, its skill and actions |
| `rovo:mcp` | The seven agent tools over Atlassian MCP |
| `scheduledTrigger` | Hourly check of repos that proven criteria depend on |

Scopes: `read:jira-work`, `write:jira-work`, `read:jira-user`, `manage:jira-configuration`, `storage:app`.

## Code layout

| Path | What it is |
| --- | --- |
| `src/contract.js` | Done Contracts in Forge storage: criteria, evidence, test approval, versions |
| `src/readiness.js`, `src/contractRows.js` | Verdicts and whether Done is allowed (pure) |
| `src/gate.js`, `src/gateLogic.js`, `src/workflows.js` | The Done gate and attaching it to a project's workflows |
| `src/verify/` | Reads Foreman Verify runs from GitHub: jobs, logs, blobs, attacks, recordings (`snap.js`), dispatch for Re-run |
| `src/actions.js`, `src/access.js`, `src/advice.js`, `src/activity.js` | Agent actions, their permission check, the fix advice, and the activity log |
| `src/githubToken.js` | Which GitHub token a call uses |
| `src/drift.js`, `src/driftSweep.js` | Done isn't forever: re-check when a dependency repo changes |
| `src/trials.js` | Try to fool Foreman |
| `src/attacks.js`, `scripts/attacks.mjs` | Try to cheat Foreman: the twelve-attack suite (admin page and `npm run attacks`) |
| `src/passport.js`, `src/samples.js` | Guided tour and Load demo |
| `src/policy.js`, `src/settings*.js` | Admin settings and contract templates |
| `src/frontend/` | UI Kit: panel, sidebar item, project tab, admin page |
| `src/generated/demoSnaps.js` | Recordings of the demo runs, built by `scripts/build-snaps.mjs` from the saved CI artifacts |
| `test/` | Unit tests (`node --test`) |

## Develop

```bash
npm ci
npm test         # unit tests
npm run lint
npm run attacks  # the twelve attacks against real CI runs (needs GITHUB_TOKEN: GitHub only shows job logs to signed-in callers)
forge deploy -e development
forge install --site <site>.atlassian.net --product jira -e development
```

## Limitations
- Criteria must name the promise: quoted on-screen text, or an API promise in backticks. Otherwise Foreman says "couldn't verify", never PROVEN.
- GitHub Actions and Playwright only, for now.
- Foreman proves a test would notice the promise being broken. It doesn't prove the test catches every other bug.
- A Jira admin can still remove the validator from a workflow.

## License
MIT
