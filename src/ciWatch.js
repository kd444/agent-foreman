// What the five-minute CI sweep has to look at, kept small. Forge bills storage reads by size, and
// reading every Done Contract every five minutes used 76 MB a day on three test sites (the free
// allowance is 100 MB a month). So each contract with a test to watch has one tiny record, and a
// sweep opens a contract only when GitHub lists a run that contract hasn't been checked against.
//
// Keys: ci-watching {n: 0|1} is the first (and on most sites the only) read of a sweep.
//       ci-watch:<ISSUE> { k: issue, at: contract.updatedAt, r: [repos], p?: newest Re-run start, s?: runs seen }
// Saving a contract rewrites its record without `s`, so any change gets a fresh look.
import { createHash } from 'node:crypto';
import { onItsBranch, STUCK_RERUN_MS, sweepCi } from './ciSweep.js';

const PREFIX = 'ci-watch:';
const FLAG = 'ci-watching';
export const watchKey = (issueKey) => `${PREFIX}${String(issueKey).toUpperCase()}`;

/** The record for one contract, or null when it has no approved test to watch. */
export const watchRecord = (contract, currentApproval) => {
  const repos = (contract?.criteria || [])
    .filter((c) => (c.proofRule || 'build-green') === 'build-green' && currentApproval(c))
    .map((c) => String(currentApproval(c).repo).toLowerCase());
  if (!repos.length) return null;
  const since = Object.values(contract.pendingRuns || {}).map((p) => Date.parse(p?.since || 0) || 0);
  return { k: contract.issueKey, at: contract.updatedAt || null, r: [...new Set(repos)].sort(), ...(since.length ? { p: Math.max(...since) } : {}) };
};

/** Fingerprint of the runs that could matter to this item: its repos' default branch and its own branches. */
export const runsSeen = (record, infoOf) => {
  const ids = record.r.flatMap((repo) => {
    const i = infoOf(repo);
    return (i?.runs || []).filter((x) => x.head_branch === i.defaultBranch || onItsBranch(record.k, x.head_branch)).map((x) => `${x.id}.${x.run_attempt || 1}`);
  });
  return createHash('sha256').update(ids.sort().join(',')).digest('hex').slice(0, 16);
};

/** Keeps the index in step with a contract that was just saved. store: { get, set, delete, list(prefix) } */
export const noteContract = async (contract, currentApproval, store) => {
  const rec = watchRecord(contract, currentApproval);
  if (!rec) return store.delete(watchKey(contract.issueKey));
  await store.set(watchKey(contract.issueKey), rec);
  return store.set(FLAG, { n: 1 });
};

/**
 * One sweep over the index. deps are sweepCi's, plus `store`, `loadContract(key)` and, for the first
 * sweep after an upgrade, `contracts()`.
 */
export const sweepWatched = async (deps, opts = {}) => {
  const { store } = deps;
  const idle = { checked: 0, adopted: [], skipped: [], errors: [], opened: 0 };
  const flag = await store.get(FLAG);
  if (flag?.n === 0) return idle;
  if (!flag) {
    // The flag comes last, so a first sweep that is cut short simply starts again.
    for (const c of await deps.contracts()) {
      const rec = watchRecord(c, deps.currentApproval);
      if (rec) await store.set(watchKey(c.issueKey), rec);
    }
    await store.set(FLAG, { n: 1 });
  }
  let records = await store.list(PREFIX);
  if (!records.length) {
    await store.set(FLAG, { n: 0 });
    // A contract saved between those two lines must not be missed.
    records = await store.list(PREFIX);
    if (!records.length) return idle;
    await store.set(FLAG, { n: 1 });
  }

  const infos = new Map();
  const errors = [];
  for (const repo of new Set(records.flatMap((r) => r.r))) {
    const i = await deps.repoInfo(repo).catch((e) => ({ error: String(e?.message || e).slice(0, 160) }));
    infos.set(repo, i);
    if (i?.error) errors.push({ repo, error: i.error });
  }
  const infoOf = (repo) => infos.get(String(repo).toLowerCase());
  // A repo GitHub couldn't list leaves its items for the next sweep, unopened.
  const due = records.filter((r) => r.r.some((x) => !infoOf(x)?.error) && r.s !== runsSeen(r, infoOf));
  if (!due.length) return { ...idle, errors };

  const contracts = (await Promise.all(due.map((r) => deps.loadContract(r.k)))).filter(Boolean);
  const out = await sweepCi({ ...deps, contracts: async () => contracts, repoInfo: async (repo) => infoOf(repo) || deps.repoInfo(repo) }, opts);
  const now = (deps.now || Date.now)();
  for (const r of due) {
    const resting = !out.busy.includes(r.k) && !(r.p && now - r.p <= STUCK_RERUN_MS) && r.r.every((x) => !infoOf(x)?.error);
    if (!resting) continue;
    // Only if nobody saved the contract while this sweep ran.
    const cur = await store.get(watchKey(r.k));
    if (cur && cur.at === r.at) await store.set(watchKey(r.k), { ...cur, s: runsSeen(r, infoOf) });
  }
  return { ...out, errors: [...errors, ...out.errors.filter((e) => !errors.some((x) => x.error === e.error))], opened: contracts.length };
};
