// Proof strip + Proof Replay (Custom UI issue panel). Native Jira look: Atlassian design tokens,
// lozenges, plain rows. One small heartbeat per criterion, drawn only from real runs: a pulse when
// the broken app made the test fail, a flatline when it stayed green.
// Data: invoke('strip') and invoke('replay') in src/polygraph/resolver.js. Read-only.
import { invoke, view, router } from '@forge/bridge';

const VB_W = 240;
const VB_H = 24;
const MID = 14;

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

// ---------- verdict words ----------

const APPEARANCE = { PROVEN: 'success', HOLLOW: 'removed', FAILING: 'removed', CHALLENGED: 'removed', STALE: 'moved', INCONCLUSIVE: 'moved', 'AWAITING-MERGE': 'inprogress', 'NO PROOF': 'default' };
const BOLD = new Set(['HOLLOW', 'FAILING']);
const lozenge = (text, appearance, bold = false) => h('span', { class: `lz lz-${appearance}${bold ? ' lz-bold' : ''}` }, text);
const verdictLozenge = (v) => lozenge(v === 'NO PROOF' ? 'No proof' : v === 'AWAITING-MERGE' ? 'Awaiting merge' : v.charAt(0) + v.slice(1).toLowerCase(), APPEARANCE[v] || 'default', BOLD.has(v));

const openUrl = (url) => (e) => {
  e.preventDefault();
  if (url) router.open(url).catch(() => window.open(url, '_blank', 'noopener'));
};

let model = null;
const replayCache = new Map();

// ---------- heartbeat sparkline ----------
// x-axis: the runs in the order they ran (stability runs, then each attack). Nothing is decorative.

const QRS = [[-0.5, 0], [-0.3, 0], [-0.22, -2], [-0.14, 0], [-0.06, 2], [0, -11], [0.07, 6], [0.14, 0], [0.3, -2], [0.38, 0], [0.5, 0]];
const FLIP = [[-0.5, 0], [-0.2, 0], [-0.1, 5], [0, -4], [0.1, 6], [0.2, 0], [0.5, 0]];
const pathOf = (pts) => `M ${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L ')}`;

const beatSummary = (line) => {
  const of = (k) => line.beats.filter((b) => b.kind === k);
  const parts = [];
  if (of('rest').length || of('flip').length) parts.push(`${of('rest').length} of ${of('rest').length + of('flip').length} stability runs passed`);
  if (of('pulse').length) parts.push(`${of('pulse').length} attacks caught`);
  if (of('flat').length) parts.push(`test stayed green on ${of('flat').map((b) => b.label).join(', ')}`);
  if (of('dashed').length) parts.push(`${of('dashed').length} breaks not confirmed`);
  return parts.join('; ') || 'No runs';
};

const sparkline = (line) => {
  const beats = line.beats || [];
  const end = line.verdict === 'STALE' ? VB_W * 0.8 : line.verdict === 'AWAITING-MERGE' ? VB_W * 0.88 : VB_W;
  const slot = end / beats.length;
  const svg = s('svg', { viewBox: `0 0 ${VB_W} ${VB_H}`, class: 'spark', role: 'img', 'aria-label': beatSummary(line) });
  beats.forEach((b, i) => {
    const l = slot * i;
    const r = l + slot;
    const cx = (l + r) / 2;
    const w = Math.min(slot * 0.8, 26);
    const g = s('g', { class: `b-${b.kind}` });
    const t = s('title', {});
    t.textContent = b.title;
    g.append(t);
    // One shaded zone per flat stretch (adjacent flatlines join).
    if (b.kind === 'flat' && beats[i - 1]?.kind !== 'flat') {
      let n = 1;
      while (beats[i + n]?.kind === 'flat') n += 1;
      svg.append(s('rect', { x: l + 1, y: 1, width: slot * n - 2, height: VB_H - 2, rx: 2, class: 'flat-zone' }));
    }
    let pts;
    if (b.kind === 'flat' || b.kind === 'skip') pts = [[l, MID], [r, MID]];
    else if (b.kind === 'fail') pts = [[l, MID], [cx - 3, MID], [cx, MID + 7], [r, MID + 7]];
    else {
      const k = b.kind === 'rest' ? 0.45 : 1;
      pts = [[l, MID], ...(b.kind === 'flip' ? FLIP : QRS).map(([fx, fy]) => [cx + fx * w, MID + fy * k]), [r, MID]];
    }
    g.append(s('path', { d: pathOf(pts) }));
    svg.append(g);
  });
  if (end < VB_W) svg.append(s('path', { d: pathOf([[end, MID], [VB_W, MID]]), class: line.verdict === 'STALE' ? 'after-commit' : 'not-merged' }));
  if (line.verdict === 'STALE') svg.append(s('path', { d: pathOf([[end, 2], [end, VB_H - 2]]), class: 'commit-mark' }));
  return svg;
};

