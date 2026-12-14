// Proof Snap: the frames behind a Foreman Verify verdict, shown in the Done Contract panel.
//
// Every Foreman Verify job uploads an artifact `foreman-Cn-<hash12>` holding Playwright's
// screenshots: one from the approved test on the real page, and (when the test passed) one from
// the sabotage counter-take, with the criterion's quoted text erased. Snap downloads that artifact
// once, crops each frame to its content, and keeps them in Forge storage, because GitHub deletes
// artifacts after 30 days. It never changes a verdict: it runs apart from verification and only
// reads what the run already produced.
import { unzipSync } from 'fflate';
import { PNG } from 'pngjs';

const MAX_FRAME_BYTES = 200 * 1024; // per frame, before base64
// Proof Reel (foreman/proof-reel.mjs in Foreman Verify): an animated WebP, kept under its own
// storage key because a storage value is capped at 240 KiB.
const REEL_PATH = 'foreman-report/proof-reel.webp';
const MAX_REEL_BYTES = 170 * 1024;
const MAX_ZIP_BYTES = 20 * 1024 * 1024;
// Workstream A's replay.json (schema foreman.replay/1): kept, slimmed, so a judge can open the
// verdict's evidence after GitHub deletes the artifact. Forge KVS caps one value at 240 KiB.
const REPLAY_PATH = 'foreman-report/replay.json';
const MAX_REPLAY_BYTES = 120 * 1024;
const MAX_ATTACK_FRAMES = 4;
const PAD = 14;

/**
 * Picks the real-page and sabotaged-page screenshots out of an unzipped artifact. `testId` (for
 * example "C5", from the artifact name) keeps only that test's folders: older runs uploaded every
 * test's results into each job's artifact.
 */
export const pickFrames = (files, testId = null) => {
  const mine = (n) => !testId || n.split('/').some((part) => part.startsWith(`${testId}-`));
  const pngs = Object.keys(files)
    .filter((n) => n.startsWith('test-results/') && n.endsWith('.png') && mine(n))
    .sort();
  const prefer = (list) => list.find((n) => /test-(finished|failed)-\d+\.png$/.test(n)) || list[0] || null;
  const real = prefer(pngs.filter((n) => !n.includes('/counter-take')));
  const sabotaged = prefer(pngs.filter((n) => n.includes('/counter-take-sabotage')));
  return { real, sabotaged };
};

const diff = (d, i, bg) => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);

/**
 * Crops a screenshot to the part that isn't page background, plus a little padding, so the card
 * the test looked at fills the panel. The background is the colour of the bottom-left pixel.
 * Returns the input unchanged if it can't decode it or finds nothing to crop to.
 */
export const cropToContent = (buf) => {
  let png;
  try {
    png = PNG.sync.read(Buffer.from(buf));
  } catch {
    return Buffer.from(buf);
  }
  const { width: w, height: h, data } = png;
  const bgAt = ((h - 1) * w) * 4;
  const bg = [data[bgAt], data[bgAt + 1], data[bgAt + 2]];
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (diff(data, (y * w + x) * 4, bg) > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0 || maxX - minX < 40 || maxY - minY < 40) return Buffer.from(buf);
  const x0 = Math.max(0, minX - PAD);
  const y0 = Math.max(0, minY - PAD);
  const cw = Math.min(w, maxX + PAD + 1) - x0;
  const ch = Math.min(h, maxY + PAD + 1) - y0;
  if (cw * ch > w * h * 0.95) return Buffer.from(buf);
  const out = new PNG({ width: cw, height: ch });
  PNG.bitblt(png, out, x0, y0, cw, ch, 0, 0);
  return PNG.sync.write(out);
};

const dataUri = (buf) => (buf ? `data:image/png;base64,${Buffer.from(buf).toString('base64')}` : null);

const cut = (v, n) => (typeof v === 'string' ? v.slice(0, n) : v ?? null);
const slimRun = (r) => (r ? {
  outcome: r.outcome ?? null, error: cut(r.error, 200), assertion: Boolean(r.assertion), durationMs: r.durationMs ?? null,
  artifacts: r.artifacts ? { screenshot: cut(r.artifacts.screenshot, 300), video: cut(r.artifacts.video, 300), trace: cut(r.artifacts.trace, 300) } : null,
} : null);

/**
 * replay.json without the bulky debugging parts (witness observations, logs, long diffs), so it
 * fits one storage value. Unknown fields are dropped; returns null for anything that isn't a replay.
 */
