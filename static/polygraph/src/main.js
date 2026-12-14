// Proof strip + Proof Replay (Custom UI issue panel). One pen per criterion on chart paper: a red
// spike and a HOLLOW stamp when the proof can't fail, a steady green line when it is PROVEN.
// Data: invoke('strip') and invoke('replay') in src/polygraph/resolver.js. Read-only.
import { invoke, view, router } from '@forge/bridge';

const VB_W = 1000;
const VB_H = 64;
const MID = 34;
const WRITE_S = 1.1; // seconds the pen takes to cross the paper
const STILL = new URLSearchParams(location.search).has('still');
const REDUCED = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const $ = (sel, root = document) => root.querySelector(sel);
const h = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style') n.setAttribute('style', v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
};
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
};

// ---------- heartbeat ----------
// The x-axis is the sequence of real runs (stability runs, then each attack). A beat's shape is its
// result: a pulse when the broken app made the test fail, a flatline when it stayed green. Nothing
// here is decoration: no runs, no beats.

// ECG complex, x as a fraction of the beat's width (-.5..5), y in px above (−) / below (+) the line.
const QRS = [[-0.5, 0], [-0.4, 0], [-0.33, -4], [-0.26, 0], [-0.12, 0], [-0.07, 5], [0, -27], [0.07, 15], [0.13, 0], [0.26, 0], [0.34, -6], [0.42, 0], [0.5, 0]];
const FLIP = [[-0.5, 0], [-0.25, 0], [-0.14, 9], [-0.04, -7], [0.06, 11], [0.16, -3], [0.26, 0], [0.5, 0]];
const SHAPE = { pulse: [QRS, 1], dashed: [QRS, 1], rest: [QRS, 0.36], flip: [FLIP, 1] };
const pathOf = (pts) => `M ${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L ')}`;

/** Layout for one line: where each beat sits (0..1000) and where the proven part of the paper ends. */
export const layout = (line) => {
  const beats = line.beats || [];
  const end = line.verdict === 'STALE' ? 760 : line.verdict === 'AWAITING-MERGE' ? 860 : line.verdict === 'PROVEN' ? 900 : VB_W;
  const start = 16;
  const slot = beats.length ? (end - start) / beats.length : 0;
  const at = beats.map((b, i) => ({ ...b, cx: start + slot * (i + 0.5), w: Math.min(slot * 0.78, 110), slot }));
  // Consecutive flatlines read as one flat stretch: one shaded zone, one label.
  const flats = [];
  at.forEach((b, i) => {
    if (b.kind !== 'flat') return;
    const last = flats[flats.length - 1];
    if (last && last.to === i - 1) { last.to = i; last.labels.push(b.label); } else flats.push({ from: i, to: i, labels: [b.label] });
  });
  for (const f of flats) {
    f.x0 = at[f.from].cx - slot / 2;
    f.x1 = at[f.to].cx + slot / 2;
    f.cx = (f.x0 + f.x1) / 2;
  }
  return { beats: at, start, end, slot, flats };
};

const beatSvg = (b) => {
  const g = s('g', { class: `beat b-${b.kind}` });
  const t = s('title', {});
  t.textContent = b.title;
  g.append(t);
  const left = b.cx - b.slot / 2;
  const right = b.cx + b.slot / 2;
  if (b.kind === 'flat' || b.kind === 'skip' || b.kind === 'fail') {
    const y = b.kind === 'fail' ? MID + 14 : MID;
    const pts = b.kind === 'fail' ? [[left, MID], [b.cx - b.w / 4, MID], [b.cx - b.w / 4 + 6, y], [right, y]] : [[left, MID], [right, MID]];
    g.append(s('path', { d: pathOf(pts), class: 'ink' }));
    if (b.kind === 'skip') g.append(s('circle', { cx: b.cx, cy: MID, r: 2.2, class: 'skip-dot' }));
    return g;
  }
  const [shape, k] = SHAPE[b.kind];
  const pts = [[left, MID], ...shape.map(([fx, fy]) => [b.cx + fx * b.w, MID + fy * k]), [right, MID]];
  g.append(s('path', { d: pathOf(pts), class: 'ink' }));
  return g;
};

