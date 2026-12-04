import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOverviewCache } from '../src/cloud-cache.mjs';
test('cache miss writes TTL and next request hits without loading', async () => {
  let saved, loads = 0;
  const cache = createOverviewCache({ isReady: true, get: async () => saved,
    set: async (key, value, opts) => { assert.equal(opts.EX, 15); saved = value; } });
  const load = () => { loads++; return { items: [1] }; };
  assert.equal((await cache('user:1', load)).cache, 'miss');
  assert.equal((await cache('user:1', load)).cache, 'hit');
  assert.equal(loads, 1);
});
test('offline, invalid data and hung Redis fall back to source', async () => {
  for (const client of [undefined, {isReady:false}, {isReady:true,get:async()=>'{bad'},
    {isReady:true,get:()=>new Promise(()=>{})}]) {
    const result = await createOverviewCache(client,{timeoutMs:10})('x',()=>({items:[2]}));
    assert.deepEqual(result.items,[2]); assert.notEqual(result.cache,'hit');
  }
});
