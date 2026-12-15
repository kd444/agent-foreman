// Promise spec: a Confluence macro that reads a Jira work item's promises as a document. Each
// sentence shows what Foreman did to it (a beat per attack), its ruling, and what the agent claimed.
import { invoke, view, router } from '@forge/bridge';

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
const open = (url) => (e) => {
  e.preventDefault();
  router.open(url).catch(() => window.open(url, '_blank', 'noopener'));
};
const ago = (iso) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

// The sentence, with the words it promises marked: underlined when proven, struck through in red
// when Foreman erased them and the test never noticed.
const words = (sn) => {
  const p = sn.phrase;
  const i = p ? sn.text.indexOf(p) : -1;
  if (i < 0) return h('div', { class: 'words' }, sn.text);
  const cls = sn.erasedUnnoticed ? 'erased' : sn.verdict === 'PROVEN' ? 'ok' : '';
  return h('div', { class: 'words' }, sn.text.slice(0, i), h('mark', { class: cls, title: sn.erasedUnnoticed ? 'Foreman removed this and the test still passed' : null }, p), sn.text.slice(i + p.length));
};

// One beat per attack: a heartbeat when the test went red (caught), a flat red line when it stayed green.
const trace = (sn, delay) => {
  const beats = sn.attacks.filter((a) => a.result === 'caught' || a.result === 'missed');
  const W = 16 + beats.length * 30 + 16;
  const svg = s('svg', { width: W, height: 30, viewBox: `0 0 ${W} 30`, 'aria-hidden': 'true' });
  svg.append(s('path', { d: 'M0 15 h16', class: 'base', style: `animation-delay:${delay}ms` }));
  beats.forEach((a, k) => {
    const x = 16 + k * 30;
    const d = a.result === 'caught' ? `M${x} 15 h6 l3 -11 l4 22 l4 -15 l3 4 h10` : `M${x} 15 h30`;
    svg.append(s('path', { d, class: a.result, style: `animation-delay:${delay + 200 + k * 220}ms` }));
  });
  svg.append(s('path', { d: `M${W - 16} 15 h16`, class: 'base', style: `animation-delay:${delay + 200 + beats.length * 220}ms` }));
  const missed = beats.find((a) => a.result === 'missed');
  const why = !beats.length ? h('span', { class: 'why' }, sn.reason || 'Not attacked yet.')
    : missed ? h('span', { class: 'why' }, h('b', {}, 'Stayed green'), ` when Foreman ${missed.label.charAt(0).toLowerCase()}${missed.label.slice(1)}.`)
      : sn.verdict !== 'PROVEN' && sn.reason ? h('span', { class: 'why' }, sn.reason)
        : h('span', { class: 'why' }, `Foreman broke it ${beats.length === 1 ? 'once' : `${beats.length} ways`}; the test went red every time.`);
  return h('div', { class: 'trace' }, svg, why);
};

const oath = (t) => (t ? h('div', { class: `oath ${t.verdict}` },
  h('span', {}, `${t.agent || 'The agent'} claimed: `, h('q', {}, t.claim)),
  h('span', { class: 'ruling' }, h('b', {}, t.verdict === 'CONTRADICTED' ? 'Contradicted' : t.verdict === 'ADMITTED' ? 'Gap admitted' : t.verdict === 'UPHELD' ? 'Upheld' : 'Not yet tested'), ` · ${t.finding}`)) : null);

const sentence = (sn, i) => {
  const delay = 120 + i * 260;
  return h('section', { class: 'sent', style: `animation-delay:${delay}ms`, 'aria-label': `${sn.id}: ${sn.stamp}` },
    h('span', { class: 'cid' }, sn.id),
    words(sn),
    h('span', { class: `stamp ${sn.verdict.replace(' ', '.')}`, style: `animation-delay:${delay + 450}ms` }, sn.stamp),
    sn.erasedUnnoticed ? h('span', { class: 'erasenote' }, `Foreman removed “${sn.phrase}” from the app. The test still passed.`) : null,
    trace(sn, delay + 250),
    oath(sn.testimony));
};

const block = (b, checkedAt) => {
  if (b.hidden) return h('div', { class: 'note' }, `${b.issueKey}: you can't see this work item in Jira, so its promises aren't shown.`);
  if (b.empty) return h('div', { class: 'note' }, `${b.issueKey} ${b.summary || ''}: no Done Contract yet.`);
  const t = b.tally;
  return h('article', { class: 'spec' },
    h('div', { class: 'kicker' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), `Promise spec · ${b.issueKey} · live from Jira`),
    h('h2', {}, b.summary || b.issueKey),
    h('p', { class: `headline${t.hollow ? ' bad' : ''}` }, b.headline),
    h('div', { class: 'tally' },
      t.proven ? h('span', { class: 'pill g' }, `${t.proven} proven`) : null,
      t.hollow ? h('span', { class: 'pill r' }, `${t.hollow} hollow`) : null,
      t.sworn ? h('span', { class: `pill${t.contradicted ? ' r' : ''}` }, `${t.contradicted} of ${t.sworn} agent claims contradicted`) : null,
      h('span', { class: 'pill' }, `${t.total} ${t.total === 1 ? 'promise' : 'promises'}`)),
    b.sentences.map(sentence),
    h('div', { class: 'foot' },
      h('span', { class: 'muted' }, `Every ruling comes from Foreman breaking the app. Checked ${ago(checkedAt)}.`),
      b.url ? h('a', { href: b.url, onclick: open(b.url) }, `Open ${b.issueKey} in Jira`) : null));
};

const root = document.getElementById('root');
(async () => {
  await view.theme?.enable?.().catch(() => {});
  try {
    const r = await invoke('spec');
    root.replaceChildren(...(r.needsConfig
      ? [h('div', { class: 'note' }, 'Edit this macro and enter one or more Jira work item keys, for example FMN-70. Each promise then shows here with the proof Foreman found.')]
      : r.blocks.map((b) => block(b, r.checkedAt))));
  } catch {
    root.replaceChildren(h('div', { class: 'note' }, 'The promise spec could not be loaded right now.'));
  }
})();
