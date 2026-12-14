// Proof strip + Proof Replay view model. Pure (no Forge imports) so it is unit-tested with node:test.
//
// Input: Done Contract rows (src/contractRows.js) and, when the attack engine produced one, a
// replay.json per criterion (schema: notes/build-A-results.md; normalised by normalizeReplay).
// Output: one line per criterion with a verdict from the shared vocabulary below.

// The gate's verdict names (workstream B). Use exactly these strings.
export const VERDICTS = ['PROVEN', 'HOLLOW', 'STALE', 'AWAITING-MERGE', 'INCONCLUSIVE'];
// States the Done Contract already had before the five above. They still need a face on the strip.
export const EXTRA = ['FAILING', 'CHALLENGED', 'NO PROOF'];

// Worst first: what a lead should look at before anything else.
export const ORDER = ['HOLLOW', 'FAILING', 'CHALLENGED', 'STALE', 'INCONCLUSIVE', 'AWAITING-MERGE', 'NO PROOF', 'PROVEN'];

// Pen per verdict: what the trace on the chart paper does.
export const PEN = {
  PROVEN: 'steady', HOLLOW: 'spike', STALE: 'faded', 'AWAITING-MERGE': 'waiting', INCONCLUSIVE: 'scribble',
  FAILING: 'drop', CHALLENGED: 'spike', 'NO PROOF': 'flat',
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
  unverified: 'INCONCLUSIVE',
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
      detail: from != null && to != null ? `${from} → ${to}` : (ch.detail || a?.detail || null),
      result: resultOf(a),
      why: a?.why || null,
      witness: w ? { ok: w.confirmed !== false && w.ok !== false, detail: w.detail || null, kind: w.kind || null } : null,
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
    case 'FAILING': return firstSentence(row?.failure?.summary || row?.verificationReason) || 'The test fails on this code.';
    case 'CHALLENGED': return firstSentence(`A reviewer challenged this proof: ${row?.challenge?.reason || 'no reason given'}`);
    default: return 'No proof yet.';
  }
};

/** One strip line. `replayRaw` is the criterion's replay.json, if any. */
export const lineFor = (row, replayRaw = null) => {
  const replay = normalizeReplay(replayRaw);
  const d = row?.evidence?.verification?.details || {};
  const verdict = verdictOf(row, replay);
  const attacks = replay?.attacks?.length ? replay.attacks : attacksFromDetails(d);
  return {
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
    attacks,
    timeline: timelineOf(row, replay),
  };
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
