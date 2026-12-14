// Pure workflow-rule logic for the Done gate (no Forge imports, so it is unit-tested).
//
// Two rules go on every transition into a Done-category status:
// - the validator (foreman-done-gate): the enforcement layer. It reads KVS and refuses the
//   transition on every route (board drag, REST, Rovo, MCP). Fails closed.
// - the condition (foreman-done-visible): the UX layer. A Jira expression over the issue property
//   "foreman" hides the Done transition until every criterion is PROVEN. It is cheap and can be
//   spoofed by anyone who can write issue properties, which is why the validator stays.

export const GATE_MODULE = 'foreman-done-gate';
export const CONDITION_MODULE = 'foreman-done-visible';
export const VALIDATOR_RULE = 'forge:expression-validator';
export const CONDITION_RULE = 'forge:expression-condition';

// ari:cloud:ecosystem::extension/<appId>/<envId>/static/<module>
export const extensionKey = (appAri, environmentAri, moduleKey) => {
  const appId = String(appAri).split('/').pop();
  const envId = String(environmentAri).split('/').pop();
  return `ari:cloud:ecosystem::extension/${appId}/${envId}/static/${moduleKey}`;
};

const keyOf = (rule) => rule?.parameters?.key || '';

/** What the condition's expression reads as `config` (see manifest.yml). */
export const conditionConfig = (policy = {}) => (policy.mode === 'agents-only'
  ? { agentsOnly: true, agentLabel: policy.agentLabel || 'ai-agent' }
  : { agentsOnly: false });

// Conditions in the workflows API are a tree: { operation: 'ALL'|'ANY', conditions: [], conditionGroups: [] }.
const ourConditions = (root, key) => (root?.conditions || []).filter((c) => keyOf(c) === key);

/** Every condition rule anywhere in the tree (to tell whether ours is attached). */
export const allConditions = (root) => (root ? [...(root.conditions || []), ...(root.conditionGroups || []).flatMap(allConditions)] : []);

const withoutOurs = (root, key) => {
  if (!root) return root;
  return {
    ...root,
    conditions: (root.conditions || []).filter((c) => keyOf(c) !== key),
    conditionGroups: (root.conditionGroups || []).map((g) => withoutOurs(g, key)),
  };
};

// Adds our condition so it is ANDed with whatever is there. An existing ANY group is wrapped,
// never joined: joining an OR would let any other condition show Done.
const withOurs = (root, rule) => {
  if (!root || (!(root.conditions || []).length && !(root.conditionGroups || []).length)) {
    return { operation: 'ALL', conditions: [rule], conditionGroups: [] };
  }
  if (root.operation === 'ALL') return { ...root, conditions: [...(root.conditions || []), rule] };
  return { operation: 'ALL', conditions: [rule], conditionGroups: [root] };
};

/**
 * One transition, attached or detached. Returns { transition, touched }.
 * opts: { mode: 'attach'|'detach', isDone, validatorKey, conditionKey, config, newId }
 * With conditionKey null only the validator is managed (older callers).
 * hideDone false: attach removes our condition instead of adding it, so Done stays visible and the
 * validator's refusal message is what people see.
 */
export const patchTransition = (t, { mode, isDone, validatorKey, conditionKey = null, config = {}, newId = () => 'id', hideDone = true }) => {
  const validators = t.validators || [];
  const hasValidator = validators.some((v) => keyOf(v) === validatorKey);
  const conds = conditionKey ? allConditions(t.conditions).filter((c) => keyOf(c) === conditionKey) : [];
  const cfg = JSON.stringify(config);
  if (mode === 'detach') {
    if (!hasValidator && !conds.length) return { transition: t, touched: 0 };
    const next = { ...t, validators: validators.filter((v) => keyOf(v) !== validatorKey) };
    if (conds.length) next.conditions = withoutOurs(t.conditions, conditionKey);
    return { transition: next, touched: 1 };
  }
  if (!isDone) return { transition: t, touched: 0 };
  let next = t;
  let touched = 0;
  if (!hasValidator) {
    next = {
      ...next,
      validators: [...validators, { ruleKey: VALIDATOR_RULE, parameters: { key: validatorKey, config: '{}', id: newId(), disabled: 'false', tag: '' } }],
    };
    touched = 1;
  }
  if (conditionKey && !hideDone) {
    if (conds.length) {
      next = { ...next, conditions: withoutOurs(t.conditions, conditionKey) };
      touched = 1;
    }
  } else if (conditionKey) {
    const current = ourConditions(t.conditions, conditionKey);
    const upToDate = current.length === 1 && conds.length === 1 && current[0].parameters?.config === cfg;
    if (!upToDate) {
      const rule = { ruleKey: CONDITION_RULE, parameters: { key: conditionKey, config: cfg, id: newId() } };
      next = { ...next, conditions: withOurs(withoutOurs(t.conditions, conditionKey), rule) };
      touched = 1;
    }
  }
  return { transition: next, touched };
};

/** A Done transition's gate state, for the admin page and B5's ungated-Done check. */
export const describeTransition = (t, { validatorKey, conditionKey }) => ({
  id: t.id,
  name: t.name,
  gated: (t.validators || []).some((v) => keyOf(v) === validatorKey),
  hidden: allConditions(t.conditions).some((c) => keyOf(c) === conditionKey),
});
