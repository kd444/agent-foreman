// Scheduled trigger: hourly check of every work item whose criteria depend on other repos.
import { sweepDependencies } from './contract.js';

export const driftSweep = async () => {
  const r = await sweepDependencies();
  const changed = r.results.filter((x) => x.changed?.length);
  console.log(`dependency sweep: ${r.checked} checked, ${changed.length} changed`);
  return r;
};
