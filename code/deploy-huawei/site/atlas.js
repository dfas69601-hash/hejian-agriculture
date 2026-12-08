const el = id => document.getElementById(id);
const TOKEN_KEY = 'agri_token';
const NAME_KEY = 'agri_display_name';
let token = localStorage.getItem(TOKEN_KEY) || '';
let displayName = localStorage.getItem(NAME_KEY) || '';

function clearSession() {
  sessionStorage.removeItem('agri_ai_verified');
  token = '';
  displayName = '';
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(NAME_KEY);
}

function applySessionUI(message) {
  const signedIn = Boolean(token && displayName);
  if (el('page-login')) el('page-login').hidden = signedIn;
  if (!el('to-auth')) return;
  el('to-auth').hidden = signedIn;
  el('logout').hidden = !signedIn;
  el('auth').textContent = signedIn ? '已登录 · ' + displayName : (message || '');
}

function sessionExpired() {
  clearSession();
  applySessionUI('登录已过期，请重新登录');
}
async function api(path, body) {
  const headers = token ? {Authorization: 'Bearer ' + token} : {};
  const options = {headers, cache:'no-store'};
  if (body) {
    options.method = 'POST';
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const response = await fetch('/api/' + path, options);
  if (response.status === 401) {
    sessionExpired();
    throw Error('登录已过期，请重新登录');
  }
  const data = await response.json();
  if (!response.ok) throw Error(data.message || '请求失败');
  return data;
}
function action(button, output, operation, form) {
  const target = el(form || button);
  if (!target) return;
  target.addEventListener(form ? 'submit' : 'click', async event => {
    event.preventDefault();
    const session = token;
    el(button).disabled = true;
    el(output).textContent = '处理中…';
    try {
      const message = await operation();
      if (session === token || button === 'login' || button === 'register') el(output).textContent = message;
    } catch (error) {
      if (session === token || !token) el(output).textContent = error.message;
    } finally { el(button).disabled = false; }
  });
}
if (el('logout')) el('logout').onclick = () => {
  clearSession();
  applySessionUI('已退出');

};
applySessionUI();
action('health','status',async () => {
  el('backend').textContent = el('redis').textContent = '检测中';
  try {
    const data = await api('health');
    el('backend').textContent = data.ok ? '在线' : '异常';
    el('redis').textContent = ({connected:'已连接',disabled:'未启用'})[data.cache] || '不可用';
    return '';
  } catch (error) {
    el('backend').textContent = '检测失败';
    el('redis').textContent = '未知';
    throw error;
  }
});
action('overview','plots',async () => {
  if (!token) throw Error('请先登录账号');
  const data = await api('overview/plots');
  return ['地块 ' + data.items.length + ' 个 · 缓存 ' + data.cache,
    ...data.items.map(row => [row.code,row.name,row.crop,'湿度 ' + (row.moisture == null ? '—' : row.moisture + '%')].join('  ·  '))].join('\n');
});
action('ask','answer',async () => {
  if (!token) throw Error('请先登录账号');
  const result = await api('ai/chat',{question:el('question').value,context:{plotId:el('plot').value,crop:el('crop').value,stage:el('stage').value,detectedDiseases:[]},history:[]});
  sessionStorage.setItem('agri_ai_verified', '1');
  return result.answer;
},'questionForm');
const BULLETIN_CATEGORIES = [['literature','文献'],['notice','公告'],['news','资讯']];
let bulletinItems = [];
function formatBytes(size) {
  if (!size) return '';
  if (size < 1024) return size + ' B';
  if (size < 1048576) return (size / 1024).toFixed(1) + ' KB';
  return (size / 1048576).toFixed(1) + ' MB';
}
function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN', {hour12:false});
}
function renderBulletins(lastUpdated) {
  el('bulletins-updated').textContent = lastUpdated ? '最近更新 ' + formatTime(lastUpdated) : '';
  const container = el('bulletins');
  container.textContent = '';
  for (const [category, label] of BULLETIN_CATEGORIES) {
    const rows = bulletinItems.filter(row => row.category === category);
    const group = document.createElement('div');
    const heading = document.createElement('h3');
    heading.textContent = label;
    group.append(heading);
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'bulletin-empty';
      empty.textContent = '暂无内容';
      group.append(empty);
    }
    for (const row of rows) {
      const entry = document.createElement('div');
      entry.className = 'bulletin';
      const title = document.createElement('div');
      title.className = 'bulletin-title';
      title.textContent = row.title;
      const meta = document.createElement('div');
      meta.className = 'bulletin-meta';
      meta.textContent = ['更新 ' + formatTime(row.updatedAt), formatBytes(row.sizeBytes)].filter(Boolean).join(' · ');
      entry.append(title);
      if (row.summary) {
        const summary = document.createElement('p');
        summary.className = 'bulletin-summary';
        summary.textContent = row.summary;
        entry.append(summary);
      }
      entry.append(meta);
      if (row.category === 'literature' && row.hasFile) {
        const download = document.createElement('button');
        download.className = 'bulletin-download';
        download.dataset.download = row.id;
        download.textContent = '下载 PDF';
        entry.append(download);
      }
      const note = document.createElement('small');
      note.className = 'bulletin-note';
      entry.append(note);
      group.append(entry);
    }
    container.append(group);
  }
}
if (el('bulletins-refresh')) el('bulletins-refresh').onclick = async () => {
  const button = el('bulletins-refresh');
  button.disabled = true;
  el('bulletins').textContent = '处理中…';
  try {
    if (!token) throw Error('请先登录账号');
    const data = await api('bulletins');
    bulletinItems = data.items;
    renderBulletins(data.lastUpdated);
  } catch (error) {
    el('bulletins').textContent = error.message;
  } finally { button.disabled = false; }
};
function dispositionFileName(header) {
  if (!header) return '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (encoded) {
    try { return decodeURIComponent(encoded[1]); } catch { return encoded[1]; }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1] : '';
}
el('bulletins')?.addEventListener('click', async event => {
  const button = event.target.closest('[data-download]');
  if (!button) return;
  button.disabled = true;
  const note = button.closest('.bulletin').querySelector('.bulletin-note');
  note.textContent = '下载中…';
  try {
    if (!token) throw Error('请先登录账号');
    const response = await fetch('/api/bulletins/' + encodeURIComponent(button.dataset.download), {headers: {Authorization: 'Bearer ' + token}, cache:'no-store'});
    if (response.status === 401) {
      sessionExpired();
      throw Error('登录已过期，请重新登录');
    }
    if (!response.ok) {
      let message = '下载失败';
      try {
        const data = await response.json();
        message = data.message || data.error || message;
      } catch { /* 响应体非 JSON 时保留默认提示 */ }
      throw Error(message);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = dispositionFileName(response.headers.get('Content-Disposition')) || 'literature.pdf';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    note.textContent = '已开始下载';
  } catch (error) {
    note.textContent = error.message;
  } finally { button.disabled = false; }
});
if (token) el('bulletins-refresh')?.click();
if (el('ai') && sessionStorage.getItem('agri_ai_verified')) el('ai').textContent = '已返回回答';
