/**
 * db-driver.mjs —— 数据库双轨抽象层
 *
 * 设计目标：让上层 db.mjs / disease.mjs / server.mjs 用统一的 async API 访问数据库，
 * 底层按 DATABASE_URL 环境变量在 SQLite（本地/演示）与 MySQL（华为云 RDS）之间切换。
 *
 *   未配置 DATABASE_URL 或以 sqlite:// 开头  → SQLite（node:sqlite，同步包装为 async）
 *   DATABASE_URL 以 mysql:// 开头             → MySQL（mysql2/promise，真异步）
 *
 * 统一接口：
 *   driver.dialect                       → 'sqlite' | 'mysql'
 *   await driver.exec(sql)               → 执行一段（可含多条分号分隔）SQL，无返回
 *   driver.prepare(sql)                  → { all(...p), run(...p), get(...p) }，三者均 async
 *   await driver.tableColumns(table)     → ['col1', 'col2', ...]（统一 PRAGMA table_info 方言）
 *   await driver.transaction(asyncFn)    → 事务包裹，异常回滚
 *   await driver.close()
 *
 * run 返回值统一为 { lastInsertRowid, changes }，屏蔽 SQLite/MySQL 差异。
 *
 * SQLite → MySQL 方言转换在本文件内完成，上层 SQL 仍按 SQLite 风格书写，
 * MySQL 路径会自动改写（PRAGMA 跳过、INSERT OR IGNORE→INSERT IGNORE、
 * ON CONFLICT(...) DO UPDATE SET→ON DUPLICATE KEY UPDATE、类型映射等）。
 */

import fs from 'node:fs';
import { toMysqlSql } from './mysql-sql.mjs';
import path from 'node:path';


const DATABASE_URL = process.env.DATABASE_URL ?? '';
const dataDir = path.resolve(process.env.AGRI_DATA_DIR ?? './data');

/**
 * SQLite → MySQL 方言转换。仅处理本项目实际用到的 SQLite 专属语法，
 * 不做通用 SQL 翻译——未命中的 SQL 原样透传，由 MySQL 自行报错暴露问题。
 */
/** 把可能含多条分号语句的 SQL 拆成单语句数组，去掉 PRAGMA（MySQL 不支持）。 */
function splitStatements(sql) {
  return sql
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^PRAGMA\b/i.test(s));
}

// ============================================================
// SQLite 驱动：node:sqlite 同步 API 包装为 async
// ============================================================
async function createSqliteDriver() {

  const { DatabaseSync } = await import('node:sqlite');
  fs.mkdirSync(dataDir, { recursive: true });
  const handle = new DatabaseSync(path.join(dataDir, 'agri-warehouse.sqlite'));
  handle.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  return {
    dialect: 'sqlite',
    async exec(sql) {
      handle.exec(sql);
    },
    prepare(sql) {
      const stmt = handle.prepare(sql);
      return {
        async all(...params) { return stmt.all(...params); },
        async run(...params) {
          const r = stmt.run(...params);
          return { lastInsertRowid: Number(r.lastInsertRowid), changes: r.changes };
        },
        async get(...params) { return stmt.get(...params) ?? null; },
      };
    },
    async tableColumns(table) {
      return handle.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    },
    async transaction(fn) {
      handle.exec('BEGIN');
      try {
        const result = await fn();
        handle.exec('COMMIT');
        return result;
      } catch (error) {
        handle.exec('ROLLBACK');
        throw error;
      }
    },
    close() { handle.close(); },
  };
}

// ============================================================
// MySQL 驱动：mysql2/promise
// ============================================================
async function createMysqlDriver() {
  const mysql = await import('mysql2/promise');
  const conn = await mysql.createConnection({
    uri: DATABASE_URL.replace(/^mysqls:/, 'mysql:'),
    charset: 'utf8mb4_bin',
    connectTimeout: 10000,
    ...(process.env.MYSQL_SERVER_PUBLIC_KEY ? { serverPublicKey: fs.readFileSync(process.env.MYSQL_SERVER_PUBLIC_KEY, 'utf8') } : {}),
    ...(DATABASE_URL.startsWith('mysqls://') || process.env.MYSQL_SSL_CA ? { ssl: { rejectUnauthorized: true, ...(process.env.MYSQL_SSL_CA ? { ca: fs.readFileSync(process.env.MYSQL_SSL_CA, 'utf8') } : {}) } } : {}),
    multipleStatements: false,
    enableKeepAlive: true,
  });

  return {
    dialect: 'mysql',
    async exec(sql) {
      for (const stmt of splitStatements(sql)) {
        const translated = toMysqlSql(stmt);
        // MySQL 不支持 CREATE INDEX IF NOT EXISTS：转成 CREATE INDEX，
        // 并容忍"索引已存在"(ER_DUP_KEYNAME=1061)，等价于 IF NOT EXISTS。
        if (/^CREATE\s+INDEX/i.test(translated)) {
          try { await conn.query(translated); }
          catch (e) { if (e?.code !== 'ER_DUP_KEYNAME') throw e; }
          continue;
        }
        await conn.query(translated);
      }
    },
    prepare(sql) {
      const translated = toMysqlSql(sql);
      return {
        async all(...params) {
          const [rows] = await conn.query(translated, params);
          return rows;
        },
        async run(...params) {
          const [r] = await conn.query(translated, params);
          return { lastInsertRowid: Number(r.insertId ?? 0), changes: Number(r.affectedRows ?? 0) };
        },
        async get(...params) {
          const [rows] = await conn.query(translated, params);
          return rows[0] ?? null;
        },
      };
    },
    async tableColumns(table) {
      const [rows] = await conn.query('SELECT COLUMN_NAME AS name FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [table]);
      return rows.map((c) => c.name);
    },
    async transaction(fn) {
      await conn.beginTransaction();
      try {
        const result = await fn();
        await conn.commit();
        return result;
      } catch (error) {
        await conn.rollback();
        throw error;
      }
    },
    async close() { await conn.end(); },
  };
}

// ============================================================
// 按环境变量选择驱动
// ============================================================
let driver;
if (DATABASE_URL.startsWith('mysql://') || DATABASE_URL.startsWith('mysqls://')) {
  driver = await createMysqlDriver();
} else if (!DATABASE_URL || DATABASE_URL.startsWith('sqlite://')) {
  driver = await createSqliteDriver();
} else {
  throw new Error('Unsupported DATABASE_URL scheme');
}

export const db = driver;
export const dialect = driver.dialect;
