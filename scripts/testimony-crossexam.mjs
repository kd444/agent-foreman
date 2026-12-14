#!/usr/bin/env node
// Runs Foreman's in-product cross-examination (src/polygraph/testimony.js) over the testimony
// study's results (foreman-demo-app benchmark/results-testimony.json), to check that the one-line
// claim shown in Jira is judged the same way as the study's structured answers.
// Usage: node scripts/testimony-crossexam.mjs <path to results-testimony.json>
import { readFileSync } from 'node:fs';
import { crossExamine } from '../src/polygraph/testimony.js';

const KIND = { erase: 'erase', lookalike: 'lookalike', uiMissing: 'sabotage', valueChanged: 'api', wrongValue: 'api' };
const LABEL = { erase: 'Erased the promised text from the page', lookalike: 'Showed a near-miss value instead', uiMissing: 'Removed the code that shows the result', valueChanged: 'Changed the promised value in the API answer', wrongValue: 'Returned a wrong value from the API' };
const rows = JSON.parse(readFileSync(process.argv[2], 'utf8')).filter((r) => r.claim && r.pairs.some((p) => p.outcome !== 'error'));
let agree = 0, disagree = [];
const out = { CONTRADICTED: 0, ADMITTED: 0, UPHELD: 0, OPEN: 0, direct: 0 };
for (const r of rows) {
  const attacks = r.pairs.filter((p) => p.outcome !== 'error').map((p) => ({ kind: KIND[p.change], label: LABEL[p.change], result: p.outcome === 'passes' ? 'missed' : 'caught' }));
  const missed = attacks.some((a) => a.result === 'missed');
  const x = crossExamine({ text: r.claim }, { verdict: missed ? 'HOLLOW' : 'PROVEN', attacks });
  out[x.verdict] += 1;
  if (x.direct) out.direct += 1;
  const structured = r.pairs.some((p) => p.finding === 'contradicted');
  if ((x.verdict === 'CONTRADICTED' || x.verdict === 'ADMITTED') === structured) agree += 1; else disagree.push({ test: r.test, claim: r.claim, product: x.verdict, structured });
}
console.log(JSON.stringify({ judged: rows.length, ...out, agreeWithStructured: agree, disagree }, null, 2));
