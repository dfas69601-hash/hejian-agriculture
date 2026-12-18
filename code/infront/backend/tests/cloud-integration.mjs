import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const port=Number(process.env.TEST_PORT || 18879);
// Only explicitly supplied disposable databases may receive seeded test data.
const databaseUrl=process.env.TEST_DATABASE_URL || '';
if(databaseUrl){
 const target=new URL(databaseUrl);
 assert.ok(['mysql:','mysqls:'].includes(target.protocol) && /_test$/.test(target.pathname), 'TEST_DATABASE_URL must name a disposable MySQL database ending in _test');
}
const dir=mkdtempSync(path.join(tmpdir(),'agri-integration-'));
const child=spawn(process.execPath,['src/server.mjs'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env:{...process.env,DATABASE_URL:databaseUrl,AGRI_DATA_DIR:dir,PORT:String(port),HOST:'127.0.0.1',NODE_ENV:'production',DEEPSEEK_API_KEY:'',DEVICE_TOKEN:''},stdio:['ignore','ignore','pipe']});
let stderr='';
child.stderr.setEncoding('utf8');
child.stderr.on('data',chunk=>{stderr+=chunk});
const base=`http://127.0.0.1:${port}`;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
try {
 let health;
 for(let i=0;i<100;i++){if(child.exitCode!==null)break;try{health=await (await fetch(base+'/api/health')).json();if(health.ok && (!process.env.REDIS_URL || health.cache==='connected'))break}catch{}await pause(200)}
 assert.ok(health?.ok,'backend must start'+(stderr?`\n${stderr.trim()}`:''));
 assert.equal((await fetch(base+'/api/overview/plots')).status,401);
 for(const [route,method] of [['/api/hardware/commands','GET'],['/api/hardware/readings','POST'],['/api/hardware/commands/1/ack','POST']])assert.equal((await fetch(base+route,{method})).status,401);
 const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'manager',password:'manager123'})});assert.equal(login.status,200);
 const {token}=await login.json();const headers={Authorization:`Bearer ${token}`,'Content-Type':'application/json'};
 const get=async()=>{const r=await fetch(base+'/api/overview/plots',{headers});assert.equal(r.status,200);return r.json()};
 if(process.env.REDIS_URL){
  assert.equal(health.cache,'connected');
  // Let pre-existing entries expire; do not delete keys.
  await pause(15500);
  assert.equal((await get()).cache,'miss');assert.equal((await get()).cache,'hit');await pause(15500);assert.equal((await get()).cache,'miss');
 }else assert.equal((await get()).cache,'disabled');
 const chat=await fetch(base+'/api/ai/chat',{method:'POST',headers,body:JSON.stringify({question:'叶片发黄如何排查',context:{plotId:'G03',crop:'番茄',stage:'结果期',detectedDiseases:[]},history:[]})});assert.equal(chat.status,503);
 console.log(JSON.stringify({status:'passed',database:databaseUrl?'mysql':'sqlite',redis:process.env.REDIS_URL?'real-miss-hit-expiry':'disabled-fallback',auth:true,hardwareAuth:true,unconfiguredAI:true}));
}finally{child.kill();await new Promise(resolve=>child.exitCode!==null?resolve():child.once('exit',resolve));rmSync(dir,{recursive:true,force:true})}
