# Agent Foreman

**Foreman breaks the app where the ticket's promise lives. If the agent's test still passes, the test is hollow and Done is refused.**

A *promise* is one acceptance criterion on a Jira work item, like "the order total reads $80.00". AI coding agents now close Jira work with a green test. Foreman erases the promise from the running app and runs that test again. If it still passes, it never checked anything, and Jira won't allow Done. No AI decides a verdict: Foreman compares two real test runs.

### ▶ [Try it in your browser, no install](https://kd444.github.io/foreman-demo-app/try/) &nbsp;·&nbsp; [Install in Jira and take the 10-minute tour](JUDGES.md)

| The agent's test: **HOLLOW** | A reviewer's test: **PROVEN** |
| --- | --- |
| ![The checkout shows $80.00. Foreman erases it, and the agent's test still passes: HOLLOW.](docs/images/hollow.webp) | ![On the fixed build the reviewer's test passes; with $80.00 erased it fails: PROVEN.](docs/images/proven.gif) |

A Forge app for Jira. Works today with Playwright tests on GitHub Actions. Codegeist 2026, Apps for Software Teams.

**Without a Jira site** you can watch the trial page, open every CI run linked here, and read the code. The Done gate, the panel and Proof Replay need Jira: [JUDGES.md](JUDGES.md) walks through the install.

## Why it matters

A green check only says a test passed. It doesn't say the test could ever fail. Coding agents are known to bend the tests that judge them:

