// Resolver for the Done Contract issue panel.
import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { loadContract, readiness, createContract, addEvidence, editCriterion, addCriterion, reverifyEvidence, approveTest } from '../contract.js';
import { makeIssueGraph } from '../graph.js';
import { currentApproval } from '../verify/github.js';
import { criterionHash } from '../verify/hash.js';
import { loadSettings } from '../settings.js';
import { templateForIssueType } from '../settingsModel.js';
import { ruleOf, criterionState, verificationStatus, verificationReason } from '../readiness.js';

const resolver = new Resolver();

const issueOf = (context) => context?.extension?.issue || {};
const actorOf = (context) => ({ accountId: context?.accountId || null, via: 'panel' });

// Storage is written as the app, so check the user may edit this work item before any write.
const canEdit = async (issueKey) => {
  const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=EDIT_ISSUES`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status !== 200) return false;
  return Boolean((await res.json()).permissions?.EDIT_ISSUES?.havePermission);
};

const writer = (fn) => async ({ payload, context }) => {
  const issueKey = issueOf(context).key;
  if (!issueKey) return { error: 'No work item in context.' };
  try {
    if (!(await canEdit(issueKey))) return { error: 'You need edit permission on this work item.' };
    return await fn(issueKey, payload || {}, actorOf(context), context);
  } catch (e) {
    console.error('panel resolver error', e);
    return { error: String(e?.message || e).slice(0, 200) };
  }
};

resolver.define('getContract', async ({ context }) => {
  const issue = issueOf(context);
  const contract = issue.key ? await loadContract(issue.key) : null;
  const out = { issueKey: issue.key, issueType: issue.type || null, contract, readiness: readiness(contract) };
  if (contract) {
    out.rows = contract.criteria.map((c) => {
      const ev = contract.evidence[c.id] || null;
      return {
        ...c,
        proofRule: ruleOf(c),
        evidence: ev,
        state: criterionState(c, ev),
        verification: verificationStatus(c, ev),
        verificationReason: verificationReason(c, ev),
        approvedTest: currentApproval(c),
        hash12: criterionHash(c.text).slice(0, 12),
      };
    });
  }
  if (!contract) {
    const settings = await loadSettings();
    out.templates = settings.templates;
    out.suggestedTemplateId = templateForIssueType(settings.templates, issue.type)?.id || settings.templates[0]?.id || null;
  }
  return out;
});

resolver.define('createContract', writer((key, p, actor) => createContract(key, p.criteria, actor, p.templateId || null)));
// Teamwork Graph (linked-* rules) only works as the user, which a resolver call is.
const graphFor = (key, context) => ({ graph: makeIssueGraph(context?.cloudId, key) });

resolver.define('submitEvidence', writer((key, p, actor, context) =>
  addEvidence(key, String(p.criterionId || '').toUpperCase(), { url: p.url?.trim() || null, text: p.text?.trim() || null }, actor, graphFor(key, context))));
resolver.define('editCriterion', writer((key, p, actor) =>
  editCriterion(key, String(p.criterionId || '').toUpperCase(), { text: p.text, proofRule: p.proofRule }, actor)));
resolver.define('addCriterion', writer((key, p, actor) => addCriterion(key, { text: p.text, proofRule: p.proofRule }, actor)));
resolver.define('reverify', writer((key, p, actor, context) =>
  reverifyEvidence(key, String(p.criterionId || '').toUpperCase(), actor, graphFor(key, context))));
resolver.define('approveTest', writer((key, p, actor) =>
  approveTest(key, String(p.criterionId || '').toUpperCase(), { repo: p.repo, path: p.path, ref: p.ref }, actor)));

export const handler = resolver.getDefinitions();
