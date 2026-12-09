import './config.mjs';
import { cachedOverview, cacheStatus } from './cloud-cache.mjs';
import http from 'node:http';
import { ChatError, askDeepSeek, createChatLimiter, readChatBody, validateChat } from './chat.mjs';
import crypto from 'node:crypto';
import path from 'node:path';
import { readRetailPriceRows } from './excel.mjs';
import {
  audit,
  createSelfRegisteredUser,
  currentTime,
  db,
  deleteBulletinById,
  getBulletinById,
  getLatestBulletinUpdatedAt,
  getUserById,
  getUserByUsername,
  insertBulletin,
  listBulletins,
  updateBulletinFile,
  updateBulletinText,
  verifyPassword,
  withTransaction,
} from './db.mjs';
import { createRegistrationLimiter, validateRegistration } from './registration.mjs';
import { aiHealth, aiKbIngest, aiKbStats, aiRetrieve, aiBaseUrl } from './ai.mjs';
import {
  MAX_IMAGE_BYTES,
  ackCommand,
  detectAndStore,
  getDiagnosis,
  listCommands,
  listDevices,
  listDiagnoses,
  listReadings,
  plotHealthOverview,
  recordReading,
  runFullDiagnose,
} from './disease.mjs';
import {
  MAX_PDF_BYTES,
  deleteLiteratureFile,
  readLiteratureFile,
  saveLiteratureFile,
  validatePdf,
} from './literature.mjs';
import {
  calculateCommodityPricing,
  createDownstreamOrder,
  createFarmingInput,
  getFarmingOverview,
  getLiveWeather,
  getWeatherImpact,
  restockUpstreamPartner,
  validateFarmingInput,
} from './farming-ops.mjs';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const TOKEN_SECRET = process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex');
const acquireChat = createChatLimiter();
const allowRegistration = createRegistrationLimiter();
const resources = {
  plots: {
    table: 'plots',
    fields: ['code', 'name', 'area_mu', 'crop', 'moisture', 'region'],
  },
  teams: {
    table: 'teams',
    fields: ['name', 'description', 'member_count'],
  },
  'aid-records': {
    table: 'aid_records',
    fields: ['helper_name', 'farmer_name', 'note', 'started_on', 'ended_on'],
  },
};
const permissions = {
  admin: new Set(['read', 'write', 'review', 'payout', 'detect', 'user_admin']),
  manager: new Set(['read', 'write', 'review', 'detect']),
  farmer: new Set(['read', 'detect']),
  buyer: new Set(['read']),
};

/**
 * 修正 HTTP 头里的中文文件名。
 *
 * HTTP 头按 RFC 7230 规定是 Latin-1，中文文件名有两种常见传法：
 *   a) 客户端直接塞 UTF-8 字节 → 服务端读到 "À±½·Ò¶Æ¬"（mojibake）
 *   b) 客户端 percent-encode → "G03-%E8%BE%A3%E6%A4%92.png"
 * 这里两种都还原成正常中文。若都不匹配则原样返回。
 */
function decodeHeaderName(raw) {
  if (!raw) return '';
  const value = Array.isArray(raw) ? raw[0] : String(raw);
  if (!value) return '';

  // (b) percent-encoded：出现 %XX 就尝试解码
  if (/%[0-9a-fA-F]{2}/.test(value)) {
    try {
      const decoded = decodeURIComponent(value);
      if (!decoded.includes('\ufffd')) return decoded;
    } catch {
      /* 非法转义，落到下面的分支 */
    }
  }

  // 纯 ASCII 无需处理
  if (/^[\x20-\x7e]*$/.test(value)) return value;

  // (a) mojibake 还原：按 Latin-1 取字节再按 UTF-8 解码
  try {
    const recovered = Buffer.from(value, 'latin1').toString('utf8');
    return recovered.includes('\ufffd') ? value : recovered;
  } catch {
    return value;
  }
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 2_000_000) reject(new Error('请求体过大'));
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try { resolve(JSON.parse(body)); } catch { reject(new Error('请求体必须是 JSON')); }
    });
    req.on('error', reject);
  });
}

/**
 * 读取二进制请求体（图片上传用）。
 * 与 readBody 分开，避免把二进制当 JSON 解析。
 */
