// The CI sweep's small index: a quiet sweep must not read Done Contracts (Forge bills reads by size).
import test from 'node:test';
import assert from 'node:assert/strict';
import { noteContract, sweepWatched, watchRecord, watchKey } from '../src/ciWatch.js';

const approval = (c) => (c.approvedTest && !c.approvedTest.seeded ? c.approvedTest : null);
const item = (key, extra = {}) => ({
  issueKey: key, updatedAt: 't1', criteria: [{ id: 'C1', version: 1, proofRule: 'build-green', approvedTest: { repo: 'A/b', blobSha: 'X' } }],
  evidence: {}, history: ['x'.repeat(9000)], ...extra,
});
const run = (id, branch = 'main') => ({ id, status: 'completed', name: 'Foreman Verify', head_branch: branch, html_url: `r${id}` });

const world = (items, { runs = [run(1)] } = {}) => {
  const kv = new Map();
  const db = new Map(items.map((c) => [c.issueKey, c]));
  const w = { kv, db, runs, opened: [], adopted: [], listed: 0, read: 0, error: null, full: 0 };
  const size = (v) => (v === undefined || v === null ? 1024 : JSON.stringify(v).length);
  const store = {
    get: async (k) => { w.read += size(kv.get(k)); return kv.get(k) ?? null; },
    set: async (k, v) => { kv.set(k, structuredClone(v)); },
    delete: async (k) => { kv.delete(k); },
    list: async (p) => { const out = [...kv].filter(([k]) => k.startsWith(p)).map(([, v]) => structuredClone(v)); w.read += out.length ? size(out) : 1024; return out; },
  };
  w.save = async (c) => { c.updatedAt = `t${Number(c.updatedAt.slice(1)) + 1}`; db.set(c.issueKey, c); await noteContract(c, approval, store); };
  w.deps = {
    store, currentApproval: approval,
    contracts: async () => { w.full += 1; return [...db.values()]; },
    loadContract: async (k) => { w.opened.push(k); w.read += size(db.get(k)); return db.get(k) || null; },
    repoInfo: async () => { w.listed += 1; return w.error ? { error: w.error } : { defaultBranch: 'main', runs: structuredClone(w.runs) }; },
    check: async () => ({ status: 'verified' }),
    adopt: async (k, cid, url) => { w.adopted.push(`${k} ${url}`); const c = db.get(k); c.evidence[cid] = { at: url, criterionVersion: 1, verification: { status: 'verified', details: { runId: Number(url.slice(1)), onDefaultBranch: true } } }; await w.save(c); },
    markGet: async (k, c) => kv.get(`m:${k}:${c}`) ?? null, markSet: async (k, c, m) => { kv.set(`m:${k}:${c}`, m); },
    cursorGet: async () => 0, cursorSet: async () => {},
  };
  w.sweep = (o) => sweepWatched(w.deps, o);
  w.settle = async () => { for (let i = 0; i < 6; i += 1) await w.sweep(); w.opened = []; w.read = 0; w.listed = 0; };
  return w;
};

test('ci watch: a quiet sweep opens no contract, and reads almost nothing', async () => {
  const w = world(Array.from({ length: 30 }, (_, i) => item(`FMN-${i + 1}`)));
  for (let i = 0; i < 30; i += 1) await w.sweep();
  assert.equal(w.adopted.length, 30, 'each item got its proof first');
  w.opened = []; w.read = 0;
  await w.sweep();
  assert.deepEqual(w.opened, []);
  assert.ok(w.read < 5000, `${w.read} bytes; the contracts alone are ${30 * 9000}`);
});

test('ci watch: nothing to watch (only Load demo items) costs one tiny read and no GitHub call', async () => {
  const w = world([item('KAN-1', { criteria: [{ id: 'C1', version: 1, approvedTest: { repo: 'a/b', blobSha: 'X', seeded: true } }] })]);
  await w.settle();
  await w.sweep();
  assert.equal(w.listed, 0);
  assert.ok(w.read < 20, `${w.read} bytes`);
});

test('ci watch: a new main run opens the items on that repo; another item\'s branch opens nothing', async () => {
  const w = world([item('FMN-5')]);
  await w.settle();
  w.runs.unshift(run(2, 'FMN-57-fix'));
  await w.sweep();
  assert.deepEqual(w.opened, []);
  w.runs.unshift(run(3));
  await w.sweep();
  assert.deepEqual(w.adopted, ['FMN-5 r1', 'FMN-5 r3']);
});

test('ci watch: approving a test later wakes a site that had nothing to watch, without a new run', async () => {
  const c = item('FMN-5', { criteria: [{ id: 'C1', version: 1, proofRule: 'build-green' }] });
  const w = world([c]);
  await w.settle();
  c.criteria[0].approvedTest = { repo: 'a/b', blobSha: 'X' };
  await w.save(c);
  await w.sweep();
  assert.deepEqual(w.adopted, ['FMN-5 r1']);
});

test('ci watch: when GitHub fails, items stay unopened and unfinished, then catch up', async () => {
  const w = world([item('FMN-5')]);
  await w.settle();
  w.runs.unshift(run(2)); w.error = 'GitHub answered 500';
  const r = await w.sweep();
  assert.equal(r.errors.length, 1);
  assert.deepEqual(w.opened, []);
  w.error = null;
  await w.sweep();
  assert.equal(w.adopted.at(-1), 'FMN-5 r2');
});

test('ci watch: items beyond the budget are picked up by later sweeps', async () => {
  const w = world(['FMN-1', 'FMN-2', 'FMN-3', 'FMN-4', 'FMN-5'].map((k) => item(k)));
  await w.sweep({ budget: 2 });
  assert.equal(w.adopted.length, 2);
  for (let i = 0; i < 6; i += 1) await w.sweep({ budget: 2 });
  assert.equal(new Set(w.adopted).size, 5);
  assert.equal(w.full, 1, 'the full read happens once, at upgrade');
});

test('ci watch: a save during the sweep is not marked as seen', async () => {
  const c = item('FMN-5');
  const w = world([c]);
  await w.settle();
  w.runs.unshift(run(9, 'other'));
  await w.save(c);
  const load = w.deps.loadContract;
  w.deps.loadContract = async (k) => { const got = structuredClone(await load(k)); await w.save(c); return got; };
  await w.sweep();
  assert.equal(w.kv.get(watchKey('FMN-5')).s, undefined);
});

test('ci watch: a Re-run in progress keeps the item open until it is done or stuck', async () => {
  const c = item('FMN-5');
  const w = world([c]);
  await w.settle();
  c.pendingRuns = { C1: { since: new Date().toISOString() } };
  await w.save(c);
  await w.sweep();
  assert.equal(w.kv.get(watchKey('FMN-5')).s, undefined);
  assert.equal(watchRecord({ issueKey: 'X-1', criteria: [] }, approval), null);
});
