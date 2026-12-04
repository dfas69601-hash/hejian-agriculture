import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { createRegistrationLimiter, validateRegistration } from '../src/registration.mjs';

test('registration accepts only bounded credentials and ignores client role', () => {
  assert.deepEqual(validateRegistration({ username: 'test01', password: '123456', displayName: '测试', role: 'admin' }),
    { username: 'test01', password: '123456', displayName: '测试' });
  assert.match(validateRegistration({ username: '../admin', password: '123456' }).error, /账号/);
  assert.match(validateRegistration({ username: 'test02', password: '123' }).error, /密码/);
  assert.match(validateRegistration({ username: 'test02', password: '123456', displayName: '\n' }).error, /昵称/);
  assert.match(validateRegistration(null).error, /请求体/);
});

test('registration limits each address and the global rate', () => {
  let time = 10;
  const allow = createRegistrationLimiter(() => time);
  for (let i = 0; i < 5; i++) assert.equal(allow('phone-a'), true);
  assert.equal(allow('phone-a'), false);
  assert.equal(allow('phone-b'), true);
  for (let i = 0; i < 14; i++) assert.equal(allow(`other-${i}`), true);
  assert.equal(allow('overflow'), false);
  time += 60_001;
  assert.equal(allow('phone-a'), true);
});

test('self-registered account is persisted as farmer with scrypt password', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'agri-registration-'));
  process.env.AGRI_DATA_DIR = temp;
  const { db, createSelfRegisteredUser, getUserByUsername, verifyPassword } = await import('../src/db.mjs');
  try {
    const user = await createSelfRegisteredUser('test01', '测试用户', 'secret123');
    assert.equal(user.role, 'farmer');
    assert.equal(await createSelfRegisteredUser('test01', '另一人', 'secret123'), null);
    const stored = await getUserByUsername('test01');
    assert.equal(stored.role, 'farmer');
    assert.equal(verifyPassword('secret123', stored.password_hash), true);
    assert.equal(verifyPassword('wrong', stored.password_hash), false);
    assert.equal(stored.password_hash.includes('secret123'), false);
  } finally {
    db.close();
    const resolved = realpathSync(temp);
    if (!resolved.startsWith(realpathSync(tmpdir()) + sep)) throw new Error('unexpected test path');
    rmSync(resolved, { recursive: true, force: true });
  }
});
