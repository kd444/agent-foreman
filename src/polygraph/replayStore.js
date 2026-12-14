// Where a criterion's replay.json lives (attack engine output, workstream A). Shared by the proof
// strip resolver and the get-attack-report action. Read-only, no network.
import { kvs } from '@forge/kvs';
import { replayKey as snapReplayKey } from '../verify/snap.js';
import { criterionHash } from '../verify/hash.js';
import bundledSnaps from '../generated/demoSnaps.js';

// replay.json (attack engine output, workstream A) for one criterion, when Foreman has one: stored
// with the verdict (details.replay), saved beside it under replay:<issue>:<criterion>, or read out
// of the run's CI artifact by Proof Snap / the hourly sweep (snap:<run>:<hash12>:replay). No network.
export const issueReplayKey = (issueKey, criterionId) => `replay:${issueKey}:${criterionId}`;
export const hash12Of = (row) => row?.evidence?.verification?.details?.criterionHash12 || criterionHash(row.text).slice(0, 12);
export const loadReplay = async (issueKey, row) => {
  const d = row?.evidence?.verification?.details || {};
  if (d.replay) return d.replay;
  const saved = await kvs.get(issueReplayKey(issueKey, row.id)).catch(() => null);
  if (saved) return saved;
  if (!d.runId) return null;
  const bundled = bundledSnaps[`${d.runId}:${hash12Of(row)}`];
  if (bundled) return bundled.replay || null;
  return (await kvs.get(snapReplayKey(String(d.runId), hash12Of(row))).catch(() => null)) || null;
};

