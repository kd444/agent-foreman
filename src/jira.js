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
