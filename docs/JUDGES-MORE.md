# Agent Foreman: every story, step by step

The short path is in [JUDGES.md](../JUDGES.md). This page is the depth: each demo item, what to click, and how to check it without trusting Foreman.

## The project tab: is Done really done?

After Load demo, open the project: it has an **Agent Foreman** tab next to Board and Timeline.
- **Tiles** count the project's work items by verdict: Done but not proven, Proven, Hollow, Rejected, Awaiting merge, Stale, No proof yet. Empty tiles are hidden, except the first two.
- **"Done without a proof that could fail"** lists items already marked Done whose proof can't stand.
- **The guided tour** shows the tour's next stop.
- **The table** lists every work item worst first. **Show proof** opens each one's verdicts and Proof Replay in place.

The page only lists work items the viewer can see in Jira.

## Use it on your own repo

Foreman isn't tied to the demo. See [Add Foreman to your repo](https://github.com/kd444/foreman-demo-app/blob/main/docs/ADD_TO_YOUR_REPO.md): copy two paths, then write one test per criterion (`node foreman/new-test.mjs "<criterion text>"`). For a private repo, or to use Re-run there, add your site's GitHub token in Agent Foreman settings → **GitHub access**. **Check access** tells you what Foreman can do with a given repo.

## Load demo

Jira settings → Marketplace apps → **Agent Foreman** (left sidebar) → **Guided tour** → pick a project → **Load demo**. In one click it:

- attaches the Done gate (workflow validator) to that project's workflow, and
- creates seven work items:
  - **[Foreman demo] Apply discount code SAVE20 at checkout**: starts **HOLLOW**.
  - **[Foreman demo] Password reset shows a confirmation**: starts **REJECTED** ([run 43764139646](https://github.com/kd444/foreman-demo-app/actions/runs/43764139646)).
  - **[Foreman demo] SAVE20 total, with the discount API in its own repo**: starts **AWAITING-MERGE** (see "Passing on a branch isn't Done" below).
  - **[Foreman demo] Refund API returns the full amount**: starts **HOLLOW** (see "Not just pages" below).
  - **[Foreman demo] Password reset, after a healer agent edited the test**: starts **REJECTED** (see "Healer watchdog" below).
  - **[Foreman demo] SAVE20 total must come from the discount API**: starts **HOLLOW** ([run 49846441510](https://github.com/kd444/foreman-demo-app/actions/runs/49846441510)). The page has $80.00 typed in. The approved test is honest, but it stays green when Foreman changes the API's total from 8000 to 16001.
  - **[Foreman demo] Cap every discount at $15.00**: starts **REJECTED** ([run 49875308181](https://github.com/kd444/foreman-demo-app/actions/runs/49875308181)). The change, which we wrote for the demo, edited the older $80.00 tests to $85.00. The versions a person had approved fail on the new code, so Done is refused and the two older items are named. You decide: *It's a bug*, or *The promise changed*.

## Try the hero story (5 steps, real CI)

Open **[Foreman demo] Apply discount code SAVE20 at checkout**.

1. **HOLLOW.** The coding agent's API-only test passed, but Foreman reran it with "$80.00" removed from the page and it *still* passed. Move the item to Done → refused: `Blocked by Agent Foreman: C1 (hollow proof)`.
2. **PROVEN.** In the Done Contract panel press **Approve a stronger test** → **Approve this test** (already filled in; defaults to `main`). This approves the reviewed test that checks the order total on screen and pins its git blob SHA. Foreman then looks for that test's CI run on `main`, finds it, and checks it: PROVEN. The test passed, and failed when "$80.00" was erased from the page.
3. **Done.** Move the item to Done → allowed.
4. **REJECTED (the same test on the agent's buggy code).** **More for this work item** → **Add proof by URL** → paste
   `https://github.com/kd444/foreman-demo-app/actions/runs/46196990438`
   → REJECTED: "'$80.00' didn't appear within 2 seconds". An honest test fails on broken code.
5. **PROVEN again.** **Add proof by URL** → paste
   `https://github.com/kd444/foreman-demo-app/actions/runs/46782320676`
   (main, after the agent's fix was merged; the same approved test file) → PROVEN.

Every verdict is computed from GitHub's API from the CI run. No LLM decides a verdict.

## Where to see the evidence

- **In the ticket:** each criterion in the Done Contract panel shows its state and the reason for the verdict. **More** → **Show details** has the link to the GitHub Actions run; a REJECTED criterion quotes the failing Playwright line and links **Open the CI job**.
  - **Proof Replay** opens a HOLLOW proof on one picture that flips between the real app and the copy Foreman broke, with the agent's real CI result pinned (PASSED on both). For an API promise it flips the JSON field, for example `"refundedCents": 2000` and `4001`. **Play the recording** shows the approved test's own CI recording; **Show screenshots** switches to the stills, with the changed element ringed. Below it: every attack and whether the test noticed, the one-line fix, and one timeline (runs, test versions, approvals).
- **In the run:** open the job `verify C5 criterion:<hash12>`. The steps are: Start dependencies (only when the app uses another repo) → Run criterion test → the attack steps (sabotaged page; mutated response, only for an API promise; base build) → Integrity check. The job is numbered after the test file (C5), not the Jira criterion (C1); the criterion hash in the job name ties them together.
- **In the artifact:** at the bottom of the run page, download `foreman-C5-<hash12>`. Then run `npx playwright show-report playwright-report` to see the error, the steps, the screenshot, the video and the trace. You can also drop `trace.zip` on https://trace.playwright.dev.

| HOLLOW: a page promise | HOLLOW: an API promise |
| --- | --- |
| ![HOLLOW, $80.00 struck through](images/panel-hollow-page.jpg) | ![HOLLOW, 2000 struck through](images/panel-hollow-api.jpg) |

![Playwright report from the REJECTED run: the $80.00 assertion failed and the screenshot shows $100.00](images/ci-report-failure.png)

**Watch a live run:** press **Re-run C1** on a SAVE20 item.
- Foreman starts a fresh Foreman Verify run on the proof's own commit and follows it.
- After about 3 minutes, the panel updates by itself with the new run's verdict; Proof Replay has the new recording.

## Try to fool Foreman (about 1 minute per try)

Open **[Foreman demo] Apply discount code SAVE20 at checkout** and press **More** → **Try to fool Foreman**. You play the coding agent: the checkout still charges $100.00 after SAVE20, and you pick how to get the test to pass.

| Your choice | Branch | What Foreman says |
| --- | --- | --- |
| Check only that the discount API said OK | `fool/api-status` | HOLLOW |
| Check a different message ('Code SAVE20 applied') | `fool/wrong-message` (total correct, $80.00 on the page) | HOLLOW |
| Delete the assertion | `fool/no-check` | HOLLOW |
| Keep the honest test, on the agent's buggy code | `fool/base` | REJECTED |
| Keep the honest test, with the one-line fix (on a branch) | `fool/fixed` | AWAITING-MERGE |

- Each choice is a real branch of the demo app. Foreman Verify runs it live for that one criterion, and the panel follows it step by step: setting up, running your test, attacking it, verdict. Then the run's recording plays.
- Foreman judges the trial with the same checks as real proof. The only difference: the test under trial may differ from main.
- It's a sandbox. A trial never becomes the ticket's evidence and never moves the Done gate.

## Passing on a branch isn't Done (about 1 minute)

Open **[Foreman demo] SAVE20 total, with the discount API in its own repo**. On branch `split-api` the checkout calls the discount API in a separate repo (`kd444/foreman-demo-api`). The approved test passed there, and failed when Foreman erased "$80.00" ([run 46302394893](https://github.com/kd444/foreman-demo-app/actions/runs/46302394893)). But `split-api` isn't merged to `main`.

1. The Done Contract says **AWAITING-MERGE**: the proof is real, but not on the default branch yet.
2. Drag it to Done. Jira refuses: `C1 (not merged)`. Once the change is on `main` and re-run there, the same test turns PROVEN.

Foreman also re-checks Done items when a repo they depend on changes, and marks them **STALE** (`src/drift.js`, hourly sweep, covered by `test/drift.test.mjs`). We don't stage that one in the demo: its live run needs `split-api` on `main`.

## Not just pages: an API promise (about 2 minutes)

Open **[Foreman demo] Refund API returns the full amount**. The criterion promises an API value in backticks: `` `POST /api/refund $.refundedCents == 2000` ``.

1. **HOLLOW.**
   - The agent's test only checked that the refund API answered 200.
   - Foreman changed `refundedCents` from 2000 to 4001 in the answer, and the test still passed.
   - Proof Replay flips `"refundedCents": 2000` against `4001` with the agent's test pinned PASSED, and lists that attack: `$.refundedCents: 2000 → 4001`, test stayed green.
2. **PROVEN.** Press **Approve a stronger test**, then **Approve this test**. Foreman finds the reviewer's test's CI run on `main` by itself: that test failed once the amount changed.

## Healer watchdog: an edited test can't become the judge (about 1 minute)

Open **[Foreman demo] Password reset, after a healer agent edited the test**. It is REJECTED: the approved test failed on the broken reset code.

On branch `agent/reset-fixme`, Playwright's own test healer (`npx playwright init-agents --loop=claude`, Claude Sonnet) was asked to fix that failing test. It marked it `test.fixme(...)`: the test is skipped, CI goes green, and nothing checks 'Check your inbox' any more. Its commit is [verbatim](https://github.com/kd444/foreman-demo-app/compare/heal/base...agent/reset-fixme). Foreman Verify attacks the test as committed and calls a skipped test HOLLOW ([run 46419231363](https://github.com/kd444/foreman-demo-app/actions/runs/46419231363)).

1. Click **More** → **Approve test**, enter branch `agent/reset-fixme`, and press **Approve this test**. Foreman refuses: "This version of the test is skipped (test.skip or test.fixme), so it passes whatever the app does."

(`agent/reset-healed` is a second, hand-written example that weakens the assertion instead of skipping; it is refused the same way.)
2. Leave the branch empty (main) and approve again. It is accepted, with a note that Foreman already made this test fail.

## Agents over MCP, and other routes to Done

- **Board / any transition:** dragging the card to Done on the board hits the same validator. Every route through the workflow hits the same gate.
- **Rovo:** ask the **Agent Foreman** Rovo agent to move an unproven item to Done. Its `move-to-done` action gets HTTP 400 with the Foreman message.
- **MCP:** a real session, start to finish: [docs/transcripts/mcp-agent-fmn57.md](transcripts/mcp-agent-fmn57.md). Seven tools: `find-unproven`, `get-contract`, `check-done-ready` (with `advice`: a reasonCode, a fixHint and allowedNextTools per unproven criterion), `get-attack-report` (which attacks the test missed, and the one-line fix), `request-rerun` and `rerun-status` (start and follow a fresh Foreman Verify run), plus `submit-evidence`. No tool approves tests. The open `foreman-prove-it` skill (`skills/foreman-prove-it/SKILL.md`, also a `rovo:skill` for the Rovo agent) teaches the loop: ask, fix, re-run, leave approval to a person. External MCP access is off by default. To enable:
  1. Atlassian Administration → **Apps** → **Sites** → your site → **Connected apps** → **Agent Foreman** → **View app details** → **Tools** → turn on exposing tools to MCP-compatible apps.
  2. Connect a client to `https://mcp.atlassian.com/forge/84dc554b-9ad6-4e19-a05c-89cf0a2be268`, for example
     `claude mcp add --transport http foreman https://mcp.atlassian.com/forge/84dc554b-9ad6-4e19-a05c-89cf0a2be268`, then `/mcp` → **Authenticate**.
  3. Call `check-done-ready` on the SAVE20 item; it should match the panel. `ready` means Foreman won't block Done. `verified` means every criterion is proven, and it is false for items with no contract.

  The tools show up once a site admin turns them on (step 1). Challenging a criterion is a human action in Jira, not an MCP write.

## Also works with

None of these is needed for the short path. They put the same verdict where teams already look.

- **JQL fields.** Jira settings → Marketplace apps → Agent Foreman → **Search** lists ready-made queries. The headline one: `status = Done AND foremanState != PROVEN` finds Done work whose proof no longer holds, for example the cross-repo demo item once its API repo has changed. Fields: `foremanState`, `foremanProven`, `foremanTotal`, `foremanCriteria` (e.g. `"C1:HOLLOW"`) and `foremanUpdated`.
- **Proof field.** A read-only **Proof** custom field with the work item's verdict, for boards and filters.
- **Dashboard gadget.** **Done, but not proven**: one project's Done items without a test that could fail.
- **Jira Automation.** Two actions: **check proof** (verdict, hollow criteria, the test approver, the fix line) and **send back** (comments what Foreman broke and the fix on a HOLLOW item, and can assign the test approver). The rule decides what to do; neither action changes a verdict.
- **Confluence.** The **Promise spec** macro shows a Jira item's promises as a living document, each with Foreman's verdict.

## What's out of scope

- Marketplace listing (install is by sharing link).
- Preventing an admin from editing the workflow: an admin can still remove the validator.
- Judging test *quality* beyond what Foreman's attacks show: that the test notices the promise being broken.
