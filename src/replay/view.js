import { crossExamine } from './claims.js';
import { pageStoodStill, sabotagePhrases, clickTargets } from '../promiseCheck.js';
// Proof strip + Proof Replay view model. Pure (no Forge imports) so it is unit-tested with node:test.
//
// Input: Done Contract rows (src/contractRows.js) and, when the attack engine produced one, a
// replay.json per criterion (schema: notes/build-A-results.md; normalised by normalizeReplay).
// Output: one line per criterion with a verdict from the shared vocabulary below.

// The gate's verdict names (workstream B). Use exactly these strings.
export const VERDICTS = ['PROVEN', 'HOLLOW', 'STALE', 'AWAITING-MERGE', 'INCONCLUSIVE'];
// States the Done Contract already had before the five above. They still need a face on the strip.
export const EXTRA = ['FAILING', 'CHALLENGED', 'NO PROOF', 'UNVERIFIED'];

// Worst first: what a lead should look at before anything else.
export const ORDER = ['HOLLOW', 'FAILING', 'CHALLENGED', 'STALE', 'INCONCLUSIVE', 'UNVERIFIED', 'AWAITING-MERGE', 'NO PROOF', 'PROVEN'];

// Pen per verdict: what the trace on the chart paper does.
export const PEN = {
  PROVEN: 'steady', HOLLOW: 'spike', STALE: 'faded', 'AWAITING-MERGE': 'waiting', INCONCLUSIVE: 'scribble',
  FAILING: 'drop', CHALLENGED: 'spike', 'NO PROOF': 'flat', UNVERIFIED: 'scribble',
};

const sha7 = (s) => (typeof s === 'string' && /^[0-9a-f]{7,40}$/i.test(s) ? s.slice(0, 7).toLowerCase() : null);
const up = (s) => String(s || '').trim().toUpperCase().replace(/[_\s]+/g, '-');

// Internal (lowercase) states, including the names the gate may add, to strip verdicts.
const FROM_STATE = {
  proven: 'PROVEN',
  hollow: 'HOLLOW',
  stale: 'STALE',
  'awaiting-merge': 'AWAITING-MERGE',
  awaitingmerge: 'AWAITING-MERGE',
  inconclusive: 'INCONCLUSIVE',
  unverified: 'UNVERIFIED',
  rejected: 'FAILING',
  challenged: 'CHALLENGED',
  missing: 'NO PROOF',
};

/** The strip verdict for one Done Contract row. An explicit row.verdict from the gate wins. */
export const verdictOf = (row, replay = null) => {
  const explicit = up(row?.verdict);
  if (VERDICTS.includes(explicit) || EXTRA.includes(explicit)) return explicit;
  const st = String(row?.state || '').toLowerCase().replace(/_/g, '-');
  const fromState = FROM_STATE[st] || FROM_STATE[st.replace(/-/g, '')];
  // A run whose attack could not be witnessed is INCONCLUSIVE, never HOLLOW (brief, A3).
  if (fromState === 'HOLLOW' && replay && replay.attacks.length && replay.attacks.every((a) => a.result === 'unwitnessed')) return 'INCONCLUSIVE';
  if (fromState) return fromState;
  const rv = up(replay?.verdict);
  return VERDICTS.includes(rv) ? rv : 'NO PROOF';
};

const ATTACK_LABEL = {
  page: 'Erased the promised text from the page',
  sabotage: 'Erased the promised text from the page',
  erase: 'Erased the promised text from the page',
  api: "Changed the promised value in the API's answer",
  click: 'Made the promised button do nothing',
  deadcontrol: 'Made the promised button do nothing',
  crosswire: "Changed the value in the API's answer",
  lookalike: 'Swapped in a look-alike value',
  wrongline: 'Moved the promised value to another line',
  base: 'Ran the test on the code before the change',
  revert: 'Reverted the fix',
};
const kindOf = (k) => String(k || 'attack').toLowerCase().replace(/[-_\s]/g, '');

