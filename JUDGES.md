# Agent Foreman — Judge guide

**Foreman breaks the very thing the ticket promised. If the test a person approved for it still passes, that test is hollow and Jira refuses Done.**

<a id="the-2-minute-path"></a>

## The short path

You need a Jira Cloud site where you are a site admin, with at least one project (any template; create one if the site is new). A free site works. Prefer to watch first? Here is the [demo video](https://youtu.be/MPCbHitP364). Not a site admin, or no time to install? Open the [recorded runs](https://kd444.github.io/foreman-demo-app/try/) in your browser.

1. **Install** with the [link below](#install): choose **Jira** and your site, then **Install**. If it also offers Confluence, that only adds an optional page macro; you can skip it.
2. Jira settings (gear) → **Marketplace apps** → in the left sidebar, under **Apps**, **Agent Foreman** → pick any project → **Load demo**. (Jira opens on a page saying "App management has moved". Ignore it. If there's no sidebar, open it with the icon at the top left.) *You should see:* seven work items named **[Foreman demo] …**, in about 20 seconds.
3. Open **[Foreman demo] Apply discount code SAVE20 at checkout** and move it to **Done**. *You should see:* `Transition failed: Blocked by Agent Foreman: C1 (hollow proof).`
4. Read the **Done Contract** panel under the description. *You should see:* **HOLLOW**: "This test missed it: it still passed on a page without '$80.00'."

   <img src="docs/images/panel-hollow-page.jpg" alt="Done Contract panel: DONE BLOCKED, C1 HOLLOW, the test still passed on a page without $80.00" width="520">
5. Under the title, **View app actions** (hexagon) → **Proof Replay** → select **C1**. *You should see:* the real checkout reading $80.00 and the same checkout with "$80.00" erased, the agent's test PASSED on both: **HOLLOW**.

   <img src="docs/images/hollow.webp" alt="Proof Replay: the real page and the page with $80.00 erased; the agent's test passed on both" width="520">
6. Back in the panel, press **Approve a stronger test**, then **Approve this test** (the form is already filled in). *You should see:* Foreman finds that test's CI run by itself and C1 turns **PROVEN**. Now move the item to **Done**: Jira lets it through.

   <img src="docs/images/panel-proven-page.jpg" alt="Done Contract panel: READY FOR DONE, C1 PROVEN, the test failed once $80.00 was erased" width="520">

7. Open **[Foreman demo] Cap every discount at $15.00** and move it to **Done**. This change made the total $85.00 and edited the older $80.00 tests to match, so they pass. *You should see:* Jira refuses and names an older SAVE20 work item whose promise it breaks, "and 1 more". In its **Done Contract** panel, press **It's a bug**: Done stays blocked until that older promise holds again. (**The promise changed** would retire it instead.)

That is the whole idea: same app, same promise, a test that can fail, and a promise that later work can't quietly rewrite. For more: the [guided tour](#start-here-the-guided-tour-about-10-minutes) (five stops, about 10 minutes), the [attack suite](#try-to-cheat-foreman-5-seconds) (5 seconds), and every other story in [docs/JUDGES-MORE.md](docs/JUDGES-MORE.md).

## If something looks odd

- **A red run on GitHub is expected.** On a HOLLOW run the agent's test passed but the sabotaged-page step failed, so GitHub shows the job red. That red job is the point.
- **Use Re-run in Jira, not GitHub's "Re-run jobs".** GitHub's button changes the demo's recorded runs; **Re-run C1** in the panel starts a fresh one.
- **GitHub down or rate-limited?** For the demo repos only, Foreman runs the same checks on a stored copy of GitHub's real answers, and the panel's **Show details** says so, with the date they were recorded. One check isn't in that copy: whether an earlier merged change broke another work item's test. For a recorded run, Foreman skips it only when GitHub doesn't answer. Your own repos are always read live.
- **Load demo once.** A second load adds a second set with the same names.
- **Opening a run on GitHub:** the result is public, but GitHub asks you to sign in to read the logs.
- **Panels not showing?** Both panels live under **View app actions** under the issue title. Jira remembers them after the first time. The sidebar item **Agent Foreman · Done Contract** shows the verdict without opening anything.
- **Uninstalling:** Foreman takes its Done gate back out of every workflow it added it to. If Done is still blocked, remove the Agent Foreman validator and condition from that workflow's Done transition, or use admin page → **Protected projects** → **Remove gate** first.
- **Rovo agent:** needs a Jira plan that includes Rovo. Everything else works on a free site. Team-managed and company-managed projects both work.

## Install

Open the installation link, choose **Jira** and your site, then **Install**:

**[Install Agent Foreman](https://developer.atlassian.com/console/install/84dc554b-9ad6-4e19-a05c-89cf0a2be268?signature=AYABeJ9AyaupG95%2FuxzilTHmnjEAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBYNy5f1Tcz05YBiDuuIXMTgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJf9u30I7UQ%2BqBrp%2FwIBEIA7lWn%2BGf8sJ%2BWnNIOh0y7NqStNq2A37HkxQ7IEkKm3G50cxyA%2BziuYgi%2F54l0AQHbdXGahe%2FV7HHWHLJwAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEh8h4SUu4%2FMFdvKxzd%2Fi6uAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMR1jr9cZi5YXAbnEWAgEQgDucq%2Fw1jWiqg2SVSI5%2FvnYMIg%2BFplHNsyWOZH8%2BUK0W4BIlDqflcv0u35H9Aha5x9DOn1DdMxVUTXlMXgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZ4hfCqsyIk4rdDhSahcv0gAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxv%2BcgUTjc7hFiLQhsCARCAOxJa6ii9bK2PoINFgReWVYt2yJdR%2BGHXXlzw98Tac9NzlaiBe%2FAZLl%2BTHHzwRXG%2BeLpVGmfY7gpxInGjAgAAAAAMAAAQAAAAAAAAAAAAAAAAANwsO%2BrhK%2Fkh8kKLAuMXMmn%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJrNjS6GsOz5AwdOHkDRsG9loG0V2MBjdTX3mwWaRODBQlMpdAFIN%2BqB%2BjcEXF1LCuX8nmyoxjfX9NlpuZJUgcpxek%3D&product=jira&product=confluence)** (opens Atlassian's install page)

Why each permission is needed is [below](#why-agent-foreman-asks-for-these-permissions). Privacy: [PRIVACY.md](https://github.com/kd444/foreman-demo-app/blob/main/PRIVACY.md) · Terms: [TERMS.md](https://github.com/kd444/foreman-demo-app/blob/main/TERMS.md)

## Start here: the Guided tour (about 10 minutes)

Jira settings → Marketplace apps → **Agent Foreman** (left sidebar) opens on the **Guided tour** tab. Pick a project and press **Load demo**. The tour then walks you through five stops, one per claim Agent Foreman makes:

1. A hollow proof can't reach Done.
2. See exactly what Foreman judged (Proof Replay).
3. A test that can fail opens Done (PROVEN).
4. Passing on a branch isn't Done (AWAITING-MERGE).
5. An edited test can't become the judge (healer refusal).

At each stop it says what to click, what you should see, and how to **check it without trusting Foreman**: a GitHub log line, an artifact, a diff or a command. Each stop is checked off when Foreman records that you did it. Two more stops are optional: asking Foreman from an agent over MCP (it needs an MCP client), and "Try to fool Foreman". [docs/JUDGES-MORE.md](docs/JUDGES-MORE.md) describes the same stories in more detail.

## Try to cheat Foreman (5 seconds)

On the **Guided tour** tab, press **Run the attack suite**. Twelve ways a coding agent could try to get past Foreman run live through the app's own checks. Five use real CI runs, each linked; the other seven test the app's own rules, such as who may approve a test. Every one should come back **STOPPED**. One of them, an agent that rewrites Foreman's attack script, really fooled CI, which went green ([run 46780489221](https://github.com/kd444/foreman-demo-app/actions/runs/46780489221)); Foreman still refuses it, because the commit changes its own files.

## Why Agent Foreman asks for these permissions

- **View Jira issue data / Create and manage issues:** read the work item, create the Load demo items, and comment when a Done item goes stale.
- **View user profiles:** show who added proof or approved a test.
- **Manage Jira global settings:** attach the Done gate (a workflow validator) to the project's transitions into Done. Nothing else in Jira's settings is touched.
- **App Storage:** Done Contracts, verdicts and saved Proof Replay screenshots.
- **Share data with 2 domains:** `api.github.com` (read CI runs, logs and test files) and `*.blob.core.windows.net` (where GitHub keeps run logs and artifacts, such as the screenshots and recordings). No AI service decides a verdict; the optional Rovo agent runs on Atlassian's Rovo.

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
