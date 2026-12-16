import test from 'node:test';
import assert from 'node:assert/strict';
import { withDemoLimit, DEMO_LOADS_PER_DAY } from '../src/demoLimit.js';

const memory = () => {
  const m = new Map();
  return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); } };
};
const at = (iso) => () => new Date(iso);
const loaded = async () => ({ ok: true, keys: ['FMN-1'] });

test('demo limit: the sixth load in a day is refused and creates nothing; the next day works again', async () => {
  const store = memory();
  const now = at('2026-12-16T10:00:00Z');
  for (let i = 0; i < DEMO_LOADS_PER_DAY; i++) assert.equal((await withDemoLimit(loaded, { store, now })).ok, true);
  let ran = false;
  const r = await withDemoLimit(async () => { ran = true; return loaded(); }, { store, now });
  assert.equal(r.ok, false);
  assert.equal(r.limited, true);
  assert.match(r.error, /5 times today/);
  assert.equal(ran, false);
  assert.equal((await withDemoLimit(loaded, { store, now: at('2026-12-17T00:00:01Z') })).ok, true);
});

test('demo limit: a load that created nothing does not use up a slot; one that failed part-way does', async () => {
  const store = memory();
  const now = at('2026-12-16T10:00:00Z');
  for (let i = 0; i < 9; i++) await withDemoLimit(async () => ({ ok: false, error: 'no project' }), { store, now });
  for (let i = 0; i < DEMO_LOADS_PER_DAY; i++) {
    await assert.rejects(withDemoLimit(async () => { throw new Error('timed out'); }, { store, now }), /timed out/);
  }
  assert.equal((await withDemoLimit(loaded, { store, now })).limited, true);
});