// Attack results on the strip. replay.json v1 says survived / inconclusive; the strip says what
// that means for the test: MISSED (it stayed green) or UNWITNESSED (the break never showed).
const RESULT_ALIAS = { caught: 'caught', survived: 'missed', missed: 'missed', inconclusive: 'unwitnessed', unwitnessed: 'unwitnessed', skipped: 'skipped' };
const resultOf = (a) => {
  const r = RESULT_ALIAS[String(a?.result || '').toLowerCase()];
  if (r) return r;
  if (a?.witness && (a.witness.confirmed === false || a.witness.ok === false)) return 'unwitnessed';
  const t = String(a?.run?.outcome || a?.testOutcome || '').toLowerCase();
  if (t === 'failed') return 'caught';
  if (t === 'passed') return 'missed';
  return 'skipped';
};

// Screenshots: data: URIs (already fetched) or https URLs show as images; artifact-relative paths
// (replay.json v1 "pair") are kept as paths for the resolver to swap for the extracted frames.
const imgRef = (v) => (typeof v === 'string' && v ? v : null);

// Where the attack changed the page, in CSS px of the screenshot's viewport (witness.box). Only a
// complete, positive box counts: Proof Replay draws nothing rather than guess.
const boxOf = (b) => {
  if (!b || typeof b !== 'object') return null;
  const n = ['x', 'y', 'w', 'h', 'vw', 'vh'].map((k) => Number(b[k]));
  if (n.some((v) => !Number.isFinite(v)) || n[2] < 0 || n[3] < 0 || n[4] <= 0 || n[5] <= 0) return null;
  // An erased promise leaves a zero-width box: pad it to something a reader can see (min 44×22 px).
  let [x, y, w, h] = n;
  const [, , , , vw, vh] = n;
  if (w < 44) { x -= (44 - w) / 2; w = 44; }
  if (h < 22) { y -= (22 - h) / 2; h = 22; }
  return { x, y, w, h, vw, vh };
};

/** The first quoted promise in a criterion ('$80.00', "3 items", “…”), outside `code`. */
export const promiseOf = (text) => {
  const read = sabotagePhrases(text)[0] || clickTargets(text)[0];
  if (read) return read;
  // Two-character quotes are too short to attack, but still name the promise.
  const m = String(text || '').replace(/`[^`]*`/g, ' ').match(/(?<!\w)'([^']{2})'(?!\w)|"([^"]{2})"|“([^”]{2})”/);
  return m ? m[1] || m[2] || m[3] : null;
};
// A JS literal for an expected value: numeric text becomes a number (the API answers 2000, and the
// stored mutation may say "2000"); anything else is JSON.
const literal = (v) => (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? v.trim() : JSON.stringify(v));
const q = (v) => `'${String(v).replace(/'/g, "\\'")}'`;

/**
 * One-line fix for an attack the test missed, decided only by which attack survived (no AI).
 * ctx: { phrase, selector, field, want }. Null for an attack that was caught, skipped or unwitnessed.
 */
export const fixFor = (attack, ctx = {}) => {
  if (!attack || attack.result !== 'missed') return null;
  const phrase = ctx.phrase || attack.target || null;
  const sel = attack.witness?.selector || ctx.selector || null;
  const loc = sel ? `page.locator(${q(sel)})` : null;
  switch (attack.kind) {
    case 'erase': case 'page': case 'sabotage':
      return `Assert the promised text is on the page: await expect(${phrase ? `page.getByText(${q(phrase)})` : 'page.getByText(<the promised text>)'}).toBeVisible()`;
    case 'click': case 'deadcontrol':
      return `After the click, assert what it promises, e.g. that what it removes is gone: await expect(page.getByText(<removed item>)).toBeHidden()`;
    case 'lookalike':
      return sel
        ? `Assert the exact text of \`${sel}\`: await expect(${loc}).toHaveText(${phrase ? q(phrase) : '<the promised text>'})`
        : `Assert the exact text, not a substring: await expect(page.getByText(${phrase ? q(phrase) : '<the promised text>'}, { exact: true })).toBeVisible()`;
    case 'wrongline':
      return `Scope the locator to the line that should hold it: await expect(${loc || 'page.locator(<that line>)'}).toContainText(${phrase ? q(phrase) : '<the promised text>'}), not getByText anywhere on the page`;
    case 'crosswire':
      return "Assert the value comes from the API, not a hard-coded string: read the API's answer in the test and expect the page to show that value";
    case 'api': {
      if (ctx.pageStill) return `First check the page shows ${ctx.field || 'the promised field'} from the API's answer, not a typed-in or separately computed value. If it does, scope the test to the element that shows it`;
      const field = ctx.field || 'the promised field';
      return `Assert the field's exact value: expect((await res.json()).${field}).toBe(${ctx.want ?? '<the promised value>'})`;
    }
    case 'revert':
      return 'The test still passes with the fix removed: make it exercise the bug the fix closed';
    default:
      return null;
  }
};

