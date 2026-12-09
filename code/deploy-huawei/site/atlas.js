const el = id => document.getElementById(id);
const TOKEN_KEY = 'agri_token';
const NAME_KEY = 'agri_display_name';
let token = localStorage.getItem(TOKEN_KEY) || '';
let displayName = localStorage.getItem(NAME_KEY) || '';

const CROP_ICONS = {
  '番茄': '🍅',
  '黄瓜': '🥒',
  '甜椒': '🫑',
  '辣椒': '🌶️',
  '生菜': '🥬',
  '甜玉米': '🌽',
  '玉米': '🌽',
  '水稻': '🌾',
};
function cropIcon(crop) {
  if (!crop) return '🌱';
  for (const [k, v] of Object.entries(CROP_ICONS)) {
    if (String(crop).includes(k)) return v;
  }
  return '🌱';
}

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
  if (el('profile-name')) el('profile-name').textContent = signedIn ? displayName : '未登录访客';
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
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  const options = { headers, cache: 'no-store' };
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
    if (el(output)) el(output).textContent = '处理中…';
    try {
      const message = await operation();
      if ((session === token || button === 'login' || button === 'register') && el(output)) {
        el(output).textContent = message;
      }
    } catch (error) {
      if ((session === token || !token) && el(output)) el(output).textContent = error.message;
    } finally {
      el(button).disabled = false;
    }
  });
}

if (el('logout')) el('logout').onclick = () => {
  clearSession();
  applySessionUI('已退出');
};
applySessionUI();

/* ================= 账号中心：云服务健康检测 ================= */
action('health', 'status', async () => {
  el('backend').textContent = el('redis').textContent = '检测中…';
  try {
    const data = await api('health');
    el('backend').textContent = data.ok ? '🟢 在线' : '🔴 异常';
    el('redis').textContent = ({ connected: '🟢 已连接', disabled: '⚪ 未启用' })[data.cache] || '🟠 不可用';
    return '';
  } catch (error) {
    el('backend').textContent = '🔴 检测失败';
    el('redis').textContent = '⚪ 未知';
    throw error;
  }
});

/* ================= 园区概览：Redis 徽章 + 12 地块可视化卡片 ================= */
function renderPlotCards(data) {
  const badge = el('cache-badge');
  if (badge) {
    badge.classList.remove('hit', 'miss');
    if (data.cache === 'hit') {
      badge.classList.add('hit');
      badge.textContent = '⚡ Redis 缓存：HIT（命中 15s 缓存）';
    } else if (data.cache === 'miss') {
      badge.classList.add('miss');
      badge.textContent = '🔄 Redis 缓存：MISS（回源查询并写入缓存）';
    } else {
      badge.textContent = '缓存状态：' + (data.cache || '未启用');
    }
  }

  const container = el('plots-cards');
  if (!container) return;
  container.textContent = '';
  const grid = document.createElement('div');
  grid.className = 'plots-grid';

  for (const row of data.items || []) {
    const card = document.createElement('div');
    card.className = 'plot-card';

    const top = document.createElement('div');
    top.className = 'plot-card-top';
    const codeEl = document.createElement('span');
    codeEl.className = 'plot-code';
    codeEl.textContent = `${cropIcon(row.crop)} ${row.code} · ${row.crop || '作物'}`;

    const isAlert = Number(row.alertCount) > 0 || row.latestStatus === 'alert';
    const statusEl = document.createElement('span');
    statusEl.className = 'plot-status' + (isAlert ? ' alert' : '');
    statusEl.textContent = isAlert ? '需关注' : '长势正常';
    top.append(codeEl, statusEl);

    const meta = document.createElement('div');
    meta.className = 'plot-meta';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = row.name || row.region || '标准监测单元';
    const moistVal = row.moisture == null ? null : Number(row.moisture);
    const moistSpan = document.createElement('strong');
    moistSpan.textContent = moistVal == null ? '湿度 —' : `湿度 ${moistVal}%`;
    meta.append(nameSpan, moistSpan);

    const bar = document.createElement('div');
    bar.className = 'plot-bar';
    const fill = document.createElement('i');
    fill.style.width = moistVal == null ? '0%' : Math.max(8, Math.min(100, moistVal * 1.4)) + '%';
    bar.append(fill);

    const foot = document.createElement('div');
    foot.className = 'plot-card-foot';
    const kindNote = document.createElement('small');
    kindNote.textContent = String(row.code || '').startsWith('G') ? '设施温室棚区' : '露地标准农田';
    const askLink = document.createElement('a');
    askLink.className = 'plot-ask-link';
    const q = `${row.code}${row.crop || ''}当前土壤湿度${moistVal == null ? '' : moistVal + '%'}，日常田间水肥与病害预防需要注意什么？`;
    askLink.href = `chat.html?plot=${encodeURIComponent(row.code || '')}&crop=${encodeURIComponent(row.crop || '')}&q=${encodeURIComponent(q)}`;
    askLink.textContent = '问农技 AI →';
    foot.append(kindNote, askLink);

    card.append(top, meta, bar, foot);
    grid.append(card);
  }
  container.append(grid);
}

