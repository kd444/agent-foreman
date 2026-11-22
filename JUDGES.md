# Agent Foreman — Judge guide

**One line:** AI agents can mark Jira work Done. Agent Foreman makes them prove it — per acceptance criterion, with a human-approved browser test, before Jira allows Done.

## Problem

Coding agents (and humans) declare “done” when the behaviour the ticket promised still fails. Checklists and green CI are not the same as “criterion C3 still works for a user.” Teams need a **fail-closed** Done that cites the **exact failing assertion**, not a vague red build.

## What this app solves

| Without Foreman | With Foreman |
| --- | --- |
| Done is a declaration | Done is a gated state |
| “Tests passed” is enough | Each criterion needs **checked** proof |
| Agents and UI can race past review | Same gate for UI, REST, Rovo, and MCP |
| Follow-ups get lost in chat | Confirm once → linked Jira task; original stays blocked |

## Main features (in scope)

1. **Done Contract** — criteria on the issue (`C1…Cn`), each with a proof rule and version.
2. **Fail-closed Done gate** — workflow validator blocks Done until every criterion is proven (fail-closed on storage errors too).
3. **Foreman Verify** — GitHub Actions runs a **human-approved** Playwright test pinned by **blob SHA** for that criterion version.
4. **Stored verdicts** — panel shows PROVEN / REJECTED / NO PROOF / STALE with the check reason (e.g. assertion text + commit).
5. **Stale on edit** — change criterion text/rule → old proof becomes STALE.
6. **Ask Foreman** — grounded status/why; propose a follow-up; **Confirm** writes once (single-use); LLM never invents “proven.”
7. **Rovo + MCP** — same readiness/contract tools agents use outside Jira.
8. **Meet (optional)** — voice read of the same facts; speakers are never verified; writes still Confirm in the panel.

## Out of scope (do not expect)

- Meeting bot that clicks Jira or “runs the product” for you  
- Full backlog PM search as the product  
- Post-closure living proof / payment-latency monitoring as a hero feature  
- Four-case sample loader (deferred)  

## Demo order (record this)

**Story question:** *The password-reset PR merged. Can a user actually tell their reset request succeeded?*

1. Open **FMN-6** → try **Done** immediately → Jira refuses (Blocked by Agent Foreman…).
2. Open **C3 in the panel before chat** — criterion text (“Check your inbox within 2 seconds”), REJECTED reason, tested commit, run/trace link; note **C4 has no proof** (different explanation than a failed test).
3. **Ask Foreman:** `Why did C3 fail?` → `I'll fix it Monday` → `actually Tuesday` → Confirm → linked task; **FMN-6 still open**.
5. **MCP/Rovo** — one call returning the same ticket, criterion, verdict.
6. **Meet** — optional, cut first if time is tight.

## Fresh install (judge must reproduce)

1. Install via the **sharing link** in `docs/FRESH_INSTALL.md` (paste into Devpost). Production is live; Distribution = Sharing with anyone · Jira.
2. Open the demo project/issue named in the submission (or seed one FMN-style contract). On Darshan’s site: **FMN-6**.
3. Attach the Done gate to the Done transition if the demo site does not ship it pre-wired (Project settings → Workflows → transition to Done → Add validator → Agent Foreman).
4. Confirm you can: refuse Done → open C3 evidence with **your** permissions → Confirm one follow-up.

**Access checklist (before recording):**

- [x] Sharing link enabled (anyone + Jira)  
- [x] Evidence URL opens logged out — https://github.com/kd444/foreman-demo-app/actions/runs/43764139646  
- [ ] Judge can install on their own site without a call with us  
- [ ] Gate fires on Done  
- [ ] Rejected criterion reason visible in panel  
- [ ] Confirm creates/updates a linked task  

## Reset (ops / site admin)

Prefer a pre-seeded demo issue. If using ops seed on a controlled site, see `ops.sh` + `evidence/done-gate-e2e/SCRIPT.md` (test-only; not for Marketplace judges).

## Product vs garnish

| Hero | Garnish |
| --- | --- |

## Links

- C3 reject run (public): https://github.com/kd444/foreman-demo-app/actions/runs/43764139646  
- Demo app under test: https://github.com/kd444/foreman-demo-app  
- Judge install notes: `docs/FRESH_INSTALL.md`  
- Done-gate E2E script (internal): `evidence/done-gate-e2e/SCRIPT.md`  
