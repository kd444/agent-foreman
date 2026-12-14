// Resolver for the proof strip panel (Custom UI, static/polygraph). Read-only: it never changes a
// verdict. `strip` gives one line per criterion from the stored Done Contract; `replay` adds the
// frames behind one criterion's verdict (Proof Snap) for Proof Replay.
import Resolver from '@forge/resolver';
import { kvs } from '@forge/kvs';
import { fetch as forgeFetch } from '@forge/api';
import { loadContract } from '../contract.js';
import { rowsFor } from '../contractRows.js';
import { getSnap, snapKey } from '../verify/snap.js';
import { criterionHash } from '../verify/hash.js';
import { githubToken } from '../githubToken.js';
import bundledSnaps from '../generated/demoSnaps.js';
import { stripModel, lineFor } from './view.js';
import { jwtProbe } from './jwtProbe.js';

const resolver = new Resolver();
const issueKeyOf = (context) => context?.extension?.issue?.key || null;

// replay.json (attack engine output, workstream A) for one criterion, when Foreman has one: stored
// with the verdict (details.replay), saved beside it under replay:<issue>:<criterion>, or read out
// of the run's CI artifact by Proof Snap (cached under snap:<run>:<hash12>). No network here.
export const replayKey = (issueKey, criterionId) => `replay:${issueKey}:${criterionId}`;
const hash12Of = (row) => row?.evidence?.verification?.details?.criterionHash12 || criterionHash(row.text).slice(0, 12);
const loadReplay = async (issueKey, row) => {
  const d = row?.evidence?.verification?.details || {};
  if (d.replay) return d.replay;
  const saved = await kvs.get(replayKey(issueKey, row.id)).catch(() => null);
  if (saved) return saved;
  if (!d.runId) return null;
  const bundled = bundledSnaps[`${d.runId}:${hash12Of(row)}`];
  if (bundled) return bundled.replay || null;
  const cached = await kvs.get(snapKey(String(d.runId), hash12Of(row))).catch(() => null);
  return cached?.replay || null;
};

resolver.define('strip', async ({ context }) => {
  const issueKey = issueKeyOf(context);
  try {
    const contract = issueKey ? await loadContract(issueKey) : null;
    if (!contract) return { issueKey, hasContract: false, ...stripModel([]) };
    const rows = rowsFor(contract);
    const replays = {};
    for (const r of rows) {
      const rp = await loadReplay(issueKey, r);
      if (rp) replays[r.id] = rp;
    }
    return { issueKey, hasContract: true, ...stripModel(rows, replays) };
  } catch (e) {
    console.error('polygraph strip error', e);
    return { issueKey, error: 'The proof strip could not be loaded right now.' };
  }
});

resolver.define('replay', async ({ payload, context }) => {
  const issueKey = issueKeyOf(context);
  try {
    const contract = issueKey ? await loadContract(issueKey) : null;
    const row = contract ? rowsFor(contract).find((r) => r.id === payload?.criterionId) : null;
    if (!row) return { available: false, reason: 'No such criterion.' };
    const d = row.evidence?.verification?.details || {};
    let snap = { available: false, reason: 'No Foreman Verify run is attached to this criterion.' };
    if (d.runId) {
      snap = await getSnap(
        { runId: String(d.runId), repo: d.repo, hash12: hash12Of(row) },
        { storage: kvs, bundled: bundledSnaps, fetch: forgeFetch, token: await githubToken(d.repo, forgeFetch) },
      );
    }
    const line = lineFor(row, (await loadReplay(issueKey, row)) || snap.replay || null);
    return {
      available: true,
      line,
      frames: snap.available ? { real: snap.real || null, attacked: snap.sabotaged || null, reel: snap.reel || null, source: snap.source || null } : null,
      framesReason: snap.available ? null : snap.reason,
    };
  } catch (e) {
    console.error('polygraph replay error', e);
    return { available: false, reason: 'Proof Replay could not be loaded right now.' };
  }
});

// Hour-1 spike probe, kept so the B4 GitHub App work can still check signing in Forge.
resolver.define('jwtProbe', () => jwtProbe());

export const polygraphHandler = resolver.getDefinitions();
