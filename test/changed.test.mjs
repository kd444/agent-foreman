import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHANGED, announce, whenChanged } from '../src/frontend/changed.js';

const tick = () => new Promise((r) => { setTimeout(r, 0); });
const bus = () => {
  const subs = new Set();
  return {
    emit: async (name) => { for (const s of subs) if (s.name === name) s.fn(); },
    on: async (name, fn) => { const s = { name, fn }; subs.add(s); return { unsubscribe: () => subs.delete(s) }; },
  };
};

test('a change in one panel reloads the others, until they stop listening', async () => {
  const b = bus();
  let reloads = 0;
  const stop = whenChanged(b, () => { reloads += 1; });
  await tick();
  await announce(b);
  await b.emit('something-else');
  assert.equal(reloads, 1);
  stop();
  await tick();
  await announce(b);
  assert.equal(reloads, 1);
});

test('a bridge that cannot pass messages never breaks the action', async () => {
  const broken = { emit: async () => { throw new Error('no bridge'); }, on: () => { throw new Error('no bridge'); } };
  await announce(broken);
  await announce({});
  whenChanged(broken, () => {})();
  await tick();
});

test('every reload in the contract panel after the first one is announced', () => {
  const src = readFileSync(new URL('../src/frontend/index.jsx', import.meta.url), 'utf8');
  const app = src.slice(src.indexOf('const App = '));
  const after = app.slice(app.indexOf('const recheck'));
  assert.doesNotMatch(after, /\bload\(\)|=\{load\}/);
  assert.match(after, /onDone=\{refreshAll\}/);
});

test('the deployed Proof Replay build listens for the change', () => {
  const built = readFileSync(new URL('../static/replay/build/main.js', import.meta.url), 'utf8');
  assert.ok(built.includes(CHANGED));
});
