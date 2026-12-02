// npm run attacks: the "Try to cheat Foreman" suite from a terminal, against the real CI runs of
// the demo repo (src/attacks.js). Exits 1 if any attack gets through. The Jira-only attack (a
// ticket the user can't see) runs from the admin page instead.
// Set GITHUB_TOKEN if the demo repo is private.
import { runAttacks } from '../src/attacks.js';
import { ruleChangeRefusal } from '../src/actions.js';

const r = await runAttacks({ fetch, githubToken: process.env.GITHUB_TOKEN || null, ruleChangeRefusal }, { skipJira: true });
for (const a of r.results) {
  const mark = a.skipped ? 'SKIP   ' : a.inconclusive ? 'NO RUN ' : a.blocked ? 'BLOCKED' : 'GOT IN ';
  console.log(`${mark}  ${a.title}\n          ${a.got}`);
}
console.log(`\n${r.blocked} of ${r.total} attacks blocked${r.inconclusive ? `; ${r.inconclusive} couldn't run (GitHub unreachable or no access)` : ''}.`);
process.exit(r.blocked === r.total && !r.inconclusive ? 0 : 1);