action('overview', 'plots', async () => {
  if (!token) {
    const container = el('plots-cards');
    if (container) {
      container.innerHTML = '<div class="plots-empty">请先 <a href="auth.html?next=overview"><strong>登录云端账号</strong></a> 后加载园区 12 个监测地块数据。</div>';
    }
    throw Error('请先登录账号');
  }
  const data = await api('overview/plots');
  renderPlotCards(data);
  return [
    '地块 ' + data.items.length + ' 个 · 缓存 ' + data.cache,
    ...data.items.map(row => [row.code, row.name, row.crop, '湿度 ' + (row.moisture == null ? '—' : row.moisture + '%')].join('  ·  '))
  ].join('\n');
});

/* ================= AI 农技问答：亲和气泡对话流 ================= */
const chatStream = el('chat-stream');
const chatHistory = [];

function syncChatContextSummary() {
  if (!el('chat-ctx-summary')) return;
  const p = el('plot')?.value.trim() || '未指定地块';
  const c = el('crop')?.value.trim() || '未指定作物';
  const s = el('stage')?.value.trim() || '常规生长期';
  el('chat-ctx-summary').textContent = `当前上下文：${p} · ${c} · ${s}`;
  document.querySelectorAll('.crop-pill').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.crop === c);
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatAiReplyHtml(text) {
  const lines = String(text || '').trim().split(/\n+/);
  const paragraphs = lines.map(line => {
    let safe = escapeHtml(line.trim());
    if (!safe) return '';
    safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/^(#{1,4}\s*)/, '');
    safe = safe.replace(/^((?:可能原因|主要原因|症状研判|诊断思路|管理建议|防治建议|水肥建议|处置措施|注意事项)[：:])/, '<strong>$1</strong>');
    return `<p>${safe}</p>`;
  }).filter(Boolean);
  return paragraphs.join('') +
    '<div class="msg-note">建议结合田间实拍照片与地块传感器读数进一步核实，本结果仅供参考，农事操作请以农技人员现场判断为准。</div>';
}

function appendChatBubble(role, htmlContent, contextLabel) {
  if (!chatStream) return null;
  const row = document.createElement('div');
  row.className = 'msg-row ' + role;

  const avatar = document.createElement('div');
  avatar.className = 'msg-avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = role === 'user' ? '👨‍🌾' : '🤖';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  if (contextLabel) {
    const tag = document.createElement('div');
    tag.className = 'msg-context-tag';
    tag.textContent = contextLabel;
    bubble.append(tag);
  }
  const body = document.createElement('div');
  body.innerHTML = htmlContent;
  bubble.append(body);

  row.append(avatar, bubble);
  chatStream.append(row);
  chatStream.scrollTop = chatStream.scrollHeight;
  return { row, body };
}

