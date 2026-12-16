// npm run attacks: the "Try to cheat Foreman" suite from a terminal, against the real CI runs of
// the demo repo (src/attacks.js). Exits 1 if any attack gets through. The Jira-only attack (a
// ticket the user can't see) runs from the admin page instead.
// No token needed: GitHub hides job logs from signed-out callers, so for those Foreman reads the
// copy of GitHub's real answers that ships with the app (src/verify/stored.js). Set GITHUB_TOKEN to
// read everything live.
import { runAttacks } from '../src/attacks.js';
import { ruleChangeRefusal } from '../src/actions.js';
import { withStoredRuns, unpackRecordings } from '../src/verify/stored.js';
import storedPacked from '../src/generated/demoGithub.js';

const runs = withStoredRuns(fetch, unpackRecordings(storedPacked));
const r = await runAttacks({ fetch: runs.fetch, githubToken: process.env.GITHUB_TOKEN || null, ruleChangeRefusal }, { skipJira: true });
for (const a of r.results) {
  const mark = a.skipped ? 'SKIP   ' : a.inconclusive ? 'NO RUN ' : a.blocked ? 'STOPPED' : 'GOT IN ';
  console.log(`${mark}  ${a.title}\n          ${a.got}`);
}
const skipped = r.results.filter((a) => a.skipped).length;
console.log(`\n${r.blocked} of ${r.total} attacks stopped${r.inconclusive ? `; ${r.inconclusive} couldn't run (GitHub unreachable or no access)` : ''}.`);
if (skipped) console.log(`${skipped} more needs a Jira site: run all ${r.results.length} from the app's Guided tour.`);
if (runs.stored()) console.log(`Some answers came from the stored copy of GitHub's real ones, recorded ${runs.stored().recordedAt.slice(0, 10)}. Set GITHUB_TOKEN to read them live.`);
process.exit(r.blocked === r.total && !r.inconclusive ? 0 : 1);