// Heartbeat: one beat per real run on the x-axis, in the order they ran.
//   rest   = stability run: the real app, untouched, and the test passed
//   flip   = stability run that did not pass (the test is unstable)
//   pulse  = Foreman broke the app and the test failed: the test is alive
//   flat   = Foreman broke the app and the test stayed green: flatline
//   dashed = the break could not be confirmed, so the beat proves nothing
//   skip   = the attack did not apply
//   fail   = the test fails on the real app
const BEAT_OF = { caught: 'pulse', missed: 'flat', unwitnessed: 'dashed', skipped: 'skip', 'passed-before': 'skip' };
const SHORT = { erase: 'erase', page: 'erase', sabotage: 'erase', lookalike: 'look-alike', wrongline: 'wrong line', crosswire: 'cross-wire', api: 'API value', click: 'dead button', base: 'before change', revert: 'revert' };

/** The beats for one line. Every beat is a run that happened; nothing is drawn for decoration. */
export const beatsOf = (verdict, attacks = [], stability = null) => {
  const beats = (stability?.outcomes || []).map((o, i) => ({
    kind: o === 'passed' ? 'rest' : 'flip', group: 'stability', label: `run ${i + 1}`,
    title: `Run ${i + 1} on the real app: test ${o}`,
  }));
  for (const a of attacks) {
    const kind = BEAT_OF[a.result] || 'skip';
    beats.push({
      kind, group: 'attack', id: a.id, label: SHORT[a.kind] || a.kind,
      title: `${a.label}${a.detail ? ` (${a.detail})` : ''}: ${kind === 'pulse' ? 'test failed, alive' : kind === 'flat' ? 'test stayed green, flatline' : kind === 'dashed' ? "couldn't confirm the break" : 'did not apply'}`,
    });
  }
  if (verdict === 'FAILING' && !beats.some((b) => b.kind === 'pulse' || b.kind === 'flat')) {
    beats.push({ kind: 'fail', group: 'real', label: 'real app', title: 'The test fails on the real app' });
  }
  return beats;
};

/**
 * Normalises a replay.json (schema foreman.replay/1, notes/build-A-results.md). Unknown fields are
 * ignored, as the schema asks. Returns null when there is nothing usable.
 */
