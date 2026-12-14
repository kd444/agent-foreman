import api, { route } from '@forge/api';
import { loadContract, publishSearchState } from './contract.js';
import { loadSettings, loadProjectSettings } from './settings.js';
import { decideGate } from './gateLogic.js';
import { recordEvent } from './passport.js';
import { recordActivity } from './activity.js';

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
  const out = await decideGate(issueKey, { loadContract, loadSettings, readIssueFields, loadProjectSettings, restoreMirror: publishSearchState });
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
    mirrorRestored: out.mirrorRestored ?? null,
  }));
  await recordActivity(issueKey, {
    tool: 'move to Done',
    via: 'gate',
    accountId: context?.principal?.accountId || null,
    outcome: out.result ? 'allowed' : `refused: ${String(out.errorMessage || '').replace(/ See Done Contract panel\.?$/, '')}`,
  });
  if (!out.result) await recordEvent(issueKey, 'done-refused', { note: String(out.errorMessage || '').replace(/ See Done Contract panel\.?$/, '').slice(0, 120) || null });
  if (!out.result && (out.readiness?.awaitingMerge || []).length) await recordEvent(issueKey, 'merge-refused', { note: out.readiness.awaitingMerge.map((c) => c.id).join(', ') });
  return out.result ? { result: true } : { result: false, errorMessage: out.errorMessage };
};
