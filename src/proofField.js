// The "Proof" custom field: Foreman's verdict on the board card, in search and in exports, e.g.
// "HOLLOW · C2" or "PROVEN · 3 of 3". Read-only: only Foreman writes it (on every contract save,
// and again whenever an issue is viewed, through the value function). The JQL entity property
// (foremanState) stays the precise search; this field is what people see on cards and columns.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';

export const FIELD_MODULE = 'foreman-proof';
const FIELD_KEY_CACHE = 'proof-field:key';

/** One short line from the search state ({ state, proven, total, criteria: ['C1:HOLLOW', ...] }). */
export const proofLabel = (s) => {
  const state = String(s?.state || '').toUpperCase();
  if (!s || (!s.total && state !== 'REPLACED')) return null;
  if (state === 'PROVEN') return `PROVEN · ${s.proven} of ${s.total}`;
  const ids = (s.criteria || []).map(String).filter((c) => c.endsWith(`:${state}`)).map((c) => c.split(':')[0]);
  return `${state}${ids.length ? ` · ${ids.slice(0, 4).join(', ')}${ids.length > 4 ? '…' : ''}` : ''}`;
};

// The field's id on this site (customfield_NNNNN), found once by its module key and cached.
const fieldKey = async () => {
  const cached = await kvs.get(FIELD_KEY_CACHE).catch(() => null);
  if (cached) return cached;
  const res = await api.asApp().requestJira(route`/rest/api/3/field`, { headers: { Accept: 'application/json' } });
  if (!res.ok) return null;
  const f = (await res.json()).find((x) => String(x?.schema?.custom || '').endsWith(`/static/${FIELD_MODULE}`));
  if (!f) return null;
  await kvs.set(FIELD_KEY_CACHE, f.id);
  return f.id;
};

/** Best effort, like the search property: a failed write never blocks saving the contract. */
export const publishProofField = async (issueKey, searchValue) => {
  const value = proofLabel(searchValue);
  if (!value) return false;
  try {
    const key = await fieldKey();
    if (!key) return false;
    const issue = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}?fields=none`, { headers: { Accept: 'application/json' } });
    if (!issue.ok) return false;
    const { id } = await issue.json();
    const res = await api.asApp().requestJira(route`/rest/api/3/app/field/${key}/value`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates: [{ issueIds: [Number(id)], value }] }),
    });
    return res.status === 204 || res.ok;
  } catch (e) {
    console.warn('foreman proof field not written', issueKey, String(e?.message || e).slice(0, 120));
    return false;
  }
};

/** Value function: Jira asks for the current value when an issue is viewed. Reads the mirrored property. */
export const proofFieldValue = async ({ issues = [] } = {}) => Promise.all(issues.map(async ({ id, value }) => {
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${String(id)}/properties/foreman`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return value ?? null;
    return proofLabel((await res.json())?.value) ?? value ?? null;
  } catch {
    return value ?? null;
  }
}));