if (chatStream && el('questionForm')) {
  // 读取 URL 参数支持从首页或概览页一键带参直达
  const params = new URLSearchParams(location.search);
  if (params.get('plot') && el('plot')) el('plot').value = params.get('plot');
  if (params.get('crop') && el('crop')) el('crop').value = params.get('crop');
  if (params.get('stage') && el('stage')) el('stage').value = params.get('stage');
  if (params.get('q') && el('question')) el('question').value = params.get('q');
  syncChatContextSummary();

  ['plot', 'crop', 'stage'].forEach(id => el(id)?.addEventListener('input', syncChatContextSummary));

  el('crop-pills')?.addEventListener('click', e => {
    const btn = e.target.closest('.crop-pill');
    if (!btn) return;
    if (el('crop')) el('crop').value = btn.dataset.crop || '';
    if (el('plot')) el('plot').value = btn.dataset.plot || '';
    if (el('stage')) el('stage').value = btn.dataset.stage || '';
    syncChatContextSummary();
    el('question')?.focus();
  });

  chatStream.addEventListener('click', e => {
    const chip = e.target.closest('.prompt-chip');
    if (!chip) return;
    if (chip.dataset.plot && el('plot')) el('plot').value = chip.dataset.plot;
    if (chip.dataset.crop && el('crop')) el('crop').value = chip.dataset.crop;
    if (chip.dataset.stage && el('stage')) el('stage').value = chip.dataset.stage;
    if (chip.dataset.q && el('question')) el('question').value = chip.dataset.q;
    syncChatContextSummary();
    el('questionForm').requestSubmit();
  });

  el('chat-reset')?.addEventListener('click', () => {
    chatHistory.length = 0;
    chatStream.querySelectorAll('.msg-row[data-dynamic="1"], .msg-row[data-sample="1"]').forEach(n => n.remove());
  });

  el('question')?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!el('ask').disabled) el('questionForm').requestSubmit();
    }
  });

  el('questionForm').addEventListener('submit', async e => {
    e.preventDefault();
    const qInput = el('question');
    const askBtn = el('ask');
    const ansOut = el('answer');
    const question = qInput.value.trim();
    if (!question) return;

    // 首次真实提问时移除静态示例气泡，让对话流清爽聚焦
    chatStream.querySelectorAll('.msg-row[data-sample="1"]').forEach(n => n.remove());

    const plotId = el('plot').value.trim();
    const crop = el('crop').value.trim();
    const stage = el('stage').value.trim();
    const ctxLabel = [plotId, crop, stage].filter(Boolean).join(' · ');

    const userMsg = appendChatBubble('user', `<p>${escapeHtml(question)}</p>`, ctxLabel);
    if (userMsg) userMsg.row.dataset.dynamic = '1';

    if (!token) {
      const tip = appendChatBubble(
        'ai',
        '<p><strong>尚未登录云端账号：</strong>请先前往 <a href="auth.html?next=chat"><strong>登录 / 注册页面 →</strong></a> 完成登录后，即可实时调用 DeepSeek 农技模型为你解答该问题。</p>'
      );
      if (tip) tip.row.dataset.dynamic = '1';
      if (ansOut) ansOut.textContent = '请先登录账号';
      return;
    }

    askBtn.disabled = true;
    qInput.value = '';
    if (ansOut) ansOut.textContent = '处理中…';

    const pending = appendChatBubble(
      'ai',
      `<div class="typing-dots" aria-label="正在思考"><i></i><i></i><i></i></div> <span style="color:#587266;font-size:14px;margin-left:6px">正在结合 ${escapeHtml(ctxLabel || '园区环境')} 与农技知识库研判…</span>`
    );
    if (pending) pending.row.dataset.dynamic = '1';

    try {
      const result = await api('ai/chat', {
        question,
        context: { plotId, crop, stage, detectedDiseases: [] },
        history: chatHistory.slice(-6)
      });
      sessionStorage.setItem('agri_ai_verified', '1');
      chatHistory.push({ role: 'user', content: question }, { role: 'assistant', content: result.answer });
      if (pending) pending.body.innerHTML = formatAiReplyHtml(result.answer);
      if (ansOut) ansOut.textContent = result.answer;
      chatStream.scrollTop = chatStream.scrollHeight;
    } catch (error) {
      if (pending) {
        pending.body.innerHTML = `<p style="color:#b4342a"><strong>请求未能完成：</strong>${escapeHtml(error.message)}</p>`;
      }
      if (ansOut) ansOut.textContent = error.message;
    } finally {
      askBtn.disabled = false;
      qInput.focus();
    }
  });
} else {
  action('ask', 'answer', async () => {
    if (!token) throw Error('请先登录账号');
    const result = await api('ai/chat', {
      question: el('question').value,
      context: { plotId: el('plot').value, crop: el('crop').value, stage: el('stage').value, detectedDiseases: [] },
      history: []
    });
    sessionStorage.setItem('agri_ai_verified', '1');
    return result.answer;
  }, 'questionForm');
}

