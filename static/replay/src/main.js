// Proof Replay (Custom UI issue panel): one row per criterion, each opening to its replay. Native
// Jira look: Atlassian design tokens, lozenges, plain rows. One square per real run that broke the
// promise: green when the test failed (caught), red when it stayed green (missed).
// Data: invoke('strip') and invoke('replay') in src/replay/resolver.js. Read-only.
import { invoke as bridgeInvoke, view, router, events } from '@forge/bridge';
import { whenChanged } from '../../../src/frontend/changed.js';
import { withRetry } from '../../../src/frontend/retry.js';

const invoke = withRetry(bridgeInvoke);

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

// ---------- verdict words ----------

// One rule everywhere: PROVEN green; HOLLOW and REJECTED red; STALE and CHALLENGED amber (they block
// Done); everything else grey. FAILING is the strip's internal name for REJECTED.
const APPEARANCE = { PROVEN: 'success', HOLLOW: 'removed', FAILING: 'removed', CHALLENGED: 'moved', STALE: 'moved', INCONCLUSIVE: 'default', UNVERIFIED: 'default', 'AWAITING-MERGE': 'default', 'NO PROOF': 'default' };
const BOLD = new Set(['HOLLOW', 'FAILING']);
const lozenge = (text, appearance, bold = false) => h('span', { class: `lz lz-${appearance}${bold ? ' lz-bold' : ''}` }, text);
const verdictLozenge = (v) => lozenge(v === 'NO PROOF' ? 'No proof' : v === 'AWAITING-MERGE' ? 'Awaiting merge' : v === 'FAILING' ? 'Rejected' : v.charAt(0) + v.slice(1).toLowerCase(), APPEARANCE[v] || 'default', BOLD.has(v));

const openUrl = (url) => (e) => {
  e.preventDefault();
  if (url) router.open(url).catch(() => window.open(url, '_blank', 'noopener'));
};

let model = null;
const replayCache = new Map();




// What the attacks did, in words: the attack the test survived is the point.
const sparkNote = (line) => {
  const flats = line.beats.filter((b) => b.kind === 'flat').map((b) => b.label);
  if (flats.length) return h('span', { class: 'note bad' }, `Stayed green ${flats.length} of ${line.beats.filter((b) => b.group === 'attack' && b.kind !== 'skip').length} times Foreman broke the promise (${flats.join(', ')})`);
  if (line.verdict === 'STALE') {
    const st = line.timeline.find((e) => e.kind === 'stale');
    return h('span', { class: 'note warn' }, st?.sha ? `Code changed at ${st.sha}` : 'Code changed since');
  }
  const attacks = line.beats.filter((b) => b.group === 'attack' && b.kind !== 'skip');
  if (attacks.length) return h('span', { class: 'note' }, `Failed ${attacks.filter((b) => b.kind === 'pulse').length} of ${attacks.length} times Foreman broke the promise`);
  return null;
};

// One square per time Foreman broke the promise: green, the test failed (caught); red, it stayed
// green (missed); grey, the break didn't show. Read with the words beside it, no key needed.
const PIP = { pulse: 'caught', flat: 'missed', dashed: 'unseen' };
const pips = (line) => {
  const breaks = line.beats.filter((b) => b.group === 'attack' && PIP[b.kind]);
  if (!breaks.length) return null;
  return h('span', { class: 'pips', role: 'img', 'aria-label': breaks.map((b) => b.title).join('; ') },
    breaks.map((b) => h('i', { class: `pip ${PIP[b.kind]}`, title: b.title })));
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
  line.beats.length ? h('span', { class: 'beat' }, pips(line), sparkNote(line)) : null);
  return h('li', { class: 'line' }, btn, h('section', { class: 'replay', id, hidden: true, 'aria-label': `Proof Replay for ${line.id}` }));
};

const header = (m) => {
  const bad = (m.counts?.HOLLOW || 0) + (m.counts?.FAILING || 0) + (m.counts?.CHALLENGED || 0);
  const [word, ap] = m.doneAllowed ? ['Done allowed', 'success'] : bad ? ['Done blocked', 'removed'] : ['Done waits', 'moved'];
  const what = m.counts?.HOLLOW ? `${m.counts.HOLLOW} hollow` : m.counts?.FAILING ? `${m.counts.FAILING} rejected` : bad ? `${bad} challenged` : null;
  const detail = m.doneAllowed ? `All ${m.total} criteria proven` : [what, `${m.proven} of ${m.total} proven`].filter(Boolean).join(' · ');
  return h('header', { class: 'head', role: 'status' }, lozenge(word, ap, !m.doneAllowed && bad > 0), h('span', { class: 'head-detail' }, detail));
};

