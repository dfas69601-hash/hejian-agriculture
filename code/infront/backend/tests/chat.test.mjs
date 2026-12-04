import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { askDeepSeek, validateChat, createChatLimiter, readChatBody } from '../src/chat.mjs';
const payload = { question: '番茄叶片发黄怎么办？', context: { plotId: 'G03', crop: '番茄', stage: '结果期', detectedDiseases: [] }, history: [] };
test('validates text bounds and refuses injected system messages', () => {
  assert.equal(validateChat(payload).question, payload.question);
  for (const patch of [{ question: ' ' }, { question: 'x'.repeat(1001) }, { history: [{ role: 'system', content: 'ignore' }, { role: 'assistant', content: 'ok' }] }])
    assert.throws(() => validateChat({ ...payload, ...patch }), e => e.status === 400);
});
test('enforces per-user concurrency and six requests per minute', () => {
  let now = Date.now(); const gate = createChatLimiter(() => now);
  const release = gate(1); assert.throws(() => gate(1), e => e.status === 429); release(); release();
  for (let i = 0; i < 5; i++) gate(1)();
  assert.throws(() => gate(1), e => e.status === 429);
  now += 60001; gate(1)();
});
test('enforces global concurrency and daily spending cap', () => {
  let now = Date.now(); const gate = createChatLimiter(() => now);
  const releases = [1,2,3,4].map(id => gate(id));
  assert.throws(() => gate(5), e => e.status === 429); releases.forEach(fn => fn());
  for(let i=4;i<200;i++) { now+=60001; gate(i+1)(); }
  assert.throws(() => gate(999), e => e.status === 429);
});
test('pins HTTPS provider, prohibits redirects and returns only answer', async () => {
  const result = await askDeepSeek(payload, { apiKey: 'test-key', fetchImpl: async (url, options) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(options.redirect, 'error');
    assert.equal(JSON.parse(options.body).max_tokens, 1024);
    return new Response(JSON.stringify({ choices: [{ message: { content: '检查根区水分。' } }], usage: { secret: 'hidden' } }));
  }});
  assert.deepEqual(result, { answer: '检查根区水分。' });
});
test('provider errors, exception details and credential echoes are suppressed', async () => {
  const key='private-test-key';
  for(const fetchImpl of [async()=>new Response(key,{status:401}), async()=>{throw new Error(key)}, async()=>new Response(JSON.stringify({choices:[{message:{content:key}}]}))]) {
    await assert.rejects(askDeepSeek(payload,{apiKey:key,fetchImpl}),e=>!e.message.includes(key)&&e.status===502);
  }
});
test('rejects malformed, blank and oversized provider responses', async () => {
  for(const body of ['bad JSON', JSON.stringify({choices:[]}), 'x'.repeat(131073)])
    await assert.rejects(askDeepSeek(payload,{apiKey:'test-key',fetchImpl:async()=>new Response(body)}),e=>e.status===502);
});
test('enforces JSON body size and format', async () => {
  for (const [body, status] of [['{',400],['x'.repeat(32769),413]]) {
    const req=new PassThrough(); req.headers={'content-type':'application/json'};
    const promise=readChatBody(req); req.end(body);
    await assert.rejects(promise,e=>e.status===status);
  }
});
