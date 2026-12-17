// Promise check at writing time: can Foreman break this criterion's promise? Pure, no imports, so
// the Done Contract panel, the agent tools and the verifier all read the same rules.
//
// Foreman attacks two kinds of promise (the Foreman kit's foreman/criteria.mjs reads them the same way):
//   quoted on-screen text   ...the page reads '$80.00'           -> erased from the page
//   an API promise          `POST /api/refund $.refundedCents == 2000` -> changed in the JSON answer
//   a control to click      ...clicking 'Clear completed' removes them  -> the button does nothing
// A criterion with none of these gives Foreman nothing to break. A promise that something is absent
// ("doesn't show 'Delete'") can't be broken by erasing text, so its verdict comes back INCONCLUSIVE.

// Only build-green criteria are attacked; other proof rules are judged another way.
export const ATTACKED_RULES = ['build-green'];

// "Non-admins don't see 'Delete project'": erasing the phrase leaves a correct test passing.
const NEGATIVE_RE = /\b(not|never|no longer|without|hidden|cannot|can't|can’t|doesn't|doesn’t|don't|don’t|isn't|isn’t|won't|won’t|nor)\b/i;
// Words inside the quoted text don't count: "the page reads 'Card not accepted'" promises something is there.
export const negativePromise = (text) => NEGATIVE_RE.test(quoted(text).reduce((s, { phrase }) => s.split(phrase).join(' '), String(text || '')));

// Quoted phrases with the text before each. A single quote only counts outside a word, so "user's" is not a quote.
const quoted = (text) => {
  const out = [];
  const src = String(text || '').replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
  const re = /(?<![\p{L}\p{N}_])'([^']{3,80})'(?![\p{L}\p{N}_])|"([^"]{3,80})"|“([^”]{3,80})”|(?<![\p{L}\p{N}_])‘([^’]{3,80})’(?![\p{L}\p{N}_])/gu;
  for (const m of src.matchAll(re)) {
    const phrase = (m[1] || m[2] || m[3] || m[4]).trim();
    if (phrase && /[\p{L}\p{N}]/u.test(phrase)) out.push({ phrase, before: src.slice(0, m.index) });
  }
  return out;
};
const CLICK_VERB = /\b(?:click|clicks|clicking|clicked|press|presses|pressing|pressed|tap|taps|tapping|tapped)\s+(?:on\s+)?(?:the\s+)?$/i;

/**
 * A promise with two halves, what the page shows and the API value behind it, where the test noticed
 * the text erased but stayed green when the API's answer changed. That test does look at the page, so
 * don't blame it alone: the page may not use the API's answer (typed in, or worked out on its own).
 * Two runs can't tell those apart, so the wording never says which. details: a verification's details.
 */
export const pageStoodStill = (details) => details?.hollow?.mode === 'api' && !details.hollow.skipped
  && (details.counterTakes || []).some((t) => t.mode === 'sabotage' && t.conclusion === 'success');

/** Controls the criterion promises work: a quoted label right after click / press / tap ("clicks 'Clear completed'"). The dead-control attack makes it do nothing. */
export const clickTargets = (text) => {
  const out = [];
  for (const { phrase, before } of quoted(text)) if (CLICK_VERB.test(before) && !out.includes(phrase)) out.push(phrase);
  return out;
};

/** Quoted on-screen text the sabotage attack erases. A control's label (clickTargets) is not promised text. */
export const sabotagePhrases = (text) => {
  const clicks = clickTargets(text);
  const out = [];
  for (const { phrase } of quoted(text)) if (!clicks.includes(phrase) && !out.includes(phrase)) out.push(phrase);
  return out;
};

/** API promises in backticks: `METHOD /path $.field == value`, value as JSON (number, string or boolean). */
export const apiTargets = (text) => {
  const out = [];
  const re = /`(GET|POST|PUT|PATCH|DELETE) (\/[^\s`]*) \$((?:\.[A-Za-z_]\w*|\[\d+\])+) == ([^`]+)`/g;
  for (const m of String(text || '').matchAll(re)) {
    let value;
    try {
      value = JSON.parse(m[4].trim());
    } catch {
      continue;
    }
    if (['number', 'string', 'boolean'].includes(typeof value)) out.push({ method: m[1], path: m[2], jsonPath: `$${m[3]}`, value });
  }
  return out;
};

export const REWRITE_TEXT = "…the page reads 'exact text'";
export const REWRITE_API = '`POST /api/x $.field == value`';

/**
 * What Foreman can break in one criterion. Returns null for proof rules Foreman doesn't attack.
 * { checkable, kind: 'text' | 'api' | 'click' | 'absent' | 'nothing', phrases, api, clicks, warning?, rewriteHint? }
 */
export const promiseCheck = (text, proofRule = 'build-green') => {
  if (!ATTACKED_RULES.includes(proofRule)) return null;
  if (!String(text || '').trim()) return null;
  const phrases = sabotagePhrases(text);
  const api = apiTargets(text);
  const clicks = clickTargets(text);
  if (!phrases.length && !api.length && !clicks.length) {
    return {
      checkable: false, kind: 'nothing', phrases, api, clicks,
      warning: "Foreman can't break this promise: it has no quoted text and no API promise.",
      rewriteHint: `Quote what the page shows: ${REWRITE_TEXT}. Or write an API promise in backticks: ${REWRITE_API}.`,
    };
  }
  // An API promise or a control can still be broken when the text half promises an absence.
  if (!api.length && !clicks.length && negativePromise(text)) {
    return {
      checkable: false, kind: 'absent', phrases, api, clicks,
      warning: "This promises something is absent. Erasing text can't break that, so it will come back INCONCLUSIVE.",
      rewriteHint: `Promise what the page does show: ${REWRITE_TEXT}.`,
    };
  }
  return { checkable: true, kind: api.length ? 'api' : phrases.length ? 'text' : 'click', phrases, api, clicks };
};

/** For agent tools: { checkable: false, rewriteHint } when Foreman can't break the promise, else {}. */
export const checkableFields = (criterion, rule) => {
  const p = promiseCheck(criterion?.text, rule);
  return p && !p.checkable ? { checkable: false, rewriteHint: p.rewriteHint, promiseWarning: p.warning } : {};
};

/** The attacks a test must survive, one sentence each, for the approve-test screen. */
export const attackLines = (text) => {
  const p = promiseCheck(text, 'build-green');
  if (!p) return [];
  if (!p.checkable) return [p.warning];
  return [
    ...p.phrases.map((ph) => `Foreman will erase '${ph}' and this test must fail.`),
    ...p.api.map((a) => `Foreman will change ${a.jsonPath} in the ${a.method} ${a.path} answer (${JSON.stringify(a.value)}) and this test must fail.`),
    ...p.clicks.map((c) => `Foreman will make '${c}' do nothing and this test must fail.`),
  ];
};
