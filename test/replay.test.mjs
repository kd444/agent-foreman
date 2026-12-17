import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verdictOf, normalizeReplay, attacksFromDetails, timelineOf, lineFor, stripModel, beatsOf, fixFor, promiseOf, sideOf, chainOf, attackReport, VERDICTS, ORDER, PEN } from '../src/replay/view.js';
import { adviseContract } from '../src/advice.js';
import { rowsFor } from '../src/contractRows.js';
import { CHECKER_VERSIONS } from '../src/verdicts.js';

const CV = CHECKER_VERSIONS['build-green'];

const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const SHA2 = 'deadbeefcafe0718293a4b5c6d7e8f9012345678';

const ev = (verification, extra = {}) => ({ criterionVersion: 1, at: '2026-12-10T10:00:00Z', verification, ...extra });
const contract = (criteria, evidence) => ({ version: 1, criteria: criteria.map((c) => ({ version: 1, proofRule: 'build-green', ...c })), evidence });

test('verdict names are exactly the gate vocabulary', () => {
  assert.deepEqual(VERDICTS, ['PROVEN', 'HOLLOW', 'STALE', 'AWAITING-MERGE', 'INCONCLUSIVE']);
  for (const v of ORDER) assert.ok(PEN[v], `pen for ${v}`);
});

test('verdictOf maps every Done Contract state', () => {
  assert.equal(verdictOf({ state: 'proven' }), 'PROVEN');
  assert.equal(verdictOf({ state: 'hollow' }), 'HOLLOW');
  assert.equal(verdictOf({ state: 'stale' }), 'STALE');
  assert.equal(verdictOf({ state: 'unverified' }), 'UNVERIFIED');
  assert.equal(verdictOf({ state: 'rejected' }), 'FAILING');
  assert.equal(verdictOf({ state: 'challenged' }), 'CHALLENGED');
  assert.equal(verdictOf({ state: 'missing' }), 'NO PROOF');
  assert.equal(verdictOf({ state: 'awaiting-merge' }), 'AWAITING-MERGE');
  assert.equal(verdictOf({ state: 'awaiting_merge' }), 'AWAITING-MERGE');
  assert.equal(verdictOf({ state: 'inconclusive' }), 'INCONCLUSIVE');
  assert.equal(verdictOf({}), 'NO PROOF');
});

test('an explicit verdict from the gate wins over the derived state', () => {
  assert.equal(verdictOf({ state: 'proven', verdict: 'AWAITING-MERGE' }), 'AWAITING-MERGE');
  assert.equal(verdictOf({ state: 'proven', verdict: 'awaiting merge' }), 'AWAITING-MERGE');
  assert.equal(verdictOf({ state: 'hollow', verdict: 'nonsense' }), 'HOLLOW');
});

test('a hollow verdict whose attacks were never witnessed is INCONCLUSIVE, not HOLLOW', () => {
  const replay = normalizeReplay({ attacks: [{ kind: 'lookalike', result: 'inconclusive', witness: { confirmed: false, detail: 'DOM unchanged' } }] });
  assert.equal(replay.attacks[0].result, 'unwitnessed');
  assert.equal(verdictOf({ state: 'hollow' }, replay), 'INCONCLUSIVE');
  const witnessed = normalizeReplay({ attacks: [{ kind: 'lookalike', result: 'survived', witness: { confirmed: true } }] });
  assert.equal(verdictOf({ state: 'hollow' }, witnessed), 'HOLLOW');
});

