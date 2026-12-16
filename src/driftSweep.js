// Scheduled trigger: hourly check of every work item whose criteria depend on other repos.
import { sweepDependencies, sweepCiProofs } from './contract.js';

export const driftSweep = async () => {
  const r = await sweepDependencies();
  const changed = r.results.filter((x) => x.changed?.length);
  console.log(`dependency sweep: ${r.checked} checked, ${changed.length} changed`);
  return r;
};

// Scheduled trigger, every five minutes: new Foreman Verify runs on approved tests' repos become
// verdicts on their Jira items (src/ciSweep.js).
export const ciSweep = async () => {
  const r = await sweepCiProofs();
  console.log(`ci sweep: ${r.opened || 0} opened, ${r.checked} checked, ${r.adopted.length} adopted, ${r.errors.length} errors${r.budgetSpent ? ', budget spent' : ''}`);
  const kinds = [...new Set(r.errors.map((e) => e.error))].slice(0, 3);
  if (kinds.length) console.warn(`ci sweep errors: ${kinds.join(' | ')}`);
  return r;
};
