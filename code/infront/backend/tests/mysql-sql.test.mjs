import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toMysqlSql} from '../src/mysql-sql.mjs';
test('schema preserves long text and converts indexed identifiers/defaults',()=>{
 const s=toMysqlSql("CREATE TABLE x (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', UNIQUE(name))");
 assert.match(s,/name VARCHAR\(96\)/);assert.match(s,/summary TEXT NOT NULL DEFAULT \(''\)/);assert.match(s,/AUTO_INCREMENT/);
});
test('upsert and index syntax translates without changing quoted content',()=>{
 const s=toMysqlSql("INSERT INTO x (name) VALUES (?) ON CONFLICT(name) DO UPDATE SET name=excluded.name, note='excluded.name REAL'");
 assert.match(s,/ON DUPLICATE KEY UPDATE name=VALUES\(name\)/);assert.match(s,/'excluded.name REAL'/);
 assert.equal(toMysqlSql('CREATE INDEX IF NOT EXISTS idx ON x(name)'),'CREATE INDEX idx ON x(name)');
});