test('normalizeReplay reads replay.json v1 (notes/build-A-results.md) and rejects junk', () => {
  assert.equal(normalizeReplay(null), null);
  assert.equal(normalizeReplay('x'), null);
  const r = normalizeReplay({
    schema: 'foreman.replay/1', kind: 'criterion', verdict: 'HOLLOW', reason: 'The test still passed', deciding: 'lookalike:-$80.00',
    commit: { sha: SHA, repo: 'o/r', ref: 'main' },
    artifact: { name: 'foreman-C5-6a562da1156d' },
    real: { outcome: 'passed', artifacts: { screenshot: 'test-results/attack-0-real/test-finished-1.png', trace: 'test-results/attack-0-real/trace.zip' } },
    attacks: [
      { id: 'erase:$80.00', kind: 'erase', label: 'Promise erased', result: 'caught', witness: { confirmed: true, kind: 'dom', detail: 'gone' } },
      { id: 'lookalike:-$80.00', kind: 'lookalike', label: 'Look-alike value', change: { from: '$80.00', to: '-$80.00' }, result: 'survived', why: 'the test still passed',
        witness: { confirmed: true, kind: 'dom', detail: '"-$80.00" visible' }, pair: { real: 'a.png', attacked: 'b.png' }, run: { outcome: 'passed', artifacts: { trace: 't.zip' } } },
      { id: 'wrongline:x', kind: 'wrongline', result: 'inconclusive', witness: { confirmed: false } },
      { id: 'crosswire:x', kind: 'crosswire', result: 'skipped' },
      { kind: 'future-kind', some: 'unknown field' },
    ],
    counts: { caught: 1, survived: 1, inconclusive: 1, skipped: 1 },
  });
  assert.equal(r.verdict, 'HOLLOW');
  assert.equal(r.commit.sha, 'a1b2c3d');
  assert.equal(r.commit.branch, 'main');
  assert.equal(r.artifact, 'foreman-C5-6a562da1156d');
  assert.equal(r.trace, 'test-results/attack-0-real/trace.zip');
  assert.deepEqual(r.attacks.map((a) => a.result), ['caught', 'missed', 'unwitnessed', 'skipped', 'skipped']);
  assert.equal(r.attacks[1].detail, '$80.00 → -$80.00');
  assert.equal(r.attacks[1].witness.ok, true);
  assert.equal(r.attacks[2].witness.ok, false);
  assert.deepEqual(r.attacks[1].frames, { real: 'a.png', attacked: 'b.png' });
  assert.equal(r.attacks[1].trace, 't.zip');
  assert.equal(r.attacks[4].id, 'A5');
  // The deciding attack names the reason on the strip.
  const line = lineFor({ id: 'C5', text: 'x', state: 'hollow' }, {
    deciding: 'lookalike:-$80.00', attacks: [{ id: 'erase:a', kind: 'erase', result: 'caught' }, { id: 'lookalike:-$80.00', kind: 'lookalike', change: { from: '$80.00', to: '-$80.00' }, result: 'survived' }],
  });
  assert.match(line.reason, /look-alike value \(\$80\.00 → -\$80\.00\)/);
});

test('attacksFromDetails reads the stored counter-takes', () => {
  const a = attacksFromDetails({
    counterTakes: [{ mode: 'sabotage', conclusion: 'failure' }, { mode: 'api', conclusion: 'success' }, { mode: 'base', conclusion: 'failure' }],
    hollow: { mode: 'sabotage' },
    apiMutation: { jsonPath: '$.total', from: 80, to: 81 },
  });
  assert.equal(a[0].label, 'Erased the promised text from the page');
  assert.deepEqual(a.map((x) => [x.kind, x.result]), [['sabotage', 'missed'], ['api', 'caught'], ['base', 'caught']]);
  assert.equal(a[1].detail, '$.total: 80 → 81');
  assert.equal(a[2].supporting, true);
  assert.deepEqual(attacksFromDetails(undefined), []);
});

test('timeline: proven at a commit, then stale after a later one', () => {
  const t = timelineOf({
    evidence: {
      verification: { details: { headSha: SHA, startedAt: '2026-12-10T10:00:00Z', branch: 'main' } },
      drift: { repo: 'o/api', from: SHA, to: SHA2, message: 'Change discount rounding', detectedAt: '2026-12-11T09:00:00Z', compareUrl: 'https://github.com/o/api/compare/x...y' },
    },
  }, null);
  assert.deepEqual(t.map((e) => [e.kind, e.sha]), [['proven', 'a1b2c3d'], ['stale', 'deadbee']]);
  assert.equal(t[1].label, 'Change discount rounding');
  assert.equal(timelineOf({}, null).length, 0);
});

test('stripModel on real Done Contract rows: criterion order, worst verdict, Done only when all proven', () => {
  const c = contract(
    [{ id: 'C2', text: "Shows 'Total: $80.00'" }, { id: 'C1', text: 'Applies SAVE20' }, { id: 'C10', text: 'Ten' }],
    {
      C1: ev({ status: 'verified', checkerVersion: CV, details: { runId: 1, repo: 'o/r', headSha: SHA, counterTakes: [{ mode: 'page', conclusion: 'success' }] } }),
      C2: ev({ status: 'rejected', reason: 'HOLLOW: C2 test still passed', checkerVersion: CV, details: { runId: 2, repo: 'o/r', headSha: SHA, hollow: { mode: 'page' }, counterTakes: [{ mode: 'page', conclusion: 'failure' }] } }),
    },
  );
  const m = stripModel(rowsFor(c));
  assert.deepEqual(m.lines.map((l) => l.id), ['C1', 'C2', 'C10']);
  assert.deepEqual(m.lines.map((l) => l.verdict), ['PROVEN', 'HOLLOW', 'NO PROOF']);
  assert.equal(m.worst, 'HOLLOW');
  assert.equal(m.proven, 1);
  assert.equal(m.doneAllowed, false);
  assert.deepEqual(m.counts, { HOLLOW: 1, 'NO PROOF': 1, PROVEN: 1 });
  const hollow = m.lines[1];
  assert.equal(hollow.pen, 'spike');
  assert.equal(hollow.commit, 'a1b2c3d');
  assert.equal(hollow.runUrl, 'https://github.com/o/r/actions/runs/2');
  assert.match(hollow.reason, /still passed after Foreman erased the promised text/i);
});

