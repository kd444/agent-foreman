import { kvs } from '@forge/kvs';
import { normalizeSettings, mergeSettings } from './settingsModel.js';

const SITE_KEY = 'settings:site';
const projectKey = (key) => `settings:project:${String(key).toUpperCase()}`;

export const loadSettings = async () => normalizeSettings((await kvs.get(SITE_KEY)) || {});

export const saveSettings = async (patch, accountId) => {
  const next = mergeSettings(await loadSettings(), patch);
  next.updatedAt = new Date().toISOString();
  next.updatedBy = accountId || null;
  await kvs.set(SITE_KEY, next);
  return next;
};

// Per-project record of what the admin page did (protected workflows etc.).
export const loadProjectSettings = async (key) => (await kvs.get(projectKey(key))) || null;
export const saveProjectSettings = async (key, value) => {
  await kvs.set(projectKey(key), { ...value, updatedAt: new Date().toISOString() });
};
