// Checker registry: proofRule -> checker. Each checker gets { url, text } and deps ({ fetch })
// and returns { status: 'verified' | 'rejected' | 'unverified', reason }.
import { checkPrMerged, checkBuildGreen } from './github.js';
import { checkDocLink, checkText } from './basic.js';

export const CHECKERS = {
  'pr-merged': checkPrMerged,
  'build-green': checkBuildGreen,
  'doc-link': checkDocLink,
  text: checkText,
};

export const CHECK_TIMEOUT_MS = 6000;

const withTimeout = (promise, ms) => {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

// Never throws. Errors and timeouts become "unverified".
export const verifyEvidence = async (proofRule, evidence, deps = {}, now = () => new Date().toISOString()) => {
  const rule = proofRule || 'any';
  if (rule === 'any') return { status: 'not-required', checker: 'any', reason: 'Any proof accepted', checkedAt: now() };
  const checker = CHECKERS[rule];
  if (!checker) return { status: 'unverified', checker: rule, reason: `No checker for rule ${rule}`, checkedAt: now() };
  try {
    const out = await withTimeout(Promise.resolve().then(() => checker(evidence || {}, deps)), deps.timeoutMs || CHECK_TIMEOUT_MS);
    const status = ['verified', 'rejected', 'unverified'].includes(out?.status) ? out.status : 'unverified';
    return { status, checker: rule, reason: String(out?.reason || '').slice(0, 200), checkedAt: now() };
  } catch (e) {
    return { status: 'unverified', checker: rule, reason: `Check failed: ${String(e?.message || e).slice(0, 120)}`, checkedAt: now() };
  }
};