test('a replay.json for a criterion overrides stored attacks and commit', () => {
  const rows = rowsFor(contract([{ id: 'C1', text: 'x' }], { C1: ev({ status: 'verified', checkerVersion: CV, details: { headSha: SHA } }) }));
  const m = stripModel(rows, { C1: { commit: { sha: SHA2 }, attacks: [{ kind: 'wrongline', result: 'caught' }], traceUrl: 'https://t' } });
  assert.equal(m.lines[0].commit, 'deadbee');
  assert.equal(m.lines[0].attacks[0].kind, 'wrongline');
  assert.equal(m.lines[0].traceUrl, 'https://t');
  assert.equal(m.doneAllowed, true);
});

test('empty contract: nothing allowed, no crash', () => {
  const m = stripModel([]);
  assert.equal(m.total, 0);
  assert.equal(m.doneAllowed, false);
  assert.equal(m.worst, null);
});

// ---------- heartbeat + fixes ----------

const STABLE = { runs: 3, outcomes: ['passed', 'passed', 'passed'], stable: true };

test('heartbeat: stability runs then one beat per attack, shaped by its result', () => {
  const r = normalizeReplay({ stability: { runs: 3, outcomes: ['passed', 'failed', 'passed'] }, attacks: [
    { id: 'erase:x', kind: 'erase', result: 'caught' },
    { id: 'lookalike:x', kind: 'lookalike', result: 'survived' },
    { id: 'wrongline:x', kind: 'wrongline', result: 'inconclusive' },
    { id: 'crosswire:x', kind: 'crosswire', result: 'skipped' },
  ] });
  const b = beatsOf('HOLLOW', r.attacks, r.stability);
  assert.deepEqual(b.map((x) => x.kind), ['rest', 'flip', 'rest', 'pulse', 'flat', 'dashed', 'skip']);
  assert.deepEqual(b.slice(3).map((x) => x.label), ['erase', 'look-alike', 'wrong line', 'cross-wire']);
});

test('heartbeat: nothing is drawn without runs; a failing test gets its one real beat', () => {
  assert.deepEqual(beatsOf('NO PROOF', [], null), []);
  assert.deepEqual(beatsOf('FAILING', [], null).map((x) => x.kind), ['fail']);
  const proven = beatsOf('PROVEN', normalizeReplay({ stability: STABLE, attacks: [{ kind: 'erase', result: 'caught' }, { kind: 'lookalike', result: 'caught' }] }).attacks, STABLE);
  assert.ok(proven.every((x) => x.kind === 'rest' || x.kind === 'pulse'), 'PROVEN is a pulse at every attack');
});