const heartbeat = (line) => {
  const L = layout(line);
  const svg = s('svg', { viewBox: `0 0 ${VB_W} ${VB_H}`, preserveAspectRatio: 'none', class: 'trace', 'aria-hidden': 'true' });
  svg.append(s('line', { x1: 0, y1: MID, x2: VB_W, y2: MID, class: 'baseline' }));
  if (!L.beats.length) return { svg, L };
  svg.append(s('path', { d: pathOf([[0, MID], [L.start, MID]]), class: 'ink lead' }));
  L.flats.forEach((f) => svg.append(s('rect', { x: f.x0 + 2, y: 6, width: f.x1 - f.x0 - 4, height: VB_H - 12, class: 'flat-zone' })));
  L.beats.forEach((b) => svg.append(beatSvg(b)));
  if (line.verdict === 'STALE') {
    // The proof is about the commit at the marker; the code after it was never proven.
    svg.append(s('line', { x1: L.end, y1: 4, x2: L.end, y2: VB_H - 4, class: 'commit-mark' }));
    svg.append(s('path', { d: pathOf([[L.end, MID], [VB_W, MID]]), class: 'ink after-commit' }));
  }
  if (line.verdict === 'AWAITING-MERGE') svg.append(s('path', { d: pathOf([[L.end, MID], [VB_W - 6, MID]]), class: 'ink not-merged' }));
  return { svg, L };
};

// Labels are HTML (an SVG stretched with preserveAspectRatio=none would squash the text).
const beatLabels = (L) => h('span', { class: 'beat-labels', 'aria-hidden': 'true' },
  L.flats.map((f) => h('span', { class: 'bl bl-flat', style: `left:${(f.cx / VB_W) * 100}%` }, f.labels.join(', '))),
  L.beats.filter((b) => b.kind === 'dashed' || b.kind === 'flip' || b.kind === 'fail')
    .map((b) => h('span', { class: `bl bl-${b.kind}`, style: `left:${(b.cx / VB_W) * 100}%` }, b.kind === 'dashed' ? `${b.label}?` : b.label)));

const VERDICT_COPY = {
  PROVEN: 'can fail, and passed',
  HOLLOW: "can't fail",
  STALE: 'proof out of date',
  'AWAITING-MERGE': 'waiting for merge',
  INCONCLUSIVE: 'could not tell',
  FAILING: 'test fails',
  CHALLENGED: 'challenged',
  'NO PROOF': 'no proof yet',
};
const tone = (v) => ({ PROVEN: 'good', HOLLOW: 'bad', FAILING: 'bad', CHALLENGED: 'bad', STALE: 'warn', INCONCLUSIVE: 'warn', 'AWAITING-MERGE': 'wait' }[v] || 'mute');
const slug = (v) => v.toLowerCase().replace(/\s+/g, '-');

const openUrl = (url) => (e) => {
  e.preventDefault();
  if (url) router.open(url).catch(() => window.open(url, '_blank', 'noopener'));
};

let model = null;
let sound = false; // the flatline tone is muted until the reader turns it on

// Flatline tone: the monitor's long beep, made with Web Audio (no sound file). Only after a click.
let ctx = null;
const audio = () => {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume?.();
  } catch { ctx = null; }
  return ctx;
};
const flatTone = (delayS) => {
  const c = sound && audio();
  if (!c) return;
  const t0 = c.currentTime + delayS;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = 'sine';
  osc.frequency.value = 988;
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(0.07, t0 + 0.04);
  gain.gain.setValueAtTime(0.07, t0 + 1.5);
  gain.gain.linearRampToValueAtTime(0, t0 + 1.8);
  osc.connect(gain).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + 1.85);
};
const replayCache = new Map();

// ---------- strip ----------

// When the pen reaches the first flatline, the stamp lands there (the stamp moment).
const firstFlat = (L) => L.flats[0] || L.beats.find((b) => b.kind === 'fail');

const stamp = (line, L) => {
  const v = line.verdict;
  if (v === 'HOLLOW' || v === 'CHALLENGED' || v === 'FAILING') {
    const f = firstFlat(L);
    const at = f ? f.cx / VB_W : 0.5;
    return h('div', { class: `stamp stamp-${slug(v)}`, 'aria-hidden': 'true', style: `--at:${at.toFixed(3)}` }, h('span', {}, v));
  }
  if (v === 'PROVEN') return h('div', { class: 'seal', 'aria-hidden': 'true' }, h('span', {}, 'PROVEN'));
  return null;
};

const staleMark = (line, L) => {
  if (line.verdict !== 'STALE') return null;
  const st = line.timeline.find((e) => e.kind === 'stale');
  const pv = line.timeline.find((e) => e.kind === 'proven');
  return h('div', { class: 'stale-mark', 'aria-hidden': 'true', style: `left:${(L.end / VB_W) * 100}%` },
    h('span', { class: 'sha' }, pv?.sha || 'proof'), h('span', { class: 'arrow' }, '→'), h('span', { class: 'sha bad' }, st?.sha || 'changed'));
};