const legend = () => h('p', { class: 'legend' },
  "Foreman breaks what the ticket promised and reruns the approved test. Still green: the test is ", h('b', {}, 'hollow'), ' and Done is refused. Select a promise to see the proof.');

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

// One timeline, newest first: every run, test version, approval, challenge and change, with the
// agent's claim and Foreman's ruling on it as one row. Long timelines start folded.
const when = (at) => (at ? new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : null);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const RULING_AP = { CONTRADICTED: 'removed', ADMITTED: 'moved', UPHELD: 'success', OPEN: 'default' };
const SHOWN = 6;
const oneTimelineView = (line, tl, people = {}) => {
  const rows = tl?.rows || [];
  if (!rows.length) return timelineView(line);
  const name = (w) => {
    const n = w?.name || (w?.accountId && people[w.accountId]) || (w?.accountId ? 'a Jira user' : null);
    const via = w?.via === 'mcp' ? 'via MCP' : w?.via === 'rovo' ? 'via Rovo' : w?.via === 'ci' ? 'found in CI' : null;
    const out = [n, w?.agent ? `(${w.agent})` : null, via].filter(Boolean).join(' ');
    return out ? h('span', { class: 'who' }, out) : null;
  };
  const item = (e) => h('li', { class: `ch-${e.kind}${e.bad ? ' bad' : ''}${e.good ? ' good' : ''}` },
    h('span', { class: 'dot', 'aria-hidden': 'true' }),
    h('span', { class: 'ch-body' },
      h('span', { class: 'ch-top' }, h('b', {}, e.title), name(e.who), e.sha ? h('code', {}, e.sha) : null,
        e.at ? h('time', { datetime: e.at, class: 'muted' }, when(e.at)) : null),
      e.detail ? h('span', { class: e.kind === 'testimony' ? 'ch-what claim' : 'ch-what' }, e.detail) : null,
      e.ruling ? h('span', { class: 'ruling' }, h('span', { class: 'muted' }, 'Foreman\'s ruling'), lozenge(e.ruling.word, RULING_AP[e.ruling.verdict] || 'default', e.ruling.verdict === 'CONTRADICTED'), h('span', {}, e.ruling.text)) : null,
      e.files?.length ? h('span', { class: 'muted small' }, e.files.join(', ')) : null,
      e.url ? h('a', { href: e.url, onclick: openUrl(e.url), class: 'small' }, e.kind === 'commit' ? 'See the commit' : e.kind === 'changed' ? 'See the change' : 'See the run') : null));
  const list = h('ol', { class: 'chain', role: 'list' }, rows.slice(0, SHOWN).map(item));
  const c = tl.counts;
  const bits = c ? [
    c.runs ? `tested ${plural(c.runs, 'time', 'times')}${c.hollow ? `, ${c.hollow} hollow` : ''}` : null,
    c.versions ? `${plural(c.versions, 'test version', 'test versions')}${c.weakened ? `, ${c.weakened} weakened` : ''}` : null,
  ].filter(Boolean) : [];
  const more = rows.length > SHOWN ? h('button', {
    class: 'link', type: 'button',
    onclick: (ev) => { list.replaceChildren(...rows.map(item)); ev.currentTarget.remove(); },
  }, `Show all ${rows.length}`) : null;
  return h('div', { class: 'timeline' }, bits.length ? h('p', { class: 'muted small' }, bits.join(' · ')) : null, list, more);
};