test('fixes: one deterministic line per missed attack, none for caught ones', () => {
  const missed = (kind, extra = {}) => ({ kind, result: 'missed', ...extra });
  assert.equal(fixFor({ kind: 'lookalike', result: 'caught' }), null);
  assert.equal(fixFor({ kind: 'erase', result: 'unwitnessed' }), null);
  assert.match(fixFor(missed('lookalike', { witness: { selector: '#order-total' } }), { phrase: '$80.00' }), /exact text of `#order-total`.*toHaveText\('\$80\.00'\)/);
  assert.match(fixFor(missed('lookalike'), { phrase: '$80.00' }), /exact: true/);
  assert.match(fixFor(missed('wrongline'), { phrase: '$80.00' }), /^Scope the locator to the line/);
  assert.match(fixFor(missed('crosswire')), /comes from the API, not a hard-coded string/);
  assert.match(fixFor(missed('erase'), { phrase: "it's" }), /getByText\('it\\'s'\)/);
  assert.match(fixFor(missed('api'), { field: 'refundedCents', want: '2000' }), /\.refundedCents\)\.toBe\(2000\)/);
  assert.equal(promiseOf("Total reads '$80.00' after `x 'y'`"), '$80.00');
});

test('witness box: kept only when complete, so Proof Replay never rings a guessed spot', () => {
  const r = normalizeReplay({ attacks: [
    { kind: 'erase', result: 'survived', witness: { confirmed: true, selector: '#t', box: { x: 1, y: 2, w: 3, h: 4, vw: 100, vh: 50 } } },
    { kind: 'erase', result: 'survived', witness: { confirmed: true, box: { x: 1, y: 2, w: 3, h: 4, vw: 0, vh: 50 } } },
    { kind: 'erase', result: 'survived', witness: { confirmed: true } },
  ] });
  assert.deepEqual(r.attacks[0].witness.box, { x: -19.5, y: -7, w: 44, h: 22, vw: 100, vh: 50 }, 'small boxes are padded');
  assert.equal(r.attacks[0].witness.selector, '#t');
  assert.equal(r.attacks[1].witness.box, null);
  assert.equal(r.attacks[2].witness.box, null);
});

test('stored HOLLOW (dev data): flatline on erase, and the same fix reaches MCP advice', () => {
  const c = contract([{ id: 'C1', text: "The order total reads '$80.00'" }], {
    C1: ev({ status: 'rejected', reason: 'HOLLOW: C1 test still passed', checkerVersion: CV, details: { runId: 9, repo: 'o/r', headSha: SHA, hollow: { mode: 'sabotage' }, counterTakes: [{ mode: 'sabotage', conclusion: 'failure' }, { mode: 'api', conclusion: null }] } }),
  });
  const line = stripModel(rowsFor(c)).lines[0];
  assert.equal(line.verdict, 'HOLLOW');
  assert.deepEqual(line.beats.map((b) => b.kind), ['flat', 'skip']);
  assert.equal(line.fixes.length, 1);
  assert.match(line.fixes[0].fix, /getByText\('\$80\.00'\)\)\.toBeVisible/);
  const adv = adviseContract(c).find((a) => a.id === 'C1');
  assert.deepEqual(adv.fixes, [{ attack: 'erase', fix: line.fixes[0].fix }]);
});

test("A's real samples: erased promise (w=0) still gets a visible box; no box when the attack never landed", async () => {
  const fs = await import('node:fs');
  const dir = new URL('../../../../../foreman-demo-app/.claude/worktrees/build-attack-engine-3958d9/foreman/fixtures/attack/samples/', import.meta.url);
  if (!fs.existsSync(dir)) return; // the sibling checkout is only on the build machine
  const r = normalizeReplay(JSON.parse(fs.readFileSync(new URL('hollow-anywhere.json', dir), 'utf8')));
  const boxed = r.attacks.filter((a) => a.witness?.box);
  assert.ok(boxed.length > 0);
  for (const a of boxed) assert.ok(a.witness.box.w >= 44 && a.witness.box.h >= 22 && a.witness.selector, a.id);
  const noop = normalizeReplay(JSON.parse(fs.readFileSync(new URL('witness-noop.json', dir), 'utf8')));
  assert.ok(noop.attacks.filter((a) => a.kind !== 'crosswire').every((a) => !a.witness?.box));
});

test('API fix asserts a number when the stored value is numeric text', () => {
  const c = contract([{ id: 'C1', text: 'Refund `POST /api/refund $.refundedCents == 2000`' }], {
    C1: ev({ status: 'rejected', checkerVersion: CV, details: { runId: 3, hollow: { mode: 'api' }, apiMutation: { jsonPath: '$.refundedCents', from: '2000', to: '4001' }, counterTakes: [{ mode: 'api', conclusion: 'failure' }] } }),
  });
  const line = stripModel(rowsFor(c)).lines[0];
  assert.match(line.fixes[0].fix, /\.refundedCents\)\.toBe\(2000\)$/);
});

// ---------- accountability chain + attack report (MCP) ----------

test('sideOf: the side of the product a change touched, from file paths only', () => {
  assert.equal(sideOf(['src/api/discount.ts']), 'back end');
  assert.equal(sideOf(['public/checkout.html', 'src/components/Total.tsx']), 'front end');
  assert.equal(sideOf(['server.js', 'public/app.css']), 'front end and back end');
  assert.equal(sideOf(['README.md']), null);
  assert.equal(sideOf([]), null);
});

