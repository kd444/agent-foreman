# Agent Foreman

AI agents can mark Jira work Done. Agent Foreman makes them prove it. Each work item gets a **Done Contract**: a list of acceptance criteria, each bound to a human-approved Playwright test pinned by git blob SHA. The GitHub Actions workflow **Foreman Verify** runs one job per criterion, and a Jira workflow validator blocks Done until every criterion is proven (fail-closed). **Hollow Proof** checks that a passing test can actually fail: Foreman Verify reruns it (a) with the criterion's quoted on-screen text removed from the page by a sabotage proxy and (b) on the code from before the test was added. If a counter-take still passes, the proof is HOLLOW and Done stays blocked. PROVEN requires the test to pass and at least one counter-take to make it fail. No LLM decides a verdict.

**Judges:** start at [JUDGES.md](JUDGES.md). The public judge guide lives in the [foreman-demo-app README](https://github.com/kd444/foreman-demo-app) ("For judges").

## Layout

| Path | What it is |
| --- | --- |
| `manifest.yml` | Forge modules: issue panel, issue sidebar context, admin page, workflow validator, Rovo agent, actions, `rovo:mcp` |
| `src/contract.js` | Done Contract storage (Forge KVS), evidence, test approval, criterion versions / staleness |
| `src/readiness.js` | Pure readiness logic: verdicts, gate message |
| `src/gate.js`, `src/gateLogic.js` | The Done gate (`jira:workflowValidator`), fail-closed on read errors |
| `src/verify/` | Evidence verification, including Foreman Verify run parsing and Hollow Proof counter-takes |
| `src/actions.js` | Rovo / MCP actions: get-contract, check-done-ready, submit-evidence, get-foreman-settings, move-to-done |
| `src/contextStatus.js` | Live lozenge for the issue sidebar item (e.g. `BLOCKED · C1 HOLLOW`, `READY 1/1`) |
| `src/samples.js` | Admin sample data; `loadDemo` attaches the gate and creates the SAVE20 and password-reset demo items |
| `src/workflows.js` | Attach / detach / inspect the Done gate on a project's workflows |
| `src/frontend/index.jsx` | UI Kit Done Contract panel |
| `src/frontend/context.jsx` | Compact Done Contract summary in the issue sidebar |
| `src/frontend/admin.jsx` | Admin page (settings, Sample data → Load demo) |
| `test/` | Unit tests (`node --test`) |

## States

- **PROVEN** — approved test passed, and at least one counter-take made it fail
- **HOLLOW** — test passed, but a counter-take still passed; Done blocked
- **REJECTED** — the approved test failed; the reason is stored
- **STALE** — the criterion changed after the proof was recorded
- **NO PROOF** — nothing attached yet
- **UNVERIFIED** — proof attached but could not be checked
- **CHALLENGED** — a human reviewer challenged the proof in Jira

## Secrets

Secrets live in `.env` (gitignored). Copy `.env.example` and fill it in. Never commit `.env`.

## Run and deploy

Unit tests (99 tests: 98 pass, 1 skipped):

```bash
cd test && node --test
```

Forge CLI. Two environments: `development` for testing, `production` for the shared install judges use.

```bash
source ~/.nvm/nvm.sh && nvm use 24
forge deploy -e development
forge install --site <site>.atlassian.net --product jira -e development
forge deploy -e production
```
