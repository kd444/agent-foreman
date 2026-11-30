import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dispatchForemanVerify } from '../src/verify/dispatch.js';

test('dispatchForemanVerify: validates repo and requires token', async () => {
  assert.equal((await dispatchForemanVerify({ repo: 'bad' }, { token: 'x' })).error.includes('owner/repo'), true);
  assert.equal((await dispatchForemanVerify({ repo: 'acme/shop' }, {})).error.includes('GitHub access'), true);
});

test('dispatchForemanVerify: posts workflow_dispatch and returns actions URL', async () => {
  const calls = [];
  const fakeFetch = async (url, opts) => {
    calls.push({ url, method: opts.method, body: JSON.parse(opts.body) });
    return { status: 204, text: async () => '' };
  };
  const r = await dispatchForemanVerify(
    { repo: 'acme/shop', ref: 'main', criterionId: 'c3' },
    { fetch: fakeFetch, token: 'tok' },
  );
  assert.equal(r.ok, true);
  assert.equal(r.criterionId, 'C3');
  assert.equal(r.actionsUrl.includes('foreman-verify.yml'), true);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].body.ref, 'main');
  assert.ok(calls[0].url.includes('/actions/workflows/foreman-verify.yml/dispatches'));
});

test('dispatchForemanVerify: maps 404 and 403', async () => {
  const r404 = await dispatchForemanVerify(
    { repo: 'acme/shop' },
    { token: 't', fetch: async () => ({ status: 404, text: async () => '' }) },
  );
  assert.ok(r404.error.includes('not found'));
  const r403 = await dispatchForemanVerify(
    { repo: 'acme/shop' },
    { token: 't', fetch: async () => ({ status: 403, text: async () => '' }) },
  );
  assert.ok(r403.error.includes('refused'));
});

import { findDispatchedRun } from '../src/verify/dispatch.js';

const runsApi = (runs, status = 200) => async (url, opts) => {
  runsApi.last = { url, opts };
  return { status, json: async () => ({ workflow_runs: runs }) };
};

test('findDispatchedRun: picks the newest dispatch run on the branch since the click', async () => {
  const since = '2026-11-29T20:00:00Z';
  const fetch = runsApi([
    { id: 1, status: 'completed', conclusion: 'success', html_url: 'u1', head_sha: 'a', created_at: '2026-11-28T10:00:00Z' },
    { id: 2, status: 'in_progress', conclusion: null, html_url: 'u2', head_sha: 'b', created_at: '2026-11-29T20:00:05Z' },
    { id: 3, status: 'queued', conclusion: null, html_url: 'u3', head_sha: 'b', created_at: '2026-11-29T19:59:50Z' },
  ]);
  const r = await findDispatchedRun({ repo: 'kd444/foreman-demo-app', ref: 'agent/save20-fix-v2', since }, { fetch, token: 't' });
  assert.equal(r.run.id, 2);
  assert.match(runsApi.last.url, /event=workflow_dispatch&branch=agent%2Fsave20-fix-v2/);
  assert.equal(runsApi.last.opts.headers.Authorization, 'Bearer t');
});

test('findDispatchedRun: no new run yet, and API errors, are reported without throwing', async () => {
  const none = await findDispatchedRun({ repo: 'o/r', ref: 'main', since: '2026-11-29T20:00:00Z' }, { fetch: runsApi([{ id: 9, created_at: '2026-11-01T00:00:00Z' }]) });
  assert.equal(none.run, null);
  const err = await findDispatchedRun({ repo: 'o/r', ref: 'main', since: '2026-11-29T20:00:00Z' }, { fetch: runsApi([], 403) });
  assert.match(err.error, /403/);
});

test('dispatchForemanVerify: a branch without workflow_dispatch gets a plain explanation', async () => {
  const r = await dispatchForemanVerify({ repo: 'o/r', ref: 'buggy-confirmation' }, { token: 't', fetch: async () => ({ status: 422, text: async () => 'no trigger' }) });
  assert.match(r.error, /can't be started from Jira/);
});

test('two people re-run at once: each finds the run whose title carries its own id', async () => {
  const since = '2026-11-30T10:00:00Z';
  const runs = [
    { id: 21, status: 'queued', conclusion: null, html_url: 'mine', head_sha: 'b', created_at: '2026-11-30T10:00:03Z', display_title: 'Foreman Verify FMN-46-C1-abc' },
    { id: 22, status: 'queued', conclusion: null, html_url: 'theirs', head_sha: 'b', created_at: '2026-11-30T10:00:06Z', display_title: 'Foreman Verify FMN-42-C1-xyz' },
  ];
  const mine = await findDispatchedRun({ repo: 'o/r', ref: 'main', since, runId: 'FMN-46-C1-abc' }, { fetch: runsApi(runs) });
  assert.equal(mine.run.id, 21);
  const theirs = await findDispatchedRun({ repo: 'o/r', ref: 'main', since, runId: 'FMN-42-C1-xyz' }, { fetch: runsApi(runs) });
  assert.equal(theirs.run.id, 22);
  const notYet = await findDispatchedRun({ repo: 'o/r', ref: 'main', since, runId: 'FMN-1-C1-zzz' }, { fetch: runsApi(runs) });
  assert.equal(notYet.run, null);
});

test('dispatchForemanVerify: sends the run id as an input, and retries without it on an older branch', async () => {
  const bodies = [];
  const ok = await dispatchForemanVerify({ repo: 'o/r', ref: 'main', runId: 'FMN-46-C1-abc' }, { token: 't', fetch: async (u, o) => { bodies.push(JSON.parse(o.body)); return { status: 204, text: async () => '' }; } });
  assert.deepEqual(bodies[0], { ref: 'main', inputs: { foreman_run_id: 'FMN-46-C1-abc' } });
  assert.equal(ok.runId, 'FMN-46-C1-abc');

  const sent = [];
  const old = await dispatchForemanVerify({ repo: 'o/r', ref: 'agent/old', runId: 'FMN-46-C1-abc' }, { token: 't', fetch: async (u, o) => {
    const b = JSON.parse(o.body); sent.push(b);
    return b.inputs ? { status: 422, text: async () => 'Unexpected inputs provided' } : { status: 204, text: async () => '' };
  } });
  assert.equal(old.ok, true);
  assert.equal(old.runId, undefined);
  assert.deepEqual(sent[1], { ref: 'agent/old' });
});

test('dispatchForemanVerify: one retry when GitHub answers 5xx', async () => {
  let n = 0;
  const r = await dispatchForemanVerify({ repo: 'o/r', ref: 'main', runId: 'FMN-1-C1-a' }, { token: 't', fetch: async () => (++n === 1 ? { status: 502, text: async () => 'Server Error' } : { status: 204, text: async () => '' }) });
  assert.equal(r.ok, true);
  assert.equal(n, 2);
});