// The blink: one frame flipping between the real app and the copy Foreman broke, once a second,
// with the agent's real CI result pinned. Same test, both pages, PASSED on both: the test is hollow.
let blinkTimer = null;
const blinkView = (b, frames) => {
  const tag = h('span', { class: 'bl-tag' });
  const stage = b.kind === 'page'
    ? h('div', { class: 'bl-stage' }, h('img', { alt: '' }))
    : h('div', { class: 'bl-stage api' }, b.request ? h('div', { class: 'muted small' }, b.request) : null, h('code', { class: 'bl-json' }));
  const sides = [b.a, b.b];
  let side = 1;
  const paint = () => {
    const s = sides[side];
    tag.textContent = s.label;
    tag.className = `bl-tag ${side ? 'broken' : 'real'}`;
    stage.classList.toggle('broken', side === 1);
    if (b.kind === 'page') {
      const img = stage.querySelector('img');
      img.src = side ? frames.attacked : frames.real;
      img.alt = `${s.label}. ${b.pinned}`;
    } else {
      stage.querySelector('.bl-json').textContent = `"${String(b.field || 'value').replace(/^\$\./, '')}": ${s.value}`;
    }
  };
  const toggle = h('button', { class: 'link', type: 'button' });
  const run = (on) => {
    clearInterval(blinkTimer); blinkTimer = null;
    if (on) blinkTimer = setInterval(() => { side = 1 - side; paint(); }, 1000);
    toggle.textContent = on ? 'Pause' : 'Play';
    toggle.onclick = () => run(!blinkTimer);
  };
  const flip = h('button', { class: 'link', type: 'button', onclick: () => { run(false); side = 1 - side; paint(); } }, 'Flip');
  paint();
  run(false);
  return h('figure', { class: 'blink', 'aria-label': `${b.changed} ${b.pinned}` },
    h('div', { class: 'bl-top' }, h('span', { class: 'bl-pass' }, b.pinned), tag),
    stage,
    h('figcaption', {}, h('span', {}, b.changed), h('span', { class: 'bl-ctl' }, toggle, flip)));
};

