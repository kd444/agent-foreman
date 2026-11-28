# Agent Foreman — Judge guide

**One line:** Agent Foreman blocks Jira Done until every acceptance criterion is proven by a human-approved browser test — and Hollow Proof checks that the test can actually fail.

## Before you start

- **You need:** a Jira Cloud site where you are a site admin. A company-managed software project is recommended.
- **Admin page:** Jira settings (gear) → **Apps** → **Agent Foreman** → **Sample data**.
- **Where to look on a work item:**
  - **Sidebar:** the item **Agent Foreman · Done Contract** shows a live lozenge (for example `BLOCKED · C1 HOLLOW` or `READY 1/1`) without opening anything.
  - **Full panel:** click the hexagon **View app actions** button under the issue title → **Done Contract**. Jira remembers it after the first time.
- **Red runs are expected.** On the HOLLOW run, the agent's test passed but the "Counter-take: sabotaged page" job failed, so GitHub shows the whole run red. That red job is the point: the test passed in a situation where it should have failed.
- **Please don't click Re-run** on the GitHub Actions runs during judging. The demo uses these exact runs.

## Install

Install with the sharing link in [docs/FRESH_INSTALL.md](docs/FRESH_INSTALL.md) (Distribution = Sharing with anyone · Jira). Accept the scopes for your site.

## Load demo

Jira settings → Apps → **Agent Foreman** → **Sample data** → pick a project → **Load demo**. In one click it:

- attaches the Done gate (workflow validator) to that project's workflow, and
- creates two work items:
  - **[Foreman demo] Apply discount code SAVE20 at checkout** — starts **HOLLOW**
  - **[Foreman demo] Password reset shows a confirmation** — starts **REJECTED** ([run 43764139646](https://github.com/kd444/foreman-demo-app/actions/runs/43764139646))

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

## Other routes

- **Board / any transition:** dragging the card to Done on the board hits the same validator. Every route through the workflow hits the same gate.
- **Rovo:** ask the **Agent Foreman** Rovo agent to move an unproven item to Done. Its `move-to-done` action gets HTTP 400 with the Foreman message.
- **MCP (optional):** read-only tools `get-contract`, `check-done-ready`, `get-foreman-settings`, plus `submit-evidence`. External MCP access is off by default. To enable:
  1. Atlassian Administration → **Apps** → **Sites** → your site → **Connected apps** → **Agent Foreman** → **View app details** → **Enable tools**.
  2. Connect a client to `https://mcp.atlassian.com/forge/84dc554b-9ad6-4e19-a05c-89cf0a2be268`, for example
     `claude mcp add --transport http foreman https://mcp.atlassian.com/forge/84dc554b-9ad6-4e19-a05c-89cf0a2be268`, then `/mcp` → **Authenticate**.
  3. Call `check-done-ready` on the SAVE20 item; it should match the panel.

  MCP works once an admin enables tools. Challenging a criterion is a human action in Jira, not an MCP write.

## What's out of scope

- Marketplace listing (install is by sharing link).
- Voice bots and chat companions — not part of this demo.
- Preventing an admin from editing the workflow: an admin can still remove the validator.
- Judging test *quality* beyond Hollow Proof's two counter-takes.

## Links

- Public judge guide and demo app under test: https://github.com/kd444/foreman-demo-app (README, "For judges")
- HOLLOW run: https://github.com/kd444/foreman-demo-app/actions/runs/46196544196
- REJECTED run: https://github.com/kd444/foreman-demo-app/actions/runs/46196990438
- PROVEN run: https://github.com/kd444/foreman-demo-app/actions/runs/46197129899
- Password-reset REJECTED run: https://github.com/kd444/foreman-demo-app/actions/runs/43764139646
- Install link: [docs/FRESH_INSTALL.md](docs/FRESH_INSTALL.md)