// What the sparkline means, in words beside it: the flat part is the point.
const sparkNote = (line) => {
  const flats = line.beats.filter((b) => b.kind === 'flat').map((b) => b.label);
  if (flats.length) return h('span', { class: 'note bad' }, `Stayed green on ${flats.join(', ')}`);
  if (line.verdict === 'STALE') {
    const st = line.timeline.find((e) => e.kind === 'stale');
    return h('span', { class: 'note warn' }, st?.sha ? `Code changed at ${st.sha}` : 'Code changed since');
  }
  const attacks = line.beats.filter((b) => b.group === 'attack' && b.kind !== 'skip');
  if (attacks.length) return h('span', { class: 'note' }, `${attacks.filter((b) => b.kind === 'pulse').length} of ${attacks.length} attacks caught`);
  return null;
};

// ---------- strip ----------

const row = (line) => {
  const id = `replay-${line.id}`;
  const btn = h('button', {
    class: 'row', type: 'button', 'aria-expanded': 'false', 'aria-controls': id, 'data-id': line.id,
    'aria-label': `${line.id}, ${line.verdict}. ${line.text}. ${line.reason}`,
    onclick: () => toggleReplay(line, btn),
    onkeydown: (e) => {
      const rows = [...document.querySelectorAll('.row')];
      const at = rows.indexOf(btn);
      const go = (i) => { e.preventDefault(); rows[i]?.focus(); };
      if (e.key === 'ArrowDown' || e.key === 'j') go(Math.min(rows.length - 1, at + 1));
      if (e.key === 'ArrowUp' || e.key === 'k') go(Math.max(0, at - 1));
      if (e.key === 'Home') go(0);
      if (e.key === 'End') go(rows.length - 1);
    },
  },
  h('span', { class: 'top' }, verdictLozenge(line.verdict), h('span', { class: 'cid' }, line.id), h('span', { class: 'chev', 'aria-hidden': 'true' })),
  h('span', { class: 'promise' }, line.text),
  h('span', { class: 'why' }, line.reason),
  line.stored ? h('span', { class: 'stored', title: `GitHub couldn't be reached, so Foreman checked the stored copy of this demo run (recorded ${line.stored}).` }, `Stored run · recorded ${line.stored}`) : null,
  line.beats.length ? h('span', { class: 'beat' }, sparkline(line), sparkNote(line)) : null);
  return h('li', { class: 'line' }, btn, h('section', { class: 'replay', id, hidden: true, 'aria-label': `Proof Replay for ${line.id}` }));
};

const header = (m) => {
  const bad = (m.counts?.HOLLOW || 0) + (m.counts?.FAILING || 0) + (m.counts?.CHALLENGED || 0);
  const [word, ap] = m.doneAllowed ? ['Done allowed', 'success'] : bad ? ['Done blocked', 'removed'] : ['Done waits', 'moved'];
  const what = m.counts?.HOLLOW ? `${m.counts.HOLLOW} hollow` : bad ? `${bad} failing` : null;
  const detail = m.doneAllowed ? `All ${m.total} criteria proven` : [what, `${m.proven} of ${m.total} proven`].filter(Boolean).join(' · ');
  return h('header', { class: 'head', role: 'status' }, lozenge(word, ap, !m.doneAllowed && bad > 0), h('span', { class: 'head-detail' }, detail));
};

