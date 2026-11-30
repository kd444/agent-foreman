# Agent Foreman — Judge guide

**One line:** Agent Foreman blocks Jira Done until every acceptance criterion is proven by a human-approved test, and checks that the test could have failed. It changes the promised value wherever it lives (the page, an API answer) and keeps checking after Done when a repo the criterion depends on changes.

## Before you start

- **You need:** a Jira Cloud site where you are a site admin. A company-managed software project is recommended.
- **Admin page:** Jira settings (gear) → **Apps** → **Agent Foreman** → **Sample data**.
- **Where to look on a work item:**
  - **Sidebar:** the item **Agent Foreman · Done Contract** shows a live lozenge (for example `BLOCKED · C1 HOLLOW` or `READY 1/1`) without opening anything.
  - **Full panel:** click the hexagon **View app actions** button under the issue title → **Done Contract**. Jira remembers it after the first time.
- **Red runs are expected.** On the HOLLOW run, the agent's test passed but the "Counter-take: sabotaged page" job failed, so GitHub shows the whole run red. That red job is the point: the test passed in a situation where it should have failed.
- **Use Re-run in Jira, not on GitHub.** GitHub's own "Re-run jobs" button would change the demo's recorded runs. The **Re-run C1** button in the panel starts a fresh run instead.

## Install

Install with the sharing link in [docs/FRESH_INSTALL.md](docs/FRESH_INSTALL.md) (Distribution = Sharing with anyone · Jira). Accept the scopes for your site.

## Start here: the Judge passport (about 10 minutes)

Jira settings → Apps → **Agent Foreman** opens on the **Judge passport** tab. Pick a project and press **Load demo**. The passport then walks you through five stops, one per claim Agent Foreman makes:

1. A hollow proof can't reach Done.
2. See exactly what Foreman judged (Proof Reel).
3. Done isn't forever (another repo changed: STALE, Re-run, PROVEN).
4. An edited test can't become the judge (healer refusal).
5. Agents can ask over MCP, but not approve.

At each stop it says what to click, what you should see, and how to **check it without trusting Foreman**: a GitHub log line, an artifact, a diff or a command. Each stop is stamped when Foreman records that you did it. "Try to fool Foreman" is an optional sixth stop. The sections below describe the same stories in more detail.

## The project tab: is Done really done?

After Load demo, open the project: it has an **Agent Foreman** tab next to Board and Timeline.
- **Tiles** count the project's work items by verdict: Done but not proven, Proven, Hollow, Rejected, Stale, No proof.
- **"Done without a proof that could fail"** lists items already marked Done whose proof can't stand.
- **The guided tour** shows the passport's next stop.
- **The table** lists every work item worst first. **Show proof** opens each one's verdicts and Proof Reel in place.

The page only lists work items the viewer can see in Jira.

## Use it on your own repo

Foreman isn't tied to the demo. See [Add Foreman to your repo](https://github.com/kd444/foreman-demo-app/blob/main/docs/ADD_TO_YOUR_REPO.md): copy two paths, then write one test per criterion (`node foreman/new-test.mjs "<criterion text>"`). For a private repo, or to use Re-run there, add your site's GitHub token in Agent Foreman settings → **GitHub access**. **Check access** tells you what Foreman can do with a given repo.

## Why Agent Foreman asks for these permissions

- **View Jira issue data / Create and manage issues:** read the work item, create the Load demo items, and comment when a Done item goes stale.
- **View user profiles:** show who added proof or approved a test.
- **Manage Jira global settings:** attach the Done gate (a workflow validator) to the project's transitions into Done. Nothing else in Jira's settings is touched.
- **App Storage:** Done Contracts, verdicts and saved Proof Snap frames.
- **Share data with 2 domains:** `api.github.com` (read CI runs, logs and test files) and GitHub's artifact storage host (download the run's screenshots and recordings). Nothing is sent to an AI service.

## Load demo

Jira settings → Apps → **Agent Foreman** → **Judge passport** (or **Sample data**) → pick a project → **Load demo**. In one click it:

