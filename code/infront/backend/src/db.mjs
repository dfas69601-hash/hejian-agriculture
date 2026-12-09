/**
 * db.mjs —— 业务数据库访问层（SQLite / MySQL 双轨）
 *
 * 底层驱动见 ./db-driver.mjs：未配置 DATABASE_URL 时用 SQLite（本地/演示），
 * 配置 mysql:// 时用 MySQL（华为云 RDS）。本文件只管 schema、迁移、种子数据
 * 与业务查询函数，不关心底层是哪种库。
 *
 * 所有导出函数均为 async——上层调用点需 await。这是为了兼容 MySQL 的异步 IO，
 * SQLite 路径虽是同步底层，但统一包成 async 以保持调用风格一致。
 */

import crypto from 'node:crypto';
import { buildDemoPdf, DEMO_PDF_FILE_NAME, ensureLiteratureFile } from './literature.mjs';
import { db, dialect } from './db-driver.mjs';
import { initFarmingOps } from './farming-ops.mjs';

export { db, dialect };

// ============================================================
// Schema：建表（SQLite 风格书写，MySQL 路径由 driver 自动转译）
// ============================================================
const SCHEMA_CORE = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','manager','farmer','buyer')),
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS price_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    spec TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT '',
    weight_kg REAL,
    retail_price_per_kg REAL NOT NULL,
    region TEXT NOT NULL DEFAULT '东北',
    city TEXT NOT NULL DEFAULT '待核实',
    market TEXT NOT NULL DEFAULT '',
    price_date TEXT NOT NULL,
    source_type TEXT NOT NULL DEFAULT 'manual',
    source TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    review_status TEXT NOT NULL DEFAULT 'pending' CHECK(review_status IN ('pending','approved','rejected')),
    created_by INTEGER,
    reviewed_by INTEGER,
    review_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(name, spec, unit, region, city, price_date),
    FOREIGN KEY(created_by) REFERENCES users(id),
    FOREIGN KEY(reviewed_by) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS plots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    area_mu REAL NOT NULL DEFAULT 0,
    crop TEXT NOT NULL DEFAULT '',
    moisture REAL,
    region TEXT NOT NULL DEFAULT '东北',
    review_status TEXT NOT NULL DEFAULT 'pending' CHECK(review_status IN ('pending','approved','rejected')),
    created_by INTEGER,
    reviewed_by INTEGER,
    review_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(created_by) REFERENCES users(id),
    FOREIGN KEY(reviewed_by) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS teams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    member_count INTEGER NOT NULL DEFAULT 0,
    review_status TEXT NOT NULL DEFAULT 'pending' CHECK(review_status IN ('pending','approved','rejected')),
    created_by INTEGER,
    reviewed_by INTEGER,
    review_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(created_by) REFERENCES users(id),
    FOREIGN KEY(reviewed_by) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS aid_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    helper_name TEXT NOT NULL,
    farmer_name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    started_on TEXT,
    ended_on TEXT,
    review_status TEXT NOT NULL DEFAULT 'pending' CHECK(review_status IN ('pending','approved','rejected')),
    created_by INTEGER,
    reviewed_by INTEGER,
    review_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(created_by) REFERENCES users(id),
    FOREIGN KEY(reviewed_by) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS settlement_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    provider TEXT NOT NULL DEFAULT 'wechat',
    account_name TEXT NOT NULL,
    account_masked TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(owner_user_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS payout_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    amount_cent INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    provider_trade_no TEXT NOT NULL DEFAULT '',
    review_note TEXT NOT NULL DEFAULT '',
    created_by INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(account_id) REFERENCES settlement_accounts(id),
    FOREIGN KEY(created_by) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER,
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id INTEGER,
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY(actor_user_id) REFERENCES users(id)
  );
