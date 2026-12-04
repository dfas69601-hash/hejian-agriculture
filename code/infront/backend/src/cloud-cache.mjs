// Optional Huawei DCS non-cluster Redis cache. SQLite remains authoritative.
export function createOverviewCache(client, { timeoutMs = 1500 } = {}) {
  async function bounded(operation) {
    let timer;
    try {
      return await Promise.race([operation(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('cache timeout')), timeoutMs);
      })]);
    } finally { clearTimeout(timer); }
  }
  return async function overview(key, loader) {
    if (!client?.isReady) return { ...await loader(), cache: client ? 'unavailable' : 'disabled' };
    try {
      const cached = await bounded(() => client.get(key));
      if (cached) return { ...JSON.parse(cached), cache: 'hit' };
    } catch { return { ...await loader(), cache: 'unavailable' }; }
    const value = await loader();
    try {
      await bounded(() => client.set(key, JSON.stringify(value), { EX: 15 }));
      return { ...value, cache: 'miss' };
    } catch { return { ...value, cache: 'unavailable' }; }
  };
}
let client;
if (process.env.REDIS_URL) {
  const { createClient } = await import('redis');
  client = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true,
    socket: { connectTimeout: 1500, reconnectStrategy: retries => Math.min(500 + retries * 500, 10000) } });
  client.on('error', () => {});
  client.connect().catch(() => {});
}
export const cachedOverview = createOverviewCache(client);
export function cacheStatus() { return !client ? 'disabled' : client.isReady ? 'connected' : 'unavailable'; }