test('chain: approved, proof sent, tested, attacked, changed — each from a stored record', () => {
  const c = contract([{ id: 'C1', text: "Total reads '$80.00'", approvedTest: { repo: 'o/r', path: 't.spec.ts', ref: 'main', blobSha: 'b', criterionVersion: 1, approvedBy: 'lead-1', via: 'jira', at: '2026-12-10T09:00:00Z' } }], {
    C1: { ...ev({ status: 'rejected', reason: 'HOLLOW', checkerVersion: CV, details: { runId: 4, repo: 'o/r', headSha: SHA, branch: 'main', hollow: { mode: 'sabotage' }, counterTakes: [{ mode: 'sabotage', conclusion: 'failure' }] } }),
      actor: { accountId: 'agent-1', via: 'mcp', selfReportedAgent: 'Claude Code' },
      drift: { repo: 'o/api', from: SHA, to: SHA2, files: ['src/api/discount.ts'], message: 'Round half-up', detectedAt: '2026-12-11T00:00:00Z' } },
  });
  const row = rowsFor(c)[0];
  const line = lineFor(row);
  const kinds = line.chain.map((x) => x.kind);
  assert.ok(kinds.includes('submitted') && kinds.includes('tested') && kinds.includes('attacked') && kinds.includes('changed'));
  const sent = line.chain.find((x) => x.kind === 'submitted');
  assert.deepEqual(sent.who, { accountId: 'agent-1', via: 'mcp', agent: 'Claude Code' });
  assert.match(sent.what, /through MCP/);
  const att = line.chain.find((x) => x.kind === 'attacked');
  assert.equal(att.bad, true);
  assert.match(att.what, /stayed green once/);
  const ch = line.chain.find((x) => x.kind === 'changed');
  assert.equal(ch.side, 'back end');
  assert.equal(ch.sha, 'deadbee');
});

test('attack report for agents: counterexamples, fixes, next step; never an approve step', () => {
  const r = normalizeReplay({ verdict: 'HOLLOW', criterion: { phrases: ['$80.00'] }, attacks: [
    { id: 'lookalike:-$80.00', kind: 'lookalike', change: { from: '$80.00', to: '-$80.00' }, result: 'survived', witness: { confirmed: true, detail: '-$80.00 visible', selector: '#order-total' } },
    { id: 'crosswire:$80.00', kind: 'crosswire', result: 'caught', witness: { confirmed: true } },
  ] });
  assert.equal(r.attacks.length, 2);
  const rows = rowsFor(contract([{ id: 'C2', text: "Total reads '$80.00'" }], { C2: ev({ status: 'rejected', reason: 'HOLLOW', checkerVersion: CV, details: { runId: 5, repo: 'o/r', headSha: SHA, hollow: { mode: 'sabotage' } } }) }));
  const line = lineFor(rows[0], { verdict: 'HOLLOW', criterion: { phrases: ['$80.00'] }, attacks: [
    { id: 'lookalike:-$80.00', kind: 'lookalike', change: { from: '$80.00', to: '-$80.00' }, result: 'survived', witness: { confirmed: true, detail: '-$80.00 visible', selector: '#order-total' } },
    { id: 'crosswire:$80.00', kind: 'crosswire', result: 'caught', witness: { confirmed: true } },
  ] });
  const rep = attackReport(rows[0], line);
  assert.equal(rep.verdict, 'HOLLOW');
  assert.deepEqual(rep.counterexamples.map((c) => [c.attack, c.testStayedGreen, c.element]), [['lookalike', true, '#order-total'], ['crosswire', false, null]]);
  assert.equal(rep.counterexamples[0].change, '$80.00 → -$80.00');
  assert.match(rep.fixes[0].fix, /exact text of `#order-total`/);
  assert.match(rep.next, /request-rerun/);
  assert.match(rep.next, /agents cannot/);
  assert.doesNotMatch(JSON.stringify(rep), /approve-test|approveTest/);
});

// ---------- whole life of a promise ----------
import { strengthOf, weakenedBy, lifeOf, runNote, oneTimeline } from '../src/replay/life.js';
import { testCommits } from '../src/replay/lifeFetch.js';

test('test strength: exact checks, vague checks, skips', () => {
  const strict = strengthOf("await expect(page.locator('#t')).toHaveText('$80.00'); expect(body.cents).toBe(2000);");
  assert.deepEqual(strict, { expects: 2, strong: 2, weak: 0, skips: 0 });
  const loose = strengthOf("await expect(page.getByText('Total')).toBeVisible(); test.skip('later', () => {});");
  assert.deepEqual(loose, { expects: 1, strong: 0, weak: 1, skips: 1 });
  assert.deepEqual(weakenedBy(strict, loose), ['a test was skipped', 'exact checks went from 2 to 0', 'assertions went from 2 to 1', 'a vaguer check was added']);
  assert.deepEqual(weakenedBy(loose, strict), []);
  assert.deepEqual(weakenedBy(null, strict), []);
});

