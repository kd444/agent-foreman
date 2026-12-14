// Resolver for the proof strip panel (Custom UI, static/polygraph). Read-only: it never changes a
// verdict. `strip` gives one line per criterion from the stored Done Contract; `replay` adds the
// frames behind one criterion's verdict (Proof Snap) for Proof Replay.
import Resolver from '@forge/resolver';
import { kvs } from '@forge/kvs';
import { fetch as forgeFetch } from '@forge/api';
import { loadContract } from '../contract.js';
import { rowsFor } from '../contractRows.js';
import { getSnap } from '../verify/snap.js';
import { criterionHash } from '../verify/hash.js';
import { githubToken } from '../githubToken.js';
import bundledSnaps from '../generated/demoSnaps.js';
import { stripModel, lineFor } from './view.js';
import { jwtProbe } from './jwtProbe.js';

const resolver = new Resolver();
const issueKeyOf = (context) => context?.extension?.issue?.key || null;

// replay.json (attack engine output, workstream A) for one criterion, when Foreman has one: stored
// with the verdict (details.replay) or saved beside it under replay:<issue>:<criterion>.
export const replayKey = (issueKey, criterionId) => `replay:${issueKey}:${criterionId}`;
const loadReplay = async (issueKey, row) =>
  row?.evidence?.verification?.details?.replay || (await kvs.get(replayKey(issueKey, row.id)).catch(() => null)) || null;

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
    const line = lineFor(row, await loadReplay(issueKey, row));
    const d = row.evidence?.verification?.details || {};
    let snap = { available: false, reason: 'No Foreman Verify run is attached to this criterion.' };
    if (d.runId) {
      snap = await getSnap(
        { runId: String(d.runId), repo: d.repo, hash12: d.criterionHash12 || criterionHash(row.text).slice(0, 12) },
        { storage: kvs, bundled: bundledSnaps, fetch: forgeFetch, token: await githubToken(d.repo, forgeFetch) },
      );
    }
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