const legend = () => h('p', { class: 'legend' },
  'Foreman breaks the app before Done; a test that still passes is ', h('b', {}, 'hollow'), '. Select a criterion to see the replay.');

export const render = (m) => {
  const root = $('#root');
  if (m.error) {
    root.replaceChildren(h('p', { class: 'empty' }, m.error));
    return;
  }
  if (!m.hasContract || !m.total) {
    root.replaceChildren(h('p', { class: 'empty' }, 'No Done Contract on this work item yet, so there is nothing to attack.'));
    return;
  }
  root.replaceChildren(header(m), h('ol', { class: 'strip', role: 'list' }, m.lines.map(row)), legend());
};

// ---------- Proof Replay ----------

const RESULT = {
  caught: ['Caught', 'the test went red', 'success'],
  missed: ['Missed', 'the test stayed green', 'removed'],
  unwitnessed: ['No witness', "the break didn't show, so it proves nothing", 'moved'],
  skipped: ['Not run', 'did not apply', 'default'],
  'passed-before': ['Passed before', 'the feature predates the test', 'default'],
};

// A screenshot, with the changed element ringed when the witness recorded where it was (box in CSS
// px of the viewport the screenshot was taken in). No box in the data, no ring.
const frame = (src, label, cls, box = null, ringLabel = null) => {
  let shot;
  if (!src) shot = h('div', { class: 'noframe' }, 'No screenshot');
  else if (box) {
    shot = h('div', { class: 'shot', style: `aspect-ratio:${box.vw} / ${box.vh}` },
      h('img', { src, alt: `${label} screenshot` }),
      h('span', {
        class: 'ring', 'aria-hidden': 'true',
        style: `left:${(box.x / box.vw) * 100}%;top:${(box.y / box.vh) * 100}%;width:${(box.w / box.vw) * 100}%;height:${(box.h / box.vh) * 100}%`,
      }, ringLabel ? h('i', {}, ringLabel) : null));
  } else shot = h('img', { src, alt: `${label} screenshot` });
  return h('figure', { class: `frame ${cls}` }, h('figcaption', {}, label), shot);
};

const timelineView = (line) => {
  const ev = line.timeline;
  if (!ev.length) return h('p', { class: 'muted' }, 'No commit recorded for this proof yet.');
  const proven = ['PROVEN', 'STALE'].includes(line.verdict);
  return h('ol', { class: 'tl', role: 'list' }, ev.map((e) => h('li', { class: `tl-${e.kind}${e.kind === 'proven' && !proven ? ' tl-tested' : ''}` },
    h('span', { class: 'tl-k' }, e.kind === 'proven' ? (proven ? 'Proven at' : 'Tested at') : e.kind === 'stale' ? 'Stale after' : 'Merge'),
    h('code', {}, e.sha || '—'),
    e.repo ? h('span', { class: 'muted' }, `in ${e.repo}`) : null,
    e.label ? h('span', {}, e.kind === 'stale' ? `“${e.label}”` : e.label) : null,
    e.at ? h('time', { datetime: e.at, class: 'muted' }, new Date(e.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })) : null)));
};

