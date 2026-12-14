import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync } from 'fflate';
import { PNG } from 'pngjs';
import { pickFrames, cropToContent, framesFromZip, getSnap, snapKey } from '../src/verify/snap.js';
import bundled from '../src/generated/demoSnaps.js';

// A grey page with a white card at (x, y, w, h).
const page = ({ width = 200, height = 150, card = [50, 30, 70, 60] } = {}) => {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const inCard = x >= card[0] && x < card[0] + card[2] && y >= card[1] && y < card[1] + card[3];
      const v = inCard ? 255 : 243;
      png.data[i] = v; png.data[i + 1] = v; png.data[i + 2] = inCard ? 255 : 246; png.data[i + 3] = 255;
    }
  }
  return PNG.sync.write(png);
};
const size = (buf) => { const p = PNG.sync.read(buf); return [p.width, p.height]; };

const artifactZip = () => zipSync({
  'test-results/C3-other-test-chromium/test-finished-1.png': new Uint8Array(page()),
  'test-results/C5-C5-order-total-chromium/test-finished-1.png': new Uint8Array(page()),
  'test-results/counter-take-sabotage/C5-C5-order-total-chromium/test-failed-1.png': new Uint8Array(page({ card: [40, 20, 80, 80] })),
  'playwright-report/index.html': new TextEncoder().encode('<html></html>'),
});

test('pickFrames: keeps only the artifact\'s own test and finds the sabotaged frame', () => {
  const files = {
    'test-results/C3-x-chromium/test-finished-1.png': 1,
    'test-results/C5-y-chromium/test-finished-1.png': 1,
    'test-results/counter-take-sabotage/C5-y-chromium/test-failed-1.png': 1,
    'test-results/counter-take-base/C5-y-chromium/test-failed-1.png': 1,
  };
  assert.deepEqual(pickFrames(files, 'C5'), {
    real: 'test-results/C5-y-chromium/test-finished-1.png',
    sabotaged: 'test-results/counter-take-sabotage/C5-y-chromium/test-failed-1.png',
  });
  assert.equal(pickFrames({ 'test-results/C5-y/test-failed-1.png': 1 }, 'C5').sabotaged, null);
});

test('cropToContent: crops to the card plus padding; leaves odd input alone', () => {
  assert.deepEqual(size(cropToContent(page())), [70 + 28, 60 + 28]);
  const notPng = Buffer.from('not a png');
  assert.equal(cropToContent(notPng).toString(), 'not a png');
  const blank = page({ card: [0, 0, 0, 0] });
  assert.deepEqual(size(cropToContent(blank)), [200, 150]);
});

test('framesFromZip: returns cropped data-URI frames for the right test', () => {
  const f = framesFromZip(artifactZip(), 'C5');
  assert.match(f.real, /^data:image\/png;base64,/);
  assert.match(f.sabotaged, /^data:image\/png;base64,/);
  assert.equal(f.names.real, 'test-results/C5-C5-order-total-chromium/test-finished-1.png');
});

const memory = () => {
  const m = new Map();
  return { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, m };
};
const fakeGitHub = ({ expired = false, artifactStatus = 302 } = {}) => {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    calls.push({ url, auth: opts.headers?.Authorization || null });
    if (url.includes('/artifacts?')) {
      return { status: 200, json: async () => ({ artifacts: [
        { name: 'foreman-C3-a2bbd5dbceed', expired: false, size_in_bytes: 10, archive_download_url: 'https://api.github.com/zip/1' },
        { name: 'foreman-C5-6a562da1156d', expired, size_in_bytes: 10, archive_download_url: 'https://api.github.com/zip/2' },
      ] }) };
    }
    if (url === 'https://api.github.com/zip/2') {
      return { status: artifactStatus, headers: { get: (h) => (h === 'location' ? 'https://store.blob.core.windows.net/a.zip?sig=x' : null) } };
    }
    if (url.startsWith('https://store.blob.core.windows.net/')) {
      return { status: 200, arrayBuffer: async () => artifactZip().buffer };
    }
    return { status: 404 };
  };
  return { fetch, calls };
};
const ref = { runId: '111', repo: 'kd444/foreman-demo-app', hash12: '6a562da1156d' };

test('getSnap: downloads, follows the redirect without the token, and caches', async () => {
  const storage = memory();
  const gh = fakeGitHub();
  const r = await getSnap(ref, { storage, fetch: gh.fetch, token: 'tok', now: () => 'T' });
  assert.equal(r.available, true);
  assert.equal(r.artifact, 'foreman-C5-6a562da1156d');
  assert.match(r.real, /^data:image\/png/);
  assert.match(r.sabotaged, /^data:image\/png/);
  const storageCall = gh.calls.find((c) => c.url.includes('blob.core.windows.net'));
  assert.equal(storageCall.auth, null, 'token must not be sent to the storage host');
  assert.ok(gh.calls.filter((c) => c.url.startsWith('https://api.github.com')).every((c) => c.auth === 'Bearer tok'));
  assert.ok(storage.m.has(snapKey('111', '6a562da1156d')));
  const again = await getSnap(ref, { storage, fetch: async () => { throw new Error('no network expected'); }, token: 'tok' });
  assert.equal(again.available, true);
});

