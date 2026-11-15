// Checkers that need no network: link sanity and text sanity.

const PLACEHOLDER_HOSTS = [
  'example.com', 'example.org', 'example.net', 'localhost', 'test.com', 'foo.com', 'bar.com',
  'domain.com', 'yourdomain.com', 'placeholder.com', 'tbd.com',
];
const PLACEHOLDER_TLDS = ['.example', '.test', '.invalid', '.localhost', '.local'];

const isPrivateIp = (host) =>
  /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === '[::1]';

// "doc-link": a real-looking http(s) link. We do not fetch it (that would need egress to every domain).
export const checkDocLink = async ({ url }) => {
  if (!url) return { status: 'rejected', reason: 'Needs a link to the document' };
  let u;
  try {
    u = new URL(String(url).trim());
  } catch {
    return { status: 'rejected', reason: 'Not a valid URL' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { status: 'rejected', reason: 'Link must be http(s)' };
  const host = u.hostname.toLowerCase();
  if (!host.includes('.') && host !== 'localhost') return { status: 'rejected', reason: 'Link host looks incomplete' };
  if (PLACEHOLDER_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return { status: 'rejected', reason: `${host} is a placeholder domain` };
  if (PLACEHOLDER_TLDS.some((t) => host.endsWith(t)) || isPrivateIp(host)) return { status: 'rejected', reason: `${host} is not a public address` };
  return { status: 'verified', reason: 'Link format and domain look valid (content not checked)' };
};

const PLACEHOLDER_WORDS = new Set([
  'done', 'ok', 'okay', 'yes', 'y', 'fixed', 'complete', 'completed', 'finished', 'works', 'tested', 'n/a', 'na',
  'tbd', 'todo', 'lgtm', 'see pr', 'see above', 'test', 'asdf', 'x', '.', '-', 'it works', 'all good',
]);
export const MIN_TEXT_LENGTH = 20;

// "text": a written explanation. Heuristic only.
// TODO: ask an LLM to judge whether the text actually addresses the criterion.
export const checkText = async ({ text }) => {
  const t = String(text || '').trim();
  if (!t) return { status: 'rejected', reason: 'Needs a written explanation' };
  if (PLACEHOLDER_WORDS.has(t.toLowerCase().replace(/[.!]+$/, ''))) return { status: 'rejected', reason: `"${t}" is a placeholder, not proof` };
  if (t.length < MIN_TEXT_LENGTH) return { status: 'rejected', reason: `Too short (min ${MIN_TEXT_LENGTH} characters)` };
  if (new Set(t.toLowerCase().replace(/\s/g, '')).size < 5) return { status: 'rejected', reason: 'Text looks like filler' };
  return { status: 'verified', reason: 'Text is substantive (heuristic check)' };
};
