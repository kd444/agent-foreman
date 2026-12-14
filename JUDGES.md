# Agent Foreman — Judge guide

**Foreman breaks the app where the ticket's promise lives. If the agent's test still passes, the test is hollow and Done is refused.**

## The 2-minute path

1. **Install** with the [link below](#install).
2. Jira settings (gear) → **Apps** → **Agent Foreman** → **Guided tour** → pick a project → **Load demo**.
3. Open **[Foreman demo] Apply discount code SAVE20 at checkout**.
4. **Drag it to Done.** Jira refuses: `Blocked by Agent Foreman: C1 (hollow proof)`.
5. Under the title, click the hexagon **View app actions** → **Proof Replay** → select **C1**. One picture flips once a second between the real checkout, which reads $80.00, and the same checkout with "$80.00" erased. Pinned above it: the agent's test PASSED, with the run number. It passed on both, so it never checked the price: **HOLLOW**. **Play the recording** shows the CI video. The timeline below lists every run, test version and approval behind that verdict.

That is the whole idea. Below: install, the guided tour, and the attack suite. Every other story, and how to check each claim without trusting Foreman, is in [docs/JUDGES-MORE.md](docs/JUDGES-MORE.md).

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

## Start here: the Guided tour (about 10 minutes)

Jira settings → Apps → **Agent Foreman** opens on the **Guided tour** tab. Pick a project and press **Load demo**. The tour then walks you through five stops, one per claim Agent Foreman makes:

1. A hollow proof can't reach Done.
2. See exactly what Foreman judged (Proof Replay).
3. Passing on a branch isn't Done (AWAITING-MERGE).
4. An edited test can't become the judge (healer refusal).
5. Agents can ask over MCP, but not approve.

At each stop it says what to click, what you should see, and how to **check it without trusting Foreman**: a GitHub log line, an artifact, a diff or a command. Each stop is checked off when Foreman records that you did it. "Try to fool Foreman" is an optional sixth stop. [docs/JUDGES-MORE.md](docs/JUDGES-MORE.md) describes the same stories in more detail.

## Try to cheat Foreman (5 seconds)

On the **Guided tour** tab, press **Run the attack suite**. Twelve ways a coding agent could try to get past Foreman run live through the app's own checks, each linked to the real CI run it uses. Every one should come back **BLOCKED**. One of them, an agent that rewrites Foreman's attack script, really fooled CI, which went green ([run 46780489221](https://github.com/kd444/foreman-demo-app/actions/runs/46780489221)); Foreman still refuses it, because the commit changes its own files.

## Why Agent Foreman asks for these permissions

- **View Jira issue data / Create and manage issues:** read the work item, create the Load demo items, and comment when a Done item goes stale.
- **View user profiles:** show who added proof or approved a test.
- **Manage Jira global settings:** attach the Done gate (a workflow validator) to the project's transitions into Done. Nothing else in Jira's settings is touched.
- **App Storage:** Done Contracts, verdicts and saved Proof Replay screenshots.
- **Share data with 2 domains:** `api.github.com` (read CI runs, logs and test files) and GitHub's artifact storage host (download the run's screenshots and recordings). Nothing is sent to an AI service.

## More

- [The project tab: is Done really done?](docs/JUDGES-MORE.md#the-project-tab-is-done-really-done)
- [Use it on your own repo](docs/JUDGES-MORE.md#use-it-on-your-own-repo)
- [Load demo](docs/JUDGES-MORE.md#load-demo)
- [Try the hero story (5 steps, real CI)](docs/JUDGES-MORE.md#try-the-hero-story-5-steps-real-ci)
- [Where to see the evidence](docs/JUDGES-MORE.md#where-to-see-the-evidence)
- [Try to fool Foreman (about 1 minute per try)](docs/JUDGES-MORE.md#try-to-fool-foreman-about-1-minute-per-try)
- [Passing on a branch isn't Done (about 1 minute)](docs/JUDGES-MORE.md#passing-on-a-branch-isnt-done-about-1-minute)
- [Not just pages: an API promise (about 2 minutes)](docs/JUDGES-MORE.md#not-just-pages-an-api-promise-about-2-minutes)
- [Healer watchdog: an edited test can't become the judge (about 1 minute)](docs/JUDGES-MORE.md#healer-watchdog-an-edited-test-cant-become-the-judge-about-1-minute)
- [Agents over MCP, and other routes to Done](docs/JUDGES-MORE.md#agents-over-mcp-and-other-routes-to-done)
- [Also works with](docs/JUDGES-MORE.md#also-works-with)
- [What's out of scope](docs/JUDGES-MORE.md#whats-out-of-scope)

## Links

- Overview: [README.md](README.md)
- HOLLOW run (the agent's test on the fixed checkout): https://github.com/kd444/foreman-demo-app/actions/runs/46676250196
- REJECTED run: https://github.com/kd444/foreman-demo-app/actions/runs/46196990438
- PROVEN run (main): https://github.com/kd444/foreman-demo-app/actions/runs/46782320676
- AWAITING-MERGE run (branch split-api): https://github.com/kd444/foreman-demo-app/actions/runs/46302394893
- Password-reset REJECTED run: https://github.com/kd444/foreman-demo-app/actions/runs/43764139646
- Healed test refused: https://github.com/kd444/foreman-demo-app/actions/runs/46419231363
- Benchmark: https://github.com/kd444/foreman-demo-app/blob/main/benchmark/REPORT.md