test('test strength: replacing a hollow test with one that reads the total is not called weakened', () => {
  // The demo's own two versions of tests/foreman/C5.spec.ts (0f49c67, then 5e8d8c7).
  const hollow = strengthOf("expect(response.status()).toBe(200);\nexpect((await response.json()).ok).toBe(true);");
  const honest = strengthOf('await expect(page.getByText("$80.00")).toBeVisible({ timeout: 2000 });');
  assert.deepEqual(hollow, { expects: 2, strong: 0, weak: 2, skips: 0 });
  assert.deepEqual(honest, { expects: 1, strong: 1, weak: 0, skips: 0 });
  assert.deepEqual(weakenedBy(hollow, honest), []);
  assert.ok(weakenedBy(honest, hollow).length, 'the other way round is still flagged');
});

test('life: runs, approvals and test versions, newest first, weakening flagged', () => {
  const history = [
    { at: '2026-12-11T10:00:00Z', actor: { accountId: 'lead' }, event: 'test-approved', criterionId: 'C2', blobSha: 'abc1234def', watchdog: 'caught' },
    { at: '2026-12-11T11:00:00Z', actor: { accountId: 'agent', via: 'mcp' }, event: 'evidence', criterionId: 'C2', verification: 'verified', run: { verdict: 'PROVEN', runId: '1' } },
    { at: '2026-12-12T11:00:00Z', actor: { accountId: 'agent', via: 'mcp' }, event: 'evidence', criterionId: 'C2', verification: 'rejected', run: { verdict: 'HOLLOW', runId: '2', reason: 'erased' } },
    { at: '2026-12-12T12:00:00Z', event: 'evidence', criterionId: 'C9', verification: 'verified' },
  ];
  const commits = [
    { sha: 'aaaaaaa1', at: '2026-12-11T09:00:00Z', author: 'bot', message: 'add', strength: { expects: 1, strong: 1, weak: 0, skips: 0 } },
    { sha: 'bbbbbbb2', at: '2026-12-12T09:00:00Z', author: 'bot', message: 'loosen', strength: { expects: 1, strong: 0, weak: 1, skips: 0 } },
  ];
  const life = lifeOf({ id: 'C2' }, history, commits);
  assert.deepEqual(life.counts, { runs: 2, hollow: 1, versions: 2, weakened: 1, approvals: 1 });
  assert.deepEqual(life.events.map((e) => e.title), ['Tested: HOLLOW', 'Test weakened', 'Tested: PROVEN', 'Test approved', 'Test written']);
  const weak = life.events.find((e) => e.title === 'Test weakened');
  assert.equal(weak.bad, true);
  assert.match(weak.detail, /loosen · exact checks went from 1 to 0/);
  assert.equal(life.events[0].bad, true);
  assert.equal(life.events.find((e) => e.title === 'Test approved').sha, 'abc1234');
});

test('one timeline: the sworn claim and the ruling are one row, not a separate card', () => {
  const history = [
    { at: '2026-12-12T10:00:00Z', actor: { accountId: 'agent', via: 'mcp' }, event: 'testimony', criterionId: 'C1', text: 'fails if the total is wrong' },
    { at: '2026-12-12T11:00:00Z', actor: { accountId: 'agent', via: 'mcp' }, event: 'evidence', criterionId: 'C1', verification: 'rejected', run: { verdict: 'HOLLOW', runId: '2' } },
  ];
  const life = lifeOf({ id: 'C1' }, history, []);
  const testimony = { claim: 'fails if the total is wrong', agent: 'Claude', verdict: 'CONTRADICTED', text: 'Foreman made that exact break happen and the test stayed green.' };
  const { rows } = oneTimeline({ testimony, chain: [] }, life);
  assert.deepEqual(rows.map((r) => r.title), ['Tested: HOLLOW', 'Claude claimed']);
  assert.equal(rows.filter((r) => r.kind === 'testimony').length, 1);
  assert.equal(rows[1].ruling.word, 'Contradicted');
  assert.equal(rows[1].bad, true);
  // No stored history: the chain is the timeline, newest first, and the claim still joins it.
  const chain = [{ kind: 'approved', at: '2026-12-10T00:00:00Z', what: 'Approved the test' }, { kind: 'attacked', at: '2026-12-11T00:00:00Z', what: 'Foreman broke the app one way', bad: true }];
  const fb = oneTimeline({ testimony: { ...testimony, at: '2026-12-10T12:00:00Z', verdict: 'OPEN' }, chain }, { events: [] });
  assert.deepEqual(fb.rows.map((r) => r.title), ['Attacked', 'Claude claimed', 'Test approved']);
  assert.equal(fb.rows[1].ruling.word, 'Not yet tested');
  assert.deepEqual(oneTimeline({ chain: [] }, null).rows, []);
});

