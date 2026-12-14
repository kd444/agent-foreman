// On uninstall, Foreman takes its Done gate back out of every workflow it put it in. Without this,
// Jira keeps asking an app that is gone, and moves to Done in those workflows stay blocked.
// Forge's preUninstall runs as the app, without a user, for at most 55 seconds, and never blocks
// the uninstall: a failure here is logged and the admin can still use Remove gate.
import { kvs, WhereConditions } from '@forge/kvs';
import { detachGate } from './workflows.js';

const PREFIX = 'settings:project:';

/** Pure: every protected project key, from the per-project records. */
export const protectedProjects = (records) => records
  .filter((r) => r?.value?.protected && String(r.key).startsWith(PREFIX))
  .map((r) => String(r.key).slice(PREFIX.length));

/** Detaches each project in turn; one failure doesn't stop the rest. deps: { list(), detach(key) } */
export const removeAllGates = async (deps) => {
  const keys = await deps.list();
  const out = [];
  for (const key of keys) {
    try {
      const r = await deps.detach(key);
      out.push({ key, ok: r?.ok !== false });
    } catch (e) {
      out.push({ key, ok: false, error: String(e?.message || e).slice(0, 200) });
    }
  }
  return out;
};

const listFromStorage = async () => {
  const records = [];
  let cursor;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(PREFIX)).limit(50);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    records.push(...(page.results || []));
    cursor = page.nextCursor;
  } while (cursor);
  return protectedProjects(records);
};

export const preUninstall = async () => {
  const out = await removeAllGates({ list: listFromStorage, detach: (key) => detachGate(key, null) });
  console.log(JSON.stringify({ event: 'pre-uninstall', removed: out }));
  return out;
};
