// The Done Contract panel, the sidebar summary and Proof Replay are separate frames on one Jira page,
// and each loads its own copy of the contract. When the panel changes something (an approval, a
// proof, a ruling), it says so here, and the other two load again. Without this an open Proof Replay
// kept saying HOLLOW after the item had been proven and moved to Done.
export const CHANGED = 'foreman-contract-changed';

// Telling the others is a courtesy: it must never break the action that just worked.
export const announce = async (events) => {
  try { await events.emit(CHANGED); } catch { /* they catch up on the next page load */ }
};

// Calls `reload` on every change. Returns a function that stops listening.
export const whenChanged = (events, reload) => {
  const sub = Promise.resolve().then(() => events.on(CHANGED, () => reload())).catch(() => null);
  return () => { sub.then((s) => s?.unsubscribe?.()).catch(() => {}); };
};
