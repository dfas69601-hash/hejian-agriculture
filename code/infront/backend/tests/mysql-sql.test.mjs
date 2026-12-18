import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {toMysqlSql} from '../src/mysql-sql.mjs';
test('schema preserves long text and converts indexed identifiers/defaults',()=>{
 const s=toMysqlSql("CREATE TABLE x (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, updated_at TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', UNIQUE(name))");
 assert.match(s,/name VARCHAR\(96\)/);assert.match(s,/updated_at VARCHAR\(96\)/);assert.match(s,/summary TEXT NOT NULL DEFAULT \(''\)/);assert.match(s,/AUTO_INCREMENT/);
});
test('upsert and index syntax translates without changing quoted content',()=>{
 const s=toMysqlSql("INSERT INTO x (name) VALUES (?) ON CONFLICT(name) DO UPDATE SET name=excluded.name, note='excluded.name REAL'");
 assert.match(s,/ON DUPLICATE KEY UPDATE name=VALUES\(name\)/);assert.match(s,/'excluded.name REAL'/);
 assert.equal(toMysqlSql('CREATE INDEX IF NOT EXISTS idx ON x(name)'),'CREATE INDEX idx ON x(name)');
});
test('all real schema tables avoid MySQL TEXT indexes and unparenthesized TEXT defaults',()=>{
 const colTypes=new Map();
 for(const rel of ['../src/db.mjs','../src/farming-ops.mjs']){
  const src=fs.readFileSync(new URL(rel,import.meta.url),'utf8');
  for(const m of src.matchAll(/SCHEMA_\w+\s*=\s*`([\s\S]*?)`/g)){
   for(const stmt of m[1].split(';').map(s=>s.trim()).filter(Boolean)){
    const out=toMysqlSql(stmt);
    const tbl=out.match(/^CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*)\)$/i);
    if(tbl){
     const [,tname,body]=tbl;
     const cols={};
     for(const line of body.split('\n').map(l=>l.trim()).filter(Boolean)){
      const cm=line.match(/^(\w+)\s+(VARCHAR\(\d+\)|TEXT|INT|DOUBLE)/i);
      if(cm)cols[cm[1]]=cm[2].toUpperCase();
      assert.doesNotMatch(line,/\bTEXT\b[^,]*DEFAULT\s+'/i,`${tname}: unparenthesized TEXT default in ${line}`);
      assert.doesNotMatch(line,/\bTEXT\b[^,]*\bUNIQUE\b/i,`${tname}: UNIQUE on TEXT column in ${line}`);
      const uq=line.match(/^UNIQUE\(([^)]+)\)/i);
      if(uq)for(const c of uq[1].split(',').map(x=>x.trim()))assert.notEqual(cols[c],'TEXT',`${tname}.${c} in UNIQUE cannot be TEXT`);
     }
     colTypes.set(tname,cols);
    }
    const idx=out.match(/^CREATE INDEX (\w+) ON (\w+)\(([^)]+)\)/i);
    if(idx){
     const [,iname,tname,clist]=idx;
     const cols=colTypes.get(tname)||{};
     for(const raw of clist.split(',')){
      const c=raw.trim().split(/\s+/)[0];
      assert.notEqual(cols[c],'TEXT',`${iname} indexes TEXT column ${tname}.${c}`);
     }
    }
   }
  }
 }
});