const beatSummary = (line) => {
  const n = (k) => line.beats.filter((b) => b.kind === k).length;
  const parts = [];
  if (n('rest') || n('flip')) parts.push(`${n('rest')} of ${n('rest') + n('flip')} stability runs passed`);
  if (n('pulse')) parts.push(`${n('pulse')} attacks caught`);
  if (n('flat')) parts.push(`flatline on ${line.beats.filter((b) => b.kind === 'flat').map((b) => b.label).join(', ')}`);
  if (n('dashed')) parts.push(`${n('dashed')} breaks not confirmed`);
  return parts.join('; ');
};

const row = (line, idx) => {
  const id = `replay-${line.id}`;
  const { svg, L } = heartbeat(line);
  const summary = beatSummary(line);
  const label = `${line.id}, ${line.verdict}. ${line.text}. ${line.reason}${summary ? ` Heartbeat: ${summary}.` : ''}`;
  const f = firstFlat(L);
  const btn = h('button', {
    class: `row tone-${tone(line.verdict)} pen-${line.pen}`, type: 'button', 'aria-expanded': 'false', 'aria-controls': id,
    'aria-label': label, 'data-id': line.id, style: `--i:${idx};--end:${(L.end / VB_W).toFixed(3)}${f ? `;--flat:${(f.cx / VB_W).toFixed(3)}` : ''}`,
    onclick: () => toggleReplay(line, btn),
    onkeydown: (e) => {
      const rows = [...document.querySelectorAll('.row')];
      const at = rows.indexOf(btn);
      if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); rows[Math.min(rows.length - 1, at + 1)]?.focus(); }
      if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); rows[Math.max(0, at - 1)]?.focus(); }
      if (e.key === 'Home') { e.preventDefault(); rows[0]?.focus(); }
      if (e.key === 'End') { e.preventDefault(); rows[rows.length - 1]?.focus(); }
    },
  },
  h('span', { class: 'cid' }, line.id),
  h('span', { class: 'ctext' }, h('span', { class: 'promise' }, line.text), h('span', { class: 'why' }, line.reason)),
  h('span', { class: 'paper' }, svg, L.beats.length ? h('span', { class: 'nib' }) : h('span', { class: 'no-beats' }, 'no runs yet'), beatLabels(L), stamp(line, L), staleMark(line, L)),
  h('span', { class: 'tag' }, h('b', {}, line.verdict), h('small', {}, VERDICT_COPY[line.verdict] || '')));
  return h('li', { class: 'line' }, btn, h('section', { class: 'replay', id, hidden: true, 'aria-label': `Proof Replay for ${line.id}` }));
};

const header = (m) => {
  const bad = (m.counts?.HOLLOW || 0) + (m.counts?.FAILING || 0) + (m.counts?.CHALLENGED || 0);
  return h('header', { class: 'plate' },
    h('div', { class: 'plate-left' },
      h('div', { class: 'kicker' }, 'Agent Foreman · proof strip'),
      h('div', { class: 'title' }, m.issueKey || '—')),
    h('div', { class: 'tally', 'aria-label': `${m.proven} of ${m.total} criteria proven` },
      h('span', { class: 'big' }, String(m.proven)), h('span', { class: 'of' }, `/${m.total}`), h('span', { class: 'cap' }, 'proven')),
    h('div', { class: `gate ${m.doneAllowed ? 'open' : 'shut'}`, role: 'status' },
      h('span', { class: 'lamp', 'aria-hidden': 'true' }),
      h('span', {}, m.doneAllowed ? 'Done unlocked' : bad ? 'Done locked' : 'Done waits')),
    h('div', { class: 'plate-btns' },
      h('button', { class: 'replay-tape', type: 'button', title: 'Run the tape again', onclick: () => render(model, true) }, '↻ run tape'),
      h('button', {
        class: 'replay-tape tone-btn', type: 'button', 'aria-pressed': String(sound),
        title: 'Play a flatline tone when a test goes flat (off by default)',
        onclick: () => { sound = !sound; if (sound) audio(); render(model, true); },
      }, sound ? '♪ tone on' : '♪ tone off')));
};

const legend = () => h('footer', { class: 'legend' },
  'Click or press Enter on a line for Proof Replay · ↑ ↓ to move',
  h('span', { class: 'sep' }, '·'),
  'Every test is attacked before Done: a proof that still passes on a broken app is HOLLOW.');

