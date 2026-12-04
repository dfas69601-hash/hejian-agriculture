import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
const source = new URL('../', import.meta.url);
function stage() {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'agri-cloud-test-'));
  fs.cpSync(new URL('src',source),path.join(dir,'src'),{recursive:true});
  fs.cpSync(new URL('deploy',source),path.join(dir,'deploy'),{recursive:true});
  return dir;
}
const env = dir => ({...process.env, AGRI_DATA_DIR:path.join(dir,'data'), CLOUD_CHECK_ONLY:'1',
  AUTH_SECRET:'test-signature-secret-with-at-least-32-characters', DEEPSEEK_API_KEY:'test-only-key',
  CLOUD_LOGIN_USERNAME:'testfarmer', CLOUD_LOGIN_PASSWORD:'private-test-password-123'});
test('cloud bootstrap blocks weak config before opening database',()=>{
  const dir=stage(); const config=env(dir);config.AUTH_SECRET='weak';
  const run=spawnSync(process.execPath,['deploy/cloud-entry.mjs'],{cwd:dir,env:config,encoding:'utf8'});
  assert.notEqual(run.status,0);assert.equal(fs.existsSync(path.join(dir,'data')),false);
});
test('cloud bootstrap disables known demo passwords and sets dedicated account',()=>{
  const dir=stage(); const config=env(dir);
  const run=spawnSync(process.execPath,['deploy/cloud-entry.mjs'],{cwd:dir,env:config,encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  const db=new DatabaseSync(path.join(dir,'data','agri-warehouse.sqlite'));
  const match=(password,encoded)=>{const [salt,hash]=encoded.split(':');return crypto.scryptSync(password,salt,64).toString('hex')===hash;};
  for(const name of ['admin','manager','farmer','buyer']) {
    const row=db.prepare('SELECT password_hash FROM users WHERE username=?').get(name);
    assert.equal(match(name+'123',row.password_hash),false);
  }
  const user=db.prepare('SELECT role,password_hash FROM users WHERE username=?').get('testfarmer');
  assert.equal(user.role,'manager');assert.equal(match(config.CLOUD_LOGIN_PASSWORD,user.password_hash),true);
  db.close();
});
