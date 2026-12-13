// Hour-1 spike: minimal polygraph strip (Custom UI). One pen per oath line; a broken oath gets a
// spike and a stamp. Also shows the result of the server-side RS256 JWT probe.
import { invoke } from '@forge/bridge';

const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}, text) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  return n;
};

// Deterministic jitter so the needle looks hand-drawn but renders the same each time.
const jitter = (seed, i) => Math.sin(seed * 12.9898 + i * 78.233) * 2.2;

const drawStrip = (oaths) => {
  const W = 640, ROW = 46, TOP = 14, H = TOP + oaths.length * ROW + 8;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', role: 'img', 'aria-label': 'Polygraph strip' });
  svg.appendChild(el('rect', { x: 0, y: 0, width: W, height: H, fill: '#fbf8ef', stroke: '#d8d2bf' }));
  for (let x = 0; x <= W; x += 20) svg.appendChild(el('line', { x1: x, y1: 0, x2: x, y2: H, stroke: '#ece6d3', 'stroke-width': 1 }));

  oaths.forEach((o, r) => {
    const base = TOP + r * ROW + ROW / 2;
    const x0 = 210, x1 = W - 12, spikeAt = x0 + (x1 - x0) * 0.62;
    svg.appendChild(el('text', { x: 10, y: base - 6, 'font-size': 11, 'font-family': 'ui-monospace, Menlo, monospace', fill: '#5e5a4f' }, o.id));
    svg.appendChild(el('text', { x: 10, y: base + 9, 'font-size': 10.5, 'font-family': 'system-ui, sans-serif', fill: '#2b2a26' }, o.text.length > 34 ? o.text.slice(0, 33) + '…' : o.text));
    svg.appendChild(el('line', { x1: x0, y1: base, x2: x1, y2: base, stroke: '#e2dcc8', 'stroke-dasharray': '2 3' }));
    let d = `M ${x0} ${base}`;
    for (let x = x0 + 6, i = 0; x <= x1; x += 6, i++) {
      let y = base + jitter(r + 1, i);
      if (o.broken && Math.abs(x - spikeAt) < 18) {
        const t = (x - spikeAt) / 6; // -3..3
        y = base + [0, 9, -17, 19, -15, 8, 0][Math.round(t) + 3];
      }
      d += ` L ${x} ${y.toFixed(1)}`;
    }
    svg.appendChild(el('path', { d, fill: 'none', stroke: o.broken ? '#c9372c' : '#1d4ed8', 'stroke-width': o.broken ? 1.8 : 1.4, 'stroke-linejoin': 'round' }));
    if (o.broken) {
      const g = el('g', { transform: `rotate(-8 ${spikeAt + 70} ${base})` });
      g.appendChild(el('rect', { x: spikeAt + 22, y: base - 13, width: 104, height: 24, rx: 3, fill: 'none', stroke: '#c9372c', 'stroke-width': 2 }));
      g.appendChild(el('text', { x: spikeAt + 74, y: base + 4, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, 'letter-spacing': 1.5, 'font-family': 'ui-monospace, Menlo, monospace', fill: '#c9372c' }, 'OATH BROKEN'));
      svg.appendChild(g);
    }
  });
  return svg;
};

const main = async () => {
  const root = document.getElementById('root');
  const status = document.getElementById('status');
  try {
    const { issueKey, oaths } = await invoke('oaths');
    root.replaceChildren(drawStrip(oaths));
    document.getElementById('title').textContent = `Polygraph · ${issueKey || ''} · ${oaths.filter((o) => o.broken).length} of ${oaths.length} oaths broken`;
  } catch (e) {
    root.textContent = `strip failed: ${e && e.message}`;
  }
  try {
    const p = await invoke('jwtProbe');
    status.textContent = p.ok
      ? `JWT probe: RS256 signed + verified in Forge (${p.node}, ${p.arch}, ${p.ms} ms) · key ${p.pubFingerprint.slice(0, 12)}…`
      : `JWT probe FAILED: ${p.error || 'verify false'}`;
    status.className = p.ok ? 'ok' : 'bad';
  } catch (e) {
    status.textContent = `JWT probe error: ${e && e.message}`;
    status.className = 'bad';
  }
};
main();