export const slimReplay = (raw) => {
  if (!raw || typeof raw !== 'object' || !/^foreman\.replay\/\d+$/.test(String(raw.schema || ''))) return null;
  return {
    schema: raw.schema, kind: cut(raw.kind, 40), generatedAt: cut(raw.generatedAt, 40),
    verdict: cut(raw.verdict, 20), reason: cut(raw.reason, 300), deciding: cut(raw.deciding, 120),
    transition: cut(raw.transition, 20),
    criterion: raw.criterion ? { id: cut(raw.criterion.id, 10), hash: cut(raw.criterion.hash, 64), text: cut(raw.criterion.text, 400), phrases: (raw.criterion.phrases || []).slice(0, 10).map((p) => cut(p, 120)) } : null,
    commit: raw.commit ? { sha: cut(raw.commit.sha, 40), repo: cut(raw.commit.repo, 140), ref: cut(raw.commit.ref, 140) } : null,
    test: raw.test ? { file: cut(raw.test.file, 300), sha256: cut(raw.test.sha256, 64), title: cut(raw.test.title, 200) } : null,
    source: raw.source ? { repo: cut(raw.source.repo, 140), commit: cut(raw.source.commit, 40), testCommand: cut(raw.source.testCommand, 300) } : null,
    artifact: raw.artifact ? { name: cut(raw.artifact.name, 120) } : null,
    counts: raw.counts || null,
    real: slimRun(raw.real),
    attacks: (raw.attacks || []).slice(0, 20).map((a) => ({
      id: cut(a.id, 120), kind: cut(a.kind, 20), label: cut(a.label, 60), target: cut(a.target, 120),
      change: a.change ? { from: cut(a.change.from, 120), to: cut(a.change.to, 120), detail: cut(a.change.detail, 600) } : null,
      result: cut(a.result, 20), why: cut(a.why, 200),
      witness: a.witness ? { confirmed: Boolean(a.witness.confirmed), kind: cut(a.witness.kind, 20), detail: cut(a.witness.detail, 300) } : null,
      run: slimRun(a.run),
      pair: a.pair ? { real: cut(a.pair.real, 300), attacked: cut(a.pair.attacked, 300) } : null,
    })),
  };
};

const parseReplay = (buf) => {
  try {
    const slim = slimReplay(JSON.parse(Buffer.from(buf).toString('utf8')));
    return slim && JSON.stringify(slim).length <= MAX_REPLAY_BYTES ? slim : null;
  } catch {
    return null;
  }
};

/** Turns an artifact zip into cropped data-URI frames, plus the slimmed replay and attack frames. */
export const framesFromZip = (zip, testId = null) => {
  const files = unzipSync(zip instanceof Uint8Array ? zip : new Uint8Array(zip), {
    filter: (f) => (f.name.startsWith('test-results/') && f.name.endsWith('.png') && f.originalSize <= 4 * 1024 * 1024)
      || (f.name === REEL_PATH && f.originalSize <= MAX_REEL_BYTES)
      || (f.name === REPLAY_PATH && f.originalSize <= 4 * 1024 * 1024),
  });
  const { real, sabotaged } = pickFrames(files, testId);
  const frame = (name) => {
    if (!name) return null;
    const cropped = cropToContent(files[name]);
    return cropped.length <= MAX_FRAME_BYTES ? dataUri(cropped) : null;
  };
  const reel = files[REEL_PATH] ? `data:image/webp;base64,${Buffer.from(files[REEL_PATH]).toString('base64')}` : null;
  const replay = files[REPLAY_PATH] ? parseReplay(files[REPLAY_PATH]) : null;
  // The attacked screenshot of each attack (the real one is shared): the decider first.
  const attacks = (replay?.attacks || [])
    .filter((a) => a.pair?.attacked && files[a.pair.attacked])
    .sort((a, b) => (b.id === replay.deciding) - (a.id === replay.deciding))
    .slice(0, MAX_ATTACK_FRAMES)
    .map((a) => ({ id: a.id, frame: frame(a.pair.attacked) }))
    .filter((a) => a.frame);
  return { real: frame(real), sabotaged: frame(sabotaged), reel, replay, attacks, names: { real, sabotaged } };
};

/**
 * Downloads the run's artifact for this criterion version and returns its frames.
 * `fetch` is injected (Forge's fetch in production, a fake in tests). The token is sent only to
 * api.github.com; GitHub answers with a redirect to a short-lived storage URL, fetched without it.
 */
