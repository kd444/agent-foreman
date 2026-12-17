import { createHash } from 'node:crypto';

// Same normalisation as foreman-demo-app/foreman/criteria.mjs, so job names and test headers match.
export const normalizeCriterionText = (text) => String(text || '').trim().replace(/\s+/g, ' ');
export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const criterionHash = (text) => sha256Hex(normalizeCriterionText(text));

/** The criterion id in a test's file name: tests/foreman/C5.spec.ts is C5's. The header inside the file has the last word. */
export const idOfPath = (path) => String(path || '').match(/(?:^|\/)(C\d+)\.spec\.[cm]?[jt]s$/)?.[1] || null;
