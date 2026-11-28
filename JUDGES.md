# Agent Foreman — Judge guide

**One line:** Which acceptance criterion is still unproven — and can its proof even fail? Agent Foreman binds each criterion to a human-approved browser test (blob SHA), stores the reject reason, and fail-closes Done until every criterion is checked.

## Problem

Coding agents (and humans) declare work finished when the behaviour the ticket promised still fails. Checklists and green CI are not the same as “criterion C3 still works for a user.” Teams need **checked, criterion-bound proof** that can fail for a visible reason — not a vague red build.

## What this app solves

| Without Foreman | With Foreman |
| --- | --- |
| “Done” is a declaration | Each criterion needs **checked** proof |
| “Tests passed” is enough | Human-approved Playwright pinned by **blob SHA** |
| Failures are opaque | Stored REJECTED reason + commit + run link |
| Agents and UI race past review | Same truth for panel, REST, Rovo, and **MCP** |
| Follow-ups get lost in chat | Confirm once → linked Jira task; original stays open |

## Main features (in scope)

1. **Done Contract** — criteria on the issue (`C1…Cn`), each with a proof rule and version.
2. **Fail-closed Done gate** — workflow validator blocks Done until every criterion is proven (fail-closed on storage errors too). Shown as the *consequence*, not the video headline.
3. **Foreman Verify** — GitHub Actions runs a **human-approved** Playwright test pinned by **blob SHA** for that criterion version.
4. **Stored verdicts** — panel shows PROVEN / REJECTED / NO PROOF / STALE with the check reason (e.g. assertion text + commit).
5. **Stale on edit** — change criterion text/rule → old proof becomes STALE.
6. **Ask Foreman** — grounded status/why; propose a follow-up; **Confirm** writes once (single-use); LLM never invents “proven.”
7. **MCP** — same readiness/contract tools agents use outside Jira (**bonus target**).

## Out of scope (do not expect)

- Meeting bot that clicks Jira or “runs the product” for you  
- Full backlog PM search as the product  
- Post-closure living proof as a hero feature  
- Four-case sample loader (deferred)  
- Marketplace listing before judging (keeps **install-link sharing** alive)

## Demo order (record this)

**Open on:** *Which criterion is unproven — and can its proof even fail?*  

1. Panel on **FMN-6** → **C3 first** — criterion text (“Check your inbox within 2 seconds”), REJECTED reason, tested commit, run/trace link; note **C4 has no proof** (different from a failed test).
2. Then show Done refused (consequence of unproven criteria — not the opening line).
3. **Ask Foreman:** `Why did C3 fail?` → `I'll fix it Monday` → `actually Tuesday` → Confirm → linked task; **FMN-6 still open**.
4. **MCP** — one call returning the same ticket, criterion, verdict.

## Try the hero story yourself (5 minutes, real CI)

After **Load demo** (below), open the **SAVE20** work item it created:

1. It shows **HOLLOW**: the coding agent's test passed, then Foreman reran it with “$80.00” removed from the page and it *still* passed. Try to move it to Done → refused: `C1 (hollow proof)`.
2. Click **Approve test** → **Approve this test** (defaults to `main`): you approve the reviewed test that checks the order total. Its new git blob is pinned.
3. **Add proof** → paste `https://github.com/kd444/foreman-demo-app/actions/runs/46196990438` (the agent's buggy total) → **REJECTED**: “'$80.00' didn't appear within 2 seconds”.
4. **Add proof** → paste `https://github.com/kd444/foreman-demo-app/actions/runs/46197129899` (the agent's fix) → **PROVEN**: passed, and failed when sabotaged and on the old code.
5. Move it to Done → allowed.

Every verdict is computed live from GitHub's API; nothing is stored in the demo.

## Fresh install (judge must reproduce)

1. Install via the **sharing link** in `docs/FRESH_INSTALL.md` (paste into Devpost). Production is live; Distribution = Sharing with anyone · Jira. **Do not** submit Marketplace listing until install-link sharing is no longer needed.
2. Jira settings → Apps → **Agent Foreman** → **Sample data** → pick a project → **Load demo**. One click attaches the Done gate and creates a password-reset work item bound to the real approved Playwright test and the real failing CI run. (On Darshan’s site the same case is **FMN-6**.)
3. On the new work item, click the **hexagon (View app actions)** button under the title → **Done Contract** to open the panel (Jira remembers it after the first time). Then try to move it to Done: Jira refuses with the Foreman message.
4. Confirm you can: see unproven/rejected C3 → open evidence with **your** permissions → Confirm one follow-up.

**Access checklist (before recording):**

- [x] Sharing link enabled (anyone + Jira)  
- [x] Evidence URL opens logged out — https://github.com/kd444/foreman-demo-app/actions/runs/43764139646  
- [ ] Second-site install via sharing link (still open)  
- [ ] Gate fires on Done  
- [ ] Rejected criterion reason visible in panel  
- [ ] Confirm creates/updates a linked task  

## Reset (ops / site admin)

Prefer a pre-seeded demo issue. If using ops seed on a controlled site, see `ops.sh` + `evidence/done-gate-e2e/SCRIPT.md` (test-only; not for Marketplace judges).

## Product vs garnish

| Hero | Garnish / second case |
| --- | --- |

## Links

- C3 reject run (public): https://github.com/kd444/foreman-demo-app/actions/runs/43764139646  
- Demo app under test: https://github.com/kd444/foreman-demo-app  
- Judge install notes: `docs/FRESH_INSTALL.md`  
- Done-gate E2E script (internal): `evidence/done-gate-e2e/SCRIPT.md`  
