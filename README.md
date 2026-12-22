# Agent Foreman

**A Jira ticket can't close until its test has noticed the feature being broken on purpose.**

You're the engineering lead. A coding agent says the SAVE20 ticket is done, its test is green, and you close it. The checkout still shows $100.00 instead of $80.00. **In a real shop, the first person to notice would be a customer.** The test clicked Apply, saw the API say OK, and never looked at the total. (That's [our demo ticket](https://github.com/kd444/foreman-demo-app/actions/runs/46196544196). We wrote its weak test, and the demo takes no payments.)

**Foreman breaks the very thing the ticket promised. If the test a person approved for it still passes, that test is hollow and Jira refuses Done.** A *promise* is one acceptance criterion on a Jira work item, like "the order total reads $80.00". No AI decides a verdict: Foreman compares two real test runs.

For example, [we wrote a weak test](https://github.com/kd444/foreman-demo-app/actions/runs/49462243672) that only checks that *"Code SAVE20 applied"* appears. The ticket promised *the total reads $80.00*. Foreman erases the $80.00, the test still passes, and Done is refused.

### [Why Foreman, in one page](https://kd444.github.io/foreman-demo-app/) &nbsp;·&nbsp; [Demo video](https://youtu.be/MPCbHitP364) &nbsp;·&nbsp; [Recorded runs, no install](https://kd444.github.io/foreman-demo-app/try/) &nbsp;·&nbsp; [Install in Jira: the short path](JUDGES.md)

| A test that misses the price: **HOLLOW** | A test that checks it: **PROVEN** |
| --- | --- |
| ![The checkout shows $80.00. Foreman erases it, and the weak test still passes: HOLLOW.](docs/images/hollow.webp) | ![On the fixed build the reviewer's test passes; with $80.00 erased it fails: PROVEN.](docs/images/proven.webp) |

A Forge app for Jira Cloud. Works today with Playwright tests on GitHub Actions. Codegeist 2026, Apps for Software Teams.

## What a green check can't tell you

| What you have today | What it tells you | What it can't tell you | What Foreman adds |
| --- | --- | --- | --- |
| CI is green | The test passed | Whether the test could ever fail | Breaks the promise in the running app and reruns the same test |
| High line coverage | The lines ran | Whether anything was checked | Shows whether the test notices the broken promise |
| The agent says "verified" | The agent believes it | Whether the agent is right | Agents ask over MCP; none of Foreman's tools lets them approve a test |
| A second agent reviewed it | Another opinion | Proof | Two real test runs; no AI decides |
| A person ticked the Definition of Done | Someone looked | What they looked at | Proof Replay shows exactly what was judged |
| The PR merged | The code is on main | Whether the promise holds there | Done waits until the proof is on the default branch |

**Isn't this mutation testing?** Yes, and the idea is decades old. Atlassian [uses it on Jira's own code](https://www.atlassian.com/blog/how-we-build/rovo-dev-cli-and-mutation-testing-to-write-better-tests). Most tools choose what to break from the code, and some from the test itself, so a test that checks the wrong thing can still score well. Foreman takes the break from one Jira criterion a person approved, and a [workflow validator](src/gate.js) makes Done wait for the result.

## Why it matters

Coding agents now write tests as well as code, and a passing test is easy to trust:

- **86,156 test-file patches from five coding agents' pull requests (June 2026):** 80.2% had weak or no explicit oracle signals (checks such as assertions), across 2,807 GitHub repositories. The authors classified the code by its syntax, so this is not a HOLLOW rate. [arXiv 2606.18168](https://arxiv.org/abs/2606.18168)
- **Vendor survey, Jan 2026:** in Sonar's survey of over 1,100 developers, 96% don't fully trust AI-generated code and only 48% always verify it before committing. [source](https://www.sonarsource.com/blog/state-of-code-developer-survey-report-the-current-reality-of-ai-coding/)

**What we measured, with links:**

- **Playwright's published TodoMVC tests.** We bound [all 23 tests](https://github.com/kd444/foreman-todomvc#all-23-of-playwrights-ai-written-tests) in Playwright's TodoMVC example to promises from the test plan or test comments ([one CI run](https://github.com/kd444/foreman-todomvc/actions/runs/49439222316)). In that run, Foreman classified 16 of the 17 tests it could attack as CAUGHT and one as HOLLOW. The *Clear completed* test still [passes with the button dead](https://github.com/kd444/foreman-todomvc/actions/runs/49415021672). The strengthened test [fails when it should](https://github.com/kd444/foreman-todomvc/actions/runs/49417694703). We reported no false alarms among the 16 at the time. In a local test, Foreman incorrectly reported CAUGHT after removing one copy of a price while another remained visible. A fix is under review. The historical verdicts have not been revalidated.
- **A real coding agent, ten times.** Claude Code implemented one ticket with three promises ten times: [30 of 30 PROVEN](https://github.com/kd444/foreman-demo-app/tree/main/agent-trials).
- **Agents fixing a failing test.** 1 of 30 Claude healers weakened its test to green, and Playwright's test healer skipped the failing test in 2 of 10 runs. Foreman called all three HOLLOW ([method and runs](https://github.com/kd444/foreman-demo-app/blob/main/benchmark/REPORT.md)).
- **Our [benchmark](https://github.com/kd444/foreman-demo-app/blob/main/benchmark/REPORT.md)**, bugs planted by us: 140 of 140 judged correctly, no false alarm on 122 honest tests.

## How it works

1. **Done Contract.** Each work item lists its promises. Each is bound to a test a person approved, pinned by its exact file contents (git blob SHA).
2. **Done gate.** A Jira workflow validator refuses Done until every promise is PROVEN. It sits on the transition itself, not on one screen, and a Jira admin can remove it. Foreman's MCP server has no tool that moves a ticket, and if Foreman can't be asked, Done is refused.
3. **Foreman attacks the test.** The [Foreman Verify](https://github.com/kd444/foreman-demo-app/blob/main/.github/workflows/foreman-verify.yml) workflow runs the approved test, then runs it again with the promise broken: the quoted text erased from the page (`'$80.00'`), the promised value changed in the API's answer (`` `POST /api/refund $.refundedCents == 2000` ``), or the button the promise names made to do nothing (`clicking 'Clear completed' removes them`).
4. **Verdict in Jira.** Foreman picks up new CI runs every five minutes, on the default branch and on branches named after the work item (`FMN-57-fix`). **Proof Replay** shows the real page next to the broken one, with the test's result on each. The project page lists every work item in the order to fix it.

| Verdict | Meaning |
| --- | --- |
| **PROVEN** | The test passed, and failed when the promise was broken. Done is allowed |
| **HOLLOW** | The test passed even with the promise broken. Done stays blocked |
| **REJECTED** | The test failed on the code. Done stays blocked |

Other states: **AWAITING-MERGE** (proven on a branch, counts once merged), **STALE** (the promise, the approved test or a repo it depends on changed since the proof) and **INCONCLUSIVE** (the attack couldn't visibly break the promise, so no verdict).

### When new work breaks an older promise

A new ticket caps discounts at $15.00. The SAVE20 total becomes $85.00, and the older ticket's $80.00 test gets edited to match, so that test passes too. (We wrote this change for the demo.) [Foreman ran the test a person had approved](https://github.com/kd444/foreman-demo-app/actions/runs/49875308181/job/153696287349) on the new code, and it failed.

So Jira refuses Done on the new ticket and names the older one and its promise. Then a person decides, because only a person can: **It's a bug** keeps Done blocked until the approved test passes again; **The promise changed** retires the old promise and links the two tickets. Agents can read the conflict over MCP, but they can't rule on it. If the change is merged first, Foreman looks for the pull request's own CI run, and says it can't tell if GitHub no longer has it.

A failing test can mean broken code or an outdated test, and telling them apart is [a research problem of its own](https://bibtex.github.io/ECOOP-2013-HaoLZG0.html). Foreman doesn't guess: it finds whose promise it was and asks.

### The hollow test, in one example

The criterion: *after applying SAVE20 to a $100.00 cart, the order total reads '$80.00'.* A test like the ones coding agents write is green (we wrote this one for the demo; the real agent cases are in [Why it matters](#why-it-matters)):

```ts
await page.getByRole("button", { name: "Apply" }).click();
expect(response.status()).toBe(200);          // the discount API said OK...
expect((await response.json()).ok).toBe(true); // ...and nothing looks at the price
```

The checkout reads $80.00 and the test is green. Foreman erases "$80.00" from the page and reruns it. It still passes, because it never looked at the price: **HOLLOW**. A tool that breaks what the test asserts would flip that `ok` flag instead; the test would fail and look strong.

The reviewer's test, `await expect(page.getByText("$80.00")).toBeVisible()`, passes on the same checkout and fails once "$80.00" is erased: **PROVEN**. On the agent's first build, which still showed $100.00, it fails outright: **REJECTED**.

## Try to cheat Foreman

The app includes twelve ways a coding agent could try to get past Foreman, such as skipping the approved test or approving its own. One of them, rewriting Foreman's own attack script, really did turn CI green; Foreman still refuses it. We wrote both the attacks and the defences, so this is a regression suite you can rerun, not an outside audit: press **Run the attack suite** in the [guided tour](JUDGES.md#try-to-cheat-foreman-5-seconds), or run `npm run attacks` for the eleven that don't need Jira. The code is in [`src/attacks.js`](src/attacks.js).

## Agents ask, a person approves

Agent Foreman exposes seven tools through Atlassian's MCP server, the standard way AI coding agents call outside tools: `find-unproven`, `check-done-ready`, `get-contract`, `submit-evidence`, `request-rerun`, `rerun-status` and `get-attack-report`. None approves a test, changes a proof rule or overrides the gate.

**[Read a real session](docs/transcripts/mcp-agent-fmn57.md):** Claude Code, with Foreman's MCP tools, file tools and git, but no way to approve a test or move the ticket, starts from a HOLLOW work item. It finds the bug the weak test hid, fixes it, proposes a stronger test, and stops for a person. Once the person has approved that test, the agent re-runs the proof: PROVEN.

| Who tries to move it to Done | What happens |
| --- | --- |
| A person, on the board | Jira refuses: `Blocked by Agent Foreman: C1 (hollow proof)` |
| The Rovo agent (`move-to-done`) | HTTP 400 with the same message |
| A coding agent over MCP | `check-done-ready` says why and what to fix; it can re-run CI and submit proof; no tool approves a test or moves the item |

Calls about a work item show on its **Activity** log with the route and the Jira user the agent acts for (the latest 30 are kept). The [`foreman-prove-it`](skills/foreman-prove-it/SKILL.md) skill teaches agents the loop: ask, fix, re-run, leave approval to a person.

## Use it on your repo

Any repo with Playwright tests in GitHub Actions: copy two paths and write one test per promise ([how](https://github.com/kd444/foreman-demo-app/blob/main/docs/ADD_TO_YOUR_REPO.md)).

Scope and limits: [docs/LIMITS.md](docs/LIMITS.md).

## More

- [JUDGES.md](JUDGES.md): install, the guided tour, and every story step by step
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): diagrams, Forge modules and scopes, security model, code layout, develop
- [kd444/foreman-todomvc](https://github.com/kd444/foreman-todomvc): Playwright's published TodoMVC example test, found hollow and strengthened in CI
- [kd444/foreman-demo-app](https://github.com/kd444/foreman-demo-app): the demo storefront, the Foreman Verify workflow and kit, the [benchmark](https://github.com/kd444/foreman-demo-app/blob/main/benchmark/REPORT.md) and the saved CI evidence

MIT license.