test('runNote keeps the verdict of a run, short', () => {
  assert.deepEqual(runNote({ status: 'rejected', reason: 'HOLLOW', details: { runId: 5, headSha: 'f'.repeat(40), hollow: { mode: 'page' } } }), { runId: '5', headSha: 'f'.repeat(40), verdict: 'HOLLOW', reason: 'HOLLOW' });
  assert.equal(runNote({ status: 'verified', details: { runId: 6 } }).verdict, 'PROVEN');
  assert.equal(runNote({ status: 'verified', details: {} }), null);
});

test('testCommits: oldest first with strength per version, cached, never throws', async () => {
  const src = (code) => ({ status: 200, body: { content: Buffer.from(code).toString('base64') } });
  const calls = [];
  const get = async (path) => {
    calls.push(path);
    if (path.includes('/commits?')) return { status: 200, body: [
      { sha: 'new', html_url: 'u2', commit: { message: 'loosen\nbody', author: { date: '2026-12-12T00:00:00Z', name: 'B' } } },
      { sha: 'old', html_url: 'u1', author: { login: 'a' }, commit: { message: 'add', author: { date: '2026-12-11T00:00:00Z' } } },
    ] };
    return path.endsWith('ref=old') ? src("expect(x).toBe(1)") : src("expect(x).toBeTruthy()");
  };
  const store = new Map();
  const cache = { get: async (k) => store.get(k), set: async (k, v) => store.set(k, v) };
  const out = await testCommits({ repo: 'o/r', path: 'tests/foreman/C2.spec.ts', ref: 'main' }, { get, cache, now: () => 1000 });
  assert.deepEqual(out.map((c) => [c.sha, c.author, c.message, c.strength.strong]), [['old', 'a', 'add', 1], ['new', 'B', 'loosen', 0]]);
  assert.match(calls[0], /commits\?path=tests%2Fforeman%2FC2\.spec\.ts&sha=main&per_page=8/);
  assert.match(calls[1], /contents\/tests\/foreman\/C2\.spec\.ts\?ref=old/);
  const again = await testCommits({ repo: 'o/r', path: 'tests/foreman/C2.spec.ts', ref: 'main' }, { get, cache, now: () => 2000 });
  assert.equal(again.length, 2);
  assert.equal(calls.length, 3);
  assert.deepEqual(await testCommits({ repo: 'o/r', path: 'x' }, { get: async () => { throw new Error('down'); } }), []);
});

// ---------- testimony and cross-examination ----------
import { claimText, crossExamine, recordOf, agentOf } from '../src/replay/claims.js';

test('testimony: one plain line, short', () => {
  assert.equal(claimText('  fails if\n the total   is wrong '), 'fails if the total is wrong');
  assert.equal(claimText(''), null);
  assert.equal(claimText('x'.repeat(300)).length, 200);
  assert.equal(agentOf({ selfReportedAgent: 'Claude Code', via: 'mcp' }), 'Claude Code');
  assert.equal(agentOf({ via: 'rovo' }), 'Rovo agent');
  assert.equal(agentOf({ accountId: 'u' }), null);
});

