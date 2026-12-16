# Scope and limits

- Playwright on GitHub Actions only (npm, yarn or pnpm; one app origin). Bitbucket Pipelines and Cypress are on the roadmap.
- It can't attack a promise that something does *not* happen ("an empty todo isn't added"): those come back INCONCLUSIVE, never PROVEN. 6 of Playwright's 23 TodoMVC tests are like that.
- It can't erase text the page splits across tags, like a counter drawn as "**1** item left".
- It proves the test would notice its promise breaking, not that the test catches every bug, or that the promise is the right one. And it doesn't prove the feature was built honestly: a page with $80.00 typed in passes the erase attack. Promise the source too (`` `POST /api/discount $.totalCents == 8000` ``) and Foreman refuses a page that doesn't follow it, though not a typed-in API.
- The automatic pickup checks up to three new runs every five minutes, from each repo's 30 most recent Foreman Verify runs, and only on repos Foreman has a GitHub token for. A busy site can lag a few sweeps; Re-run is always there.
- HOLLOW needs a GitHub token that can read job logs. A Jira admin can still remove the gate from a workflow.
- We built and graded our own benchmark. One of our twelve attacks really fooled CI; Foreman refuses it because the commit changes Foreman's own files.
