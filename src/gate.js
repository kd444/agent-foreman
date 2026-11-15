import { loadContract, readiness } from './contract';

export const validate = async (args, context) => {
  const started = Date.now();
  const issueKey = args?.issue?.key;
  const contract = issueKey ? await loadContract(issueKey) : null;
  const r = readiness(contract);
  const ms = Date.now() - started;
  console.log(JSON.stringify({
    gate: 'done-contract',
    issueKey,
    ready: r.ready,
    proven: r.proven,
    total: r.total,
    ms,
    principal: context?.principal?.accountId || null,
    transition: args?.transition,
  }));
  if (r.ready) return { result: true };
  const parts = [];
  if (r.missing.length) parts.push(`no evidence: ${r.missing.map((c) => `${c.id} "${c.text}"`).join('; ')}`);
  if (r.stale.length) parts.push(`stale evidence (criterion changed): ${r.stale.map((c) => c.id).join(', ')}`);
  return {
    result: false,
    errorMessage: `Agent Foreman blocked Done: ${r.proven} of ${r.total} criteria proven. ${parts.join(' | ')}. Submit evidence in the Done Contract panel or with the submit-evidence tool.`,
  };
};
