// Pure settings model: defaults + validation. Stored in KVS at `settings:site` by src/settings.js.
import { DEFAULT_POLICY, normalizePolicy } from './policy.js';
import { PROOF_RULES, DEFAULT_RULE } from './readiness.js';

export const DEFAULT_TEMPLATES = [
  {
    id: 'story',
    name: 'Story (default)',
    issueType: 'Story',
    criteria: [
      { text: 'Acceptance criteria met and demoed to the reporter', proofRule: 'text' },
      { text: 'Code merged through a reviewed pull request', proofRule: 'pr-merged' },
      // The one line Foreman can attack: it quotes what the user sees. Edit it to the ticket's promise.
      { text: "After the change, the page reads 'Saved' (edit: quote the exact text your users should see)", proofRule: 'build-green' },
      { text: 'User-facing docs or release notes updated', proofRule: 'doc-link' },
    ],
  },
  {
    id: 'bug',
    name: 'Bug (default)',
    issueType: 'Bug',
    criteria: [
      { text: 'Root cause explained in plain words', proofRule: 'text' },
      { text: 'Fix merged through a reviewed pull request', proofRule: 'pr-merged' },
      { text: "The bug's symptom is gone: the page reads 'Order total $80.00' (edit: quote the exact text or `JSON value` that was wrong)", proofRule: 'build-green' },
    ],
  },
];

export const DEFAULT_VOICE = {
  name: 'Foreman',
  wakeWord: 'Foreman',
  language: 'en',
  style: 'short',
  speakOnlyWhenAddressed: true,
};

const str = (v, fallback, max = 60) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback);

export const normalizeVoice = (v = {}) => ({
  name: str(v.name, DEFAULT_VOICE.name),
  wakeWord: str(v.wakeWord, DEFAULT_VOICE.wakeWord),
  language: str(v.language, DEFAULT_VOICE.language, 10),
  style: v.style === 'chatty' ? 'chatty' : 'short',
  speakOnlyWhenAddressed: v.speakOnlyWhenAddressed !== false,
});

export const normalizeTemplates = (list) => {
  if (!Array.isArray(list)) return DEFAULT_TEMPLATES;
  return list
    .map((t, i) => ({
      id: str(t?.id, `t${i + 1}`, 40).replace(/[^\w-]/g, '-'),
      name: str(t?.name, `Template ${i + 1}`, 80),
      issueType: str(t?.issueType, '', 60),
      criteria: (Array.isArray(t?.criteria) ? t.criteria : [])
        .map((c) => ({ text: str(c?.text, '', 300), proofRule: PROOF_RULES.includes(c?.proofRule) ? c.proofRule : DEFAULT_RULE }))
        .filter((c) => c.text),
    }))
    .filter((t) => t.criteria.length > 0)
    .slice(0, 20);
};

export const normalizeSettings = (s = {}) => ({
  policy: normalizePolicy(s.policy || DEFAULT_POLICY),
  templates: normalizeTemplates(s.templates),
  voice: normalizeVoice(s.voice),
  updatedAt: s.updatedAt || null,
  updatedBy: s.updatedBy || null,
});

// Apply a partial update ({ policy } / { templates } / { voice }) to current settings.
export const mergeSettings = (current, patch = {}) =>
  normalizeSettings({
    ...current,
    ...(patch.policy ? { policy: { ...current.policy, ...patch.policy } } : {}),
    ...(patch.templates ? { templates: patch.templates } : {}),
    ...(patch.voice ? { voice: { ...current.voice, ...patch.voice } } : {}),
  });

// Pick the template that matches an issue type name (case-insensitive), else the first one.
export const templateForIssueType = (templates, issueTypeName) =>
  templates.find((t) => t.issueType && t.issueType.toLowerCase() === String(issueTypeName || '').toLowerCase()) || null;

// What voice agents / MCP clients may read. No secrets live in settings, but keep this explicit.
export const publicSettings = (s) => ({
  voice: s.voice,
  policy: { mode: s.policy.mode, agentLabel: s.policy.agentLabel },
  proofRules: PROOF_RULES,
});