// History: who approved the test, who sent the proof, what Foreman found, what changed since.
const KIND = { approved: 'Approved', submitted: 'Proof sent', tested: 'Tested', attacked: 'Attacked', challenged: 'Challenged', changed: 'Changed' };
const when = (at) => (at ? new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : null);
const chainView = (line, people = {}) => {
  const chain = line.chain || [];
  if (!chain.length) return timelineView(line);
  const who = (w) => {
    if (!w?.accountId && !w?.agent) return null;
    const name = (w.accountId && people[w.accountId]) || (w.accountId ? 'a Jira user' : null);
    const via = w.via === 'mcp' ? 'via MCP' : w.via === 'rovo' ? 'via Rovo' : null;
    return h('span', { class: 'who' }, [name, w.agent ? `(${w.agent})` : null, via].filter(Boolean).join(' '));
  };
  return h('ol', { class: 'chain', role: 'list' }, chain.map((c) => h('li', { class: `ch-${c.kind}${c.bad ? ' bad' : ''}` },
    h('span', { class: 'dot', 'aria-hidden': 'true' }),
    h('span', { class: 'ch-body' },
      h('span', { class: 'ch-top' }, h('b', {}, KIND[c.kind] || c.kind), who(c.who), c.sha ? h('code', {}, c.sha) : null,
        c.side ? lozenge(c.side, 'moved') : null, c.at ? h('time', { datetime: c.at, class: 'muted' }, when(c.at)) : null),
      h('span', { class: 'ch-what' }, c.what),
      c.files?.length ? h('span', { class: 'muted small' }, c.files.join(', ')) : null,
      c.url ? h('a', { href: c.url, onclick: openUrl(c.url), class: 'small' }, 'See the change') : null))));
};

// The promise's whole life: every test run, every version of its test (weakening flagged), every
// approval, challenge and change, newest first. Closed by default, with the counts as its summary.
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const lifeView = (life, people = {}) => {
  if (!life?.events?.length) return null;
  const c = life.counts;
  const bits = [
    c.runs ? `tested ${plural(c.runs, 'time', 'times')}${c.hollow ? `, ${c.hollow} hollow` : ''}` : null,
    c.versions ? `${plural(c.versions, 'test version', 'test versions')}${c.weakened ? `, ${c.weakened} weakened` : ''}` : null,
    c.approvals ? `approved ${plural(c.approvals, 'time', 'times')}` : null,
  ].filter(Boolean);
  const name = (w) => (w?.name || (w?.accountId && people[w.accountId]) || (w?.agent ? w.agent : null));
  return h('details', { class: 'life' },
    h('summary', {}, h('span', {}, 'Whole life of this promise'), bits.length ? h('span', { class: 'muted' }, ` · ${bits.join(' · ')}`) : null),
    h('ol', { class: 'chain', role: 'list' }, life.events.map((e) => h('li', { class: `ch-${e.kind}${e.bad ? ' bad' : ''}${e.good ? ' good' : ''}` },
      h('span', { class: 'dot', 'aria-hidden': 'true' }),
      h('span', { class: 'ch-body' },
        h('span', { class: 'ch-top' }, h('b', {}, e.title), name(e.who) ? h('span', { class: 'who' }, name(e.who)) : null,
          e.sha ? h('code', {}, e.sha) : null, e.at ? h('time', { datetime: e.at, class: 'muted' }, when(e.at)) : null),
        e.detail ? h('span', { class: 'ch-what' }, e.detail) : null,
        e.url ? h('a', { href: e.url, onclick: openUrl(e.url), class: 'small' }, e.kind === 'commit' ? 'See the commit' : 'See the run') : null)))));
};

// What the agent swore its test catches, and Foreman's ruling on it, above the evidence.
const TESTIMONY = { CONTRADICTED: ['Contradicted', 'removed'], ADMITTED: ['Gap admitted', 'moved'], UPHELD: ['Upheld', 'success'], OPEN: ['Not yet tested', 'default'] };
const testimonyView = (t) => {
  if (!t) return null;
  const [word, ap] = TESTIMONY[t.verdict] || TESTIMONY.OPEN;
  return h('div', { class: `testimony tm-${t.verdict.toLowerCase()}` },
    h('div', { class: 'tm-q' },
      h('span', { class: 'tm-k' }, `${t.agent || 'The agent'} swore`),
      h('blockquote', {}, `“${t.claim}”`)),
    h('div', { class: 'tm-a' },
      h('span', { class: 'tm-k' }, 'Foreman\'s ruling'), lozenge(word, ap, t.verdict === 'CONTRADICTED'),
      h('span', { class: 'tm-f' }, t.text)));
};