export const normalizeReplay = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const commit = raw.commit && typeof raw.commit === 'object' ? raw.commit : { sha: raw.commit || raw.sha || null };
  const attacks = (Array.isArray(raw.attacks) ? raw.attacks : []).map((a, i) => {
    const kind = kindOf(a?.kind || a?.type);
    const ch = a?.change || {};
    const from = ch.from ?? a?.from;
    const to = ch.to ?? a?.to;
    const pair = a?.pair || a?.frames || {};
    const w = a?.witness;
    return {
      id: String(a?.id || `A${i + 1}`),
      kind,
      label: ATTACK_LABEL[kind] || a?.label || kind,
      detail: from != null && to != null && to !== '' ? `${from} → ${to}` : (ch.detail || a?.detail || null),
      result: resultOf(a),
      why: a?.why || null,
      witness: w ? { ok: w.confirmed !== false && w.ok !== false, detail: w.detail || null, kind: w.kind || null, selector: w.selector || null, box: boxOf(w.box) } : null,
      target: a?.target ?? from ?? null,
      frames: { real: imgRef(pair.real), attacked: imgRef(pair.attacked) },
      trace: a?.run?.artifacts?.trace || null,
    };
  });
  return {
    schema: raw.schema || null,
    verdict: up(raw.verdict) || null,
    reason: raw.reason || null,
    deciding: raw.deciding || null,
    commit: { sha: sha7(commit?.sha), full: commit?.sha || null, repo: commit?.repo || null, branch: commit?.ref || commit?.branch || null },
    artifact: raw.artifact?.name || null,
    realRun: raw.real ? { outcome: raw.real.outcome || null, trace: raw.real.artifacts?.trace || null, screenshot: imgRef(raw.real.artifacts?.screenshot) } : null,
    runUrl: raw.runUrl || null,
    traceUrl: raw.traceUrl || null,
    trace: raw.real?.artifacts?.trace || null,
    phrase: raw.criterion?.phrases?.[0] || null,
    stability: Array.isArray(raw.stability?.outcomes) ? { outcomes: raw.stability.outcomes.map((o) => String(o)), stable: raw.stability.stable !== false } : null,
    attacks,
  };
};

/** Attacks Foreman Verify already records in the stored verdict (counter-takes). */
export const attacksFromDetails = (d) => {
  const takes = Array.isArray(d?.counterTakes) ? d.counterTakes : [];
  return takes.filter((t) => t && t.mode).map((t) => {
    const missed = d?.hollow?.mode === t.mode;
    const result = missed ? 'missed' : t.conclusion === 'success' ? 'caught' : t.conclusion === 'failure' ? 'missed' : 'skipped';
    const m = t.mode === 'api' ? d?.apiMutation : null;
    return {
      id: t.mode,
      kind: t.mode,
      label: ATTACK_LABEL[t.mode] || t.mode,
      detail: m ? `${m.jsonPath || m.path}: ${JSON.stringify(m.from)} → ${JSON.stringify(m.to)}` : null,
      // The base take is supporting evidence, never the deciding attack.
      supporting: t.mode === 'base',
      result: t.mode === 'base' ? (t.conclusion === 'failure' ? 'caught' : t.conclusion === 'success' ? 'passed-before' : 'skipped') : result,
      witness: null,
      frames: { real: null, attacked: null },
    };
  });
};

/** "proven at abc1234 → STALE after def5678". Null fields when unknown. */
export const timelineOf = (row, replay) => {
  const d = row?.evidence?.verification?.details || {};
  const drift = row?.evidence?.drift || null;
  const provenSha = replay?.commit?.sha || sha7(d.headSha) || null;
  const events = [];
  if (provenSha || d.startedAt) {
    events.push({ kind: 'proven', sha: provenSha, at: d.startedAt || row?.evidence?.verification?.checkedAt || row?.evidence?.at || null, label: d.branch ? `on ${d.branch}` : null });
  }
  if (drift) {
    events.push({ kind: 'stale', sha: sha7(drift.to), at: drift.detectedAt || null, repo: drift.repo || null, label: drift.message || null, url: drift.compareUrl || null, from: sha7(drift.from) });
  }
  if (row?.mergedSha || row?.awaitingMerge) {
    events.push({ kind: 'merge', sha: sha7(row.mergedSha), at: row.mergedAt || null, label: row.mergedSha ? 'merged' : 'not merged yet' });
  }
  return events;
};

