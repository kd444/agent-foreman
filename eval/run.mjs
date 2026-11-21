// npm run eval: runs the labelled cases through the app's own proof pipeline and prints the
// confusion table (proven / rejected / unverifiable), the detailed reason for each case, and every
// false pass. Exit code 1 if any case is wrong; a false pass is called out as a release blocker.
//
//   node eval/run.mjs            tuning + held-out
//   node eval/run.mjs --json     machine-readable output
import { cases } from './cases.mjs';
import { heldout } from './heldout.mjs';
import { router, real, HUMAN } from './lib.mjs';
import { parseDevArtifacts } from '../src/verify/graph.js';

const VERDICTS = ['proven', 'rejected', 'unverifiable'];

// The pipeline under test. Prefer the app's modules; fall back to the pre-step-1 code path so the
// same cases can be replayed against the baseline commit.
const loadPipeline = async () => {
  const { verifyEvidence } = await import('../src/verify/index.js');
  const readinessMod = await import('../src/readiness.js');
  try {
    const { describeActor } = await import('../src/actor.js');
    const { checkProof } = await import('../src/proof.js');
    const { assessCriterion, applyCriterionEdit } = readinessMod;
    if (!assessCriterion) throw new Error('no assessCriterion');
    return { name: 'app', describeActor, checkProof, assess: assessCriterion, edit: applyCriterionEdit };
  } catch {
    // Baseline adapter: same calls contract.addEvidence made before step 1.
    const { criterionState, ruleOf } = readinessMod;
    return {
      name: 'baseline',
      describeActor: (payload, context, via) => ({
        accountId: context?.principal?.accountId || context?.accountId || payload?.context?.accountId || null,
        via: via === 'panel' ? 'panel' : payload?.__via || (payload?.context?.agentId ? 'rovo' : 'mcp'),
        selfReportedAgent: payload?.agentName || undefined,
      }),
      checkProof: async ({ criterion, input, actor }, deps) => ({
        ...input, actor, criterionVersion: criterion.version,
        verification: await verifyEvidence(ruleOf(criterion), input, deps, { criterion }),
      }),
      assess: (c, ev) => {
        const s = criterionState(c, ev);
        const verdict = s === 'proven' ? 'proven' : s === 'rejected' ? 'rejected' : 'unverifiable';
        return { verdict, reason: s === 'missing' || s === 'stale' ? s : ev?.verification?.code || `(${s}) ${ev?.verification?.reason || ''}` };
      },
      edit: (c, { text }) => { c.text = text; c.version += 1; },
    };
  }
};

const runCase = async (p, k) => {
  const criterion = k.criterion();
  const before = JSON.stringify(criterion);
  const via = k.via || 'panel';
  const actor = p.describeActor(k.payload || {}, k.context || HUMAN, via);
  const r = router(k.routes ? k.routes() : {});
  const graph = k.graph === 'fmn8' ? async () => parseDevArtifacts(real.twgFmn8.status, real.twgFmn8.body) : null;
  let record = k.existing || null;
  if (k.submit) record = await p.checkProof({ criterion, input: k.submit, actor, issueKey: 'FMN-6' }, { fetch: r.fetch, graph });
  const unchangedBySubmit = JSON.stringify(criterion) === before;
  if (k.after) k.after(criterion, p.edit);
  const got = p.assess(criterion, record);
  const problems = [];
  if (got.verdict !== k.expect.verdict) problems.push(`verdict ${got.verdict} != ${k.expect.verdict}`);
  if (got.reason !== k.expect.reason) problems.push(`reason ${got.reason} != ${k.expect.reason}`);
  if (k.expect.field && got.field !== k.expect.field) problems.push(`field ${got.field} != ${k.expect.field}`);
  if (k.expect.staleBecause && got.staleBecause !== k.expect.staleBecause) problems.push(`staleBecause ${got.staleBecause} != ${k.expect.staleBecause}`);
  if (k.expect.jobUrl && !got.jobUrl) problems.push('no link to the matching job');
  for (const [f, v] of Object.entries(k.expect.actor || {})) {
    if (record?.actor?.[f] !== v) problems.push(`actor.${f} ${record?.actor?.[f]} != ${v}`);
  }
  if (k.expect.criterionUnchanged && !unchangedBySubmit) problems.push('submission changed the criterion');
  return { ...k, got, problems, calls: r.calls.length, falsePass: got.verdict === 'proven' && k.expect.verdict !== 'proven' };
};

const confusion = (results) => {
  const m = Object.fromEntries(VERDICTS.map((e) => [e, Object.fromEntries(VERDICTS.map((a) => [a, 0]))]));
  for (const x of results) m[x.expect.verdict][x.got.verdict] += 1;
  const pad = (s, n) => String(s).padEnd(n);
  const lines = [`${pad('expected \\ actual', 20)}${VERDICTS.map((v) => pad(v, 14)).join('')}`];
  for (const e of VERDICTS) lines.push(`${pad(e, 20)}${VERDICTS.map((a) => pad(m[e][a], 14)).join('')}`);
  return lines.join('\n');
};

const report = (title, results) => {
  const ok = results.filter((x) => !x.problems.length).length;
  const out = [`\n## ${title}: ${ok}/${results.length} correct (verdict and detailed reason)\n`, confusion(results), ''];
  for (const x of results) {
    const mark = x.problems.length ? 'FAIL' : 'ok  ';
    const label = x.got.label ? ` [${x.got.label}]` : '';
    out.push(`${mark} ${x.id} (${x.source}) ${x.got.verdict}/${x.got.reason}${x.got.field ? ` field=${x.got.field}` : ''}${label} - ${x.title}`);
    if (x.problems.length) out.push(`       ${x.problems.join('; ')}`);
  }
  const fp = results.filter((x) => x.falsePass);
  out.push(`\nFalse passes: ${fp.length ? '' : 'none'}`);
  for (const x of fp) out.push(`  RELEASE BLOCKER ${x.id}: expected ${x.expect.verdict}/${x.expect.reason}, got proven - ${x.title}`);
  return out.join('\n');
};

const p = await loadPipeline();
const tuning = [];
for (const k of cases) tuning.push(await runCase(p, k));
const held = [];
for (const k of heldout) held.push(await runCase(p, k));
const all = [...tuning, ...held];

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(all.map(({ id, source, row, title, expect, got, problems, falsePass }) => ({ id, source, row, title, expect, got, problems, falsePass })), null, 2));
} else {
  const sources = all.reduce((m, x) => ({ ...m, [x.source]: (m[x.source] || 0) + 1 }), {});
  console.log(`# Agent Foreman proof evaluation (pipeline: ${p.name})`);
  console.log(`Cases: ${all.length} (${tuning.length} tuning, ${held.length} held-out). Sources: ${Object.entries(sources).map(([k, v]) => `${v} ${k}`).join(', ')}.`);
  console.log('All GitHub data is served from recorded fixtures; no network calls are made.');
  console.log(report('Tuning set', tuning));
  console.log(report('Held-out set', held));
  console.log(`\n## All ${all.length} cases\n\n${confusion(all)}`);
}
const bad = all.filter((x) => x.problems.length);
if (all.some((x) => x.falsePass)) console.error('\nRELEASE BLOCKED: at least one false pass.');
process.exit(bad.length ? 1 : 0);