const replayView = (r) => {
  if (!r?.available) return h('p', { class: 'muted' }, r?.reason || 'Nothing to replay.');
  const { line, frames } = r;
  const shots = r.attackFrames || {};
  const deciding = line.attacks.filter((a) => !a.supporting);
  // Show the attack that decided the verdict first (a survivor when HOLLOW), else the first attack.
  const lead = deciding.find((a) => a.result === 'missed' && shots[a.id]) || deciding.find((a) => shots[a.id]) || deciding.find((a) => a.result === 'missed') || deciding[0];
  const box = (a) => a?.witness?.box || null;
  const traceHref = line.traceUrl || line.runUrl;
  const real = frame(frames?.real, 'Real app', 'real', box(lead), box(lead) ? 'the promise' : null);
  const attackedFig = (a) => frame(shots[a?.id] || frames?.attacked,
    a ? `Broken by Foreman: ${a.label.charAt(0).toLowerCase()}${a.label.slice(1)}` : 'Broken by Foreman',
    `attacked${a?.result === 'missed' ? ' still-green' : ''}`, box(a), box(a) ? (a.witness.selector || 'changed here') : null);
  const frameRow = h('div', { class: 'frames' }, real, attackedFig(lead));
  const show = (a) => frameRow.replaceChild(attackedFig(a), frameRow.lastChild);
  const hasFrames = Boolean(frames?.real || frames?.attacked || Object.keys(shots).length);
  return h('div', { class: 'rp' },
    testimonyView(line.testimony),
    hasFrames ? frameRow : h('p', { class: 'muted boxed' }, r.framesReason && frames == null ? r.framesReason : 'This proof has no screenshots (an API test), so the replay is the attack record below.'),
    line.fixes?.length ? h('div', { class: 'fixes' },
      h('h4', {}, 'Fix the test'),
      h('ul', { role: 'list' }, line.fixes.map((f) => h('li', {}, h('span', { class: 'fx-k' }, `${f.attack.charAt(0).toUpperCase()}${f.attack.slice(1)} missed`), h('code', {}, f.fix))))) : null,
    h('h4', {}, 'Attacks'),
    line.attacks.length
      ? h('ul', { class: 'ledger', role: 'list' }, line.attacks.map((a) => {
        const [word, gloss, ap] = RESULT[a.result] || RESULT.skipped;
        return h('li', {}, lozenge(word, ap, a.result === 'missed'),
          h('span', { class: 'what' },
            h('span', {}, a.label, a.detail ? h('code', {}, ` ${a.detail}`) : null),
            h('span', { class: 'muted' }, a.why || gloss,
              a.witness ? (a.witness.ok ? ` · break confirmed${a.witness.detail ? `: ${a.witness.detail}` : ''}` : ' · break not visible') : ''),
            shots[a.id] && a.id !== lead?.id ? h('button', { class: 'link', type: 'button', onclick: () => show(a), 'aria-label': `Show the screenshot of: ${a.label}` }, 'Show screenshot') : null));
      }))
      : h('p', { class: 'muted' }, 'No attack has run on this proof yet.'),
    h('h4', {}, 'History'),
    chainView(line, r.people),
    lifeView(r.life, r.people),
    h('div', { class: 'links' },
      traceHref ? h('a', { href: traceHref, onclick: openUrl(traceHref) }, line.traceUrl ? 'Open the Playwright trace' : 'Open the run and its Playwright trace') : null,
      line.artifact ? h('span', { class: 'muted small' }, `Artifact ${line.artifact}`) : null,
      line.trace ? h('code', { class: 'muted small cmd', title: 'Open locally after downloading the artifact' }, `npx playwright show-trace ${line.trace}`) : null));
};

async function toggleReplay(line, btn) {
  const panel = document.getElementById(`replay-${line.id}`);
  const open = btn.getAttribute('aria-expanded') === 'true';
  btn.setAttribute('aria-expanded', String(!open));
  panel.hidden = open;
  if (open) return;
  if (!replayCache.has(line.id)) {
    panel.replaceChildren(h('p', { class: 'muted' }, 'Loading the replay…'));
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