export const fetchArtifactFrames = async ({ fetch, token, repo, runId, hash12 }) => {
  const gh = { Accept: 'application/vnd.github+json', 'User-Agent': 'agent-foreman', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const list = await fetch(`https://api.github.com/repos/${repo}/actions/runs/${runId}/artifacts?per_page=100`, { headers: gh });
  if (list.status !== 200) return { error: `artifact list: HTTP ${list.status}` };
  const art = ((await list.json()).artifacts || []).find((a) => /^foreman-C\d+-[0-9a-f]{12}$/.test(a.name) && a.name.endsWith(`-${hash12}`));
  if (!art) return { error: 'no Foreman Verify artifact for this criterion version' };
  if (art.expired) return { error: 'expired', artifact: art.name };
  if (art.size_in_bytes > MAX_ZIP_BYTES) return { error: 'artifact too large' };
  let res = await fetch(art.archive_download_url, { headers: gh, redirect: 'manual' });
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get('location');
    if (!loc) return { error: 'download redirect without a location' };
    res = await fetch(loc);
  }
  if (res.status === 410) return { error: 'expired', artifact: art.name };
  if (res.status !== 200) return { error: `artifact download: HTTP ${res.status}` };
  const frames = framesFromZip(new Uint8Array(await res.arrayBuffer()), art.name.split('-')[1]);
  return { ...frames, artifact: art.name };
};

export const snapKey = (runId, hash12) => `snap:${runId}:${hash12}`;
const reelKey = (runId, hash12) => `${snapKey(runId, hash12)}:reel`;
export const replayKey = (runId, hash12) => `${snapKey(runId, hash12)}:replay`;
// Attack ids carry characters KVS keys don't allow ("lookalike:-$80.00"), so frames go by index.
export const attackFrameKey = (runId, hash12, i) => `${snapKey(runId, hash12)}:attack:${i}`;

/**
 * Frames for one verified run of one criterion version: the copies bundled with the app for the
 * demo runs first, then storage, then GitHub. Never throws; returns { available: false, reason }.
 */
export const getSnap = async ({ runId, repo, hash12 }, { storage, bundled = {}, fetch, token, now = () => new Date().toISOString() }) => {
  if (!runId || !repo || !hash12) return { available: false, reason: 'No Foreman Verify run is attached to this criterion.' };
  const key = snapKey(runId, hash12);
  // The demo runs' copies ship with the app and win over anything cached, so a rebuilt reel shows up.
  const saved = bundled[`${runId}:${hash12}`];
  if (saved) return { available: true, ...saved, source: 'saved copy of the CI artifact' };
  const cached = await storage.get(key);
  if (cached) {
    return {
      available: true, ...cached,
      reel: cached.hasReel ? await storage.get(reelKey(runId, hash12)) : null,
      replay: cached.hasReplay ? await storage.get(replayKey(runId, hash12)) : null,
      attacks: await Promise.all((cached.attackIds || []).map(async (id, i) => ({ id, frame: await storage.get(attackFrameKey(runId, hash12, i)) }))),
    };
  }
  let got;
  try {
    got = await fetchArtifactFrames({ fetch, token, repo, runId, hash12 });
  } catch (e) {
    got = { error: String(e?.message || e).slice(0, 200) };
  }
  if (got.error) {
    const reason = got.error === 'expired'
      ? 'GitHub deleted this run\'s artifact (it keeps them 30 days) before Foreman saved its screenshots.'
      : `Screenshots not available: ${got.error}.`;
    return { available: false, reason };
  }
  if (!got.real) return { available: false, reason: 'The artifact has no screenshot of the test run.' };
  const attacks = got.attacks || [];
  const value = {
    real: got.real, sabotaged: got.sabotaged, artifact: got.artifact, runId, repo, savedAt: now(), source: 'CI artifact',
    hasReel: Boolean(got.reel), hasReplay: Boolean(got.replay), attackIds: attacks.map((a) => a.id),
  };
  // Each part under its own key: one storage value is capped at 240 KiB. The main record is
  // written last, so a half-finished save is simply retried.
  if (JSON.stringify(value).length < 230 * 1024) {
    if (got.reel) await storage.set(reelKey(runId, hash12), got.reel);
    if (got.replay) await storage.set(replayKey(runId, hash12), got.replay);
    for (let i = 0; i < attacks.length; i += 1) await storage.set(attackFrameKey(runId, hash12, i), attacks[i].frame);
    await storage.set(key, value);
  }
  return { available: true, ...value, reel: got.reel || null, replay: got.replay || null, attacks };
};