const firstSentence = (s, max = 110) => {
  const t = String(s || '').replace(/^HOLLOW:\s*/, '').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Short why-line for each verdict, plain words. */
export const reasonOf = (verdict, row, replay) => {
  const d = row?.evidence?.verification?.details || {};
  switch (verdict) {
    case 'PROVEN': return 'Passed, and failed every time Foreman broke the promise.';
    case 'HOLLOW': {
      const missed = (replay?.attacks || []).find((a) => a.id === replay?.deciding) || (replay?.attacks || []).find((a) => a.result === 'missed');
      if (d.hollow?.skipped) return 'The test is skipped, so it passes whatever the app does.';
      if (pageStoodStill(d)) return `The page didn't follow its data${missed?.detail ? ` (${missed.detail})` : ''}: the test still passed after Foreman changed the API's answer.`;
      if (missed) return `Still passed after Foreman ${missed.label.charAt(0).toLowerCase()}${missed.label.slice(1)}${missed.detail ? ` (${missed.detail})` : ''}.`;
      if (d.hollow?.mode === 'api') return "Still passed when Foreman changed the API's answer.";
      return 'Still passed with the promised text erased from the page.';
    }
    case 'STALE': {
      const dr = row?.evidence?.drift;
      if (dr) return `${dr.repo} changed after the proof ran. Prove it again on today's code.`;
      return 'Proven for an older version of this promise or test.';
    }
    case 'AWAITING-MERGE': return 'Proven on a branch. It counts once that commit is merged.';
    case 'INCONCLUSIVE': {
      const unw = (replay?.attacks || []).find((a) => a.result === 'unwitnessed');
      if (unw) return 'The attack left no visible break, so Foreman will not call the test hollow.';
      return firstSentence(row?.verificationReason) || "Foreman couldn't tell whether this test can fail.";
    }
    case 'UNVERIFIED': return firstSentence(row?.verificationReason) || "Foreman couldn't check this proof.";
    case 'FAILING': return firstSentence(row?.failure?.summary || row?.verificationReason) || 'The test fails on this code.';
    case 'CHALLENGED': return firstSentence(`A reviewer challenged this proof: ${row?.challenge?.reason || 'no reason given'}`);
    default: return 'No proof yet.';
  }
};

// ---------- who is accountable ----------

// Which side of the product a set of changed files touches, from their paths only (deterministic).
const UI_PATH = /(^|\/)(public|static|pages|app|components|views|styles|web|frontend|client|ui)\/|\.(tsx|jsx|vue|svelte|css|scss|html)$/i;
const API_PATH = /(^|\/)(api|server|backend|services?|routes|handlers|lambdas?|functions|db|migrations|prisma)\/|\.(sql|go|py|rb|java|kt|rs)$|(^|\/)server\.(js|ts|mjs)$/i;
export const sideOf = (files = []) => {
  const ui = files.some((f) => UI_PATH.test(f));
  const back = files.some((f) => API_PATH.test(f));
  return ui && back ? 'front end and back end' : ui ? 'front end' : back ? 'back end' : null;
};

const person = (accountId, via, agent) => ({ accountId: accountId || null, via: via || null, agent: agent || null });

/**
 * The chain behind one criterion, oldest first: who approved the test, who sent the proof, which
 * commit it ran on, what Foreman's attacks found, who challenged it, and what changed since (with
 * the side of the product it touched). Every link comes from stored records; nothing is inferred.
 */
export const chainOf = (row, line) => {
  const ev = row?.evidence || null;
  const d = ev?.verification?.details || {};
  const out = [];
  const t = row?.approvedTest;
  if (t) {
    out.push({ kind: 'approved', at: t.at || null, who: person(t.approvedBy, t.via), what: `Approved the test ${t.path || ''}${t.ref ? ` @ ${String(t.ref).slice(0, 12)}` : ''}`.trim(), refused: false });
  }
  if (ev) {
    const via = ev.actor?.via || null;
    out.push({ kind: 'submitted', at: ev.at || null, who: person(ev.actor?.accountId, via, ev.actor?.selfReportedAgent), what: via === 'ci' ? 'Foreman found the run in CI' : via === 'mcp' || via === 'rovo' ? `Sent the proof through ${via === 'mcp' ? 'MCP' : 'Rovo'}` : 'Sent the proof' });
  }
  if (d.headSha || line?.commit) {
    out.push({ kind: 'tested', at: d.startedAt || ev?.verification?.checkedAt || null, sha: line?.commit || sha7(d.headSha), repo: line?.repo || d.repo || null, what: `Foreman ran the test${d.branch ? ` on ${d.branch}` : ''}` });
  }
  const tried = (line?.attacks || []).filter((a) => !a.supporting && a.result !== 'skipped');
  if (tried.length) {
    const missed = tried.filter((a) => a.result === 'missed');
    out.push({ kind: 'attacked', at: ev?.verification?.checkedAt || null, what: `Foreman broke the app ${tried.length === 1 ? 'one way' : `${tried.length} ways`}; ${missed.length ? `the test stayed green ${missed.length === 1 ? 'once' : `${missed.length} times`}` : tried.length === 1 ? 'the test caught it' : 'the test caught every one'}`, bad: missed.length > 0 });
  }
  if (row?.challenge) {
    out.push({ kind: 'challenged', at: row.challenge.at || null, who: person(row.challenge.challengedBy?.accountId), what: `Challenged: ${row.challenge.reason || 'no reason given'}`, bad: true });
  }
  const dr = ev?.drift;
  if (dr) {
    out.push({ kind: 'changed', at: dr.detectedAt || null, sha: sha7(dr.to), repo: dr.repo, side: sideOf(dr.files), files: (dr.files || []).slice(0, 5), url: dr.compareUrl || null, what: `${dr.repo} changed after the proof${dr.message ? `: “${dr.message}”` : ''}`, bad: true });
  }
  return out;
};

/**
 * What a coding agent needs to repair a hollow test, over MCP: each attack as a counterexample (what
 * Foreman broke, whether the test noticed, how the break was confirmed, where on the page), the
 * one-line fix, and the next allowed step. Read-only: it never changes a verdict.
 */
export const attackReport = (row, line) => {
  const missed = line.attacks.filter((a) => a.result === 'missed');
  const next = line.verdict === 'PROVEN' ? 'Nothing to do: every attack was caught.'
    : missed.length ? 'Fix the test with the lines in fixes, push, then call request-rerun. A person approves the new test version in Jira; agents cannot.'
      : line.verdict === 'STALE' ? 'The code changed after the proof. Call request-rerun to prove it again.'
        : line.verdict === 'AWAITING-MERGE' ? 'Merge the change, then call request-rerun on the default branch.'
          : line.verdict === 'INCONCLUSIVE' ? 'Call request-rerun; if it stays inconclusive, the criterion needs a promise Foreman can visibly break.'
            : 'Call check-done-ready for the next step.';
  return {
    id: line.id,
    text: line.text,
    verdict: line.verdict,
    reason: line.reason,
    test: row?.approvedTest ? { repo: row.approvedTest.repo || null, path: row.approvedTest.path || null, ref: row.approvedTest.ref || null } : null,
    commit: line.commit ? { sha: line.commit, repo: line.repo } : null,
    runUrl: line.runUrl,
    counterexamples: line.attacks.filter((a) => !a.supporting).map((a) => ({
      attack: a.kind,
      label: a.label,
      change: a.detail,
      result: a.result,
      testStayedGreen: a.result === 'missed',
      breakConfirmed: a.witness ? a.witness.ok : null,
      howConfirmed: a.witness?.detail || null,
      element: a.witness?.selector || null,
      why: a.why || null,
    })),
    fixes: line.fixes.map((f) => ({ attack: f.attack, fix: f.fix })),
    testimony: line.testimony ? { claim: line.testimony.claim, verdict: line.testimony.verdict, finding: line.testimony.text } : null,
    chain: line.chain.map(({ kind, at, what, sha, repo, side, files, who }) => ({ kind, at, what, sha: sha || null, repo: repo || null, side: side || null, files: files || null, accountId: who?.accountId || null, via: who?.via || null, agent: who?.agent || null })),
    next,
  };
};

/** One strip line. `replayRaw` is the criterion's replay.json, if any. */
export const lineFor = (row, replayRaw = null) => {
  const replay = normalizeReplay(replayRaw);
  const d = row?.evidence?.verification?.details || {};
  const verdict = verdictOf(row, replay);
  const attacks = replay?.attacks?.length ? replay.attacks : attacksFromDetails(d);
  const phrase = replay?.phrase || promiseOf(row.text);
  const api = d.apiMutation ? { field: String(d.apiMutation.jsonPath || d.apiMutation.path || '').replace(/^\$\./, '') || null, want: d.apiMutation.from != null ? literal(d.apiMutation.from) : null } : {};
  const fixes = attacks.map((a) => ({ id: a.id, attack: SHORT[a.kind] || a.kind, fix: fixFor(a, { phrase, pageStill: pageStoodStill(d), ...api }) })).filter((f) => f.fix);
  const line = {
    id: row.id,
    text: row.text,
    verdict,
    pen: PEN[verdict] || 'flat',
    reason: reasonOf(verdict, row, replay ? { ...replay, attacks } : { attacks }),
    commit: replay?.commit?.sha || sha7(d.headSha),
    repo: replay?.commit?.repo || d.repo || null,
    runUrl: replay?.runUrl || (d.repo && d.runId ? `https://github.com/${d.repo}/actions/runs/${d.runId}` : null),
    jobUrl: row.jobUrl || d.jobUrl || null,
    traceUrl: replay?.traceUrl || null,
    trace: replay?.trace || null,
    artifact: replay?.artifact || (d.runId && row.hash12 ? `foreman-${d.testCriterionId || row.id}-${row.hash12}` : null),
    hasRun: Boolean(d.runId),
    stored: row.stored?.recordedAt || null,
    phrase: phrase || null,
    api: d.apiMutation ? { request: [d.apiMutation.method, d.apiMutation.path].filter(Boolean).join(' ') || null, field: d.apiMutation.jsonPath || null, from: literal(d.apiMutation.from), to: literal(d.apiMutation.to) } : null,
    attacks,
    fixes,
    beats: beatsOf(verdict, attacks, replay?.stability || null),
    timeline: timelineOf(row, replay),
  };
  line.chain = chainOf(row, line);
  line.testimony = crossExamine(row.testimony, line);
  return line;
};

/**
 * The whole strip in criterion order (C1, C2, …: the pens stay where people expect them), plus the
 * worst verdict and counts for the one-line headline.
 */
export const stripModel = (rows, replays = {}) => {
  const lines = (rows || []).map((r) => lineFor(r, replays?.[r.id] || null))
    .sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
  const proven = lines.filter((l) => l.verdict === 'PROVEN').length;
  const worst = [...lines].sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict))[0]?.verdict || null;
  const counts = Object.fromEntries(ORDER.map((v) => [v, lines.filter((l) => l.verdict === v).length]).filter(([, n]) => n));
  return { lines, total: lines.length, proven, worst, counts, doneAllowed: lines.length > 0 && proven === lines.length };
};

