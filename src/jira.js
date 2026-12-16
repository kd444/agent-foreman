import api, { route } from '@forge/api';

export const transitionToDone = async (issueKey, as = 'user') => {
  const client = as === 'app' ? api.asApp() : api.asUser();
  const started = Date.now();
  const tRes = await client.requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
    headers: { Accept: 'application/json' },
  });
  const tBody = await tRes.json();
  const done = (tBody.transitions || []).find((t) => t.to?.statusCategory?.key === 'done');
  if (!done) return { as, issueKey, error: 'No transition to a Done-category status is available', status: tRes.status, transitions: tBody };
  const res = await client.requestJira(route`/rest/api/3/issue/${issueKey}/transitions`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ transition: { id: done.id } }),
  });
  const text = await res.text();
  return { as, issueKey, transitionId: done.id, status: res.status, ok: res.status === 204, body: text || null, ms: Date.now() - started };
};

// Status category key of a work item ('new' | 'indeterminate' | 'done'), read as the app.
export const statusCategoryOf = async (issueKey) => {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}?fields=status`, { headers: { Accept: 'application/json' } });
  if (res.status !== 200) return null;
  return (await res.json()).fields?.status?.statusCategory?.key || null;
};

// Adds a plain-text comment to a work item, as the app.
export const addAppComment = async (issueKey, text) => {
  const body = { body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } };
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.status === 201;
};

// Links two work items as related, as the app ("Relates" exists on every Jira site unless removed).
export const relateIssues = async (from, to) => {
  const res = await api.asApp().requestJira(route`/rest/api/3/issueLink`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: { name: 'Relates' }, inwardIssue: { key: from }, outwardIssue: { key: to } }),
  });
  return res.status === 201;
};
