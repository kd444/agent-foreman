import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dispatchForemanVerify } from '../src/verify/dispatch.js';

test('dispatchForemanVerify: validates repo and requires token', async () => {
  assert.equal((await dispatchForemanVerify({ repo: 'bad' }, { token: 'x' })).error.includes('owner/repo'), true);
});

test('dispatchForemanVerify: posts workflow_dispatch and returns actions URL', async () => {
  const calls = [];
  const fakeFetch = async (url, opts) => {
    calls.push({ url, method: opts.method, body: JSON.parse(opts.body) });
    return { status: 204, text: async () => '' };
  };
  const r = await dispatchForemanVerify(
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
    { token: 't', fetch: async () => ({ status: 404, text: async () => '' }) },
  );
  assert.ok(r404.error.includes('not found'));
  const r403 = await dispatchForemanVerify(
    { token: 't', fetch: async () => ({ status: 403, text: async () => '' }) },
  );
  assert.ok(r403.error.includes('refused'));
});
