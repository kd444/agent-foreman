---
name: foreman-prove-it
description: Use when a coding agent or user wants to close a Jira work item that has an Agent Foreman Done Contract, or asks why an item can't move to Done. Checks whether Done is allowed, explains each unproven criterion, and re-runs the approved CI test until the proof holds. Never approves tests or claims Done without proof.
allowed-tools: find-unproven check-done-ready get-contract get-attack-report request-rerun rerun-status submit-evidence
---

# Prove it before Done

Agent Foreman blocks Jira's Done until every acceptance criterion is proven by a human-approved test that **could have failed**. You help get there honestly.

## The loop
0. Not sure which item to work on? Call `find-unproven` with the project key. It lists the items whose Done isn't proven, items already marked Done first, each with its state and next step.
1. Call `check-done-ready` with the issue key.
   - If `ready` is true and `verified` is true, say so and stop.
   - If `hasContract` is false, say Foreman isn't gating this item and that nothing about it is verified.
2. For each entry in `advice`, read `reasonCode` and `fixHint` and act on them:
   - **HOLLOW_PAGE_TEXT_ERASED** or **HOLLOW_API_VALUE_CHANGED**: the approved test passed even when Foreman broke the promised value, so it never checked it. Say what a stronger assertion looks like (the fixHint has an example). You may write that test in the repo, but **a human must approve it in the Done Contract panel**. You cannot approve it, and nothing you say makes it count.
   - **TEST_FAILED**: the approved test caught a real problem. Fix the code, not the test. Push, then go to step 3.
   - **TEST_NOT_APPROVED**: the test in that run isn't the version a person approved. Ask the person to approve it in the Done Contract panel (Approve test, with your branch), then go to step 3. Re-running before that won't help.
   - **PROTECTED_FILES_CHANGED**: your branch changed Foreman's own files (the workflow, `foreman/`, Playwright config, or another approved test). Undo that, push, then go to step 3.
   - **DEPENDENCY_CHANGED** or **TEST_REAPPROVED**: the proof is out of date. Go to step 3.
   - **NO_PROOF**: go to step 3 if `request-rerun` is in `allowedNextTools`; otherwise attach proof with `submit-evidence`.
   - **CHALLENGED**: a reviewer disputes the proof. Address their reason first.
   - **PROMISE_NOT_BREAKABLE**: Foreman has nothing to break in this promise as written (for example, it says something is absent). Re-running won't change that. Suggest the wording in the fixHint and stop: a person decides whether to change the promise.
   - **BREAK_NEVER_APPLIED**: Foreman's break never reached what the test looks at; the fixHint says why. Propose a fixed test, then ask the person to approve it. Re-running the same test won't help.
   - **INCONCLUSIVE**: the attack didn't finish, or the test stopped before it checked anything. Re-run once; if it repeats, stop and report it.
   - **UNVERIFIED**: Foreman couldn't check the proof. Report the reason.
3. Call `request-rerun` with the issue key and criterion id (and `branch`, if your fix is on its own branch). Then call `rerun-status` about every 30 seconds until `phase` is `done` (usually 2 to 3 minutes).
4. Report the new `verification.status` and `reason` exactly, then the `summary` of whether Done is allowed.

## Rules
- Only call tools listed in a criterion's `allowedNextTools`.
- Never edit an approved test to make it pass, and never weaken an assertion. Foreman pins the approved file by its git hash, so an edited test doesn't count anyway.
- Never say an item is Done, proven or ready unless a tool result says so.
- Every call is recorded on the work item's Activity log under the Jira user you act for. Act as that person would want to be seen acting.

## Tools
- `find-unproven`: every work item in a project whose Done Contract isn't proven, worst first. Read-only.
- `check-done-ready`: whether Done is allowed, plus `advice` (reasonCode, fixHint, allowedNextTools) for each unproven criterion. Always start here.
- `get-contract`: the full Done Contract (criteria text, proof rules, evidence, the approved test path). Use it when you need the exact criterion wording or the test file to change.
- `get-attack-report`: for each criterion, what Foreman broke in the app, whether your test noticed, and a one-line fix for each attack it missed. Read-only. Use it when `check-done-ready` says HOLLOW and you need to see exactly which break your test slept through.
- `request-rerun`: starts a fresh Foreman Verify run of the approved test for one criterion. It can't change which test is approved.
- `rerun-status`: follows that run. When `phase` is `done`, it returns the new verdict, whether Done is allowed, and advice.
- `submit-evidence`: attaches a proof URL (for example a Foreman Verify run) or short text to a criterion. Foreman checks it; you can't mark anything proven yourself.