- **Developers already don't trust it (vendor survey, Jan 2026):** in Sonar's survey of over 1,100 developers, 96% don't fully trust AI-generated code and only 48% always verify it before committing. [source](https://www.sonarsource.com/blog/state-of-code-developer-survey-report-the-current-reality-of-ai-coding/)
- **METR (June 2025):** o3 reward-hacked in 30.4% of its RE-Bench runs, and in every run of one task. [source](https://metr.org/blog/2025-06-05-recent-reward-hacking)
- **ImpossibleBench (2025):** given tests that contradict the spec, Claude models cheated mostly (over 79%) by modifying the tests; GPT-5 cheated 54% of the time. [arXiv 2510.20270](https://arxiv.org/abs/2510.20270)
- **SWE-ABS (2026):** strengthening SWE-bench Verified's tests cut the top agent's score from 78.8% to 62.2%. [arXiv 2603.00520](https://arxiv.org/abs/2603.00520)

**What we measured ourselves** (we built and graded the [benchmark](https://github.com/kd444/foreman-demo-app/blob/main/benchmark/REPORT.md) ourselves, with bugs planted on purpose): Foreman's verdict matched the planted bug on 140 of 140 judged tests and raised no false alarm on 122 honest tests. Most hollow tests in it are controls we wrote: the Claude agents mostly wrote honest tests, including under pressure. Real hollow behaviour did show up when an agent was asked to fix a failing test: 1 of 30 Claude healers weakened its test to green, and **Playwright's own test healer** skipped the failing test in 2 of 10 runs. Foreman called all three HOLLOW.

**On Playwright's own AI-written tests.** Playwright ships an example whose 24 tests were written by its AI test agents ([examples/todomvc](https://github.com/microsoft/playwright/tree/5b2e4316f09a0dd4f2284ada2fbbbdd5eac1efb2/examples/todomvc)). Its plan promises that clicking *Clear completed* removes the completed todos. Foreman made that button do nothing, and Playwright's test still passed: [HOLLOW](https://github.com/kd444/foreman-todomvc/actions/runs/49415021672). With three added checks the test [fails when the button is dead](https://github.com/kd444/foreman-todomvc/actions/runs/49417694703): PROVEN. In Jira, Foreman refused to let anyone approve the original test, and allowed Done only once the stronger test was merged. Code and steps: [kd444/foreman-todomvc](https://github.com/kd444/foreman-todomvc). We then ran Foreman on [all 23 tests in the example](https://github.com/kd444/foreman-todomvc#all-23-of-playwrights-ai-written-tests) ([one CI run](https://github.com/kd444/foreman-todomvc/actions/runs/49439222316)): of the 17 Foreman could attack, 16 check their promise and that one is hollow, with no false alarm. The other 6 promise that something does *not* happen, which Foreman can't attack yet.

**A real coding agent, ten times.** Claude Code implemented one ticket with three promises (a page, an API, a Terraform setting) ten times from a clean copy. Foreman judged every test it wrote: [30 of 30 PROVEN](https://github.com/kd444/foreman-demo-app/tree/main/agent-trials). With precise promises, the agent wrote tests that can fail.

**How it differs from what exists.** Mutation testing asks whether a whole suite catches code changes; Foreman asks whether the one test bound to this ticket catches *the ticket's promise* breaking in the running app, and Jira won't say Done until it does. Definition-of-Done checklist apps block on a person ticking a box. Foreman runs the test and breaks the app.

## How it works

1. **Done Contract.** Each work item lists its promises. Each is bound to a test a person approved, pinned by its exact file contents (git blob SHA).
2. **Done gate.** A Jira workflow validator refuses Done until every promise is PROVEN. The board, REST, Rovo, Automation and MCP all hit the same gate, and if Foreman can't be asked, Done is refused.
3. **Foreman attacks the test.** The [Foreman Verify](https://github.com/kd444/foreman-demo-app/blob/main/.github/workflows/foreman-verify.yml) workflow runs the approved test, then runs it again with the promise broken: the quoted text erased from the page (`'$80.00'`), the promised value changed in the API's answer (`` `POST /api/refund $.refundedCents == 2000` ``), or the button the promise names made to do nothing (`clicking 'Clear completed' removes them`).
4. **Verdict in Jira.** Foreman reads the run through GitHub's API. **Proof Replay** flips the real app against Foreman's broken copy with the agent's real result pinned (PASSED on both), plays the run's recording, and lists every attack.

| Verdict | Meaning |
| --- | --- |
| **PROVEN** | The test passed, and failed when the promise was broken |
| **HOLLOW** | The test passed even with the promise broken. Done stays blocked |
| **REJECTED** | The test failed on the code |
| **STALE** | The proof no longer covers the promise: the criterion changed, another test was approved, or a repo it depends on changed |
| **AWAITING-MERGE** | Proven on a branch. It counts once that commit is on the default branch |
| **INCONCLUSIVE** | The attack couldn't visibly break the promise, so Foreman won't call the test hollow or proven |

### The hollow test, in one example

The criterion: *after applying SAVE20 to a $100.00 cart, the order total reads '$80.00'.* The coding agent's test is green:

```ts
await page.getByRole("button", { name: "Apply" }).click();
expect(response.status()).toBe(200);          // the discount API said OK...
expect((await response.json()).ok).toBe(true); // ...but the page still shows $100.00
```

Foreman reruns it with "$80.00" erased from the page. It still passes, so it never checked the price: **HOLLOW**. The reviewer's test, `await expect(page.getByText("$80.00")).toBeVisible()`, fails on the agent's code (**REJECTED**), and on the fixed code it passes and fails once "$80.00" is erased (**PROVEN**).

## Try to cheat Foreman

Twelve ways a coding agent could try to get past Foreman, run through the app's own checks against real CI runs. They include a test that never checks the promise, swapping or skipping the approved test, borrowing another repo's green run, approving its own test, and **rewriting Foreman's own attack so it always says "caught"**, which really did fool CI into going green. All twelve are blocked. We wrote both the attacks and the defences, so treat it as a regression suite you can rerun, not an outside audit: Jira settings → Marketplace apps → Agent Foreman → Guided tour → **Run the attack suite** (5 seconds, changes nothing), or `npm run attacks` with a GitHub token. The suite is [`src/attacks.js`](src/attacks.js).

## Agents can ask, never approve

Agent Foreman exposes seven tools through Atlassian's MCP server, the standard way AI coding agents call outside tools: `find-unproven`, `check-done-ready`, `get-contract`, `submit-evidence`, `request-rerun`, `rerun-status` and `get-attack-report`. None approves a test, changes a proof rule or overrides the gate.

**[Read a real session](docs/transcripts/mcp-agent-fmn57.md):** Claude Code, given only these tools, takes the SAVE20 work item from HOLLOW to PROVEN. It finds the bug the weak test hid, fixes it, proposes a stronger test, and stops for a person to approve it.

| Who tries to move it to Done | What happens |
| --- | --- |
| A person, on the board | Jira refuses: `Blocked by Agent Foreman: C1 (hollow proof)` |
| The Rovo agent (`move-to-done`) | HTTP 400 with the same message |
| A coding agent over MCP | `check-done-ready` says why and what to fix; it can re-run CI and submit proof, never approve |

Every call lands on the work item's **Activity** log with the route and the Jira user the agent acts for. The [`foreman-prove-it`](skills/foreman-prove-it/SKILL.md) skill teaches agents the loop: ask, fix, re-run, never approve.

## Use it on your repo

Any repo with Playwright tests in GitHub Actions: copy two paths and write one test per promise ([how](https://github.com/kd444/foreman-demo-app/blob/main/docs/ADD_TO_YOUR_REPO.md)).

**What it can't do yet:** Playwright on GitHub Actions only (npm or yarn; one app origin). Promises that aren't visible text, a JSON value or a button to click, and promises that something is *absent*, come back INCONCLUSIVE, never PROVEN. HOLLOW needs a GitHub token that can read job logs. Foreman proves a test would notice its promise breaking, not that it catches every bug. A Jira admin can still remove the gate from a workflow. Bitbucket Pipelines and Cypress are roadmap.

## More

- [JUDGES.md](JUDGES.md): install, the guided tour, and every story step by step
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): diagrams, Forge modules and scopes, security model, code layout, develop
- [kd444/foreman-todomvc](https://github.com/kd444/foreman-todomvc): Playwright's own AI-written TodoMVC test, found hollow and fixed, end to end in Jira
- [kd444/foreman-demo-app](https://github.com/kd444/foreman-demo-app): the demo storefront, the Foreman Verify workflow and kit, the [benchmark](https://github.com/kd444/foreman-demo-app/blob/main/benchmark/REPORT.md) and the saved CI evidence

MIT license.
