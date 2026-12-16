// Jira hands each panel a short-lived token. On a tab left open (or a laptop that slept) the first
// call can be turned away with "Token has expired" before any of our code runs, and the next one
// works. So that one error, and only that one, is tried again once.
const EXPIRED = /token has expired/i;

export const withRetry = (invoke) => async (...args) => {
  try {
    return await invoke(...args);
  } catch (e) {
    if (!EXPIRED.test(String(e?.message || e))) throw e;
    return invoke(...args);
  }
};
