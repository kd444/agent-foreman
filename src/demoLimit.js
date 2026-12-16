// "Load demo" creates seven work items that the hourly sweep then re-reads, so one site may load it
// only a few times a day. The slot is taken before the 20-second load starts, so clicking again while
// it runs counts too. A load that created nothing gives its slot back.
export const DEMO_LOADS_PER_DAY = 5;
export const DEMO_LOADS_KEY = 'demo-loads';

const today = (now) => now().toISOString().slice(0, 10);

const usedToday = async (store, now) => {
  const rec = await store.get(DEMO_LOADS_KEY);
  return rec?.day === today(now) ? Number(rec.count) || 0 : 0;
};

export const withDemoLimit = async (load, { store, now = () => new Date() }) => {
  const used = await usedToday(store, now);
  if (used >= DEMO_LOADS_PER_DAY) {
    return {
      ok: false,
      limited: true,
      error: `This site has loaded the demo ${DEMO_LOADS_PER_DAY} times today, which is the daily limit. The demo items already loaded still work. You can load a fresh set after midnight UTC.`,
    };
  }
  await store.set(DEMO_LOADS_KEY, { day: today(now), count: used + 1 });
  // If load() throws, it may already have created items, so the slot stays used.
  const res = await load();
  if (!res?.keys?.length) {
    const n = await usedToday(store, now);
    if (n > 0) await store.set(DEMO_LOADS_KEY, { day: today(now), count: n - 1 });
  }
  return res;
};
