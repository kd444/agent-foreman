// Proof strip + Proof Replay (Custom UI issue panel). One pen per criterion on chart paper: a red
// spike and a HOLLOW stamp when the proof can't fail, a steady green line when it is PROVEN.
// Data: invoke('strip') and invoke('replay') in src/polygraph/resolver.js. Read-only.
import { invoke, view, router } from '@forge/bridge';

const VB_W = 1000;
const VB_H = 60;
const MID = 30;
const SPIKE_AT = 0.5; // where on the paper the verdict lands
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

// Deterministic tremor so each pen looks hand-drawn and renders the same every time.
const tremor = (seed, i, amp = 1.4) => (Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453 % 1) * amp;

/** SVG path for one pen. Returns { d, marks } where marks are x positions (0..1) worth labelling. */
export const penPath = (pen, seed) => {
  const pts = [];
  const step = 8;
  const spike = VB_W * SPIKE_AT;
  for (let x = 0, i = 0; x <= VB_W; x += step, i += 1) {
    let y = MID + tremor(seed, i);
    const dx = x - spike;
    if (pen === 'spike' && Math.abs(dx) <= 40) {
      const k = Math.round(dx / step) + 5; // 0..10
      y = MID + [0, 3, -6, 14, -24, 27, -20, 12, -6, 3, 0][k];
    } else if (pen === 'drop' && x > spike) {
      y = MID + 16 + tremor(seed, i, 0.8);
    } else if (pen === 'scribble' && x > spike - 120) {
      y = MID + Math.sin(i * 1.9) * 6 + tremor(seed, i, 3);
    } else if (pen === 'flat') {
      y = MID;
    } else if (pen === 'steady') {
      y = MID + tremor(seed, i, 0.9);
    }
    if (pen === 'waiting' && x > VB_W * 0.86) break;
    pts.push([x, y]);
  }
  return `M ${pts.map(([x, y]) => `${x} ${y.toFixed(1)}`).join(' L ')}`;
};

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
const replayCache = new Map();

// ---------- strip ----------

const trace = (line, idx) => {
  const svg = s('svg', { viewBox: `0 0 ${VB_W} ${VB_H}`, preserveAspectRatio: 'none', class: 'trace', 'aria-hidden': 'true' });
  svg.append(s('line', { x1: 0, y1: MID, x2: VB_W, y2: MID, class: 'baseline' }));
  if (line.pen === 'faded') {
    // Proven up to a point, then the code moved under it: solid ink, a cut, then a dashed ghost.
    const cut = VB_W * 0.58;
    const p = s('path', { d: penPath('steady', idx + 1), class: 'ink ink-proven-ghost' });
    svg.append(p);
    svg.append(s('rect', { x: cut, y: 0, width: VB_W - cut, height: VB_H, class: 'stale-veil' }));
    svg.append(s('line', { x1: cut, y1: 4, x2: cut, y2: VB_H - 4, class: 'cut' }));
  } else {
    svg.append(s('path', { d: penPath(line.pen, idx + 1), class: 'ink' }));
  }
  return svg;
};

const stamp = (line) => {
  const v = line.verdict;
  if (v === 'HOLLOW' || v === 'CHALLENGED' || v === 'FAILING') {
    return h('div', { class: `stamp stamp-${slug(v)}`, 'aria-hidden': 'true' }, h('span', {}, v));
  }
  if (v === 'PROVEN') return h('div', { class: 'seal', 'aria-hidden': 'true' }, h('span', {}, 'PROVEN'));
  return null;
};

const staleMark = (line) => {
  const st = line.timeline.find((e) => e.kind === 'stale');
  const pv = line.timeline.find((e) => e.kind === 'proven');
  if (line.verdict !== 'STALE') return null;
  return h('div', { class: 'stale-mark', 'aria-hidden': 'true' },
    h('span', { class: 'sha' }, pv?.sha || 'proof'), h('span', { class: 'arrow' }, '→'), h('span', { class: 'sha bad' }, st?.sha || 'changed'));
};

