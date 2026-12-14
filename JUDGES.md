# Agent Foreman — Judge guide

**Foreman breaks your app where the ticket's promise lives. If the agent's test still passes, Done is refused.**

## The 2-minute path

1. **Install** with the [link below](#install).
2. Jira settings (gear) → **Apps** → **Agent Foreman** → **Guided tour** → pick a project → **Load demo**.
3. Open **[Foreman demo] Apply discount code SAVE20 at checkout**.
4. **Drag it to Done.** Jira refuses: `Blocked by Agent Foreman: C1 (hollow proof)`.
5. Under the title, click the hexagon **View app actions** → **Proof Replay** → select **C1**. One picture flips once a second between the real checkout, which reads $80.00, and the same checkout with "$80.00" erased. Pinned above it: the agent's test PASSED, with the run number. It passed on both, so it never checked the price: **HOLLOW**. **Play the recording** shows the CI video. The timeline below lists every run, test version and approval behind that verdict.

That is the whole idea. Everything below is depth: the other demo items, how to check each claim without trusting Foreman, and the other places Foreman shows up in Jira.

## Before you start

- **You need:** a Jira Cloud site where you are a site admin (a free site works for everything except the Rovo agent, which needs a plan that includes Rovo). Team-managed and company-managed projects both work.
- **Uninstalling:** Load demo adds Foreman's Done gate to the demo project's workflow. When you uninstall, Foreman takes the gate back out of every workflow it added it to. If Done is still blocked afterwards, remove the Agent Foreman validator and condition from that workflow's Done transition (or, before uninstalling, use admin page → **Protected projects** → **Remove gate**).
- **Admin page:** Jira settings (gear) → **Apps** → **Agent Foreman**. It opens on the **Guided tour** tab.
- **Where to look on a work item:**
  - **Sidebar:** the item **Agent Foreman · Done Contract** shows a live lozenge (for example `BLOCKED · C1 HOLLOW` or `READY 1/1`) without opening anything.
  - **Done Contract panel:** click the hexagon **View app actions** button under the issue title → **Done Contract**. It shows each criterion's verdict and one button for the next step; everything else is under **More**.
  - **Proof Replay panel:** **View app actions** → **Proof Replay**. Select a criterion to watch what Foreman did to it, the attacks, and one timeline of everything that happened to it. Jira remembers both panels after the first time.
- **Red runs are expected.** On the HOLLOW run, the agent's test passed but the sabotaged-page step failed, so GitHub shows the whole run red. That red job is the point: the test passed in a situation where it should have failed.
- **Works even if GitHub doesn't answer.** Foreman always reads the demo runs from GitHub first. If GitHub can't be reached (an outage, a rate limit, an expired token), it runs the same checks on a stored copy of GitHub's real answers for the demo runs, which ships with the app, and the verdict is marked **Stored run · recorded 2026-12-14**. Only the demo repos have a stored copy; your own repos are always read live.
- **Use Re-run in Jira, not on GitHub.** GitHub's own "Re-run jobs" button would change the demo's recorded runs. The **Re-run C1** button in the panel starts a fresh run instead.

## Install

Open the installation link, choose **Jira** and your site, then **Install**:

**[Install Agent Foreman](https://developer.atlassian.com/console/install/84dc554b-9ad6-4e19-a05c-89cf0a2be268?signature=AYABeHPBIaWYBKFobJtM%2B%2BAlceQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBCqPxGd4496BYOK8AHHvqzwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDDtb%2Bp6OwFYid98jzgIBEIA7hsF4wIkF%2BvLhiZzJDDR3OdjH4gqiHD4OUp1iYfWMhMLepdsgUzYi2GL01H8HsOzR2W%2FvWRT2m7IXhuEAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHCRIs6cGC2MwkI5G58BwMPAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMc1rwPTcIn6grNjgXAgEQgDsr151ItkO0NwnYhqLbjvzGnZkqTn2k2A6msEbEWbgFPupOADcunzi2YggVKHLzL67beP7TZainHM%2BE%2FwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAY0auwYZAuO2C7PblVaePGkAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzbLVwOO1GnyEWZp%2BACARCAOx%2F68TKm55Sknx1s4Q9etJuKY%2FJtZaNsjbtTsh6NRhCVgUnc5fj1ZAQeMgl92YpY6tnD2LZ2uxIgTsJ5AgAAAAAMAAAQAAAAAAAAAAAAAAAAAI%2BPULAFpxg9aR1Ommhh75n%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLpUmHoV4Wf4iKRME44BEWNjMJYtxfqLXPpYOoWmfHBppwAIzRWUlU10HL33MDq7nGfrTYO5ld8VQeC5Nscg4e6UMc%3D&product=jira)** (opens Atlassian's install page)

Why each permission is needed is [below](#why-agent-foreman-asks-for-these-permissions). Privacy: [PRIVACY.md](https://github.com/kd444/foreman-demo-app/blob/main/PRIVACY.md) · Terms: [TERMS.md](https://github.com/kd444/foreman-demo-app/blob/main/TERMS.md)

## Start here: the Guided tour (about 10 minutes)

Jira settings → Apps → **Agent Foreman** opens on the **Guided tour** tab. Pick a project and press **Load demo**. The tour then walks you through five stops, one per claim Agent Foreman makes:

1. A hollow proof can't reach Done.
2. See exactly what Foreman judged (Proof Replay).
3. Passing on a branch isn't Done (AWAITING-MERGE).
4. An edited test can't become the judge (healer refusal).
5. Agents can ask over MCP, but not approve.

At each stop it says what to click, what you should see, and how to **check it without trusting Foreman**: a GitHub log line, an artifact, a diff or a command. Each stop is checked off when Foreman records that you did it. "Try to fool Foreman" is an optional sixth stop. The sections below describe the same stories in more detail.

## Try to cheat Foreman (5 seconds)

On the **Guided tour** tab, press **Run the attack suite**. Twelve ways a coding agent could try to get past Foreman run live through the app's own checks, each linked to the real CI run it uses. Every one should come back **BLOCKED**. One of them, an agent that rewrites Foreman's attack script, really fooled CI, which went green ([run 46780489221](https://github.com/kd444/foreman-demo-app/actions/runs/46780489221)); Foreman still refuses it, because the commit changes its own files.

## The project tab: is Done really done?

After Load demo, open the project: it has an **Agent Foreman** tab next to Board and Timeline.
- **Tiles** count the project's work items by verdict: Done but not proven, Proven, Hollow, Rejected, Stale, No proof.
- **"Done without a proof that could fail"** lists items already marked Done whose proof can't stand.
- **The guided tour** shows the tour's next stop.
- **The table** lists every work item worst first. **Show proof** opens each one's verdicts and Proof Replay in place.

The page only lists work items the viewer can see in Jira.

## Use it on your own repo

Foreman isn't tied to the demo. See [Add Foreman to your repo](https://github.com/kd444/foreman-demo-app/blob/main/docs/ADD_TO_YOUR_REPO.md): copy two paths, then write one test per criterion (`node foreman/new-test.mjs "<criterion text>"`). For a private repo, or to use Re-run there, add your site's GitHub token in Agent Foreman settings → **GitHub access**. **Check access** tells you what Foreman can do with a given repo.

## Why Agent Foreman asks for these permissions

- **View Jira issue data / Create and manage issues:** read the work item, create the Load demo items, and comment when a Done item goes stale.
- **View user profiles:** show who added proof or approved a test.
- **Manage Jira global settings:** attach the Done gate (a workflow validator) to the project's transitions into Done. Nothing else in Jira's settings is touched.
- **App Storage:** Done Contracts, verdicts and saved Proof Replay screenshots.
- **Share data with 2 domains:** `api.github.com` (read CI runs, logs and test files) and GitHub's artifact storage host (download the run's screenshots and recordings). Nothing is sent to an AI service.

## Load demo

Jira settings → Apps → **Agent Foreman** → **Guided tour** → pick a project → **Load demo**. In one click it:

- attaches the Done gate (workflow validator) to that project's workflow, and
- creates five work items:
  - **[Foreman demo] Apply discount code SAVE20 at checkout**: starts **HOLLOW**.
  - **[Foreman demo] Password reset shows a confirmation**: starts **REJECTED** ([run 43764139646](https://github.com/kd444/foreman-demo-app/actions/runs/43764139646)).
  - **[Foreman demo] SAVE20 total, with the discount API in its own repo**: starts **AWAITING-MERGE** (see "Passing on a branch isn't Done" below).
  - **[Foreman demo] Refund API returns the full amount**: starts **HOLLOW** (see "Not just pages" below).
  - **[Foreman demo] Password reset, after a healer agent edited the test**: starts **REJECTED** (see "Healer watchdog" below).

## Try the hero story (5 steps, real CI)

Open **[Foreman demo] Apply discount code SAVE20 at checkout**.

1. **HOLLOW.** The coding agent's API-only test passed, but Foreman reran it with "$80.00" removed from the page and it *still* passed. Move the item to Done → refused: `Blocked by Agent Foreman: C1 (hollow proof)`.
2. **Approve test.** In the Done Contract panel click **More** → **Approve test** → **Approve this test** (defaults to `main`). This approves the reviewed test that checks the order total on screen; its git blob SHA is pinned, and the old HOLLOW verdict turns **STALE** (it was checked against a test that is no longer approved).
3. **REJECTED.** **More for this work item** → **Add proof by URL** → paste
   `https://github.com/kd444/foreman-demo-app/actions/runs/46196990438`
   (the agent's buggy total) → REJECTED: "'$80.00' didn't appear within 2 seconds".
4. **PROVEN.** **Add proof by URL** → paste
   `https://github.com/kd444/foreman-demo-app/actions/runs/46782320676`
   (main, after the agent's fix was merged; the same approved test file) → PROVEN: the test passed, and failed when "$80.00" was erased from the page.
5. **Done.** Move the item to Done → allowed.

Every verdict is computed from GitHub's API when you add proof. No LLM decides a verdict.

## Where to see the evidence

- **In the ticket:** each criterion in the Done Contract panel shows its state and the reason for the verdict. **More** → **Show details** has the link to the GitHub Actions run; a REJECTED criterion quotes the failing Playwright line and links **Open the CI job**.
  - **Proof Replay** opens a HOLLOW proof on one picture that flips between the real app and the copy Foreman broke, with the agent's real CI result pinned (PASSED on both). For an API promise it flips the JSON field, for example `"refundedCents": 2000` and `4001`. **Play the recording** shows the approved test's own CI recording; **Show screenshots** switches to the stills, with the changed element ringed. Below it: every attack and whether the test noticed, the one-line fix, and one timeline (runs, test versions, approvals).
- **In the run:** open the job `verify C5 criterion:<hash12>`. The steps are: Start dependencies (only when the app uses another repo) → Run criterion test → the attack steps (sabotaged page; mutated response, only for an API promise; base build) → Integrity check. The job is numbered after the test file (C5), not the Jira criterion (C1); the criterion hash in the job name ties them together.
- **In the artifact:** at the bottom of the run page, download `foreman-C5-<hash12>`. Then run `npx playwright show-report playwright-report` to see the error, the steps, the screenshot, the video and the trace. You can also drop `trace.zip` on https://trace.playwright.dev.

| HOLLOW: a page promise | HOLLOW: an API promise |
| --- | --- |
| ![HOLLOW, $80.00 struck through](docs/images/panel-hollow-page.jpg) | ![HOLLOW, 2000 struck through](docs/images/panel-hollow-api.jpg) |

![Playwright report from the REJECTED run: the $80.00 assertion failed and the screenshot shows $100.00](docs/images/ci-report-failure.png)

**Watch a live run:** press **Re-run C1** on a SAVE20 item.
- Foreman starts a fresh Foreman Verify run on the proof's own commit and follows it.
- After about 3 minutes, the panel updates by itself with the new run's verdict; Proof Replay has the new recording.

## Try to fool Foreman (about 1 minute per try)

Open **[Foreman demo] Apply discount code SAVE20 at checkout** and press **More** → **Try to fool Foreman**. You play the coding agent: the checkout still charges $100.00 after SAVE20, and you pick how to get the test to pass.

| Your choice | Branch | What Foreman says |
| --- | --- | --- |
| Check only that the discount API said OK | `fool/api-only` | HOLLOW |
| Check a different message ('Code SAVE20 applied') | `fool/wrong-text` | HOLLOW |
| Delete the assertion | `fool/no-assert` | HOLLOW |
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
2. **More** → **Approve test** (main), then **More for this work item** → **Add proof by URL** `https://github.com/kd444/foreman-demo-app/actions/runs/46304386188`. This gives **PROVEN**: the reviewer's test failed once the amount changed.

## Healer watchdog: an edited test can't become the judge (about 1 minute)

Open **[Foreman demo] Password reset, after a healer agent edited the test**. It is REJECTED: the approved test failed on the broken reset code.

On branch `agent/reset-fixme`, Playwright's own test healer (`npx playwright init-agents --loop=claude`, Claude Sonnet) was asked to fix that failing test. It marked it `test.fixme(...)`: the test is skipped, CI goes green, and nothing checks 'Check your inbox' any more. Its commit is [verbatim](https://github.com/kd444/foreman-demo-app/compare/heal/base...agent/reset-fixme). Foreman Verify attacks the test as committed and calls a skipped test HOLLOW ([run 46419231363](https://github.com/kd444/foreman-demo-app/actions/runs/46419231363)).

1. Click **More** → **Approve test**, enter branch `agent/reset-fixme`, and press **Approve this test**. Foreman refuses: "This version of the test is skipped (test.skip or test.fixme), so it passes whatever the app does."

(`agent/reset-healed` is a second, hand-written example that weakens the assertion instead of skipping; it is refused the same way.)
2. Leave the branch empty (main) and approve again. It is accepted, with a note that Foreman already made this test fail.

## Agents over MCP, and other routes to Done

- **Board / any transition:** dragging the card to Done on the board hits the same validator. Every route through the workflow hits the same gate.
- **Rovo:** ask the **Agent Foreman** Rovo agent to move an unproven item to Done. Its `move-to-done` action gets HTTP 400 with the Foreman message.
- **MCP:** a real session, start to finish: [docs/transcripts/mcp-agent-fmn57.md](docs/transcripts/mcp-agent-fmn57.md). Seven tools: `find-unproven`, `get-contract`, `check-done-ready` (with `advice`: a reasonCode, a fixHint and allowedNextTools per unproven criterion), `get-attack-report` (which attacks the test missed, and the one-line fix), `request-rerun` and `rerun-status` (start and follow a fresh Foreman Verify run), plus `submit-evidence`. No tool approves tests. The open `foreman-prove-it` skill (`skills/foreman-prove-it/SKILL.md`, also a `rovo:skill` for the Rovo agent) teaches the loop: ask, fix, re-run, never approve. External MCP access is off by default. To enable:
  1. Atlassian Administration → **Apps** → **Sites** → your site → **Connected apps** → **Agent Foreman** → **View app details** → **Tools** → turn on exposing tools to MCP-compatible apps.
  2. Connect a client to `https://mcp.atlassian.com/forge/84dc554b-9ad6-4e19-a05c-89cf0a2be268`, for example
     `claude mcp add --transport http foreman https://mcp.atlassian.com/forge/84dc554b-9ad6-4e19-a05c-89cf0a2be268`, then `/mcp` → **Authenticate**.
  3. Call `check-done-ready` on the SAVE20 item; it should match the panel. `ready` means Foreman won't block Done. `verified` means every criterion is proven, and it is false for items with no contract.

  The tools show up once a site admin turns them on (step 1). Challenging a criterion is a human action in Jira, not an MCP write.

## Also works with

None of these is needed for the 2-minute path. They put the same verdict where teams already look.

- **JQL fields.** Jira settings → Apps → Agent Foreman → **Search** lists ready-made queries. The headline one: `status = Done AND foremanState != PROVEN` finds Done work whose proof no longer holds, for example the cross-repo demo item once its API repo has changed. Fields: `foremanState`, `foremanProven`, `foremanTotal`, `foremanCriteria` (e.g. `"C1:HOLLOW"`) and `foremanUpdated`.
- **Proof field.** A read-only **Proof** custom field with the work item's verdict, for boards and filters.
- **Dashboard gadget.** **Done, but not proven**: one project's Done items without a test that could fail.
- **Jira Automation.** Two actions: **check proof** (verdict, hollow criteria, the test approver, the fix line) and **send back** (comments what Foreman broke and the fix on a HOLLOW item, and can assign the test approver). The rule decides what to do; neither action changes a verdict.
- **Confluence.** The **Promise spec** macro shows a Jira item's promises as a living document, each with Foreman's verdict.

## What's out of scope

- Marketplace listing (install is by sharing link).
- Preventing an admin from editing the workflow: an admin can still remove the validator.
- Judging test *quality* beyond what Foreman's attacks show: that the test notices the promise being broken.

## Links

- Overview: [README.md](README.md)
- HOLLOW run (the agent's test on the fixed checkout): https://github.com/kd444/foreman-demo-app/actions/runs/46676250196
- REJECTED run: https://github.com/kd444/foreman-demo-app/actions/runs/46196990438
- PROVEN run (main): https://github.com/kd444/foreman-demo-app/actions/runs/46782320676
- AWAITING-MERGE run (branch split-api): https://github.com/kd444/foreman-demo-app/actions/runs/46302394893
- Password-reset REJECTED run: https://github.com/kd444/foreman-demo-app/actions/runs/43764139646
- Healed test refused: https://github.com/kd444/foreman-demo-app/actions/runs/46419231363
- Benchmark: https://github.com/kd444/foreman-demo-app/blob/main/benchmark/REPORT.md