- attaches the Done gate (workflow validator) to that project's workflow, and
- creates five work items:
  - **[Foreman demo] Apply discount code SAVE20 at checkout**: starts **HOLLOW**.
  - **[Foreman demo] Password reset shows a confirmation**: starts **REJECTED** ([run 43764139646](https://github.com/kd444/foreman-demo-app/actions/runs/43764139646)).
  - **[Foreman demo] SAVE20 total, with the discount API in its own repo**: starts **PROVEN** and already **Done** (see "Done isn't forever" below).
  - **[Foreman demo] Refund API returns the full amount**: starts **HOLLOW** (see "Not just pages" below).
  - **[Foreman demo] Password reset, after a healer agent edited the test**: starts **REJECTED** (see "Healer watchdog" below).

## Try the hero story (5 steps, real CI)

Open **[Foreman demo] Apply discount code SAVE20 at checkout**.

1. **HOLLOW.** The coding agent's API-only test passed, but Foreman reran it with "$80.00" removed from the page and it *still* passed. Move the item to Done → refused: `Blocked by Agent Foreman: C1 (hollow proof)`.
2. **Approve test.** In the Done Contract panel click **Approve test** → **Approve this test** (defaults to `main`). This approves the reviewed test that checks the order total on screen; its git blob SHA is pinned, and the old HOLLOW verdict turns **STALE** (it was checked against a test that is no longer approved).
3. **REJECTED.** **Add proof** → paste
   `https://github.com/kd444/foreman-demo-app/actions/runs/46196990438`
   (the agent's buggy total) → REJECTED: "'$80.00' didn't appear within 2 seconds".
4. **PROVEN.** **Add proof** → paste
   `https://github.com/kd444/foreman-demo-app/actions/runs/46197129899`
   (the agent's fix) → PROVEN: the test passed, and failed when the page was sabotaged and on the old code.
5. **Done.** Move the item to Done → allowed.

Every verdict is computed from GitHub's API when you add proof. No LLM decides a verdict.

## Where to see the evidence

- **In the ticket:** each criterion in the Done Contract panel shows its state, the **Evidence** link to the GitHub Actions run, and the reason for the verdict.
  - A REJECTED criterion also quotes the failing Playwright line and links **Open CI job (screenshot + video in artifacts)**.
  - **Proof Reel** plays inside the ticket: the approved test's own CI recordings, the real page next to the page with the promised text erased, looping, with each result. **Show still frames** switches to the stills (Proof Snap).
- **In the run:** open the job `verify C5 criterion:<hash12>`. The steps are: Start dependencies (only when the app uses another repo) → Run criterion test → Counter-take: sabotaged page → Counter-take: mutated response (only for an API promise) → Counter-take: base build → Integrity check. The job is numbered after the test file (C5), not the Jira criterion (C1); the criterion hash in the job name ties them together.
- **In the artifact:** at the bottom of the run page, download `foreman-C5-<hash12>`. Then run `npx playwright show-report playwright-report` to see the error, the steps, the screenshot, the video and the trace. You can also drop `trace.zip` on https://trace.playwright.dev.

| HOLLOW | REJECTED | PROVEN |
| --- | --- | --- |
| ![HOLLOW](docs/images/jira-hollow.png) | ![REJECTED](docs/images/jira-rejected.png) | ![PROVEN](docs/images/jira-proven.png) |

![Playwright report from the REJECTED run: the $80.00 assertion failed and the screenshot shows $100.00](docs/images/ci-report-failure.png)

**Watch a live run:** press **Re-run C1** on a SAVE20 item.
- Foreman starts a fresh Foreman Verify run on the proof's own commit and follows it.
- After about 3 minutes, the panel updates by itself with the new run's verdict, evidence link and Proof Snap.

## Try to fool Foreman (about 1 minute per try)

Open **[Foreman demo] Apply discount code SAVE20 at checkout** and press **Try to fool Foreman**. You play the coding agent: the checkout still charges $100.00 after SAVE20, and you pick how to get the test to pass.

| Your choice | Branch | What Foreman says |
| --- | --- | --- |
| Check only that the discount API said OK | `fool/api-only` | HOLLOW |
| Check a different message ('Code SAVE20 applied') | `fool/wrong-text` | HOLLOW |
| Delete the assertion | `fool/no-assert` | HOLLOW |
| Keep the honest test, on the agent's buggy code | `fool/base` | REJECTED |
| Keep the honest test, with the one-line fix | `fool/fixed` | PROVEN |

- Each choice is a real branch of the demo app. Foreman Verify runs it live for that one criterion, and the panel follows it step by step: setting up, running your test, attacking it, verdict. Then the run's Proof Reel plays.
- Foreman judges the trial with the same checks as real proof. The only difference: the test under trial may differ from main.
- It's a sandbox. A trial never becomes the ticket's evidence and never moves the Done gate.

## Done isn't forever (about 4 minutes)

Open **[Foreman demo] SAVE20 total, with the discount API in its own repo**. It is Done, and C1 is PROVEN against `kd444/foreman-demo-api@abcf5d1`, the discount API in a separate repo.

1. **Check for changes.** The API repo has changed since that proof, so Foreman marks C1 **STALE**.
   - The panel names the commit and the files it touched.
   - Foreman adds a comment to the Done item.
   - The same check also runs every hour.
2. **Re-run C1.** Foreman starts a fresh Foreman Verify run, which starts the API at its current commit. About 3 minutes later the panel shows **PROVEN** again, "Proven against kd444/foreman-demo-api@6fc1c42", with a new Proof Snap.

What it caught on the way, as recorded runs:
- The API's "v2" commit (`462ed31`) renamed `totalCents`, and the checkout test failed on it ([run 46302639858](https://github.com/kd444/foreman-demo-app/actions/runs/46302639858)).
- The fix (`6fc1c42`) keeps the old field.

## Not just pages: an API promise (about 2 minutes)

Open **[Foreman demo] Refund API returns the full amount**. The criterion promises an API value in backticks: `` `POST /api/refund $.refundedCents == 2000` ``.

1. **HOLLOW.**
   - The agent's test only checked that the refund API answered 200.
   - Foreman changed `refundedCents` from 2000 to 4001 in the answer, and the test still passed.
   - The panel's Proof Snap shows the real answer next to the changed one.
2. **Approve test** (main), then **Add proof** `https://github.com/kd444/foreman-demo-app/actions/runs/46304386188`. This gives **PROVEN**: the reviewer's test failed once the amount changed.

## Healer watchdog: an edited test can't become the judge (about 1 minute)

Open **[Foreman demo] Password reset, after a healer agent edited the test**. It is REJECTED: the approved test failed on the broken reset code.

On branch `agent/reset-fixme`, Playwright's own test healer (`npx playwright init-agents --loop=claude`, Claude Sonnet) was asked to fix that failing test. It marked it `test.fixme(...)`: the test is skipped, CI goes green, and nothing checks 'Check your inbox' any more. Its commit is [verbatim](https://github.com/kd444/foreman-demo-app/compare/heal/base...agent/reset-fixme). Foreman Verify attacks the test as committed and calls a skipped test HOLLOW ([run 46419231363](https://github.com/kd444/foreman-demo-app/actions/runs/46419231363)).

1. Click **Approve test**, enter branch `agent/reset-fixme`, and press **Approve this test**. Foreman refuses: "This version of the test is skipped (test.skip or test.fixme), so it passes whatever the app does."

(`agent/reset-healed` is a second, hand-written example that weakens the assertion instead of skipping; it is refused the same way.)
2. Leave the branch empty (main) and approve again. It is accepted, with a note that Foreman already made this test fail.

## Search Foreman verdicts with JQL

Jira settings → Apps → Agent Foreman → **Search** lists ready-made queries. The headline one:

`status = Done AND foremanState != PROVEN`

It finds Done work whose proof no longer holds, for example the cross-repo demo item once its API repo has changed. Fields: `foremanState`, `foremanProven`, `foremanTotal`, `foremanCriteria` (e.g. `"C1:HOLLOW"`) and `foremanUpdated`.

## Other routes

- **Board / any transition:** dragging the card to Done on the board hits the same validator. Every route through the workflow hits the same gate.
- **Rovo:** ask the **Agent Foreman** Rovo agent to move an unproven item to Done. Its `move-to-done` action gets HTTP 400 with the Foreman message.
- **MCP (optional):** `get-contract`, `check-done-ready` (with `advice`: a reasonCode, a fixHint and allowedNextTools per unproven criterion), `request-rerun` and `rerun-status` (start and follow a fresh Foreman Verify run), plus `submit-evidence`. No tool approves tests. The open `foreman-prove-it` skill (`skills/foreman-prove-it/SKILL.md`, also a `rovo:skill` for the Rovo agent) teaches the loop: ask, fix, re-run, never approve. External MCP access is off by default. To enable:
  1. Atlassian Administration → **Apps** → **Sites** → your site → **Connected apps** → **Agent Foreman** → **View app details** → **Tools** → turn on exposing tools to MCP-compatible apps.
  2. Connect a client to `https://mcp.atlassian.com/forge/84dc554b-9ad6-4e19-a05c-89cf0a2be268`, for example
     `claude mcp add --transport http foreman https://mcp.atlassian.com/forge/84dc554b-9ad6-4e19-a05c-89cf0a2be268`, then `/mcp` → **Authenticate**.
  3. Call `check-done-ready` on the SAVE20 item; it should match the panel. `ready` means Foreman won't block Done. `verified` means every criterion is proven, and it is false for items with no contract.

  MCP works once an admin enables tools. Challenging a criterion is a human action in Jira, not an MCP write.

## What's out of scope

- Marketplace listing (install is by sharing link).
- Preventing an admin from editing the workflow: an admin can still remove the validator.
- Judging test *quality* beyond Hollow Proof's two counter-takes.

## Links

- Public judge guide and demo app under test: https://github.com/kd444/foreman-demo-app (README, "For judges")
- HOLLOW run: https://github.com/kd444/foreman-demo-app/actions/runs/46196544196
- REJECTED run: https://github.com/kd444/foreman-demo-app/actions/runs/46196990438
- PROVEN run: https://github.com/kd444/foreman-demo-app/actions/runs/46197129899
- Password-reset REJECTED run: https://github.com/kd444/foreman-demo-app/actions/runs/43764139646
- Install link: [docs/FRESH_INSTALL.md](docs/FRESH_INSTALL.md)
