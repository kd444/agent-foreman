// Resolver for the Proof Replay panel (Custom UI, static/replay). Read-only: it never changes a
// verdict. `strip` gives one line per criterion from the stored Done Contract; `replay` adds the
// recording, screenshots and one timeline behind one criterion's verdict.
import { pageStoodStill } from '../promiseCheck.js';
import Resolver from '@forge/resolver';
import { kvs } from '@forge/kvs';
import api, { route, fetch as forgeFetch } from '@forge/api';
import { loadContract } from '../contract.js';
import { rowsFor } from '../contractRows.js';
import { getSnap } from '../verify/snap.js';
import { githubToken } from '../githubToken.js';
import bundledSnaps from '../generated/demoSnaps.js';
import { stripModel, lineFor, blinkOf } from './view.js';
import { loadReplay, hash12Of, issueReplayKey } from './replayStore.js';
import { lifeOf, oneTimeline } from './life.js';
import { recordEvent } from '../passport.js';
import { testCommits } from './lifeFetch.js';
import { makeGh } from '../verify/gh.js';

export { issueReplayKey };

const resolver = new Resolver();
const issueKeyOf = (context) => context?.extension?.issue?.key || null;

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
    console.error('replay strip error', e);
    return { issueKey, error: 'Proof Replay could not be loaded right now.' };
  }
});

// Display names for the people in a criterion's chain (as the viewing user, so Jira's own privacy
// settings apply). Unknown or hidden accounts stay unnamed.
const namesFor = async (chain) => {
  const ids = [...new Set(chain.map((c) => c.who?.accountId).filter(Boolean))].slice(0, 6);
  const out = {};
  await Promise.all(ids.map(async (id) => {
    try {
      const res = await api.asUser().requestJira(route`/rest/api/3/user?accountId=${id}`, { headers: { Accept: 'application/json' } });
      if (res.ok) out[id] = (await res.json())?.displayName || null;
    } catch { /* stays unnamed */ }
  }));
  return out;
};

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
    // The stored picture and recording show the text erased, which this test did notice. They are not
    // the break that decided the verdict, so they aren't shown as if they were.
    const still = pageStoodStill(d);
    const line = lineFor(row, (await loadReplay(issueKey, row)) || snap.replay || null);
    // The promise's whole life: stored history plus the approved test's git history (cached).
    const t = row.approvedTest;
    let commits = [];
    if (t?.repo && t?.path) {
      const gh = makeGh({ fetch: forgeFetch, cache: kvs, token: await githubToken(t.repo, forgeFetch) });
      commits = await testCommits({ repo: t.repo, path: t.path, ref: t.ref || null }, { get: (path) => gh.get(path), cache: kvs });
    }
    const timeline = oneTimeline(line, lifeOf(row, contract.history || [], commits));
    // The guided tour's "see exactly what Foreman judged" stop: the replay with its recording was opened.
    if (snap.available && snap.reel && !still) await recordEvent(issueKey, 'reel-viewed').catch(() => {});
    // Per-attack screenshots (replay.json pairs, saved by Proof Snap), keyed by attack id.
    const attackFrames = Object.fromEntries((snap.attacks || []).filter((a) => a?.id && a.frame).map((a) => [a.id, a.frame]));
    return {
      available: true,
      line,
      people: await namesFor(timeline.rows),
      timeline,
      attackFrames,
      frames: snap.available ? { real: snap.real || null, attacked: still ? null : snap.sabotaged || null, reel: still ? null : snap.reel || null, source: snap.source || null } : null,
      framesReason: snap.available ? null : snap.reason,
      // HOLLOW: the real app and Foreman's broken copy, flipping in one frame (page needs both screenshots).
      // Identical screenshots would flip nothing: no blink then (the recording still plays).
      blink: blinkOf(line, Boolean(snap.available && snap.real && snap.sabotaged && snap.real !== snap.sabotaged)),
    };
  } catch (e) {
    console.error('replay panel error', e);
    return { available: false, reason: 'Proof Replay could not be loaded right now.' };
  }
});

// Hour-1 spike probe, kept so the B4 GitHub App work can still check signing in Forge.

export const replayHandler = resolver.getDefinitions();
