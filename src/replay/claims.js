// Testimony: when an agent hands in proof, it may say, in one sentence, what break its test catches
// ("this fails if the order total is wrong"). Foreman then cross-examines that statement: it breaks
// the app where the promise is and watches the test. The statement is kept, the verdict is computed
// from the attack results, and nothing here can change whether the work is proven.

const STOP = new Set(['this', 'that', 'test', 'fails', 'fail', 'when', 'with', 'from', 'will', 'would', 'should', 'page', 'shows', 'show', 'the', 'and', 'than', 'then', 'into', 'there', 'their', 'what', 'promise', 'promised', 'text']);
// What kind of break a claim names, and which attacks make that break happen.
const GONE = /\b(missing|gone|empty|blank|absent|disappear\w*|remov\w*|eras\w*|not (shown|visible|there|displayed)|hidden|vanish\w*)\b/i;
const WRONG = /\b(wrong|incorrect|different|changed|off|mismatch\w*|bad|another|other|stale|not equal|any value)\b/i;
const KIND_GONE = new Set(['erase', 'page', 'sabotage']);
const KIND_WRONG = new Set(['lookalike', 'wrongline', 'crosswire', 'api', 'revert']);
// "…it never checks the heading, so it cannot catch a missing heading": a sentence that disclaims a
// break is not a claim to catch it.
const DISCLAIMS = /\b(cannot|can't|can ?not|won't|will not|does not|doesn't|never|not)\s+(catch|check|detect|notice|cover|verify|assert)\w*/i;
const names = (claim, a) => (GONE.test(claim) && KIND_GONE.has(a.kind)) || (WRONG.test(claim) && KIND_WRONG.has(a.kind));
const words = (s) => new Set(String(s || '').toLowerCase().match(/[a-z0-9$]{4,}/g)?.filter((w) => !STOP.has(w)) || []);

/** One plain line, at most 200 characters; null when empty. */
export const claimText = (raw) => {
  const t = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return t.length >= 4 ? t : null;
};

/** Who testified, as one short name. */
export const agentOf = (actor) => actor?.selfReportedAgent || (actor?.via === 'rovo' ? 'Rovo agent' : actor?.via === 'mcp' ? 'MCP agent' : null);

const attackWords = (a) => words(`${a.label || ''} ${a.detail || ''} ${a.why || ''}`);

/**
 * The cross-examination of one testimony against one proof line (view.js lineFor).
 * verdict: CONTRADICTED (an attack broke the promise and the test stayed green),
 *          ADMITTED (the same, but the agent's own sentence said its test doesn't check that),
 *          UPHELD (every attack that ran made the test go red),
 *          OPEN (no attack has judged it yet).
 */
export const crossExamine = (testimony, line) => {
  if (!testimony?.text) return null;
  const attacks = (line?.attacks || []).filter((a) => a.result === 'caught' || a.result === 'missed');
  const missed = attacks.filter((a) => a.result === 'missed');
  const base = { claim: testimony.text, agent: testimony.agent || null, at: testimony.at || null };
  if (missed.length) {
    const said = words(testimony.text);
    const hits = (a) => names(testimony.text, a) || [...attackWords(a)].some((w) => said.has(w));
    // The attack that makes the very break the agent named, if one does: that is the strongest answer.
    const against = missed.find(hits) || missed[0];
    const direct = hits(against) && !DISCLAIMS.test(testimony.text);
    const what = String(against.label || against.kind || 'an attack').replace(/^./, (c) => c.toLowerCase());
    return {
      ...base, verdict: !direct && DISCLAIMS.test(testimony.text) ? 'ADMITTED' : 'CONTRADICTED', direct, against: against.label || against.kind || 'an attack',
      text: direct
        ? `Foreman made that exact break happen (${what}) and the test stayed green.`
        : DISCLAIMS.test(testimony.text)
          ? `The agent admitted a gap; Foreman confirmed it (${what}) and the test stayed green.`
          : `Foreman broke the promise a way the claim didn't name (${what}) and the test stayed green.`,
    };
  }
  if (attacks.length && line?.verdict === 'PROVEN') {
    return { ...base, verdict: 'UPHELD', text: `Foreman attacked ${attacks.length === 1 ? 'once' : `${attacks.length} times`}; the test went red every time, as stated.` };
  }
  return { ...base, verdict: 'OPEN', text: 'Not tested yet: no attack has judged this proof.' };
};

/**
 * Per agent, across a project's contracts: what it handed in and how its testimony fared.
 * `items` is [{ contract, rows }] (rows from contractRows.rowsFor). Pure.
 */
export const recordOf = (items = []) => {
  const by = new Map();
  const get = (name) => {
    if (!by.has(name)) by.set(name, { agent: name, proofs: 0, hollow: 0, testified: 0, contradicted: 0, upheld: 0, streak: 0, runs: [] });
    return by.get(name);
  };
  for (const { contract, rows } of items) {
    for (const h of contract?.history || []) {
      const name = agentOf(h.actor);
      if (!name) continue;
      if (h.event === 'evidence') {
        const r = get(name);
        r.proofs += 1;
        if (h.run?.verdict === 'HOLLOW') r.hollow += 1;
        if (h.run?.verdict) r.runs.push({ at: h.at || '', verdict: h.run.verdict });
      }
      // A re-run of the agent's proof counts toward its streak too, so a later HOLLOW re-run resets it.
      if (h.event === 'reverified' && h.run?.verdict) get(name).runs.push({ at: h.at || '', verdict: h.run.verdict });
    }
    for (const row of rows || []) {
      const t = contract?.testimony?.[row.id];
      if (!t?.agent) continue;
      const r = get(t.agent);
      r.testified += 1;
      if (row.state === 'hollow') r.contradicted += 1;
      else if (row.state === 'proven') r.upheld += 1;
    }
  }
  // The streak: PROVEN proofs in a row since the agent's last HOLLOW one, oldest to newest. It is a
  // record a person reads, never a permission: every test still needs a person's approval.
  for (const r of by.values()) {
    for (const run of r.runs.sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
      if (run.verdict === 'HOLLOW') r.streak = 0;
      else if (run.verdict === 'PROVEN') r.streak += 1;
    }
    delete r.runs;
  }
  return [...by.values()].sort((a, b) => (b.contradicted - a.contradicted) || (b.proofs - a.proofs) || a.agent.localeCompare(b.agent));
};
