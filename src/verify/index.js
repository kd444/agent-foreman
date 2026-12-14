// Checker registry: proofRule -> checker(evidence, deps, ctx).
// evidence = { url, text }; deps = { fetch, cache, graph, gh }; ctx = { criterion }.
// Each checker returns { status: 'verified' | 'awaiting-merge' | 'rejected' | 'unverified', reason, details? }.
import { checkPrMerged, checkBuildGreen } from './github.js';
import { checkDocLink, checkText } from './basic.js';
import { checkLinkedPrMerged, checkLinkedBuildGreen } from './graph.js';
import { CHECKER_VERSIONS } from '../readiness.js';

export const CHECKERS = {
  'pr-merged': checkPrMerged,
  'build-green': checkBuildGreen,
  'doc-link': checkDocLink,
  text: checkText,
  'linked-pr-merged': checkLinkedPrMerged,
  'linked-build-green': checkLinkedBuildGreen,
};

export const CHECK_TIMEOUT_MS = 10000;

const withTimeout = (promise, ms) => {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

// Never throws. Errors and timeouts become "unverified".
export const verifyEvidence = async (proofRule, evidence, deps = {}, ctx = {}) => {
  const now = deps.now || (() => new Date().toISOString());
  const rule = proofRule || 'any';
  const base = { checker: rule, checkerVersion: CHECKER_VERSIONS[rule] || 1 };
  if (rule === 'any') return { ...base, status: 'not-required', reason: 'Any proof accepted', checkedAt: now() };
  const checker = CHECKERS[rule];
  if (!checker) return { ...base, status: 'unverified', reason: `No checker for rule ${rule}`, checkedAt: now() };
  try {
    const out = await withTimeout(Promise.resolve().then(() => checker(evidence || {}, deps, ctx)), deps.timeoutMs || CHECK_TIMEOUT_MS);
    const status = ['verified', 'awaiting-merge', 'rejected', 'unverified'].includes(out?.status) ? out.status : 'unverified';
    const result = { ...base, status, reason: String(out?.reason || '').slice(0, 200), checkedAt: now() };
    if (out?.details) result.details = out.details;
    return result;
  } catch (e) {
    return { ...base, status: 'unverified', reason: `Check failed: ${String(e?.message || e).slice(0, 120)}`, checkedAt: now() };
  }
};
