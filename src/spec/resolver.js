// Resolver for the Promise spec Confluence macro. Read-only. A reader sees a work item's promises only
// if Jira lets them see the work item: the check runs as the reader (asUser), before anything is read.
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { loadContract } from '../contract.js';
import { rowsFor } from '../contractRows.js';
import { stripModel } from '../replay/view.js';
import { loadReplay } from '../replay/replayStore.js';
import { specModel, keysFrom } from './model.js';

const resolver = new Resolver();

const visible = async (key) => {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=summary`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const j = await res.json();
    return { summary: j?.fields?.summary || null };
  } catch {
    return null;
  }
};

const siteUrl = async () => {
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: 'application/json' } });
    return res.ok ? (await res.json())?.baseUrl || null : null;
  } catch {
    return null;
  }
};

resolver.define('spec', async ({ context }) => {
  const keys = keysFrom(context?.extension?.config?.keys);
  if (!keys.length) return { needsConfig: true };
  const base = await siteUrl();
  const blocks = [];
  for (const issueKey of keys) {
    const seen = await visible(issueKey);
    if (!seen) { blocks.push({ issueKey, hidden: true }); continue; }
    const contract = await loadContract(issueKey).catch(() => null);
    if (!contract) { blocks.push({ issueKey, summary: seen.summary, empty: true }); continue; }
    const all = rowsFor(contract);
    const rows = all.filter((r) => !r.replacedBy);
    const replays = {};
    for (const r of rows) {
      const rp = await loadReplay(issueKey, r).catch(() => null);
      if (rp) replays[r.id] = rp;
    }
    blocks.push(specModel({ issueKey, summary: seen.summary, url: base ? `${base}/browse/${issueKey}` : null, lines: stripModel(rows, replays).lines, replaced: all.length - rows.length }));
  }
  return { blocks, checkedAt: new Date().toISOString() };
});

export const specHandler = resolver.getDefinitions();
