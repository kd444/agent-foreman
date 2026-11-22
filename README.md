# Agent Foreman — Feasibility Spike

AI agents can mark Jira work Done. Agent Foreman makes them prove it.

This is a throwaway Forge app used to test whether the idea is feasible on the Atlassian platform (Codegeist 2026).
Each issue gets a **Done Contract**: a list of criteria that each need current evidence. A Jira workflow validator
blocks every move to Done until all criteria are proven, whoever is asking (human, REST, app, Rovo agent, MCP client).

**Judges:** start at [JUDGES.md](JUDGES.md) (problem, features, demo order, install checklist). Fresh-install gaps: [docs/FRESH_INSTALL.md](docs/FRESH_INSTALL.md).

## Layout

| Path | What it is |
| --- | --- |
| `manifest.yml` | Forge modules: issue panel, workflow validator, Rovo agent, actions, `rovo:mcp`, test web trigger |
| `src/contract.js` | Done Contract storage (Forge KVS), readiness, evidence, criterion versions / staleness |
| `src/gate.js` | The Done gate (`jira:workflowValidator`) |
| `src/actions.js` | Rovo / MCP actions: get-contract, submit-evidence, check-done-ready, edit-criterion, move-to-done |
| `src/jira.js` | Transition-to-Done helper (as user or as app) |
| `src/ops.js` | **Test-only** web trigger (shared-secret header) to seed contracts, add evidence, install the gate |
| `src/frontend/index.jsx` | UI Kit issue panel: PROVEN / STALE / NO PROOF |
| `ops.sh` | Calls the ops web trigger and appends a redacted log to an evidence file |
| `g1b-token.sh` | G1 REST-with-API-token test (token never printed) |
| `evidence/<gate>/` | Logs, screenshots and `RESULTS.md` per spike gate |

## Spike status

| Gate | Result |
| --- | --- |
| G1 Done gate blocks UI, REST (session + API token), asApp, Rovo | PASS |
| G2 Outside agent (Claude Code) via Atlassian MCP | PASS |
| G4 Stale evidence after a criterion edit | PASS |
| G3, G5–G10 / Done-gate E2E | See `evidence/*/RESULTS.md` and `evidence/done-gate-e2e/` |

See `evidence/*/RESULTS.md` for numbers.

## Secrets

All secrets live in `.env` (gitignored, chmod 600). Copy `.env.example` and fill it in. Never commit `.env`.

## Run

```bash
source ~/.nvm/nvm.sh && nvm use 24
forge deploy -e development
forge install --site <site>.atlassian.net --product jira -e development
```
