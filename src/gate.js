import api, { route } from '@forge/api';
import { loadContract } from './contract.js';
import { loadSettings } from './settings.js';
import { decideGate } from './gateLogic.js';

// The validator payload only carries the issue key/id (no assignee or labels), so in "agents-only"
// mode we read those fields as the app. The assignee object includes accountType ("app" for app users).
const readIssueFields = async (issueKey) => {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}?fields=assignee,labels`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status !== 200) throw new Error(`issue read HTTP ${res.status}`);
  return (await res.json()).fields || {};
};

export const validate = async (args, context) => {
  const started = Date.now();
  const issueKey = args?.issue?.key;
  const out = await decideGate(issueKey, { loadContract, loadSettings, readIssueFields });
  console.log(JSON.stringify({
    gate: 'done-contract',
    issueKey,
    result: out.result,
    why: out.why,
    proven: out.readiness?.proven,
    total: out.readiness?.total,
    ms: Date.now() - started,
    principal: context?.principal?.accountId || null,
    transition: args?.transition,
  }));
  return out.result ? { result: true } : { result: false, errorMessage: out.errorMessage };
};
