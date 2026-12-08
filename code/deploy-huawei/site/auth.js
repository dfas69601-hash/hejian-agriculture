'use strict';

const el = id => document.getElementById(id);
const TOKEN_KEY = 'agri_token';
const NAME_KEY = 'agri_display_name';

// 请求语义沿用主站 api()：POST JSON、no-store，非 2xx throw Error(data.message)
async function request(path, body) {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body),
    cache: 'no-store'
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.message || '请求失败');
  return data;
}

// 登录/注册共用的状态输出区
function setStatus(message, kind) {
  const output = el('auth-status');
  output.textContent = message;
  output.className = kind ? 'auth-status ' + kind : 'auth-status';
}

// C-AUTH-TOKEN@1 写入侧：成功后写两键再跳转；写失败（如隐私模式）不阻断跳转
function saveSession(result) {
  try {
    localStorage.setItem(TOKEN_KEY, result.token);
    localStorage.setItem(NAME_KEY, (result.user && result.user.displayName) || '');
  } catch { /* token 已随本次会话签发，跳转后由 index 页重读 */ }
}

async function authenticate(path, body, submitId, passwordIds) {
  const submit = el(submitId);
  submit.disabled = true;
  setStatus('处理中…', 'info');
  try {
    const result = await request(path, body);
    if (!result.token) throw Error('登录响应异常，请重试');
    saveSession(result);
    passwordIds.forEach(id => { el(id).value = ''; });
    const next = new URLSearchParams(location.search).get('next');
    location.href = ['overview','chat','resources'].includes(next) ? next + '.html' : 'account.html';
  } catch (error) {
    // fetch 网络层失败抛 TypeError，沿用主站的友好提示语义
    setStatus(error instanceof TypeError ? '网络错误，请检查连接后重试' : error.message, 'error');
    submit.disabled = false;
  }
}

// 视图互斥切换，语义沿用既有账号面板：账号预填、清空状态、聚焦首字段
function showView(register) {
  el('auth-login').hidden = register;
  el('auth-signup').hidden = !register;
  setStatus('', null);
  if (register && !el('reg-username').value) el('reg-username').value = el('login-username').value;
  el(register ? 'reg-username' : 'login-username').focus({preventScroll: true});
}

el('to-signup').addEventListener('click', () => showView(true));
el('to-signin').addEventListener('click', () => showView(false));

el('auth-login').addEventListener('submit', event => {
  event.preventDefault();
  authenticate('auth/login', {username: el('login-username').value, password: el('login-password').value},
    'login-submit', ['login-password']);
});

el('auth-signup').addEventListener('submit', event => {
  event.preventDefault();
  const username = el('reg-username').value;
  const password = el('reg-password').value;
  // 本地校验失败不发起请求，文案沿用既有注册面板
  if (!username || !password || !el('reg-confirm').value) {
    setStatus('请填写账号与密码', 'error');
    return;
  }
  if (password !== el('reg-confirm').value) {
    setStatus('两次输入的密码不一致', 'error');
    return;
  }
  const body = {username, password};
  if (el('reg-display').value) body.displayName = el('reg-display').value;
  authenticate('auth/register', body, 'reg-submit', ['reg-password', 'reg-confirm']);
});if (location.hash === '#signup') showView(true);
