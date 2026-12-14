// Preview only: stands in for @forge/bridge so the Sworn spec renders on the proof strip's fixture
// data in a plain browser, through the same model as the real resolver (src/spec/model.js).
import { invoke as stripInvoke } from '../../polygraph/dev/fake-bridge.js';
import { specModel } from '../../../src/spec/model.js';

export const invoke = async (name) => {
  if (name !== 'spec') throw new Error(`no fixture for ${name}`);
  const strip = await stripInvoke('strip');
  return {
    checkedAt: new Date(Date.now() - 2 * 60000).toISOString(),
    blocks: [specModel({ issueKey: 'FMN-70', summary: 'Checkout: SAVE20 discount and plan line (fixture)', url: 'https://example.invalid/browse/FMN-70', lines: strip.lines })],
  };
};
export const view = { theme: { enable: async () => {} }, getContext: async () => ({}) };
export const router = { open: async () => {} };
