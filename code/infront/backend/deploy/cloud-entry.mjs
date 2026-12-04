import '../src/config.mjs';
import crypto from 'node:crypto';
const secret = process.env.AUTH_SECRET ?? '';
const password = process.env.CLOUD_LOGIN_PASSWORD ?? '';
const username = process.env.CLOUD_LOGIN_USERNAME ?? 'agri';
if ([secret, password, process.env.DEEPSEEK_API_KEY ?? ''].some(value => value.startsWith('REPLACE')) || secret.length < 32 || password.length < 16 || !process.env.DEEPSEEK_API_KEY?.trim() || !/^[a-zA-Z0-9_-]{3,32}$/.test(username) || ['admin','manager','farmer','buyer'].includes(username)) {
  throw new Error('云端配置未完成：需要模型密钥、至少32字符的签名密钥、至少16字符的登录密码，以及独立的云端账号名。');
}
const { db, verifyPassword } = await import('../src/db.mjs');
function hashPassword(value) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(value, salt, 64).toString('hex');
}
await db.exec('BEGIN');
try {
  // Known demo passwords must never remain usable on the public server.
  for (const name of ['admin','manager','farmer','buyer']) {
    const row = await db.prepare('SELECT password_hash FROM users WHERE username=?').get(name);
    if (row && verifyPassword(name+'123', row.password_hash)) {
      await db.prepare('UPDATE users SET password_hash=? WHERE username=?').run(hashPassword(crypto.randomBytes(32).toString('hex')), name);
    }
  }
  await db.prepare(`INSERT INTO users(username,display_name,role,password_hash,created_at) VALUES (?,?,'manager',?,?)
    ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash`)
    .run(username, '云端园区负责人', hashPassword(password), new Date().toISOString());
  await db.exec('COMMIT');
} catch (error) { await db.exec('ROLLBACK'); throw error; }
if (process.env.CLOUD_CHECK_ONLY !== '1') await import('../src/server.mjs');