export const render = (m, replayTape = false) => {
  const root = $('#root');
  root.className = REDUCED ? 'reduced' : '';
  if (m.error) {
    root.replaceChildren(h('p', { class: 'empty' }, m.error));
    return;
  }
  if (!m.hasContract || !m.total) {
    root.replaceChildren(header({ ...m, total: 0, proven: 0 }), h('p', { class: 'empty' }, 'No Done Contract on this work item yet, so there is nothing to attack.'));
    return;
  }
  const list = h('ol', { class: 'strip', role: 'list' }, m.lines.map(row));
  const sheet = h('div', { class: `sheet${replayTape ? ' again' : ''}` }, list);
  root.replaceChildren(header(m), sheet, legend());
  // Thud (and the optional tone): when the pen reaches the first flatline and the stamp lands.
  const firstStamp = m.lines.findIndex((l) => ['HOLLOW', 'FAILING', 'CHALLENGED'].includes(l.verdict));
  let landS = null;
  if (firstStamp >= 0 && !REDUCED) {
    const L = layout(m.lines[firstStamp]);
    const f = firstFlat(L);
    landS = 0.35 + firstStamp * 0.32 + (f ? f.cx / VB_W : 0.5) * WRITE_S;
    sheet.style.setProperty('--thud-delay', `${(landS + 0.08).toFixed(2)}s`);
  } else sheet.classList.add('no-thud');
  rollTape(sheet, () => { if (landS != null) flatTone(landS); });
};

// The tape rolls when the strip comes on screen (a panel below the fold waits for the reader). The
// finished picture is the CSS default, so a frame that never gets to play still shows every verdict.
const rollTape = (sheet, onRoll) => {
  // ?still: the finished picture only (screenshots and video stills).
  if (REDUCED || STILL || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((entries) => {
    // Start only once the browser is really painting this frame (two animation frames): a
    // throttled frame never gets there and keeps the finished picture instead of a frozen first frame.
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      requestAnimationFrame(() => requestAnimationFrame(() => { sheet.classList.add('rolling'); onRoll?.(); }));
    }
  }, { threshold: 0.35 });
  io.observe(sheet);
};

// ---------- Proof Replay ----------

const RESULT = {
  caught: ['CAUGHT', 'the test went red', 'good'],
  missed: ['MISSED', 'the test stayed green', 'bad'],
  unwitnessed: ['NO WITNESS', 'the break never showed, so it proves nothing', 'warn'],
  skipped: ['NOT RUN', 'did not apply', 'mute'],
  'passed-before': ['PASSED BEFORE', 'the feature predates the test', 'mute'],
};

// A screenshot, with the changed element ringed when the witness recorded where it was (box in CSS
// px of the viewport the screenshot was taken in). No box in the data, no ring.
const frame = (src, label, cls, box = null, ringLabel = null) => {
  let shot;
  if (!src) shot = h('div', { class: 'noframe' }, 'no frame');
  else if (box) {
    shot = h('div', { class: 'shot', style: `aspect-ratio:${box.vw} / ${box.vh}` },
      h('img', { src, alt: `${label} screenshot` }),
      h('span', {
        class: 'ring', 'aria-hidden': 'true',
        style: `left:${(box.x / box.vw) * 100}%;top:${(box.y / box.vh) * 100}%;width:${(box.w / box.vw) * 100}%;height:${(box.h / box.vh) * 100}%`,
      }, ringLabel ? h('i', {}, ringLabel) : null));
  } else shot = h('img', { src, alt: `${label} screenshot` });
  return h('figure', { class: `frame ${cls}` }, shot, h('figcaption', {}, label));
};

const timelineView = (line) => {
  const ev = line.timeline;
  if (!ev.length) return h('p', { class: 'dim' }, 'No commit recorded for this proof yet.');
  return h('ol', { class: 'tl', role: 'list' }, ev.map((e) => h('li', { class: `tl-${e.kind}${e.kind === 'proven' && !['PROVEN', 'STALE'].includes(line.verdict) ? ' tl-tested' : ''}` },
    h('span', { class: 'dot', 'aria-hidden': 'true' }),
    h('span', { class: 'tl-k' }, e.kind === 'proven' ? (['PROVEN', 'STALE'].includes(line.verdict) ? 'proven at' : 'tested at') : e.kind === 'stale' ? 'STALE after' : 'merge'),
    h('code', {}, e.sha || '—'),
    e.repo ? h('span', { class: 'dim' }, ` in ${e.repo}`) : null,
    e.label ? h('span', { class: 'tl-l' }, e.kind === 'stale' ? ` “${e.label}”` : ` ${e.label}`) : null,
    e.at ? h('time', { datetime: e.at }, new Date(e.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })) : null)));
};

