// On uninstall, the Done gate comes out of every protected project, and one failure doesn't stop the rest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { protectedProjects, removeAllGates } from '../src/uninstall.js';

test('only protected project records are picked', () => {
  const keys = protectedProjects([
    { key: 'settings:project:FMN', value: { protected: true } },
    { key: 'settings:project:OPS', value: { protected: false } },
    { key: 'settings:site', value: { protected: true } },
    { key: 'settings:project:WEB', value: { protected: true } },
  ]);
  assert.deepEqual(keys, ['FMN', 'WEB']);
});

test('every gate is removed even when one project fails', async () => {
  const seen = [];
  const out = await removeAllGates({
    list: async () => ['FMN', 'BAD', 'WEB'],
    detach: async (k) => { seen.push(k); if (k === 'BAD') throw new Error('workflow gone'); return { ok: true }; },
  });
  assert.deepEqual(seen, ['FMN', 'BAD', 'WEB']);
  assert.deepEqual(out.map((o) => o.ok), [true, false, true]);
  assert.match(out[1].error, /workflow gone/);
});