/* ================= 文献与消息 ================= */
const BULLETIN_CATEGORIES = [
  ['literature', '📄 农技防治文献（PDF）'],
  ['notice', '📢 园区调度公告'],
  ['news', '🌿 智慧农事资讯']
];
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
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN', { hour12: false });
}
function renderBulletins(lastUpdated) {
  el('bulletins-updated').textContent = lastUpdated ? '最近同步 ' + formatTime(lastUpdated) : '';
  const container = el('bulletins');
  container.textContent = '';
  for (const [category, label] of BULLETIN_CATEGORIES) {
    const rows = bulletinItems.filter(row => row.category === category);
    const group = document.createElement('div');
    group.className = 'bulletin-group';
    const heading = document.createElement('h3');
    heading.textContent = `${label}（${rows.length}）`;
    group.append(heading);
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'bulletin-empty';
      empty.textContent = '当前分类暂无条目';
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
      meta.textContent = ['更新于 ' + formatTime(row.updatedAt), formatBytes(row.sizeBytes)].filter(Boolean).join(' · ');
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
        download.type = 'button';
        download.dataset.download = row.id;
        download.textContent = '📥 下载 PDF 手册';
        entry.append(download);
      }
      const note = document.createElement('small');
      note.className = 'bulletin-note';
      note.style.display = 'block';
      entry.append(note);
      group.append(entry);
    }
    container.append(group);
  }
}

if (el('bulletins-refresh')) el('bulletins-refresh').onclick = async () => {
  const button = el('bulletins-refresh');
  button.disabled = true;
  el('bulletins').innerHTML = '<div class="plots-empty">正在同步园区知识库与通知列表…</div>';
  try {
    if (!token) throw Error('请先登录云端账号后加载文献与公告列表');
    const data = await api('bulletins');
    bulletinItems = data.items;
    renderBulletins(data.lastUpdated);
  } catch (error) {
    el('bulletins').innerHTML = `<div class="plots-empty">${escapeHtml(error.message)}</div>`;
  } finally {
    button.disabled = false;
  }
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
    const response = await fetch('/api/bulletins/' + encodeURIComponent(button.dataset.download), {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store'
    });
    if (response.status === 401) {
      sessionExpired();
      throw Error('登录已过期，请重新登录');
    }
    if (!response.ok) {
      let message = '下载失败';
      try {
        const data = await response.json();
        message = data.message || data.error || message;
      } catch {}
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
    note.textContent = '✅ 已开始下载';
  } catch (error) {
    note.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

if (token) {
  el('bulletins-refresh')?.click();
  if (el('plots-cards') && el('overview')) el('overview').click();
}
if (el('ai') && sessionStorage.getItem('agri_ai_verified')) el('ai').textContent = '🟢 已返回回答';
