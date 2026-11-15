import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyEvidence } from '../src/verify/index.js';

const fakeFetch = (routes) => async (url) => {
  const hit = routes[url];
  if (!hit) return { status: 404, json: async () => ({}) };
  if (hit === 'throw') throw new Error('network down');
  if (hit === 'hang') return new Promise(() => {});
  return { status: hit.status || 200, json: async () => hit.body };
};

const PR = 'https://api.github.com/repos/o/r/pulls/';
const RUN = 'https://api.github.com/repos/o/r/actions/runs/';

test('any -> not-required', async () => {
  assert.equal((await verifyEvidence('any', { text: 'x' })).status, 'not-required');
});

test('pr-merged', async () => {
  const fetch = fakeFetch({
    [`${PR}1`]: { body: { merged: true, merged_at: '2024-01-01T00:00:00Z', state: 'closed' } },
    [`${PR}2`]: { body: { merged: false, state: 'open' } },
    [`${PR}3`]: { status: 403, body: {} },
    [`${PR}4`]: 'throw',
    [`${PR}5`]: 'hang',
  });
  const v = (url) => verifyEvidence('pr-merged', { url }, { fetch, timeoutMs: 100 });
  assert.equal((await v('https://github.com/o/r/pull/1')).status, 'verified');
  assert.equal((await v('https://github.com/o/r/pull/1/files')).status, 'verified');
  const open = await v('https://github.com/o/r/pull/2');
  assert.equal(open.status, 'rejected');
  assert.match(open.reason, /not merged/);
  assert.equal((await v('https://github.com/o/r/pull/9')).status, 'rejected'); // 404
  assert.equal((await v('https://github.com/o/r/pull/3')).status, 'unverified'); // rate limit
  assert.equal((await v('https://github.com/o/r/pull/4')).status, 'unverified'); // error
  const hung = await v('https://github.com/o/r/pull/5');
  assert.equal(hung.status, 'unverified');
  assert.match(hung.reason, /timed out/);
  assert.equal((await v('https://example.com/pr/1')).status, 'rejected');
  assert.equal((await verifyEvidence('pr-merged', { text: 'merged it' }, { fetch })).status, 'rejected');
});

test('build-green', async () => {
  const fetch = fakeFetch({
    [`${RUN}1`]: { body: { status: 'completed', conclusion: 'success' } },
    [`${RUN}2`]: { body: { status: 'completed', conclusion: 'failure' } },
    [`${RUN}3`]: { body: { status: 'in_progress', conclusion: null } },
  });
  const v = (url) => verifyEvidence('build-green', { url }, { fetch });
  assert.equal((await v('https://github.com/o/r/actions/runs/1')).status, 'verified');
  assert.equal((await v('https://github.com/o/r/actions/runs/2')).status, 'rejected');
  assert.equal((await v('https://github.com/o/r/actions/runs/3')).status, 'unverified');
  assert.equal((await v('https://ci.jenkins.io/job/x/1')).status, 'unverified');
});

test('doc-link', async () => {
  const v = async (url) => (await verifyEvidence('doc-link', { url })).status;
  assert.equal(await v('https://developer.atlassian.com/platform/forge/'), 'verified');
  assert.equal(await v('https://example.com/doc'), 'rejected');
  assert.equal(await v('https://docs.example.org/x'), 'rejected');
  assert.equal(await v('http://localhost:3000/doc'), 'rejected');
  assert.equal(await v('http://192.168.1.4/doc'), 'rejected');
  assert.equal(await v('ftp://files.atlassian.com/x'), 'rejected');
  assert.equal(await v('not a url'), 'rejected');
  assert.equal(await v(''), 'rejected');
});

test('text', async () => {
  const v = async (text) => (await verifyEvidence('text', { text })).status;
  assert.equal(await v('done'), 'rejected');
  assert.equal(await v('OK.'), 'rejected');
  assert.equal(await v('fixed it now'), 'rejected');
  assert.equal(await v('aaaaaaaaaaaaaaaaaaaaaaaaa'), 'rejected');
  assert.equal(await v('Null check missing in saveForm(); empty payload threw TypeError.'), 'verified');
});

test('unknown rule -> unverified', async () => {
  assert.equal((await verifyEvidence('magic', { url: 'x' })).status, 'unverified');
});
