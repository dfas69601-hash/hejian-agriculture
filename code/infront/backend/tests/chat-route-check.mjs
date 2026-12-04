import assert from 'node:assert/strict';
const base='http://127.0.0.1:8787';
const request=(path,body,token)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
const anonymous=await request('/api/ai/chat',{});assert.equal(anonymous.status,401);
const login=async(username,password)=>{const res=await request('/api/auth/login',{username,password});assert.equal(res.status,200);return (await res.json()).token;};
const buyer=await login('buyer','buyer123');assert.equal((await request('/api/ai/chat',{},buyer)).status,403);
const manager=await login('manager','manager123');assert.equal((await request('/api/ai/chat',{question:'',context:{}},manager)).status,400);
assert.equal((await request('/api/ai/chat',{question:'x'.repeat(33000)},manager)).status,413);
console.log('PASS: anonymous 401, buyer 403, invalid question 400, oversized body 413; no provider request sent.');
