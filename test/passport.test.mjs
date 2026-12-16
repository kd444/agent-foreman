// Judge Passport: stops, outside-evidence links, and stamps from recorded events.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordEvent, rememberDemo, loadPassport, passportModel, eventKey } from '../src/passport.js';

const memory = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, m }; };
const KEYS = ['FMN-42', 'FMN-43', 'FMN-44', 'FMN-45', 'FMN-46'];

test('no demo loaded yet: the passport asks for Load demo', async () => {
  const pp = passportModel(await loadPassport(memory()), 'https://x.atlassian.net');
  assert.equal(pp.ready, false);
});

test('five required stops plus two optional ones, each with try / see / outside evidence', async () => {
  const store = memory();
  await rememberDemo('FMN', KEYS, store);
  const pp = passportModel(await loadPassport(store), 'https://x.atlassian.net');
  assert.equal(pp.ready, true);
  assert.equal(pp.total, 5);
  assert.equal(pp.stamped, 0);
  assert.deepEqual(pp.stops.map((s) => s.id), ['hollow', 'reel', 'win', 'stale', 'healer', 'mcp', 'fool']);
  for (const s of pp.stops) {
    assert.ok(s.try.length && s.see && s.verify.length, s.id);
    assert.ok(s.verify.every((v) => !v.url || v.url.startsWith('https://github.com/')), `${s.id}: outside evidence is on GitHub`);
  }
  assert.equal(pp.stops[0].url, 'https://x.atlassian.net/browse/FMN-42');
  assert.equal(pp.stops[3].ticket, 'FMN-44', 'stale stop uses the third demo item');
  assert.equal(pp.stops[4].ticket, 'FMN-46', 'healer stop uses the fifth demo item');
  assert.match(pp.stops[5].try.join(' '), /claude mcp add --transport http foreman https:\/\/mcp\.atlassian\.com\/forge\//);
});

test('stamps come from events on the right ticket; an agent question on any demo ticket counts', async () => {
  const store = memory();
  await rememberDemo('FMN', KEYS, store);
  await recordEvent('FMN-42', 'done-refused', { note: 'hollow' }, store);
  await recordEvent('FMN-43', 'approval-refused', {}, store); // wrong ticket: the healer stop is FMN-46
  await recordEvent('FMN-45', 'agent-asked', {}, store);
  await recordEvent('FMN-42', 'ci-proven', { note: 'run' }, store);
  await recordEvent('FMN-42', 'trial-judged', { note: 'Delete the assertion: HOLLOW' }, store);
  const pp = passportModel(await loadPassport(store), '');
  const by = Object.fromEntries(pp.stops.map((s) => [s.id, s.stamp]));
  assert.equal(by.hollow.issueKey, 'FMN-42');
  assert.equal(by.healer, null);
  assert.equal(by.mcp.issueKey, 'FMN-45');
  assert.equal(by.win.issueKey, 'FMN-42');
  assert.match(by.fool.note, /HOLLOW/);
  assert.equal(pp.stamped, 2, 'the optional stops (MCP, fool) do not count');
});

test('recordEvent never throws', async () => {
  await recordEvent('FMN-1', 'done-refused', {}, { set: async () => { throw new Error('storage down'); } });
  await recordEvent(null, 'done-refused', {}, memory());
  assert.equal(eventKey('FMN-1', 'x'), 'passport:event:FMN-1:x');
});

test('the not-merged stop is stamped when Done is refused for an unmerged proof on the third demo item', async () => {
  const store = memory();
  await rememberDemo('FMN', KEYS, store);
  await recordEvent('FMN-42', 'merge-refused', { note: 'C1' }, store);
  let pp = passportModel(await loadPassport(store), '');
  assert.equal(pp.stops[3].stamp, null, 'a merge refusal on another item does not count');
  await recordEvent('FMN-44', 'merge-refused', { note: 'C1' }, store);
  pp = passportModel(await loadPassport(store), '');
  assert.equal(pp.stops[3].stamp.issueKey, 'FMN-44');
  assert.match(pp.stops[3].see, /AWAITING-MERGE/);
});
