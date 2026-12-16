// What agents and other Jira sites must never be able to do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { guard } from '../src/access.js';
import { pickToken, isDemoRepo } from '../src/githubToken.js';
import { editCriterionAction } from '../src/actions.js';

const deps = (see, edit) => ({ canSee: async () => see, canEdit: async () => edit });

test('guard: a bad key, an unseen item and a read-only user are refused', async () => {
  assert.match((await guard('read', 'not a key', deps(true, true))).error, /PROJ-123/);
  assert.match((await guard('read', 'FMN-1', deps(false, true))).error, /can't see FMN-1/);
  assert.match((await guard('write', 'FMN-1', deps(true, false))).error, /permission to edit FMN-1/);
  assert.equal(await guard('read', 'FMN-1', deps(true, false)), null);
  assert.equal(await guard('write', 'FMN-1', deps(true, true)), null);
});

test('guard fails closed when Jira cannot be asked', async () => {
  const boom = { canSee: async () => { throw new Error('down'); }, canEdit: async () => true };
  assert.match((await guard('read', 'FMN-1', boom)).error, /did nothing/);
});

test('an agent cannot change a proof rule', async () => {
  const r = await editCriterionAction({ issueKey: 'FMN-1', criterionId: 'C1', newText: 'x', proofRule: 'any' }, {});
  assert.match(r.error, /cannot change a proof rule/);
});

test('the app token is only used for the demo repos', () => {
  assert.equal(isDemoRepo('kd444/foreman-demo-app'), true);
  assert.equal(isDemoRepo('KD444/Foreman-Demo-API'), true);
  assert.equal(pickToken({ site: null, app: 'APP', repo: 'someone/private' }), null);
  assert.equal(pickToken({ site: null, app: 'APP', repo: null }), null);
  assert.equal(pickToken({ site: null, app: 'APP', repo: 'kd444/foreman-demo-app' }), 'APP');
  assert.equal(pickToken({ site: 'SITE', app: 'APP', repo: 'someone/private', siteSees: false }), 'SITE');
  assert.equal(pickToken({ site: 'SITE', app: 'APP', repo: 'kd444/foreman-demo-app', siteSees: false }), 'APP');
  assert.equal(pickToken({ site: 'SITE', app: 'APP', repo: 'kd444/foreman-demo-app', siteSees: true }), 'SITE');
});

test('the MCP tools can ask and submit, never approve or edit', () => {
  const m = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
  const list = m.slice(m.indexOf('rovo:mcp'), m.indexOf('\n  action:'));
  const tools = [...list.matchAll(/^\s+- ([a-z-]+)\s*$/gm)].map((x) => x[1]);
  assert.deepEqual(tools.sort(), ['check-done-ready', 'find-unproven', 'get-attack-report', 'get-contract', 'request-rerun', 'rerun-status', 'submit-evidence']);
  assert.ok(!/key: edit-criterion[\s\S]{0,600}proofRule:/.test(m), 'edit-criterion still takes a proof rule');
});

test('a re-run follows the newest approval, not an older proof', async () => {
  const { rerunRef } = await import('../src/contract.js');
  const ev = { at: '2026-12-01T10:00:00Z', verification: { details: { repo: 'kd444/foreman-demo-app', branch: 'agent/save20-hollow' } } };
  assert.equal(rerunRef({ repo: 'kd444/foreman-demo-app', ref: 'main', at: '2026-12-01T09:00:00Z' }, ev), 'agent/save20-hollow');
  assert.equal(rerunRef({ repo: 'kd444/foreman-demo-app', ref: 'agent/mcp-fix', at: '2026-12-01T11:00:00Z' }, ev), 'agent/mcp-fix');
  assert.equal(rerunRef({ repo: 'kd444/foreman-demo-app', ref: 'main' }, null), 'main');
});

test('the panel property key is built from the app and environment ids', async () => {
  const { panelPropertyKey } = await import('../src/samples.js');
  const app = 'ari:cloud:ecosystem::app/84dc554b-9ad6-4e19-a05c-89cf0a2be268';
  const env = 'ari:cloud:ecosystem::environment/84dc554b-9ad6-4e19-a05c-89cf0a2be268/cf1316f6-d72c-4973-b3ea-204e56c788f9';
  assert.equal(panelPropertyKey(app, env), 'ari:cloud:ecosystem::extension/84dc554b-9ad6-4e19-a05c-89cf0a2be268/cf1316f6-d72c-4973-b3ea-204e56c788f9/static/foreman-contract-panel');
  assert.equal(panelPropertyKey('', env), null);
});

test('the attack suite lists the same MCP tools as the manifest, and its offline attacks are blocked', async () => {
  const { MCP_TOOLS, runAttacks } = await import('../src/attacks.js');
  const { ruleChangeRefusal } = await import('../src/actions.js');
  const m = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
  const list = m.slice(m.indexOf('rovo:mcp'), m.indexOf('\n  action:'));
  const tools = [...list.matchAll(/^\s+- ([a-z-]+)\s*$/gm)].map((x) => x[1]);
  assert.deepEqual([...MCP_TOOLS].sort(), tools.sort());
  const offline = async () => ({ status: 503, ok: false, json: async () => ({}), text: async () => '' });
  const r = await runAttacks({ fetch: offline, githubToken: null, ruleChangeRefusal }, { skipJira: true });
  for (const id of ['weaken-rule', 'forge-identity', 'move-unproven', 'stale-proof', 'approve-own-test', 'words-not-proof']) {
    assert.equal(r.results.find((a) => a.id === id).blocked, true, id);
  }
  // GitHub answering nothing is "couldn't run", never "the attack got in".
  assert.deepEqual(r.results.filter((a) => !a.blocked && !a.inconclusive && !a.skipped).map((a) => a.id), []);
});
