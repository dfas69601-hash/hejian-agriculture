/** Bound unauthenticated sign-up work and never accept a client-supplied role. */
export function validateRegistration(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: '请求体必须是对象' };
  }
  const username = String(body.username ?? '').trim();
  const password = String(body.password ?? '');
  const displayName = String(body.displayName ?? username).trim();
  if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) {
    return { error: '账号需为 3～32 位字母、数字或下划线' };
  }
  if (password.length < 6 || password.length > 128) {
    return { error: '密码需为 6～128 位' };
  }
  if (!displayName || displayName.length > 40 || /[\u0000-\u001f]/.test(displayName)) {
    return { error: '昵称需为 1～40 个可见字符' };
  }
  return { username, password, displayName };
}

export function createRegistrationLimiter(now = () => Date.now()) {
  const byAddress = new Map();
  let globalWindow = 0;
  let globalCount = 0;
  return (address) => {
    const time = now();
    if (time - globalWindow >= 60_000) {
      globalWindow = time;
      globalCount = 0;
      byAddress.clear();
    }
    const key = String(address || 'unknown');
    const prior = byAddress.get(key) ?? { start: time, count: 0 };
    const current = time - prior.start >= 60_000 ? { start: time, count: 0 } : prior;
    if (globalCount >= 20 || current.count >= 5) return false;
    current.count += 1;
    globalCount += 1;
    byAddress.set(key, current);
    return true;
  };
}
