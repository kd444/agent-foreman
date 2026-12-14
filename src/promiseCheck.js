// Promise check at writing time: can Foreman break this criterion's promise? Pure, no imports, so
// the Done Contract panel, the agent tools and the verifier all read the same rules.
//
// Foreman attacks two kinds of promise (the Foreman kit's foreman/criteria.mjs reads them the same way):
//   quoted on-screen text   ...the page reads '$80.00'           -> erased from the page
//   an API promise          `POST /api/refund $.refundedCents == 2000` -> changed in the JSON answer
// A criterion with neither gives Foreman nothing to break. A promise that something is absent
// ("doesn't show 'Delete'") can't be broken by erasing text, so its verdict comes back INCONCLUSIVE.

// Only build-green criteria are attacked; other proof rules are judged another way.
export const ATTACKED_RULES = ['build-green'];

// "Non-admins don't see 'Delete project'": erasing the phrase leaves a correct test passing.
const NEGATIVE_RE = /\b(not|never|no longer|without|hidden|cannot|can't|can’t|doesn't|doesn’t|don't|don’t|isn't|isn’t|won't|won’t|nor)\b/i;
export const negativePromise = (text) => NEGATIVE_RE.test(String(text || ''));

/** Quoted on-screen text the sabotage attack erases. A single quote only counts outside a word, so "user's" is not a quote. */
export const sabotagePhrases = (text) => {
  const out = [];
  const re = /(?<![\p{L}\p{N}_])'([^']{3,80})'(?![\p{L}\p{N}_])|"([^"]{3,80})"|“([^”]{3,80})”|(?<![\p{L}\p{N}_])‘([^’]{3,80})’(?![\p{L}\p{N}_])/gu;
  for (const m of String(text || '').replace(/`[^`]*`/g, ' ').matchAll(re)) {
    const phrase = (m[1] || m[2] || m[3] || m[4]).trim();
    if (phrase && /[\p{L}\p{N}]/u.test(phrase) && !out.includes(phrase)) out.push(phrase);
  }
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
 * { checkable, kind: 'text' | 'api' | 'absent' | 'nothing', phrases, api, warning?, rewriteHint? }
 */
export const promiseCheck = (text, proofRule = 'build-green') => {
  if (!ATTACKED_RULES.includes(proofRule)) return null;
  if (!String(text || '').trim()) return null;
  const phrases = sabotagePhrases(text);
  const api = apiTargets(text);
  if (!phrases.length && !api.length) {
    return {
      checkable: false, kind: 'nothing', phrases, api,
      warning: "Foreman can't break this promise: it has no quoted text and no API promise.",
      rewriteHint: `Quote what the page shows: ${REWRITE_TEXT}. Or write an API promise in backticks: ${REWRITE_API}.`,
    };
  }
  // An API promise can still be broken when the text half promises an absence.
  if (!api.length && negativePromise(text)) {
    return {
      checkable: false, kind: 'absent', phrases, api,
      warning: "This promises something is absent. Erasing text can't break that, so it will come back INCONCLUSIVE.",
      rewriteHint: `Promise what the page does show: ${REWRITE_TEXT}.`,
    };
  }
  return { checkable: true, kind: api.length ? 'api' : 'text', phrases, api };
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
  ];
};