test('cross-examination: contradicted when the named break leaves the test green', () => {
  const t = { text: 'This test fails if the order total is missing', agent: 'Claude Code' };
  const line = { verdict: 'HOLLOW', attacks: [{ kind: 'lookalike', label: 'Swapped in a look-alike', result: 'missed' }, { kind: 'erase', label: 'Erased the promised text from the page', result: 'missed' }] };
  const x = crossExamine(t, line);
  assert.equal(x.verdict, 'CONTRADICTED');
  assert.equal(x.direct, true);
  assert.match(x.text, /that exact break happen \(erased the promised text/);
  const other = crossExamine({ text: 'fails if the total is missing' }, { verdict: 'HOLLOW', attacks: [{ kind: 'api', label: 'Changed refundedCents', result: 'missed' }] });
  assert.equal(other.direct, false);
  assert.match(other.text, /a way the claim didn't name/);
});

test('cross-examination: upheld only when attacks ran and all were caught; open otherwise', () => {
  const t = { text: 'fails if the price is wrong' };
  assert.equal(crossExamine(t, { verdict: 'PROVEN', attacks: [{ kind: 'erase', result: 'caught' }, { kind: 'api', result: 'caught' }] }).verdict, 'UPHELD');
  assert.equal(crossExamine(t, { verdict: 'PROVEN', attacks: [] }).verdict, 'OPEN');
  assert.equal(crossExamine(t, { verdict: 'INCONCLUSIVE', attacks: [{ kind: 'erase', result: 'unwitnessed' }] }).verdict, 'OPEN');
  assert.equal(crossExamine(null, { verdict: 'HOLLOW', attacks: [] }), null);
});

test('record: per agent, proofs, hollow runs, testimony upheld and contradicted', () => {
  const cc = { via: 'mcp', selfReportedAgent: 'Claude Code' };
  const items = [
    { contract: { history: [
      { event: 'evidence', actor: cc, criterionId: 'C1', run: { verdict: 'HOLLOW' } },
      { event: 'evidence', actor: cc, criterionId: 'C2', run: { verdict: 'PROVEN' } },
      { event: 'evidence', actor: { accountId: 'human' }, criterionId: 'C3' },
      { event: 'evidence', actor: { via: 'rovo' }, criterionId: 'C3' },
    ], testimony: { C1: { agent: 'Claude Code' }, C2: { agent: 'Claude Code' } } },
    rows: [{ id: 'C1', state: 'hollow' }, { id: 'C2', state: 'proven' }, { id: 'C3', state: 'missing' }] },
  ];
  assert.deepEqual(recordOf(items), [
    { agent: 'Claude Code', proofs: 2, hollow: 1, testified: 2, contradicted: 1, upheld: 1, streak: 1 },
    { agent: 'Rovo agent', proofs: 1, hollow: 0, testified: 0, contradicted: 0, upheld: 0, streak: 0 },
  ]);
});

test('agent record: one HOLLOW proof resets the proven-in-a-row streak', () => {
  const cc = { via: 'mcp', agent: 'Claude Code' };
  const ev = (at, verdict) => ({ event: 'evidence', actor: cc, criterionId: 'C1', at, run: { verdict } });
  const items = [{ contract: { history: [ev('2026-12-01', 'PROVEN'), ev('2026-12-03', 'HOLLOW'), ev('2026-12-04', 'PROVEN'), ev('2026-12-05', 'PROVEN'), { ...ev('2026-12-06', 'PROVEN'), event: 'reverified' }] }, rows: [] },
    { contract: { history: [ev('2026-12-02', 'PROVEN')] }, rows: [] }];
  const [r] = recordOf(items).filter((x) => x.proofs === 5);
  assert.equal(r.streak, 3);
  const later = recordOf([{ contract: { history: [ev('2026-12-01', 'PROVEN'), { ...ev('2026-12-02', 'HOLLOW'), event: 'reverified' }] }, rows: [] }]);
  assert.equal(later[0].streak, 0);
  assert.equal(later[0].proofs, 1);
});

test('cross-examination: a claim that admits a gap is not read as claiming the break', () => {
  const t = { text: "This test fails if the list is wrong, and it never checks the heading, so it cannot catch a missing heading." };
  const x = crossExamine(t, { verdict: 'HOLLOW', attacks: [{ kind: 'erase', label: 'Erased the promised text from the page', result: 'missed' }] });
  assert.equal(x.verdict, 'ADMITTED');
  assert.equal(x.direct, false);
  assert.match(x.text, /admitted a gap/);
});

// ---------- sworn spec (Confluence macro) ----------
import { specModel, sentenceOf, quotedPhrase, keysFrom } from '../src/spec/model.js';

test('sworn spec: sentences carry verdict, the erased phrase and the testimony', () => {
  assert.equal(quotedPhrase("the order total reads '$80.00'"), '$80.00');
  assert.equal(quotedPhrase('`POST /api/refund $.refundedCents == 2000`'), 'POST /api/refund $.refundedCents == 2000');
  assert.deepEqual(keysFrom('fmn-70, FMN-71 FMN-70 x'), ['FMN-70', 'FMN-71']);
  const hollow = { id: 'C2', text: "the order total reads '$80.00'", verdict: 'HOLLOW', reason: 'r', attacks: [{ kind: 'erase', label: 'Erased the promised text', result: 'missed' }],
    testimony: { claim: 'fails if the total is missing', agent: 'Claude Code', verdict: 'CONTRADICTED', text: 'Foreman made that exact break happen' } };
  const s = sentenceOf(hollow);
  assert.equal(s.erasedUnnoticed, true);
  assert.equal(s.phrase, '$80.00');
  assert.equal(s.testimony.finding, 'Foreman made that exact break happen');
  const m = specModel({ issueKey: 'FMN-70', lines: [hollow, { id: 'C1', text: 'x', verdict: 'PROVEN', attacks: [] }] });
  assert.deepEqual(m.tally, { total: 2, proven: 1, hollow: 1, contradicted: 1, sworn: 1 });
  assert.equal(m.headline, "1 of 2 promises has a test that missed the break.");
});
