import { createHash } from 'node:crypto';

// Same normalisation as foreman-demo-app/foreman/criteria.mjs, so job names and test headers match.
export const normalizeCriterionText = (text) => String(text || '').trim().replace(/\s+/g, ' ');
export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const criterionHash = (text) => sha256Hex(normalizeCriterionText(text));