const row = (line, idx) => {
  const id = `replay-${line.id}`;
  const label = `${line.id}, ${line.verdict}. ${line.text}. ${line.reason}`;
  const btn = h('button', {
    class: `row tone-${tone(line.verdict)} pen-${line.pen}`, type: 'button', 'aria-expanded': 'false', 'aria-controls': id,
    'aria-label': label, 'data-id': line.id, style: `--i:${idx}`,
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
  h('span', { class: 'paper' }, trace(line, idx), h('span', { class: 'nib' }), stamp(line), staleMark(line)),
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
    h('button', { class: 'replay-tape', type: 'button', title: 'Run the tape again', onclick: () => render(model, true) }, '↻ run tape'));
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
  // Thud: the sheet shakes once when the first stamp lands.
  const firstStamp = m.lines.findIndex((l) => ['HOLLOW', 'FAILING', 'CHALLENGED'].includes(l.verdict));
  if (firstStamp >= 0 && !REDUCED) sheet.style.setProperty('--thud-delay', `${0.35 + firstStamp * 0.32 + 1.05}s`);
  else sheet.classList.add('no-thud');
  rollTape(sheet, m.lines.length);
};

// The tape rolls when the strip is on screen (a panel below the fold waits for the reader), and
// always ends on the final picture: if the browser throttles the frame (background tab, hidden
// iframe), every animation is finished after the tape's length so the verdict is never blank.
let settleTimer = null;
const rollTape = (sheet, rows) => {
  if (REDUCED) return;
  sheet.classList.add('armed');
  const tapeMs = (0.35 + Math.max(0, rows - 1) * 0.32 + 1.8) * 1000;
  const settle = () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => sheet.getAnimations?.({ subtree: true }).forEach((a) => {
      if (a.effect?.getComputedTiming?.().iterations !== Infinity) a.finish();
    }), tapeMs + 600);
  };
  const play = () => { sheet.classList.remove('armed'); settle(); };
  if (!('IntersectionObserver' in window)) return play();
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); play(); }
  }, { threshold: 0.35 });
  io.observe(sheet);
  // Never wait forever: some hosts report no intersection for embedded frames.
  setTimeout(() => { if (sheet.classList.contains('armed')) { io.disconnect(); play(); } }, 2500);
};

// ---------- Proof Replay ----------

const RESULT = {
  caught: ['CAUGHT', 'the test went red', 'good'],
  missed: ['MISSED', 'the test stayed green', 'bad'],
  unwitnessed: ['NO WITNESS', 'the break never showed, so it proves nothing', 'warn'],
  skipped: ['NOT RUN', 'did not apply', 'mute'],
  'passed-before': ['PASSED BEFORE', 'the feature predates the test', 'mute'],
};

const frame = (src, label, cls) => h('figure', { class: `frame ${cls}` },
  src ? h('img', { src, alt: `${label} screenshot`, loading: 'lazy' }) : h('div', { class: 'noframe' }, 'no frame'),
  h('figcaption', {}, label));

const timelineView = (line) => {
  const ev = line.timeline;
  if (!ev.length) return h('p', { class: 'dim' }, 'No commit recorded for this proof yet.');
  return h('ol', { class: 'tl', role: 'list' }, ev.map((e) => h('li', { class: `tl-${e.kind}` },
    h('span', { class: 'dot', 'aria-hidden': 'true' }),
    h('span', { class: 'tl-k' }, e.kind === 'proven' ? 'proven at' : e.kind === 'stale' ? 'STALE after' : 'merge'),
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
  const real = frame(frames?.real, 'Real run', 'real');
  const attackedFig = (a) => frame(shots[a?.id] || frames?.attacked, a ? `Attacked: ${a.label.toLowerCase()}` : 'Attacked run', `attacked ${a?.result === 'missed' ? 'still-green' : ''}`);
  const frameRow = h('div', { class: 'rp-frames' }, real, h('div', { class: 'versus', 'aria-hidden': 'true' }, 'vs'), attackedFig(lead));
  const show = (a) => frameRow.replaceChild(attackedFig(a), frameRow.lastChild);
  return h('div', { class: 'rp' },
    frameRow,
    !frames ? h('p', { class: 'dim small' }, r.framesReason || '') : null,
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
          : h('p', { class: 'dim' }, 'No attack has run on this proof yet.')),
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