function readBinary(req, maxBytes = MAX_IMAGE_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error(`图片超过上限 ${(maxBytes / 1024 / 1024).toFixed(0)}MB`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function createToken(user) {
  const payload = Buffer.from(JSON.stringify({ sub: user.id, role: user.role, exp: Date.now() + 8 * 60 * 60 * 1000 })).toString('base64url');
  const signature = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

async function getAuth(req) {
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Bearer ')) return null;
  const [payload, signature] = header.slice(7).split('.');
  if (!payload || !signature) return null;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    const token = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (token.exp < Date.now()) return null;
    return await getUserById(token.sub);
  } catch {
    return null;
  }
}

async function requireUser(req, res, permission = 'read') {
  const user = await getAuth(req);
  if (!user) {
    json(res, 401, { error: 'UNAUTHORIZED', message: '请先登录' });
    return null;
  }
  if (!permissions[user.role]?.has(permission)) {
    json(res, 403, { error: 'FORBIDDEN', message: '当前角色没有此操作权限' });
    return null;
  }
  return user;
}

function serializeRows(rows) {
  return rows.map((row) => ({ ...row }));
}

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

// ---- 文献与消息（bulletins）辅助 ----

/** DB 行 → 列表契约字段（camelCase；hasFile 以 file_name 非空为准） */
function serializeBulletin(row) {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    summary: row.summary,
    fileName: row.file_name,
    sizeBytes: row.size_bytes,
    hasFile: Boolean(row.file_name),
    updatedAt: row.updated_at,
    createdAt: row.created_at,
  };
}

/** PDF 二进制响应；中文文件名按 RFC 5987 用 filename*=UTF-8'' 传递，前端 decodeURIComponent 还原 */
function sendPdf(res, buffer, fileName) {
  res.writeHead(200, {
    'Content-Type': 'application/pdf',
    'Content-Length': buffer.length,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
  });
  res.end(buffer);
}

/** 标题规范化：非字符串/空/超 120 字返回 null */
function normalizeBulletinTitle(value) {
  const title = typeof value === 'string' ? value.trim() : '';
  return title && title.length <= 120 ? title : null;
}

/** 摘要规范化：允许为空，仅超 400 字返回 null */
function normalizeBulletinSummary(value) {
  const summary = typeof value === 'string' ? value.trim() : '';
  return summary.length <= 400 ? summary : null;
}

/** PDF 校验失败 → 契约错误响应体 */
function pdfValidationBody(check) {
  if (check.code === 'TOO_LARGE') return { error: 'FILE_TOO_LARGE', message: 'PDF 文件超过上限 20MB' };
  if (check.code === 'INVALID_PDF') return { error: 'INVALID_PDF', message: '仅支持 PDF 文件' };
  return { error: 'EMPTY_BODY', message: '请求体为空，请以二进制方式上传 PDF' };
}

async function handle(req, res) {
  if (req.method === 'OPTIONS') return json(res, 204, {});
  const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
  const parts = url.pathname.split('/').filter(Boolean);

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return json(res, 200, { ok: true, service: 'agri-warehouse-backend', cache: cacheStatus(), time: currentTime() });
  }

  // A browser opening the configured base address should get a clear service
  // identity instead of the protected-route "请先登录" response.
  if (req.method === 'GET' && url.pathname === '/') {
    return json(res, 200, {
      ok: true,
      service: 'agri-warehouse-backend',
      health: '/api/health',
      message: '助农仓后端已运行',
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/login') {
    const body = await readBody(req);
    const user = await getUserByUsername(String(body.username ?? ''));
    if (!user || !verifyPassword(String(body.password ?? ''), user.password_hash)) {
      return json(res, 401, { error: 'INVALID_CREDENTIALS', message: '账号或密码错误' });
    }
    return json(res, 200, {
      token: createToken(user),
      user: { id: user.id, username: user.username, displayName: user.display_name, role: user.role },
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/register') {
    res.setHeader('Cache-Control', 'no-store');
    if (!allowRegistration(req.socket.remoteAddress)) {
      res.setHeader('Retry-After', '60');
      return json(res, 429, { error: 'RATE_LIMITED', message: '注册尝试过于频繁，请稍后再试' });
    }
    const input = validateRegistration(await readBody(req));
    if (input.error) return json(res, 400, { error: 'INVALID_REGISTRATION', message: input.error });
    const user = await createSelfRegisteredUser(input.username, input.displayName, input.password);
    if (!user) return json(res, 409, { error: 'ACCOUNT_EXISTS', message: '账号已存在，请使用原密码登录' });
    await audit(null, 'self_register', 'users', user.id, JSON.stringify({ role: user.role }));
    return json(res, 201, {
      token: createToken(user),
      user: { id: user.id, username: user.username, displayName: user.display_name, role: user.role },
    });
  }

  if (url.pathname.startsWith('/api/hardware/') && process.env.NODE_ENV === 'production') {
    const expected = process.env.DEVICE_TOKEN;
    if (!expected || req.headers['x-device-token'] !== expected) {
      return json(res, 401, { error: 'INVALID_DEVICE_TOKEN', message: '设备令牌校验失败' });
    }
  }

  // ==========================================================
  // 端 · 硬件上报通道（不走用户登录，走设备令牌）
  //
  // STM32 套件无账号体系，用 DEVICE_TOKEN 鉴权：
  // 未配置 DEVICE_TOKEN 时放行（便于局域网联调）；
  // 配置后设备必须在 X-Device-Token 头里带上正确值。
  // ==========================================================
  if (req.method === 'POST' && url.pathname === '/api/hardware/readings') {
    const expected = process.env.DEVICE_TOKEN ?? '';
    if (expected) {
      const provided = req.headers['x-device-token'] ?? '';
      if (provided !== expected) {
        return json(res, 401, { error: 'INVALID_DEVICE_TOKEN', message: '设备令牌校验失败' });
      }
    }
    const body = await readBody(req);
    try {
      const saved = await recordReading(body);
      return json(res, 201, { ok: true, ...saved });
    } catch (error) {
      return json(res, 400, { error: 'INVALID_READING', message: error.message });
    }
  }

  // 设备轮询待执行指令（AI Agent 下发的水泵/报警动作）
  if (req.method === 'GET' && url.pathname === '/api/hardware/commands') {
    const expected = process.env.DEVICE_TOKEN ?? '';
    if (expected) {
      const provided = req.headers['x-device-token'] ?? '';
      if (provided !== expected) {
        return json(res, 401, { error: 'INVALID_DEVICE_TOKEN', message: '设备令牌校验失败' });
      }
    }
    const items = await listCommands({
      deviceId: url.searchParams.get('deviceId') ?? undefined,
      plotCode: url.searchParams.get('plotCode') ?? url.searchParams.get('plotId') ?? undefined,
      status: url.searchParams.get('status') ?? 'pending',
    });
    return json(res, 200, { items: serializeRows(items) });
  }

  // 设备回执：确认指令已执行
  if (req.method === 'POST' && parts[1] === 'hardware' && parts[2] === 'commands' && parts[4] === 'ack') {
    const id = parseId(parts[3]);
    if (!id) return json(res, 400, { error: 'INVALID_ID', message: '无效的指令 ID' });
    const body = await readBody(req);
    const ok = await ackCommand(id, body.outcome ?? 'acked');
    return json(res, ok ? 200 : 404, { ok });
  }

  // ==========================================================
  // 农 · 农户定位、产量品质、水肥药 PHI、供应链与气象农事联动（公开只读）
  // 置于全局 requireUser 之前，允许未登录演示访客直接获取 200 JSON
  // ==========================================================
  if (req.method === 'GET' && url.pathname === '/api/farming/overview') {
    return json(res, 200, await getFarmingOverview());
  }

  if (req.method === 'GET' && url.pathname === '/api/farming/weather-impact') {
    const result = getWeatherImpact(url.searchParams.get('scenario'));
    if (!result.ok) {
      return json(res, 400, { error: result.error, message: result.message });
    }
    return json(res, 200, result);
  }

  // 园区实况气象（Open-Meteo 每小时自动刷新 + 7 日预报，外网不可用时降级为园区缓存）
  if (req.method === 'GET' && url.pathname === '/api/farming/live-weather') {
    const force = url.searchParams.get('refresh') === '1';
    return json(res, 200, { ok: true, ...(await getLiveWeather(force)) });
  }

  // 商品分级动态计价与农户收益核算器（公开只读，可按批次或自定义参数试算）
  if (req.method === 'GET' && url.pathname === '/api/farming/pricing') {
    const query = Object.fromEntries(url.searchParams.entries());
    return json(res, 200, await calculateCommodityPricing(query));
  }

  const user = await requireUser(req, res, 'read');
  if (!user) return;

  // 下游采购方在线下单：PHI 拦截 + 批次锁库 + 包装扣库 + 农户结算单
  if (req.method === 'POST' && url.pathname === '/api/farming/orders') {
    if (!['admin', 'manager', 'buyer'].includes(user.role)) {
      return json(res, 403, { error: 'FORBIDDEN', message: '仅采购方或园区管理员可提交采购订单' });
    }
    let body;
    try { body = await readBody(req); } catch (error) {
      return json(res, 400, { error: 'INVALID_JSON', message: error.message });
    }
    const result = await withTransaction(() => createDownstreamOrder(body, user));
    if (!result.ok) return json(res, result.status, { error: result.error, message: result.message });
    await audit(user.id, 'create_order', 'supply_orders', result.order.id, JSON.stringify({
      orderNo: result.order.orderNo, batchCode: result.order.batchCode,
      quantityKg: result.order.quantityKg, amountYuan: result.order.amountYuan, payoutId: result.payoutId,
    }));
    const { status, ...payload } = result;
    return json(res, status, payload);
  }

  // 上游农资集采补货入库
  if (req.method === 'POST' && url.pathname === '/api/farming/restock') {
    if (!['admin', 'manager'].includes(user.role)) {
      return json(res, 403, { error: 'FORBIDDEN', message: '仅园区管理员可执行集采补货' });
    }
    let body;
    try { body = await readBody(req); } catch (error) {
      return json(res, 400, { error: 'INVALID_JSON', message: error.message });
    }
    const result = await restockUpstreamPartner(body);
    if (!result.ok) return json(res, result.status, { error: result.error, message: result.message });
    await audit(user.id, 'restock', 'supply_partners', result.partner.id, JSON.stringify(body));
    return json(res, 200, result);
  }

  // 农事水肥药投入登记（需登录且角色为 admin / manager / farmer）
  if (req.method === 'POST' && url.pathname === '/api/farming/inputs') {
    if (!['admin', 'manager', 'farmer'].includes(user.role)) {
      return json(res, 403, { error: 'FORBIDDEN', message: '当前角色没有此操作权限' });
    }
    let body;
    try {
      body = await readBody(req);
    } catch (error) {
      return json(res, 400, { error: 'INVALID_JSON', message: error.message });
    }
    const checked = validateFarmingInput(body);
    if (checked.error) {
      return json(res, 400, { error: 'INVALID_FARMING_INPUT', message: checked.error });
    }
    const item = await createFarmingInput(checked.value, user);
    await audit(
      user.id,
      'create',
      'fert_pesticide_logs',
      item.id,
      JSON.stringify({
        plotCode: item.plotCode,
        crop: item.crop,
        opType: item.opType,
        productName: item.productName,
        phiDays: item.phiDays,
      })
    );
    return json(res, 201, { ok: true, item });
  }

  if (req.method === 'POST' && url.pathname === '/api/ai/chat') {
    res.setHeader('Cache-Control', 'no-store');
    const operator = await requireUser(req, res, 'detect');
    if (!operator) return;
    let release;
    try {
      const payload = validateChat(await readChatBody(req));
      release = acquireChat(operator.id);
      return json(res, 200, await askDeepSeek(payload));
    } catch (error) {
      const status = error instanceof ChatError ? error.status : 502;
      if (status === 429) res.setHeader('Retry-After', '60');
      return json(res, status, { message: error instanceof ChatError ? error.message : 'AI 服务暂不可用，请稍后重试' });
    } finally {
      release?.();
    }
  }

  // ==========================================================
  // 智 · AI 服务健康度（透传给前端做能力展示）
  // ==========================================================
  if (req.method === 'GET' && parts[1] === 'ai' && parts[2] === 'health') {
    const health = await aiHealth();
    return json(res, 200, { ...health, configuredBaseUrl: aiBaseUrl(), backend: 'agri-warehouse-backend' });
  }

  if (req.method === 'GET' && parts[1] === 'ai' && parts[2] === 'kb' && parts[3] === 'stats') {
    const result = await aiKbStats();
    return json(res, result.ok ? 200 : 502, result.ok ? result.data : { error: 'AI_UNAVAILABLE', message: result.error });
  }

  if (req.method === 'POST' && parts[1] === 'ai' && parts[2] === 'kb' && parts[3] === 'ingest') {
    const operator = await requireUser(req, res, 'write');
    if (!operator) return;
    const body = await readBody(req);
    const result = await aiKbIngest(body.reset !== false);
    if (!result.ok) return json(res, 502, { error: 'AI_UNAVAILABLE', message: result.error });
    await audit(operator.id, 'kb_ingest', 'kb', null, JSON.stringify(result.data ?? {}));
    return json(res, 200, result.data);
  }

  if (req.method === 'POST' && parts[1] === 'ai' && parts[2] === 'retrieve') {
    const body = await readBody(req);
    if (!body.query) return json(res, 400, { error: 'MISSING_QUERY', message: 'query 不能为空' });
    const result = await aiRetrieve({
      query: String(body.query),
      top_k: Number(body.topK ?? body.top_k ?? 3),
      crop: body.crop ?? null,
      doc_type: body.docType ?? body.doc_type ?? null,
      disease: body.disease ?? null,
    });
    if (!result.ok) return json(res, 502, { error: 'AI_UNAVAILABLE', message: result.error });
    return json(res, 200, result.data);
  }

  // ==========================================================
  // 智 · 病害图片识别（闭环第 ②③④ 步：上传 → YOLO → 入库）
  // 请求体为图片二进制，query 携带 plotId / crop / stage
  // ==========================================================
  if (req.method === 'POST' && parts[1] === 'disease' && parts[2] === 'detect') {
    const uploader = await requireUser(req, res, 'detect');
    if (!uploader) return;
    let buffer;
    try {
      buffer = await readBinary(req);
    } catch (error) {
      return json(res, 413, { error: 'IMAGE_TOO_LARGE', message: error.message });
    }
    if (!buffer.length) return json(res, 400, { error: 'EMPTY_BODY', message: '请求体为空，请以二进制方式上传图片' });

    const result = await detectAndStore({
      buffer,
      mimeType: req.headers['content-type'] ?? 'image/jpeg',
      originalName: decodeHeaderName(req.headers['x-file-name']),
      plotCode: url.searchParams.get('plotCode') ?? url.searchParams.get('plotId') ?? '',
      crop: url.searchParams.get('crop') ?? '',
      stage: url.searchParams.get('stage') ?? '',
      uploaderId: uploader.id,
    });
    if (!result.ok) return json(res, 502, { error: 'AI_UNAVAILABLE', message: result.error, imageId: result.imageId });
    await audit(uploader.id, 'detect', 'disease_images', result.imageId, JSON.stringify({ detector: result.detector, count: result.detections.length }));
    return json(res, 200, result);
  }

  // ==========================================================
  // 智 · 完整诊断闭环（第 ②~⑦ 步：图片 → YOLO → RAG → LLM → 入库 → 硬件指令）
  // ==========================================================
  if (req.method === 'POST' && parts[1] === 'disease' && parts[2] === 'diagnose') {
    const uploader = await requireUser(req, res, 'detect');
    if (!uploader) return;
    let buffer;
    try {
      buffer = await readBinary(req);
    } catch (error) {
      return json(res, 413, { error: 'IMAGE_TOO_LARGE', message: error.message });
    }
    if (!buffer.length) return json(res, 400, { error: 'EMPTY_BODY', message: '请求体为空，请以二进制方式上传图片' });

    const result = await runFullDiagnose({
      buffer,
      mimeType: req.headers['content-type'] ?? 'image/jpeg',
      originalName: decodeHeaderName(req.headers['x-file-name']),
      plotCode: url.searchParams.get('plotCode') ?? url.searchParams.get('plotId') ?? '',
      crop: url.searchParams.get('crop') ?? '',
      stage: url.searchParams.get('stage') ?? '',
      uploaderId: uploader.id,
      useLlm: url.searchParams.get('useLlm') !== 'false',
    });
    return json(res, result.ok ? 200 : 502, result);
  }

  // 诊断历史 / 详情
  if (req.method === 'GET' && parts[1] === 'diagnoses' && parts.length === 2) {
    const items = await listDiagnoses({
      plotCode: url.searchParams.get('plotCode') ?? url.searchParams.get('plotId') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
      limit: url.searchParams.get('limit') ?? 20,
    });
    return json(res, 200, { items });
  }
  if (req.method === 'GET' && parts[1] === 'diagnoses' && parts.length === 3) {
    const id = parseId(parts[2]);
    const item = id ? await getDiagnosis(id) : null;
    if (!item) return json(res, 404, { error: 'NOT_FOUND', message: '诊断记录不存在' });
    return json(res, 200, item);
  }

  // ==========================================================
  // 端 · 硬件只读查询
  // ==========================================================
  if (req.method === 'GET' && parts[1] === 'hardware' && parts[2] === 'devices') {
    return json(res, 200, { items: serializeRows(await listDevices()) });
  }
  if (req.method === 'GET' && parts[1] === 'hardware' && parts[2] === 'readings') {
    // 同时接受 plotId 与 plotCode 两种写法：前者是设备上报时的字段名，
    // 后者是业务库的列名。只认其一会让调用方静默拿到全量数据（不过滤）。
    const items = await listReadings({
      plotCode: url.searchParams.get('plotCode') ?? url.searchParams.get('plotId') ?? undefined,
      deviceId: url.searchParams.get('deviceId') ?? undefined,
      limit: url.searchParams.get('limit') ?? 50,
    });
    return json(res, 200, { items: serializeRows(items) });
  }

  // 地块健康总览（供 3D 大屏标红告警）
  if (req.method === 'GET' && parts[1] === 'overview' && parts[2] === 'plots') {
    return json(res, 200, await cachedOverview(`agri:overview:v1:${user.id}:${user.role}`, async () => ({ items: serializeRows(await plotHealthOverview()) })));
  }

  if (req.method === 'GET' && parts[1] === 'prices') {
    const filters = [];
    const params = [];
    for (const key of ['region', 'city', 'review_status']) {
      if (url.searchParams.has(key)) { filters.push(`${key} = ?`); params.push(url.searchParams.get(key)); }
    }
    if (!['admin', 'manager'].includes(user.role)) {
      filters.push('review_status = ?');
      params.push('approved');
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const rows = await db.prepare(`SELECT * FROM price_records ${where} ORDER BY price_date DESC, name`).all(...params);
    return json(res, 200, { items: serializeRows(rows) });
  }

  if (req.method === 'POST' && parts[1] === 'prices' && parts[2] === 'upsert') {
    const writer = await requireUser(req, res, 'write');
    if (!writer) return;
    const body = await readBody(req);
    const required = ['name', 'retailPricePerKg', 'priceDate'];
    if (required.some((key) => body[key] === undefined || body[key] === '')) {
      return json(res, 400, { error: 'INVALID_PRICE', message: '名称、零售价和价格日期不能为空' });
    }
    const timestamp = currentTime();
    const stmt = db.prepare(`
      INSERT INTO price_records(name, spec, unit, weight_kg, retail_price_per_kg, region, city, market, price_date, source_type, source, source_url, review_status, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
      ON CONFLICT(name, spec, unit, region, city, price_date) DO UPDATE SET
        weight_kg=excluded.weight_kg, retail_price_per_kg=excluded.retail_price_per_kg, market=excluded.market,
        source_type=excluded.source_type, source=excluded.source, source_url=excluded.source_url,
        review_status='pending', updated_at=excluded.updated_at, created_by=excluded.created_by
    `);
    await stmt.run(body.name, body.spec ?? '', body.unit ?? '', body.weightKg ?? null, body.retailPricePerKg, body.region ?? '东北', body.city ?? '待核实', body.market ?? '', body.priceDate, body.sourceType ?? 'manual', body.source ?? '', body.sourceUrl ?? '', writer.id, timestamp, timestamp);
    await audit(writer.id, 'upsert', 'price_records', null, JSON.stringify(body));
    return json(res, 200, { ok: true, reviewStatus: 'pending' });
  }

  if (req.method === 'POST' && parts[1] === 'import' && parts[2] === 'excel') {
    const writer = await requireUser(req, res, 'write');
    if (!writer) return;
    const body = await readBody(req);
    if (!body.path || path.extname(body.path).toLowerCase() !== '.xlsx') return json(res, 400, { error: 'INVALID_FILE', message: '需要本机 .xlsx 文件路径' });
    const rows = await readRetailPriceRows(path.resolve(body.path), body);
    const upsert = db.prepare(`
      INSERT INTO price_records(name, spec, unit, weight_kg, retail_price_per_kg, region, city, market, price_date, source_type, source, source_url, review_status, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(name, spec, unit, region, city, price_date) DO UPDATE SET
        weight_kg=excluded.weight_kg, retail_price_per_kg=excluded.retail_price_per_kg, market=excluded.market,
        source_type=excluded.source_type, source=excluded.source, source_url=excluded.source_url,
        review_status='pending', updated_at=excluded.updated_at, created_by=excluded.created_by
    `);
    await withTransaction(async () => {
      const timestamp = currentTime();
      for (const row of rows) await upsert.run(row.name, row.spec, row.unit, row.weightKg, row.retailPricePerKg, row.region, row.city, row.market, row.priceDate, row.sourceType, row.source, row.sourceUrl, 'pending', writer.id, timestamp, timestamp);
      await audit(writer.id, 'import', 'price_records', null, JSON.stringify({ file: body.path, rows: rows.length }));
    });
    return json(res, 200, { imported: rows.length, reviewStatus: 'pending' });
  }

  if (parts[1] === 'prices' && parts[2] === 'export') {
    const rows = await db.prepare('SELECT * FROM price_records ORDER BY price_date DESC, name').all();
    return json(res, 200, { items: serializeRows(rows), note: 'Excel 导出由本地脚本生成，数据库为正式数据源' });
  }

  const resource = resources[parts[1]];
  if (resource && req.method === 'GET' && parts.length === 2) {
    // 非 admin/manager 只能看到已审核通过的数据，且该约束优先于 ?reviewStatus=，
    // 防止普通角色通过查询参数越权看到 pending/rejected 记录。
    const canSeeAll = ['admin', 'manager'].includes(user.role);
    const want = url.searchParams.get('reviewStatus');
    const conditions = [];
    const params = [];
    if (!canSeeAll) {
      conditions.push("review_status = 'approved'");
    } else if (want) {
      conditions.push('review_status = ?');
      params.push(want);
    }
    const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
    const rows = await db.prepare(`SELECT * FROM ${resource.table}${where} ORDER BY id DESC`).all(...params);
    return json(res, 200, { items: serializeRows(rows) });
  }
  // ⚠️ 必须排除 `POST /{resource}/:id/review`（同样是 4 段路径 + POST）。
  // 否则它会被本分支的「更新」逻辑吞掉：body 里是 {action, note}，
  // 不含 resource.fields 的任何字段 → 直接返回 400 EMPTY_ENTITY，
  // 下面专门处理 review 的分支（`parts[3] === 'review'`）**永远执行不到**。
  // 实测：admin 调 /api/plots/1/review 得到 {"error":"EMPTY_ENTITY"} 而非审核结果。
  const isReviewPath = parts.length === 4 && parts[3] === 'review';
  if (resource && !isReviewPath && ['POST', 'PATCH', 'DELETE'].includes(req.method)) {
    const writer = await requireUser(req, res, 'write');
    if (!writer) return;
    const id = parseId(parts[2]);
    if (req.method === 'POST' && parts.length === 2) {
      const body = await readBody(req);
      const fields = resource.fields.filter((field) => body[field] !== undefined);
      if (!fields.length) return json(res, 400, { error: 'EMPTY_ENTITY', message: '没有可写字段' });
      const values = fields.map((field) => body[field]);
      const timestamp = currentTime();
      const result = await db.prepare(`INSERT INTO ${resource.table}(${fields.join(',')}, created_by, created_at, updated_at) VALUES (${fields.map(() => '?').join(',')}, ?, ?, ?)`).run(...values, writer.id, timestamp, timestamp);
      await audit(writer.id, 'create', resource.table, Number(result.lastInsertRowid), JSON.stringify(body));
      return json(res, 201, { id: Number(result.lastInsertRowid), reviewStatus: 'pending' });
    }
    if (!id) return json(res, 400, { error: 'INVALID_ID', message: '无效的记录 ID' });
    if (req.method === 'DELETE') {
      await db.prepare(`DELETE FROM ${resource.table} WHERE id = ?`).run(id);
      await audit(writer.id, 'delete', resource.table, id);
      return json(res, 200, { ok: true });
    }
    const body = await readBody(req);
    const fields = resource.fields.filter((field) => body[field] !== undefined);
    if (!fields.length) return json(res, 400, { error: 'EMPTY_ENTITY', message: '没有可写字段' });
    const timestamp = currentTime();
    await db.prepare(`UPDATE ${resource.table} SET ${fields.map((field) => `${field} = ?`).join(', ')}, review_status = 'pending', updated_at = ? WHERE id = ?`).run(...fields.map((field) => body[field]), timestamp, id);
    await audit(writer.id, 'update', resource.table, id, JSON.stringify(body));
    return json(res, 200, { ok: true, reviewStatus: 'pending' });
  }

  if (req.method === 'POST' && parts.length === 4 && parts[3] === 'review' && (resources[parts[1]] || parts[1] === 'prices')) {
    const reviewer = await requireUser(req, res, 'review');
    if (!reviewer) return;
    const id = parseId(parts[2]);
    const body = await readBody(req);
    const status = body.action === 'approve' ? 'approved' : body.action === 'reject' ? 'rejected' : null;
    if (!id || !status) return json(res, 400, { error: 'INVALID_REVIEW', message: 'action 必须是 approve 或 reject' });
    const table = resources[parts[1]]?.table ?? 'price_records';
    await db.prepare(`UPDATE ${table} SET review_status = ?, reviewed_by = ?, review_note = ?, updated_at = ? WHERE id = ?`).run(status, reviewer.id, body.note ?? '', currentTime(), id);
    await audit(reviewer.id, status, table, id, body.note ?? '');
    return json(res, 200, { ok: true, reviewStatus: status });
  }

  // ---- 用户管理（user_admin）----
  if (req.method === 'GET' && parts[1] === 'users' && parts.length === 2) {
    const operator = await requireUser(req, res, 'user_admin');
    if (!operator) return;
    // 绝不返回 password_hash
    const rows = await db.prepare(
      'SELECT id, username, display_name, role, created_at FROM users ORDER BY id'
    ).all();
    return json(res, 200, { items: serializeRows(rows) });
  }

  if (req.method === 'POST' && parts[1] === 'users' && parts[3] === 'role') {
    const operator = await requireUser(req, res, 'user_admin');
    if (!operator) return;
    const id = parseId(parts[2]);
    const body = await readBody(req);
    const role = String(body.role ?? '');
    if (!id || !['admin', 'manager', 'farmer', 'buyer'].includes(role)) {
      return json(res, 400, { error: 'INVALID_ROLE', message: '角色必须是 admin/manager/farmer/buyer' });
    }
    if (id === operator.id) {
      return json(res, 400, { error: 'CANNOT_MODIFY_SELF', message: '不能修改自己的角色' });
    }
    const target = await db.prepare('SELECT id FROM users WHERE id = ?').get(id);
    if (!target) return json(res, 404, { error: 'USER_NOT_FOUND', message: '用户不存在' });
    await db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
    await audit(operator.id, 'update_role', 'users', id, JSON.stringify({ role }));
    return json(res, 200, { ok: true, role });
  }

  // ---- 结算账户（read，供提现页选择账户）----
  if (req.method === 'GET' && parts[1] === 'settlement-accounts' && parts.length === 2) {
    const rows = await db.prepare(
      'SELECT id, owner_user_id, provider, account_name, account_masked, status FROM settlement_accounts ORDER BY id'
    ).all();
    return json(res, 200, { items: serializeRows(rows) });
  }

  // ---- 提现（payout）----
  if (req.method === 'GET' && parts[1] === 'payouts' && parts.length === 2) {
    const operator = await requireUser(req, res, 'payout');
    if (!operator) return;
    const rows = await db.prepare(`
      SELECT p.id, p.account_id, p.amount_cent, p.status, p.provider_trade_no,
             p.review_note, p.created_by, p.created_at, p.updated_at,
             s.account_name, s.account_masked, s.provider,
             u.username AS created_by_name
      FROM payout_requests p
      LEFT JOIN settlement_accounts s ON s.id = p.account_id
      LEFT JOIN users u ON u.id = p.created_by
      ORDER BY p.id DESC
    `).all();
    return json(res, 200, { items: serializeRows(rows) });
  }

  if (req.method === 'POST' && parts[1] === 'payouts') {
    const operator = await requireUser(req, res, 'payout');
    if (!operator) return;
    const body = await readBody(req);
    const accountId = Number(body.accountId);
    const amountCent = Number(body.amountCent);
    if (!Number.isInteger(accountId) || !Number.isInteger(amountCent) || amountCent <= 0) {
      return json(res, 400, { error: 'INVALID_PAYOUT', message: '需要有效的 accountId 与正整数 amountCent' });
    }
    const account = await db.prepare('SELECT id FROM settlement_accounts WHERE id = ?').get(accountId);
    if (!account) return json(res, 404, { error: 'ACCOUNT_NOT_FOUND', message: '结算账户不存在' });
    const timestamp = currentTime();
    // 数据库为正式数据源：提现申请真实落库（status=pending），不再返回 501 占位
    const result = await db.prepare(`
      INSERT INTO payout_requests(account_id, amount_cent, status, created_by, created_at, updated_at)
      VALUES (?, ?, 'pending', ?, ?, ?)
    `).run(accountId, amountCent, operator.id, timestamp, timestamp);
    await audit(operator.id, 'create_payout', 'payout_requests', Number(result.lastInsertRowid),
          JSON.stringify({ accountId, amountCent }));
    return json(res, 201, { id: Number(result.lastInsertRowid), status: 'pending' });
  }

  // ==========================================================
  // 文 · 文献与消息（bulletins）
  //
  // GET 列表/下载复用上方统一的 requireUser('read')（四角色均放行）；
  // 写端点（创建/上传/更新/删除）二次校验 'write'（admin/manager）。
  // 文件正文不进库：DB 只存 file_name/mime_type/size_bytes，
  // PDF 落盘 AGRI_DATA_DIR/literature/（见 literature.mjs）。
  // ==========================================================
  if (parts[1] === 'bulletins') {
    // 1) 列表：updatedAt 降序 + 全库最近更新时间
    if (req.method === 'GET' && parts.length === 2) {
      const rows = await listBulletins();
      return json(res, 200, { items: rows.map(serializeBulletin), lastUpdated: await getLatestBulletinUpdatedAt() });
    }

    // 2) 下载文献 PDF
    if (req.method === 'GET' && parts.length === 3) {
      const id = parseId(parts[2]);
      const row = id ? await getBulletinById(id) : null;
      // 公告/资讯没有文件字段，与 id 不存在一并按 BULLETIN_NOT_FOUND 处理
      if (!row || !row.file_name) return json(res, 404, { error: 'BULLETIN_NOT_FOUND' });
      const buffer = readLiteratureFile(row.file_name);
      if (!buffer) return json(res, 404, { error: 'FILE_MISSING', message: '文件不存在，请联系管理员' });
      return sendPdf(res, buffer, row.file_name);
    }

    // 3) 创建文字消息（公告/资讯；文献必须走上传端点）
    if (req.method === 'POST' && parts.length === 2) {
      const writer = await requireUser(req, res, 'write');
      if (!writer) return;
      const body = await readBody(req);
      if (body.category === 'literature') {
        return json(res, 400, { error: 'INVALID_CATEGORY', message: '文献必须通过上传接口创建' });
      }
      if (body.category !== 'notice' && body.category !== 'news') {
        return json(res, 400, { error: 'INVALID_CATEGORY', message: 'category 必须是 notice 或 news' });
      }
      const title = normalizeBulletinTitle(body.title);
      if (!title) return json(res, 400, { error: 'INVALID_TITLE', message: '标题不能为空且不超过 120 字' });
      const summary = normalizeBulletinSummary(body.summary);
      if (summary === null) return json(res, 400, { error: 'INVALID_SUMMARY', message: '摘要不超过 400 字' });
      const created = await insertBulletin({ category: body.category, title, summary, createdBy: writer.id });
      await audit(writer.id, 'create', 'bulletins', created.id, JSON.stringify({ category: body.category, title }));
      return json(res, 201, { id: created.id, category: body.category, title, summary, hasFile: false, updatedAt: created.updatedAt });
    }

    // 4) 上传 PDF 文献（新建条目，body 为二进制，title/summary 走 query）
    if (req.method === 'POST' && parts.length === 3 && parts[2] === 'upload') {
      const writer = await requireUser(req, res, 'write');
      if (!writer) return;
      let buffer;
      try {
        buffer = await readBinary(req, MAX_PDF_BYTES);
      } catch {
        // readBinary 仅在超过 maxBytes 时拒绝请求，故此处直接映射为 FILE_TOO_LARGE
        return json(res, 400, { error: 'FILE_TOO_LARGE', message: 'PDF 文件超过上限 20MB' });
      }
      const check = validatePdf(buffer);
      if (!check.ok) return json(res, 400, pdfValidationBody(check));
      const title = normalizeBulletinTitle(url.searchParams.get('title'));
      if (!title) return json(res, 400, { error: 'INVALID_TITLE', message: '标题不能为空且不超过 120 字' });
      const summary = normalizeBulletinSummary(url.searchParams.get('summary'));
      if (summary === null) return json(res, 400, { error: 'INVALID_SUMMARY', message: '摘要不超过 400 字' });
      const saved = saveLiteratureFile(buffer);
      const created = await insertBulletin({
        category: 'literature', title, summary,
        fileName: saved.fileName, mimeType: 'application/pdf', sizeBytes: saved.sizeBytes,
        createdBy: writer.id,
      });
      // 先写文件后落库；若落库失败抛错由全局 500 兜底，残留文件不影响下次上传（文件名含内容摘要）
      await audit(writer.id, 'create', 'bulletins', created.id, JSON.stringify({ category: 'literature', title, sizeBytes: saved.sizeBytes }));
      return json(res, 201, { id: created.id, category: 'literature', title, hasFile: true, sizeBytes: saved.sizeBytes });
    }

    // 5) 更新标题/摘要（最后写入胜出）
    if (req.method === 'PATCH' && parts.length === 3) {
      const writer = await requireUser(req, res, 'write');
      if (!writer) return;
      const id = parseId(parts[2]);
      if (!id) return json(res, 400, { error: 'INVALID_ID', message: '无效的记录 ID' });
      const row = await getBulletinById(id);
      if (!row) return json(res, 404, { error: 'BULLETIN_NOT_FOUND' });
      const body = await readBody(req);
      const wantsTitle = body.title !== undefined;
      const wantsSummary = body.summary !== undefined;
      if (!wantsTitle && !wantsSummary) {
        return json(res, 400, { error: 'EMPTY_PATCH', message: '至少提供 title 或 summary 之一' });
      }
      let title = row.title;
      let summary = row.summary;
      if (wantsTitle) {
        title = normalizeBulletinTitle(body.title);
        if (!title) return json(res, 400, { error: 'INVALID_TITLE', message: '标题不能为空且不超过 120 字' });
      }
      if (wantsSummary) {
        summary = normalizeBulletinSummary(body.summary);
        if (summary === null) return json(res, 400, { error: 'INVALID_SUMMARY', message: '摘要不超过 400 字' });
      }
      const timestamp = currentTime();
      await updateBulletinText(id, { title: wantsTitle ? title : undefined, summary: wantsSummary ? summary : undefined }, timestamp);
      await audit(writer.id, 'update', 'bulletins', id, JSON.stringify(body));
      return json(res, 200, { id, title, summary, updatedAt: timestamp });
    }

    // 6) 更新文献文件（新版本覆盖，updated_at 刷新）
    if (req.method === 'POST' && parts.length === 4 && parts[3] === 'file') {
      const writer = await requireUser(req, res, 'write');
      if (!writer) return;
      const id = parseId(parts[2]);
      if (!id) return json(res, 400, { error: 'INVALID_ID', message: '无效的记录 ID' });
      const row = await getBulletinById(id);
      if (!row) return json(res, 404, { error: 'BULLETIN_NOT_FOUND' });
      let buffer;
      try {
        buffer = await readBinary(req, MAX_PDF_BYTES);
      } catch {
        return json(res, 400, { error: 'FILE_TOO_LARGE', message: 'PDF 文件超过上限 20MB' });
      }
      const check = validatePdf(buffer);
      if (!check.ok) return json(res, 400, pdfValidationBody(check));
      const saved = saveLiteratureFile(buffer);
      // 新版本换用新文件名落盘，旧文件随之清理，避免遗留孤儿文件
      if (row.file_name && row.file_name !== saved.fileName) deleteLiteratureFile(row.file_name);
      const timestamp = currentTime();
      await updateBulletinFile(id, { fileName: saved.fileName, mimeType: 'application/pdf', sizeBytes: saved.sizeBytes }, timestamp);
      await audit(writer.id, 'update_file', 'bulletins', id, JSON.stringify({ sizeBytes: saved.sizeBytes }));
      return json(res, 200, { id, sizeBytes: saved.sizeBytes, updatedAt: timestamp });
    }

    // 7) 删除条目（含磁盘文件）
    if (req.method === 'DELETE' && parts.length === 3) {
      const writer = await requireUser(req, res, 'write');
      if (!writer) return;
      const id = parseId(parts[2]);
      if (!id) return json(res, 400, { error: 'INVALID_ID', message: '无效的记录 ID' });
      const row = await getBulletinById(id);
      // 幂等选择：对不存在的 id 仍返回 ok:true（而非 404），重复 DELETE 无副作用
      if (row) {
        await deleteBulletinById(id);
        if (row.file_name) deleteLiteratureFile(row.file_name);
        await audit(writer.id, 'delete', 'bulletins', id, JSON.stringify({ category: row.category, title: row.title }));
      }
      return json(res, 200, { ok: true });
    }
  }

  return json(res, 404, { error: 'NOT_FOUND' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error(error);
    json(res, 500, { error: 'INTERNAL_ERROR', message: error.message });
  });
});
server.listen(PORT, HOST, () => {
  console.log(`Agri backend listening on http://${HOST}:${PORT}`);
});