const replayView = (r) => {
  if (!r?.available) return h('p', { class: 'dim' }, r?.reason || 'Nothing to replay.');
  const { line, frames } = r;
  const shots = r.attackFrames || {};
  const deciding = line.attacks.filter((a) => !a.supporting);
  // Show the attack that decided the verdict first (a survivor when HOLLOW), else the first attack.
  const lead = deciding.find((a) => a.result === 'missed' && shots[a.id]) || deciding.find((a) => shots[a.id]) || deciding.find((a) => a.result === 'missed') || deciding[0];
  const traceHref = line.traceUrl || line.runUrl;
  const box = (a) => a?.witness?.box || null;
  const real = frame(frames?.real, 'Real run', 'real', box(lead), box(lead) ? 'promise' : null);
  const attackedFig = (a) => frame(shots[a?.id] || frames?.attacked, a ? `Attacked: ${a.label.toLowerCase()}` : 'Attacked run', `attacked ${a?.result === 'missed' ? 'still-green' : ''}`,
    box(a), box(a) ? (a.witness.selector || 'changed here') : null);
  const frameRow = h('div', { class: 'rp-frames' }, real, h('div', { class: 'versus', 'aria-hidden': 'true' }, 'vs'), attackedFig(lead));
  const show = (a) => frameRow.replaceChild(attackedFig(a), frameRow.lastChild);
  const hasFrames = Boolean(frames?.real || frames?.attacked || Object.keys(shots).length);
  return h('div', { class: 'rp' },
    hasFrames ? frameRow : h('p', { class: 'dim small noshots' }, r.framesReason && frames == null ? r.framesReason : 'This proof has no screenshots (an API test), so the replay is the attack record below.'),
    h('div', { class: 'rp-grid' },
      h('div', {},
        h('h4', {}, 'Attacks'),
        line.attacks.length
          ? h('ul', { class: 'ledger', role: 'list' }, line.attacks.map((a) => {
            const [word, gloss, t] = RESULT[a.result] || RESULT.skipped;
            return h('li', { class: `t-${t}` }, h('b', {}, word), h('span', {}, a.label, a.detail ? h('code', {}, ` ${a.detail}`) : null, h('em', {}, ` — ${a.why || gloss}`),
              a.witness ? h('span', { class: 'wit' }, a.witness.ok ? ` · witness: break confirmed${a.witness.detail ? ` (${a.witness.detail})` : ''}` : ' · witness: break not visible') : null,
              shots[a.id] ? h('button', { class: 'see', type: 'button', onclick: () => show(a), 'aria-label': `Show the screenshot of: ${a.label}` }, 'see frame') : null));
          }))
          : h('p', { class: 'dim' }, 'No attack has run on this proof yet.'),
        line.fixes?.length ? h('div', { class: 'fixes' },
          h('h4', {}, 'Fix the test'),
          h('ul', { role: 'list' }, line.fixes.map((f) => h('li', {}, h('span', { class: 'fx-k' }, `${f.attack} missed`), h('code', {}, f.fix))))) : null),
      h('div', {},
        h('h4', {}, 'Commit'),
        timelineView(line),
        h('div', { class: 'links' },
          traceHref ? h('a', { href: traceHref, onclick: openUrl(traceHref) }, line.traceUrl ? 'Open the Playwright trace ↗' : 'Open the run and its Playwright trace ↗') : null,
          line.artifact ? h('span', { class: 'dim small' }, `artifact ${line.artifact}`) : null,
          line.trace ? h('code', { class: 'dim small cmd', title: 'Open locally after downloading the artifact' }, `npx playwright show-trace ${line.trace}`) : null))));
};

async function toggleReplay(line, btn) {
  const panel = document.getElementById(`replay-${line.id}`);
  const open = btn.getAttribute('aria-expanded') === 'true';
  btn.setAttribute('aria-expanded', String(!open));
  panel.hidden = open;
  if (open) return;
  if (!replayCache.has(line.id)) {
    panel.replaceChildren(h('p', { class: 'dim loading' }, 'Rewinding the tape…'));
    replayCache.set(line.id, invoke('replay', { criterionId: line.id }).catch(() => ({ available: false, reason: 'Proof Replay could not be loaded.' })));
  }
  panel.replaceChildren(replayView(await replayCache.get(line.id)));
}

// ---------- boot ----------

const boot = async () => {
  view.theme?.enable?.().catch(() => {});
  try {
    model = await invoke('strip');
  } catch (e) {
    model = { error: `The proof strip could not be loaded (${e?.message || e}).` };
  }
  render(model);
  const want = new URLSearchParams(location.search).get('open');
  if (want) document.querySelector(`.row[data-id="${want}"]`)?.click();
};
boot();