test('getSnap: bundled demo frames are used without calling GitHub', async () => {
  const key = Object.keys(bundled)[0];
  const [runId, hash12] = key.split(':');
  const r = await getSnap({ runId, repo: 'kd444/foreman-demo-app', hash12 }, { storage: memory(), bundled, fetch: async () => { throw new Error('no network expected'); } });
  assert.equal(r.available, true);
  assert.equal(r.source, 'saved copy of the CI artifact');
});

test('getSnap: expired artifact or missing run explains itself and never throws', async () => {
  const expired = await getSnap(ref, { storage: memory(), fetch: fakeGitHub({ expired: true }).fetch, token: 't' });
  assert.equal(expired.available, false);
  assert.match(expired.reason, /30 days/);
  const none = await getSnap({ runId: null, repo: null, hash12: null }, { storage: memory(), fetch: async () => ({}) });
  assert.equal(none.available, false);
  const broken = await getSnap(ref, { storage: memory(), fetch: async () => { throw new Error('boom'); } });
  assert.equal(broken.available, false);
});

test('bundled demo frames cover the four demo runs and fit storage', () => {
  for (const k of ['46196544196:6a562da1156d', '46196990438:6a562da1156d', '46197129899:6a562da1156d', '43764139646:a2bbd5dbceed']) {
    assert.ok(bundled[k]?.real, `missing ${k}`);
    assert.ok(JSON.stringify(bundled[k]).length < 230 * 1024);
  }
  assert.ok(bundled['46196544196:6a562da1156d'].sabotaged, 'HOLLOW run has a sabotaged frame');
  assert.ok(bundled['46197129899:6a562da1156d'].sabotaged, 'PROVEN run has a sabotaged frame');
});

test('Proof Reel: read from the artifact, stored under its own key, served from storage next time', async () => {
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
  const zip = zipSync({
    'test-results/C5-C5-order-total-chromium/test-finished-1.png': new Uint8Array(page()),
    'foreman-report/proof-reel.webp': webp,
  });
  const frames = framesFromZip(zip, 'C5');
  assert.equal(frames.reel, `data:image/webp;base64,${Buffer.from(webp).toString('base64')}`);

  const storage = memory();
  const fetch = async (url) => {
    if (url.includes('/artifacts?')) return { status: 200, json: async () => ({ artifacts: [{ name: 'foreman-C5-6a562da1156d', expired: false, size_in_bytes: 10, archive_download_url: 'https://api.github.com/zip/9' }] }) };
    if (url === 'https://api.github.com/zip/9') return { status: 200, arrayBuffer: async () => zip.buffer };
    return { status: 404 };
  };
  const first = await getSnap(ref, { storage, fetch, token: 't' });
  assert.equal(first.reel, frames.reel);
  assert.equal(storage.m.get(snapKey('111', '6a562da1156d')).reel, undefined, 'the reel is not inside the frames value');
  const again = await getSnap(ref, { storage, fetch: async () => { throw new Error('no network expected'); } });
  assert.equal(again.reel, frames.reel);
});

test('Proof Reel: an artifact without one gives reel null', () => {
  assert.equal(framesFromZip(artifactZip(), 'C5').reel, null);
});

test('framesFromZip: a replay.json (v1) in the artifact picks the deciding attack\'s screenshot pair', () => {
  const replay = {
    schema: 'foreman.replay/1', verdict: 'HOLLOW', deciding: 'lookalike:-$80.00',
    attacks: [
      { id: 'erase:$80.00', kind: 'erase', result: 'caught', witness: { confirmed: true, observations: ['big'] }, pair: { real: 'test-results/attack-0-real/x/test-finished-1.png', attacked: 'test-results/attack-1-erase/x/test-failed-1.png' } },
      { id: 'lookalike:-$80.00', kind: 'lookalike', result: 'survived', witness: { confirmed: true, observations: [1, 2, 3] }, pair: { real: 'test-results/attack-0-real/x/test-finished-1.png', attacked: 'test-results/attack-2-lookalike/x/test-finished-1.png' } },
    ],
  };
  const zip = zipSync({
    'test-results/attack-0-real/x/test-finished-1.png': new Uint8Array(page()),
    'test-results/attack-1-erase/x/test-failed-1.png': new Uint8Array(page({ card: [10, 10, 60, 60] })),
    'test-results/attack-2-lookalike/x/test-finished-1.png': new Uint8Array(page({ card: [40, 20, 80, 80] })),
    'foreman-report/replay.json': new TextEncoder().encode(JSON.stringify(replay)),
  });
  const f = framesFromZip(zip, null);
  assert.equal(f.replay.deciding, 'lookalike:-$80.00');
  assert.equal(f.replay.attacks[1].witness.observations, undefined, 'raw observations are dropped before storage');
  assert.equal(f.names.sabotaged, 'test-results/attack-2-lookalike/x/test-finished-1.png');
  assert.equal(f.names.real, 'test-results/attack-0-real/x/test-finished-1.png');
  assert.match(f.sabotaged, /^data:image\/png;base64,/);
  // No replay.json: unchanged behaviour.
  assert.equal(framesFromZip(artifactZip(), 'C5').replay, null);
  // A broken replay.json is ignored, never thrown.
  const bad = zipSync({ 'foreman-report/replay.json': new TextEncoder().encode('{nope'), 'test-results/C5-a/test-finished-1.png': new Uint8Array(page()) });
  assert.equal(framesFromZip(bad, 'C5').replay, null);
});