/**
 * The blink: for a HOLLOW criterion, one frame that flips between the real app and the copy Foreman
 * broke, with the agent's real CI result pinned (it passed on both). Pure: the page decides timing.
 * `pagePair` says both screenshots exist. Null when there is nothing honest to flip.
 */
export const blinkOf = (line, pagePair = false) => {
  if (line?.verdict !== 'HOLLOW') return null;
  const lead = (line.attacks || []).find((a) => !a.supporting && a.result === 'missed');
  if (!lead) return null;
  // Pinned over both frames, so it has to be true of the real one too.
  const pinned = "Agent's test: PASSED on both pages";
  if (lead.kind === 'api' && line.api?.from != null && line.api?.to != null) {
    return {
      kind: 'api', pinned: "Agent's test: PASSED on both answers", request: line.api.request, field: line.api.field,
      a: { label: 'Real answer', value: line.api.from },
      b: { label: 'Changed by Foreman', value: line.api.to },
      changed: `${line.api.field || 'The value'}: ${line.api.from} \u2192 ${line.api.to}. The test passed on both.`,
    };
  }
  if (lead.kind !== 'api' && pagePair) {
    const p = line.phrase;
    return {
      kind: 'page', pinned,
      a: { label: 'Real app' },
      b: { label: p ? `\u201c${p}\u201d erased by Foreman` : 'Promise erased by Foreman' },
      changed: p ? `\u201c${p}\u201d \u2192 erased. The test passed on both.` : 'The promised text \u2192 erased. The test passed on both.',
    };
  }
  return null;
};