const replayView = (r) => {
  if (!r?.available) return h('p', { class: 'muted' }, r?.reason || 'Nothing to replay.');
  const { line, frames } = r;
  const shots = r.attackFrames || {};
  const deciding = line.attacks.filter((a) => !a.supporting);
  // Show the attack that decided the verdict first (a survivor when HOLLOW), else the first attack.
  const lead = deciding.find((a) => a.result === 'missed' && shots[a.id]) || deciding.find((a) => shots[a.id]) || deciding.find((a) => a.result === 'missed') || deciding[0];
  const box = (a) => a?.witness?.box || null;
  const ran = line.attacks.filter((a) => a.result !== 'skipped');
  const notApplied = line.attacks.length - ran.length;
  const traceHref = line.traceUrl || line.runUrl;
  const real = frame(frames?.real, 'Real app', 'real', box(lead), box(lead) ? 'the promise' : null);
  const attackedFig = (a) => frame(shots[a?.id] || frames?.attacked,
    a ? `Broken by Foreman: ${a.label.charAt(0).toLowerCase()}${a.label.slice(1)}` : 'Broken by Foreman',
    `attacked${a?.result === 'missed' ? ' still-green' : ''}`, box(a), box(a) ? (a.witness.selector || 'changed here') : null);
  const frameRow = h('div', { class: 'frames' }, real, attackedFig(lead));
  const show = (a) => frameRow.replaceChild(attackedFig(a), frameRow.lastChild);
  const hasShots = Boolean(frames?.real || frames?.attacked || Object.keys(shots).length);
  // The run's own recording first (both pages side by side, looping); screenshots one click away.
  const media = h('div', { class: 'media' });
  const showReel = () => media.replaceChildren(...[
    h('img', { class: 'reel', src: frames.reel, alt: `${line.id}: the approved test recorded in CI on the real app and on the app Foreman broke` }),
    hasShots ? h('button', { class: 'link', type: 'button', onclick: () => showShots() }, 'Show screenshots') : null].filter(Boolean));
  // Only one side stored: show it alone, said plainly, never an empty box beside it.
  const oneSide = !(shots[lead?.id] || frames?.attacked) && frames?.real
    ? h('div', { class: 'frames one' }, frame(frames.real, 'Real page: the test passed', 'real'), h('p', { class: 'muted small' }, 'No capture of the broken page was stored for this run; the breaks below are the record.')) : null;
  const showShots = () => media.replaceChildren(...[oneSide || frameRow,
    frames?.reel ? h('button', { class: 'link', type: 'button', onclick: () => showReel() }, 'Play the recording') : null].filter(Boolean));
  const others = () => h('span', { class: 'bl-more' },
    frames?.reel ? h('button', { class: 'link', type: 'button', onclick: () => { clearInterval(blinkTimer); showReel(); } }, 'Play the recording') : null,
    hasShots ? h('button', { class: 'link', type: 'button', onclick: () => { clearInterval(blinkTimer); showShots(); } }, 'Show screenshots') : null);
  if (r.blink) media.replaceChildren(blinkView(r.blink, frames || {}), others());
  else if (frames?.reel) showReel();
  else if (hasShots) showShots();
  else media.replaceChildren(h('p', { class: 'muted boxed' }, r.framesReason && frames == null ? r.framesReason : 'This proof has no screenshots (an API test), so the replay is the attack record below.'));
  const fixes = line.fixes?.length ? h('div', { class: 'fixes' },
    h('h4', {}, 'What the test should check'),
    h('ul', { role: 'list' }, line.fixes.map((f) => h('li', {}, h('span', { class: 'fx-k' }, `It missed the ${f.attack}`), h('code', {}, f.fix))))) : null;
  const tl = oneTimelineView(line, r.timeline, r.people);
  const events = r.timeline?.rows?.length || line.timeline.length;
  return h('div', { class: 'rp' },
    fixes,
    media,
    h('h4', {}, 'How Foreman broke the promise'),
    ran.length
      ? h('ul', { class: 'ledger', role: 'list' }, ran.map((a) => {
        const [word, gloss, ap] = RESULT[a.result] || RESULT.skipped;
        return h('li', {}, lozenge(word, ap, a.result === 'missed'),
          h('span', { class: 'what' },
            h('span', {}, a.label, a.detail ? h('code', {}, ` ${a.detail}`) : null),
            h('span', { class: 'muted' }, a.why || gloss, a.witness && !a.witness.ok ? ' · the break did not show' : ''),
            shots[a.id] && a.id !== lead?.id ? h('button', { class: 'link', type: 'button', onclick: () => show(a), 'aria-label': `Show the screenshot of: ${a.label}` }, 'Show screenshot') : null));
      }))
      : h('p', { class: 'muted' }, 'Foreman has not broken this promise in a run yet.'),
    ran.length && notApplied ? h('p', { class: 'muted small' }, `${notApplied === 1 ? '1 other way' : `${notApplied} other ways`} to break it didn't apply to this promise.`) : null,
    h('details', { class: 'history' }, h('summary', {}, events ? `History (${plural(events, 'event', 'events')})` : 'History'), tl),
    h('div', { class: 'links' },
      traceHref ? h('a', { href: traceHref, onclick: openUrl(traceHref) }, line.traceUrl ? 'Open the Playwright trace' : 'Open the CI run and its Playwright trace') : null,
      line.trace ? h('details', { class: 'repro' }, h('summary', {}, 'Reproduce locally'),
        line.artifact ? h('span', { class: 'muted small' }, `Download artifact ${line.artifact}, then:`) : null,
        h('code', { class: 'cmd' }, `npx playwright show-trace ${line.trace}`)) : null));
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
    model = { error: `Proof Replay could not be loaded (${e?.message || e}).` };
  }
  render(model);
  const want = new URLSearchParams(location.search).get('open');
  if (want) document.querySelector(`.row[data-id="${want}"]`)?.click();
};

// The contract changed while this panel was open: load it again, keeping open rows open. A failed
// load keeps what is on screen, and only the newest of several quick reloads is drawn.
let turn = 0;
const refresh = async () => {
  await booted;
  turn += 1;
  const mine = turn;
  const next = await invoke('strip').catch(() => null);
  if (mine !== turn || !next || next.error) return;
  const focused = document.activeElement?.dataset?.id;
  const open = [...document.querySelectorAll('.row[aria-expanded="true"]')].map((b) => b.dataset.id);
  clearInterval(blinkTimer); blinkTimer = null;
  replayCache.clear();
  model = next;
  render(model);
  for (const b of document.querySelectorAll('.row')) {
    if (open.includes(b.dataset.id)) b.click();
    if (b.dataset.id === focused) b.focus({ preventScroll: true });
  }
};
const booted = boot();
whenChanged(events, refresh);