`;

const SCHEMA_EXTENSION = `
  CREATE TABLE IF NOT EXISTS devices (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id     TEXT    NOT NULL UNIQUE,
    plot_code     TEXT    NOT NULL DEFAULT '',
    model         TEXT    NOT NULL DEFAULT 'STM32F103C8T6',
    firmware      TEXT    NOT NULL DEFAULT '',
    transport     TEXT    NOT NULL DEFAULT 'wifi' CHECK(transport IN ('wifi','serial','bluetooth','manual')),
    status        TEXT    NOT NULL DEFAULT 'offline' CHECK(status IN ('online','offline','fault')),
    last_seen_at  TEXT,
    note          TEXT    NOT NULL DEFAULT '',
    created_at    TEXT    NOT NULL,
    updated_at    TEXT    NOT NULL
  );
  CREATE TABLE IF NOT EXISTS moisture_readings (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id     TEXT    NOT NULL,
    plot_code     TEXT    NOT NULL DEFAULT '',
    moisture      REAL,
    temperature   REAL,
    humidity      REAL,
    light_lux     REAL,
    unit          TEXT    NOT NULL DEFAULT '%',
    mode          TEXT    NOT NULL DEFAULT 'auto' CHECK(mode IN ('auto','manual')),
    pump_state    TEXT    NOT NULL DEFAULT 'off' CHECK(pump_state IN ('on','off','unknown')),
    alarm         INTEGER NOT NULL DEFAULT 0,
    simulated     INTEGER NOT NULL DEFAULT 0,
    recorded_at   TEXT    NOT NULL,
    raw_json      TEXT    NOT NULL DEFAULT '{}',
    created_at    TEXT    NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_moisture_plot_time ON moisture_readings(plot_code, recorded_at DESC);
  CREATE INDEX IF NOT EXISTS idx_moisture_device ON moisture_readings(device_id);
  CREATE TABLE IF NOT EXISTS disease_images (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    plot_code     TEXT    NOT NULL DEFAULT '',
    crop          TEXT    NOT NULL DEFAULT '',
    stage         TEXT    NOT NULL DEFAULT '',
    filename      TEXT    NOT NULL DEFAULT '',
    ai_filename   TEXT    NOT NULL DEFAULT '',
    mime_type     TEXT    NOT NULL DEFAULT 'image/jpeg',
    size_bytes    INTEGER NOT NULL DEFAULT 0,
    sha256        TEXT    NOT NULL DEFAULT '',
    captured_at   TEXT,
    uploader_id   INTEGER,
    review_status TEXT    NOT NULL DEFAULT 'pending' CHECK(review_status IN ('pending','approved','rejected')),
    reviewed_by   INTEGER,
    review_note   TEXT    NOT NULL DEFAULT '',
    created_at    TEXT    NOT NULL,
    updated_at    TEXT    NOT NULL,
    FOREIGN KEY(uploader_id) REFERENCES users(id),
    FOREIGN KEY(reviewed_by) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_disease_img_plot ON disease_images(plot_code, created_at DESC);
  CREATE TABLE IF NOT EXISTS disease_detections (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    image_id      INTEGER NOT NULL,
    label         TEXT    NOT NULL,
    label_en      TEXT    NOT NULL DEFAULT '',
    confidence    REAL    NOT NULL DEFAULT 0,
    bbox_x1       REAL    NOT NULL DEFAULT 0,
    bbox_y1       REAL    NOT NULL DEFAULT 0,
    bbox_x2       REAL    NOT NULL DEFAULT 0,
    bbox_y2       REAL    NOT NULL DEFAULT 0,
    area_ratio    REAL    NOT NULL DEFAULT 0,
    severity_hint TEXT    NOT NULL DEFAULT '',
    created_at    TEXT    NOT NULL,
    FOREIGN KEY(image_id) REFERENCES disease_images(id)
  );
  CREATE INDEX IF NOT EXISTS idx_detection_image ON disease_detections(image_id);
  CREATE TABLE IF NOT EXISTS ai_diagnoses (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id      TEXT    NOT NULL DEFAULT '',
    image_id        INTEGER,
    plot_code       TEXT    NOT NULL DEFAULT '',
    crop            TEXT    NOT NULL DEFAULT '',
    stage           TEXT    NOT NULL DEFAULT '',
    status          TEXT    NOT NULL DEFAULT 'watch' CHECK(status IN ('normal','watch','alert')),
    summary         TEXT    NOT NULL DEFAULT '',
    suggestion      TEXT    NOT NULL DEFAULT '',
    confidence      REAL    NOT NULL DEFAULT 0,
    detector        TEXT    NOT NULL DEFAULT '',
    llm_mode        TEXT    NOT NULL DEFAULT '',
    degraded        INTEGER NOT NULL DEFAULT 0,
    evidence_json   TEXT    NOT NULL DEFAULT '[]',
    retrieved_json  TEXT    NOT NULL DEFAULT '[]',
    environment_json TEXT   NOT NULL DEFAULT '{}',
    hardware_action TEXT    NOT NULL DEFAULT '',
    elapsed_ms      REAL    NOT NULL DEFAULT 0,
    review_status   TEXT    NOT NULL DEFAULT 'pending' CHECK(review_status IN ('pending','approved','rejected')),
    created_by      INTEGER,
    reviewed_by     INTEGER,
    review_note     TEXT    NOT NULL DEFAULT '',
    created_at      TEXT    NOT NULL,
    updated_at      TEXT    NOT NULL,
    FOREIGN KEY(image_id) REFERENCES disease_images(id),
    FOREIGN KEY(created_by) REFERENCES users(id),
    FOREIGN KEY(reviewed_by) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_diag_plot_time ON ai_diagnoses(plot_code, created_at DESC);
  CREATE TABLE IF NOT EXISTS hardware_commands (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id     TEXT    NOT NULL DEFAULT '',
    plot_code     TEXT    NOT NULL DEFAULT '',
    command       TEXT    NOT NULL,
    payload_json  TEXT    NOT NULL DEFAULT '{}',
    source        TEXT    NOT NULL DEFAULT 'ai' CHECK(source IN ('ai','manual','rule')),
    diagnosis_id  INTEGER,
    status        TEXT    NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','delivered','acked','failed','cancelled')),
    acked_at      TEXT,
    created_at    TEXT    NOT NULL,
    updated_at    TEXT    NOT NULL,
    FOREIGN KEY(diagnosis_id) REFERENCES ai_diagnoses(id)
  );
  CREATE INDEX IF NOT EXISTS idx_cmd_device_status ON hardware_commands(device_id, status);
  CREATE TABLE IF NOT EXISTS bulletins (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    category    TEXT    NOT NULL CHECK(category IN ('literature','notice','news')),
    title       TEXT    NOT NULL,
    summary     TEXT    NOT NULL DEFAULT '',
    file_name   TEXT    NOT NULL DEFAULT '',
    mime_type   TEXT    NOT NULL DEFAULT '',
    size_bytes  INTEGER NOT NULL DEFAULT 0,
    created_by  INTEGER,
    created_at  TEXT    NOT NULL,
    updated_at  TEXT    NOT NULL,
    FOREIGN KEY(created_by) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_bulletins_updated ON bulletins(updated_at DESC);
`;

function now() {
  return new Date().toISOString();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, encoded) {
  const [salt, expected] = encoded.split(':');
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'));
}

/**
 * 轻量迁移：为已存在的旧库补列。
 * SQLite 的 CREATE TABLE IF NOT EXISTS 不会给老表加新字段，
 * 因此新增列必须显式检查后再 ALTER，否则老库升级后会报 no such column。
 */
async function ensureColumn(table, column, definition) {
  const cols = await db.tableColumns(table);
  if (cols.includes(column)) return false;
  await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  return true;
}

// ============================================================
// 初始化：建表 → 迁移 → 种子数据。模块加载时以 top-level await 执行，
// 保证 import 本模块完成时数据库已就绪可用。
// ============================================================
async function initialize() {
  await db.exec(SCHEMA_CORE);
  await db.exec(SCHEMA_EXTENSION);
  await ensureColumn('moisture_readings', 'simulated', 'INTEGER NOT NULL DEFAULT 0');

  // 地块档案：与 AI 知识库 knowledge/园区地块档案.md 严格对齐。
  const seedPlots = [
    ['G01', '1 号温室', '番茄', 480, '一班'],
    ['G02', '2 号温室', '黄瓜', 480, '一班'],
    ['G03', '3 号温室', '辣椒', 480, '二班'],
    ['G04', '4 号温室', '生菜', 480, '二班'],
    ['G05', '5 号温室', '番茄', 520, '一班'],
    ['G06', '6 号温室', '玉米', 520, '三班'],
    ['G07', '7 号温室', '黄瓜', 520, '三班'],
    ['G08', '8 号温室', '辣椒', 520, '二班'],
    ['F01', '大田 A 区', '玉米', 1200, '三班'],
    ['F02', '大田 B 区', '生菜', 1100, '二班'],
    ['F03', '大田 C 区', '番茄', 1300, '一班'],
    ['F04', '大田 D 区', '黄瓜', 1150, '三班'],
  ];
  const insertPlot = db.prepare(
    `INSERT OR IGNORE INTO plots(code, name, crop, area_mu, region, review_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, '辽宁', 'approved', ?, ?)`
  );
  for (const [code, name, crop, area, _team] of seedPlots) {
    // 面积单位换算：知识库用平方米，业务库字段为 area_mu（亩），1 亩 ≈ 666.7 ㎡
    await insertPlot.run(code, name, crop, Number((area / 666.67).toFixed(2)), now(), now());
  }

  // 演示用设备：与 knowledge/园区地块档案.md 中的地块编号保持一致
  const seedDevices = [
    ['stm32_g01_01', 'G01', 'STM32F103C8T6', 'v1.0', 'wifi', 'offline', '番茄棚 · 土壤墒情监测点'],
    ['stm32_g03_01', 'G03', 'STM32F103C8T6', 'v1.0', 'wifi', 'offline', '辣椒棚 · 土壤墒情监测点'],
    ['stm32_g05_01', 'G05', 'STM32F103C8T6', 'v1.0', 'serial', 'offline', '黄瓜棚 · 串口桥接'],
  ];
  const insertDevice = db.prepare(
    'INSERT OR IGNORE INTO devices(device_id, plot_code, model, firmware, transport, status, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  for (const [deviceId, plotCode, model, firmware, transport, status, note] of seedDevices) {
    await insertDevice.run(deviceId, plotCode, model, firmware, transport, status, note, now(), now());
  }

  const seedUsers = [
    ['admin', '系统管理员', 'admin', 'admin123'],
    ['manager', '园区负责人', 'manager', 'manager123'],
    ['farmer', '示例农户', 'farmer', 'farmer123'],
    ['buyer', '示例采购方', 'buyer', 'buyer123'],
  ];
  const insertUser = db.prepare('INSERT OR IGNORE INTO users(username, display_name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?)');
  for (const [username, displayName, role, password] of seedUsers) {
    await insertUser.run(username, displayName, role, hashPassword(password), now());
  }

  // 结算账户种子数据：用 username 反查真实 id，避免硬编码 1/2 在库重置或顺序变化时错配。
  const seedSettlementAccounts = [
    ['admin', 'wechat', '鸿蒙助农仓·结算账户', '尾号 6688', 'approved'],
    ['manager', 'wechat', '一号园区结算账户', '尾号 2233', 'approved'],
  ];
  const findUserByUsername = db.prepare('SELECT id FROM users WHERE username = ?');
  const insertSettlementAccount = db.prepare(
    'INSERT OR IGNORE INTO settlement_accounts(owner_user_id, provider, account_name, account_masked, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  for (const [username, provider, accountName, accountMasked, status] of seedSettlementAccounts) {
    const owner = await findUserByUsername.get(username);
    if (!owner) continue;
    // settlement_accounts 无唯一约束，用「账户名 + 归属人」存在性判断保证幂等
    const exists = await db.prepare('SELECT id FROM settlement_accounts WHERE owner_user_id = ? AND account_name = ?').get(owner.id, accountName);
    if (exists) continue;
    await insertSettlementAccount.run(owner.id, provider, accountName, accountMasked, status, now(), now());
  }

  // 文献与消息种子：2 公告 + 2 资讯 + 1 演示文献。
  // bulletins 表无唯一约束，与 settlement_accounts 相同：按 (category, title)
  // 存在性判断保证幂等，避免重启后重复插入。
  const seedBulletins = [
    { category: 'notice', title: '平台上线公告', summary: '智慧农业助农仓平台正式上线，提供行情价格、地块档案与 AI 诊断等服务。' },
    { category: 'notice', title: '系统维护通知', summary: '每周日凌晨 2:00-4:00 进行例行维护，期间服务可能短暂不可用。' },
    { category: 'news', title: '番茄灰霉病预警', summary: '近期低温高湿，灰霉病易发，请及时通风降湿并检查果实与叶片。' },
    { category: 'news', title: '大风降温农事提醒', summary: '未来三天有大风降温过程，请加固棚室、覆盖保温并适当减少浇水。' },
  ];
  const seedAdmin = await db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
  const bulletinExists = db.prepare('SELECT id FROM bulletins WHERE category = ? AND title = ?');
  const insertBulletinStmt = db.prepare(
    'INSERT INTO bulletins(category, title, summary, file_name, mime_type, size_bytes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  for (const item of seedBulletins) {
    if (await bulletinExists.get(item.category, item.title)) continue;
    await insertBulletinStmt.run(item.category, item.title, item.summary, '', '', 0, seedAdmin?.id ?? null, now(), now());
  }
  const demoTitle = '番茄灰霉病防治手册';
  if (!(await bulletinExists.get('literature', demoTitle))) {
    // 演示 PDF 由 literature.mjs 用代码构造（最小合法 PDF），磁盘文件缺失时补写，
    // 保证「库里有记录 ↔ 盘上有文件」两端各自幂等。
    const demoPdf = buildDemoPdf();
    ensureLiteratureFile(DEMO_PDF_FILE_NAME, demoPdf);
    await insertBulletinStmt.run(
      'literature', demoTitle, '用于演示文献下载流程的最小 PDF 文献，可重复下载。',
      DEMO_PDF_FILE_NAME, 'application/pdf', demoPdf.length, seedAdmin?.id ?? null, now(), now()
    );
  }

  await initFarmingOps();
}

await initialize();

// ============================================================
// 业务查询函数（全部 async）
// ============================================================
export async function getUserByUsername(username) {
  return db.prepare('SELECT id, username, display_name, role, password_hash FROM users WHERE username = ?').get(username);
}

/** Public sign-up is deliberately limited to the farmer role. */
export async function createSelfRegisteredUser(username, displayName, password) {
  if (await getUserByUsername(username)) return null;
  const result = await db.prepare(
    "INSERT INTO users(username, display_name, role, password_hash, created_at) VALUES (?, ?, 'farmer', ?, ?)"
  ).run(username, displayName, hashPassword(password), now());
  return { id: Number(result.lastInsertRowid), username, display_name: displayName, role: 'farmer' };
}

export async function getUserById(id) {
  return db.prepare('SELECT id, username, display_name, role FROM users WHERE id = ?').get(id);
}

export async function audit(actorUserId, action, entity, entityId, detail = '') {
  await db.prepare('INSERT INTO audit_log(actor_user_id, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(actorUserId ?? null, action, entity, entityId ?? null, detail, now());
}

export function currentTime() {
  return now();
}

export async function withTransaction(fn) {
  return db.transaction(fn);
}
// ============================================================
// 文献与消息（bulletins）查询函数
// ============================================================

/** 列表按 updated_at 降序（同刻以 id DESC 保持稳定顺序） */
export async function listBulletins() {
  return db.prepare('SELECT * FROM bulletins ORDER BY updated_at DESC, id DESC').all();
}

export async function getBulletinById(id) {
  return db.prepare('SELECT * FROM bulletins WHERE id = ?').get(id);
}

/** 全库最大 updated_at（前端「带更新」语义）；无条目时为 null */
export async function getLatestBulletinUpdatedAt() {
  const row = await db.prepare('SELECT MAX(updated_at) AS latest FROM bulletins').get();
  return row?.latest ?? null;
}

export async function insertBulletin({ category, title, summary = '', fileName = '', mimeType = '', sizeBytes = 0, createdBy = null }) {
  const timestamp = now();
  const result = await db.prepare(
    'INSERT INTO bulletins(category, title, summary, file_name, mime_type, size_bytes, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(category, title, summary, fileName, mimeType, sizeBytes, createdBy, timestamp, timestamp);
  return { id: Number(result.lastInsertRowid), createdAt: timestamp, updatedAt: timestamp };
}

/** 更新标题/摘要；未提供的字段（undefined）不参与 SET，updated_at 统一刷新 */
export async function updateBulletinText(id, { title, summary }, timestamp) {
  const sets = [];
  const params = [];
  if (title !== undefined) { sets.push('title = ?'); params.push(title); }
  if (summary !== undefined) { sets.push('summary = ?'); params.push(summary); }
  params.push(timestamp, id);
  await db.prepare(`UPDATE bulletins SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).run(...params);
}

/** 更新文献文件元数据（新版本覆盖），updated_at 一并刷新 */
export async function updateBulletinFile(id, { fileName, mimeType, sizeBytes }, timestamp) {
  await db.prepare('UPDATE bulletins SET file_name = ?, mime_type = ?, size_bytes = ?, updated_at = ? WHERE id = ?')
    .run(fileName, mimeType, sizeBytes, timestamp, id);
}

export async function deleteBulletinById(id) {
  await db.prepare('DELETE FROM bulletins WHERE id = ?').run(id);
}
