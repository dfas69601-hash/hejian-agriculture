/**
 * disease.mjs —— 「云（业务中枢） × 智（AI 大脑）」闭环业务逻辑
 *
 * 对应《AI 能力扩展方案》第 3.1 节的 7 步主流程：
 *   ① 农户拍照上传
 *   ② 图片落盘 + 入 disease_images
 *   ③ 转发 AI 服务做 YOLO 推理
 *   ④ 检测结果入 disease_detections
 *   ⑤ 构造跨模态 query，触发 RAG 检索（图像 × 地块环境 × 农技知识）
 *   ⑥ LLM 双轨生成防治方案
 *   ⑦ 结果回写 ai_diagnoses + 下发硬件指令 hardware_commands
 *
 * 与 server.mjs 的分工：本文件只管"业务怎么走"，不碰 HTTP 路由细节。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { aiDetect, aiDiagnose } from './ai.mjs';
import { audit, currentTime, db } from './db.mjs';

/** 图片落盘目录：与业务库同一数据根，便于整体打包迁移 */
const dataRoot = path.resolve(process.env.AGRI_DATA_DIR ?? './data');
const uploadRoot = path.join(dataRoot, 'uploads');
fs.mkdirSync(uploadRoot, { recursive: true });

/** 单张图片上限 12MB（手机原图通常 2~5MB） */
export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

// ============================================================
// 墒情阈值（与 knowledge/设施蔬菜环境阈值参考.md 保持一致）
// ============================================================

/** 土壤含水量低于此值视为干旱胁迫 */
const MOISTURE_LOW_PCT = 30;
/** 土壤含水量高于此值视为湿度过大 */
const MOISTURE_HIGH_PCT = 70;
/** 诱发型病害：棚内湿度过高时显著加重 */
const HUMIDITY_LINKED_DISEASES = new Set(['晚疫病', '灰霉病', '霜霉病', '白粉病', '叶霉病', '疫病', '细菌性斑点病']);
/** 胁迫型病害：干旱、长势弱时更易发生 */
const STRESS_LINKED_DISEASES = new Set(['早疫病', '炭疽病', '枯萎病', '病毒病', '靶斑病']);

// ============================================================
// 图片处理
// ============================================================

function extFromMime(mime) {
  if (!mime) return '.jpg';
  if (mime.includes('png')) return '.png';
  if (mime.includes('webp')) return '.webp';
  if (mime.includes('bmp')) return '.bmp';
  return '.jpg';
}

/**
 * 图片落盘。文件名 = 时间戳 + 内容哈希前 8 位，天然去重且可追溯。
 * @returns {{filename:string, sha256:string, sizeBytes:number}}
 */
export function saveImage(buffer, mimeType) {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const digest = crypto.createHash('sha256').update(buffer).digest('hex');
  const filename = `${stamp}-${digest.slice(0, 8)}${extFromMime(mimeType)}`;
  fs.writeFileSync(path.join(uploadRoot, filename), buffer);
  return { filename, sha256: digest, sizeBytes: buffer.length };
}

// ============================================================
// 地块与环境上下文装配（RAG 的"业务数据"这一路来源）
// ============================================================

/** 按地块编号查地块档案；查不到返回 null，不抛异常。 */
export async function getPlot(code) {
  if (!code) return null;
  return (await db.prepare('SELECT * FROM plots WHERE code = ?').get(code)) ?? null;
}

/** 列出全部地块（供前端下拉选择）。 */
export async function listPlots() {
  return db.prepare('SELECT id, code, name, crop, area_mu, moisture, region FROM plots ORDER BY code').all();
}

/**
 * 取某地块最近 N 条墒情读数。
 *
 * 排序必须带 id DESC 兜底：recorded_at 只有秒级精度，同一秒内的多台设备/多次上报
 * 会并列，只按时间排序时「最新一条」在 SQLite 里是不确定的，会导致诊断读到旧值。
 */
export async function recentReadings(plotCode, limit = 12) {
  if (!plotCode) return [];
  return db
    .prepare(
      'SELECT * FROM moisture_readings WHERE plot_code = ? ORDER BY recorded_at DESC, id DESC LIMIT ?'
    )
    .all(plotCode, Math.min(Math.max(Number(limit) || 12, 1), 200));
}

/**
 * 构造送入 LLM 的地块环境上下文。
 * 这一部分是「RAG 结合业务数据」的实证——环境数据不是 Mock，是硬件真实上报的历史记录。
 */
export async function buildEnvironmentContext({ plotCode, crop, stage, capturedAt }) {
  const plot = await getPlot(plotCode);
  const readings = await recentReadings(plotCode, 24);

  const context = {
    plotCode: plotCode || '',
    plotName: plot?.name ?? '',
    crop: crop || plot?.crop || '',
    stage: stage || '',
    region: plot?.region ?? '',
    recordedAt: capturedAt || currentTime(),
    readingCount: readings.length,
  };

  if (readings.length) {
    const latest = readings[0];
    const values = readings.map((r) => Number(r.moisture)).filter((v) => Number.isFinite(v));
    context.latestMoisture = Number.isFinite(Number(latest.moisture)) ? Number(latest.moisture) : null;
    context.moistureUnit = latest.unit ?? '%';
    context.latestPumpState = latest.pump_state ?? 'unknown';
    context.latestAlarm = Boolean(latest.alarm);
    context.deviceId = latest.device_id ?? '';
    context.latestReadingAt = latest.recorded_at ?? '';
    if (values.length >= 2) {
      const avg = values.reduce((a, b) => a + b, 0) / values.length;
      context.moistureAvg24h = Number(avg.toFixed(1));
      const delta = values[0] - values[values.length - 1];
      context.moistureTrend = delta > 2 ? '上升' : delta < -2 ? '下降' : '平稳';
      context.moistureRange24h = `${Math.min(...values).toFixed(1)}~${Math.max(...values).toFixed(1)}`;
    }
    if (Number.isFinite(Number(latest.temperature))) context.latestTemperature = Number(latest.temperature);
    if (Number.isFinite(Number(latest.humidity))) context.latestAirHumidity = Number(latest.humidity);
  } else {
    context.note = '该地块暂无硬件上报记录，环境维度证据缺失';
  }

  return context;
}

// ============================================================
// YOLO 检测（独立入口，不含检索与生成）
// ============================================================

/**
 * 只跑视觉检测：图片落盘 + 入 disease_images + 调 AI /ai/detect + 入 disease_detections。
 * @returns {Promise<{ ok, degraded, imageId, filename, detections, detector, elapsedMs, error }>}
 */
export async function detectAndStore({ buffer, mimeType, originalName, plotCode, crop, stage, uploaderId }) {
  const stored = saveImage(buffer, mimeType);
  const timestamp = currentTime();

  const imageInsert = await db
    .prepare(
      `INSERT INTO disease_images(plot_code, crop, stage, filename, ai_filename, mime_type, size_bytes, sha256, captured_at, uploader_id, review_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    )
    .run(
      plotCode ?? '', crop ?? '', stage ?? '',
      originalName || stored.filename, stored.filename, mimeType ?? 'image/jpeg',
      stored.sizeBytes, stored.sha256, timestamp, uploaderId ?? null, timestamp, timestamp
    );
  const imageId = Number(imageInsert.lastInsertRowid);

  const aiResult = await aiDetect(buffer, { filename: stored.filename, mimeType, crop });

  // AI 服务不可达：图片已落库，检测结果标注降级
  if (!aiResult.ok) {
    return {
      ok: false,
      degraded: true,
      imageId,
      filename: stored.filename,
      sha256: stored.sha256,
      sizeBytes: stored.sizeBytes,
      detector: 'unavailable',
      detections: [],
      elapsedMs: aiResult.elapsedMs,
      error: aiResult.error,
    };
  }

  const detections = Array.isArray(aiResult.data?.detections) ? aiResult.data.detections : [];
  const insertDetection = db.prepare(
    `INSERT INTO disease_detections(image_id, label, label_en, confidence, bbox_x1, bbox_y1, bbox_x2, bbox_y2, area_ratio, severity_hint, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const det of detections) {
    const bbox = det.bbox ?? {};
    const area = Math.max(0, (Number(bbox.x2) - Number(bbox.x1)) * (Number(bbox.y2) - Number(bbox.y1)));
    await insertDetection.run(
      imageId, det.label ?? '', det.label_en ?? '', Number(det.confidence) || 0,
      Number(bbox.x1) || 0, Number(bbox.y1) || 0, Number(bbox.x2) || 0, Number(bbox.y2) || 0,
      Number(area.toFixed(4)), det.severity_hint ?? '', timestamp
    );
  }

  return {
    ok: true,
    degraded: Boolean(aiResult.data?.degraded),
    imageId,
    filename: stored.filename,
    sha256: stored.sha256,
    sizeBytes: stored.sizeBytes,
    detector: aiResult.data?.detector ?? 'unknown',
    imageWidth: aiResult.data?.image_width ?? 0,
    imageHeight: aiResult.data?.image_height ?? 0,
    detections,
    elapsedMs: aiResult.elapsedMs,
    note: aiResult.data?.note ?? '',
    error: '',
  };
}

// ============================================================
// 完整诊断闭环
// ============================================================

/** 决定是否下发硬件动作，以及下发什么。 */
export function decideHardwareAction({ status, detections, context }) {
  if (!['watch', 'alert'].includes(status)) {
    return { command: '', reason: '诊断结论为正常，无需硬件干预' };
  }

  const disease = detections.find((d) => d.label && d.label !== '健康叶片')?.label ?? '';
  const moisture = Number(context.latestMoisture);
  const hasMoisture = Number.isFinite(moisture);

  // 湿度诱发型病害 + 墒情偏高 → 停灌，切断湿度来源
  if (hasMoisture && moisture >= MOISTURE_HIGH_PCT && HUMIDITY_LINKED_DISEASES.has(disease)) {
    return {
      command: 'pump_off',
      reason: `识别到${disease}（湿度诱发型），当前土壤含水量 ${moisture}% 高于阈值 ${MOISTURE_HIGH_PCT}%，建议停止灌溉并加强通风降湿`,
    };
  }
  // 干旱胁迫型病害 + 墒情偏低 → 补水缓解胁迫
  if (hasMoisture && moisture <= MOISTURE_LOW_PCT && STRESS_LINKED_DISEASES.has(disease)) {
    return {
      command: 'pump_on',
      reason: `识别到${disease}（胁迫诱发型），当前土壤含水量 ${moisture}% 低于阈值 ${MOISTURE_LOW_PCT}%，建议适量补水以增强植株抗性`,
    };
  }
  // 告警级别但无明确灌溉结论 → 至少启动声光报警提醒人工到场
  if (status === 'alert') {
    return { command: 'alarm_on', reason: '诊断结论为告警级别，触发声光报警提醒人工到场核查' };
  }
  return { command: '', reason: '需观察，暂不下发硬件指令' };
}

/** 下发硬件指令入队。 */
async function enqueueHardwareCommand({ deviceId, plotCode, command, payload, diagnosisId, source = 'ai' }) {
  const timestamp = currentTime();
  const result = await db
    .prepare(
      `INSERT INTO hardware_commands(device_id, plot_code, command, payload_json, source, diagnosis_id, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    )
    .run(deviceId ?? '', plotCode ?? '', command, JSON.stringify(payload ?? {}), source, diagnosisId ?? null, timestamp, timestamp);
  return Number(result.lastInsertRowid);
}

/**
 * 完整闭环：图片 → YOLO → （地块环境 + RAG）→ LLM → 入库 → 硬件指令。
 * @returns 结构化诊断结果，可直接作为 API 响应体
 */
export async function runFullDiagnose({ buffer, mimeType, originalName, plotCode, crop, stage, uploaderId, useLlm = true }) {
  // ---- ① 图片落盘 + 入 disease_images ----
  const stored = saveImage(buffer, mimeType);
  const plot = await getPlot(plotCode);
  const finalCrop = crop || plot?.crop || '';
  const timestamp = currentTime();

  const imageInsert = await db
    .prepare(
      `INSERT INTO disease_images(plot_code, crop, stage, filename, ai_filename, mime_type, size_bytes, sha256, captured_at, uploader_id, review_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    )
    .run(
      plotCode ?? '', finalCrop, stage ?? '',
      originalName || stored.filename, stored.filename, mimeType ?? 'image/jpeg',
      stored.sizeBytes, stored.sha256, timestamp, uploaderId ?? null, timestamp, timestamp
    );
  const imageId = Number(imageInsert.lastInsertRowid);

  // ---- ② 装配地块环境上下文（业务数据这一路） ----
  const environment = await buildEnvironmentContext({ plotCode, crop: finalCrop, stage, capturedAt: timestamp });

  // ---- ③ 调 AI 服务：YOLO + RAG + LLM 一次编排 ----
  const aiResult = await aiDiagnose({
    image_base64: buffer.toString('base64'),
    plot_id: plotCode ?? '',
    crop: finalCrop,
    stage: stage ?? '',
    context: environment,
    use_llm: Boolean(useLlm),
  });

  // AI 不可达：图片与地块信息已入库，返回降级结果，业务链路不中断
  if (!aiResult.ok) {
    const fallback = await db
      .prepare(
        `INSERT INTO ai_diagnoses(request_id, image_id, plot_code, crop, stage, status, summary, suggestion, confidence,
          detector, llm_mode, degraded, evidence_json, retrieved_json, environment_json, hardware_action, elapsed_ms,
          review_status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'watch', ?, '', 0, 'unavailable', 'unavailable', 1, '[]', '[]', ?, '', ?, 'pending', ?, ?, ?)`
      )
      .run(
        '', imageId, plotCode ?? '', finalCrop, stage ?? '',
        'AI 服务当前不可用，已完成图片与地块信息入库；请稍后重试诊断或检查 AI 服务（端口 8790）状态。',
        JSON.stringify(environment), aiResult.elapsedMs, uploaderId ?? null, timestamp, timestamp
      );
    return {
      ok: false,
      degraded: true,
      error: aiResult.error,
      imageId,
      diagnosisId: Number(fallback.lastInsertRowid),
      plotCode: plotCode ?? '',
      crop: finalCrop,
      status: 'watch',
      summary: 'AI 服务不可用，已降级',
      detections: [],
      retrieved: [],
      evidence: [],
      suggestion: '',
      environment,
      hardware: { command: '', reason: '' },
    };
  }

  const payload = aiResult.data ?? {};
  const detections = Array.isArray(payload.detections) ? payload.detections : [];
  const retrieved = Array.isArray(payload.retrieved) ? payload.retrieved : [];
  const evidence = Array.isArray(payload.evidence) ? payload.evidence : [];
  const status = ['normal', 'watch', 'alert'].includes(payload.status) ? payload.status : 'watch';

  // ---- ④ 检测结果入 disease_detections ----
  const insertDetection = db.prepare(
    `INSERT INTO disease_detections(image_id, label, label_en, confidence, bbox_x1, bbox_y1, bbox_x2, bbox_y2, area_ratio, severity_hint, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const det of detections) {
    const bbox = det.bbox ?? {};
    const area = Math.max(0, (Number(bbox.x2) - Number(bbox.x1)) * (Number(bbox.y2) - Number(bbox.y1)));
    await insertDetection.run(
      imageId, det.label ?? '', det.label_en ?? '', Number(det.confidence) || 0,
      Number(bbox.x1) || 0, Number(bbox.y1) || 0, Number(bbox.x2) || 0, Number(bbox.y2) || 0,
      Number(area.toFixed(4)), det.severity_hint ?? '', timestamp
    );
  }

  // ---- ⑤ 决定硬件动作 ----
  const hardware = decideHardwareAction({ status, detections, context: environment });

  // ---- ⑥ 诊断报告入 ai_diagnoses ----
  const diagnosisInsert = await db
    .prepare(
      `INSERT INTO ai_diagnoses(request_id, image_id, plot_code, crop, stage, status, summary, suggestion, confidence,
        detector, llm_mode, degraded, evidence_json, retrieved_json, environment_json, hardware_action, elapsed_ms,
        review_status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
    )
    .run(
      payload.request_id ?? '', imageId, plotCode ?? '', finalCrop, stage ?? '', status,
      payload.summary ?? '', payload.suggestion ?? '', Number(payload.confidence) || 0,
      payload.detector ?? 'unknown', payload.llm_mode ?? 'unknown', payload.degraded ? 1 : 0,
      JSON.stringify(evidence), JSON.stringify(retrieved), JSON.stringify(environment),
      hardware.command, Number(payload.elapsed_ms) || 0, uploaderId ?? null, timestamp, timestamp
    );
  const diagnosisId = Number(diagnosisInsert.lastInsertRowid);

  // ---- ⑦ 硬件指令入队 ----
  let commandId = null;
  if (hardware.command) {
    const device = await db
      .prepare('SELECT device_id FROM devices WHERE plot_code = ? ORDER BY id LIMIT 1')
      .get(plotCode ?? '');
    commandId = await enqueueHardwareCommand({
      deviceId: device?.device_id ?? '',
      plotCode: plotCode ?? '',
      command: hardware.command,
      payload: { reason: hardware.reason, diagnosisId, disease: detections[0]?.label ?? '' },
      diagnosisId,
    });
  }

  await audit(uploaderId ?? null, 'diagnose', 'ai_diagnoses', diagnosisId, JSON.stringify({
    plotCode, crop: finalCrop, status, detector: payload.detector, llmMode: payload.llm_mode,
  }));

  return {
    ok: true,
    degraded: Boolean(payload.degraded),
    requestId: payload.request_id ?? '',
    imageId,
    diagnosisId,
    commandId,
    filename: stored.filename,
    plotCode: plotCode ?? '',
    crop: finalCrop,
    stage: stage ?? '',
    status,
    summary: payload.summary ?? '',
    suggestion: payload.suggestion ?? '',
    confidence: Number(payload.confidence) || 0,
    detector: payload.detector ?? 'unknown',
    llmMode: payload.llm_mode ?? 'unknown',
    llmDegraded: Boolean(payload.llm_degraded),
    detections,
    retrieved,
    evidence,
    environment,
    hardware: { ...hardware, commandId },
    elapsedMs: Number(payload.elapsed_ms) || aiResult.elapsedMs,
  };
}

// ============================================================
// 硬件数据：上报 / 查询 / 指令确认
// ============================================================

/** 设备上报读数。首次见到该 device_id 自动注册。 */
export async function recordReading(input = {}) {
  const deviceId = String(input.deviceId ?? input.device_id ?? '').trim();
  if (!deviceId) throw new Error('deviceId 不能为空');

  const plotCode = String(input.plotId ?? input.plot_id ?? input.plotCode ?? '').trim();
  const timestamp = currentTime();
  const recordedAt = input.timestamp
    ? new Date(Number(input.timestamp) > 1e12 ? Number(input.timestamp) : Number(input.timestamp) * 1000).toISOString()
    : timestamp;

  // 自动注册设备（首次上报）
  await db.prepare(
    `INSERT INTO devices(device_id, plot_code, status, last_seen_at, created_at, updated_at)
     VALUES (?, ?, 'online', ?, ?, ?)
     ON CONFLICT(device_id) DO UPDATE SET
       plot_code = CASE WHEN excluded.plot_code <> '' THEN excluded.plot_code ELSE devices.plot_code END,
       status = 'online', last_seen_at = excluded.last_seen_at, updated_at = excluded.updated_at`
  ).run(deviceId, plotCode, timestamp, timestamp, timestamp);

  const result = await db
    .prepare(
      `INSERT INTO moisture_readings(device_id, plot_code, moisture, temperature, humidity, light_lux, unit, mode, pump_state, alarm, simulated, recorded_at, raw_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      deviceId, plotCode,
      numOrNull(input.moisture), numOrNull(input.temperature), numOrNull(input.humidity), numOrNull(input.lightLux ?? input.light_lux),
      input.unit ?? '%',
      ['auto', 'manual'].includes(input.mode) ? input.mode : 'auto',
      ['on', 'off'].includes(input.pump ?? input.pumpState ?? input.pump_state) ? (input.pump ?? input.pumpState ?? input.pump_state) : 'unknown',
      input.alarm ? 1 : 0,
      // 标记数据来源：dry-run 桥接上报的模拟值为 1，真实硬件为 0。
      // 赛题要求核心数据必须真实，保留此标记即可在演示时自证"哪些是模拟、哪些是真机"。
      input.simulated ? 1 : 0,
      recordedAt, JSON.stringify(input), timestamp
    );

  // 顺带把地块表的湿度字段同步为最新值，让 3D 大屏读 plots 表即可拿到实时墒情。
  //
  // 注意：不能无条件覆盖。设备补传或网络重试会让旧读数后到，
  // 若无脑覆盖，plots.moisture 就会从"最新"退化成"最后写入"。
  // 因此仅当本条读数的时间戳不早于已记录的最新时间时才更新。
  if (plotCode && Number.isFinite(Number(input.moisture))) {
    const latest = await db
      .prepare('SELECT MAX(recorded_at) AS t FROM moisture_readings WHERE plot_code = ?')
      .get(plotCode);
    const latestAt = latest?.t ?? '';
    if (!latestAt || recordedAt >= latestAt) {
      await db.prepare('UPDATE plots SET moisture = ?, updated_at = ? WHERE code = ?')
        .run(Number(input.moisture), timestamp, plotCode);
    }
  }

  return { id: Number(result.lastInsertRowid), deviceId, plotCode, recordedAt };
}

function numOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** 设备列表（含最后在线时间）。 */
export async function listDevices() {
  return db
    .prepare(
      `SELECT d.*, p.name AS plot_name, p.crop AS plot_crop,
              (SELECT COUNT(*) FROM moisture_readings m WHERE m.device_id = d.device_id) AS reading_count
       FROM devices d LEFT JOIN plots p ON p.code = d.plot_code
       ORDER BY d.id`
    )
    .all();
}

/** 读数查询。 */
export async function listReadings({ plotCode, deviceId, limit = 50 } = {}) {
  const filters = [];
  const params = [];
  if (plotCode) { filters.push('plot_code = ?'); params.push(plotCode); }
  if (deviceId) { filters.push('device_id = ?'); params.push(deviceId); }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const capped = Math.min(Math.max(Number(limit) || 50, 1), 500);
  return db
    .prepare(`SELECT * FROM moisture_readings ${where} ORDER BY recorded_at DESC, id DESC LIMIT ?`)
    .all(...params, capped);
}

/** 待下发的硬件指令（供设备轮询拉取）。 */
export async function listCommands({ deviceId, plotCode, status = 'pending', limit = 20 } = {}) {
  const filters = [];
  const params = [];
  if (deviceId) { filters.push('device_id = ?'); params.push(deviceId); }
  if (plotCode) { filters.push('plot_code = ?'); params.push(plotCode); }
  if (status && status !== 'all') { filters.push('status = ?'); params.push(status); }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  return db
    .prepare(`SELECT * FROM hardware_commands ${where} ORDER BY created_at DESC, id DESC LIMIT ?`)
    .all(...params, Math.min(Math.max(Number(limit) || 20, 1), 100));
}

/** 设备确认指令执行完毕。 */
export async function ackCommand(id, outcome = 'acked') {
  const status = ['delivered', 'acked', 'failed', 'cancelled'].includes(outcome) ? outcome : 'acked';
  const timestamp = currentTime();
  const info = await db
    .prepare('UPDATE hardware_commands SET status = ?, acked_at = ?, updated_at = ? WHERE id = ?')
    .run(status, timestamp, timestamp, id);
  return info.changes > 0;
}

// ============================================================
// 诊断结果查询
// ============================================================

function hydrateDiagnosis(row) {
  if (!row) return null;
  return {
    ...row,
    degraded: Boolean(row.degraded),
    evidence: safeParse(row.evidence_json, []),
    retrieved: safeParse(row.retrieved_json, []),
    environment: safeParse(row.environment_json, {}),
  };
}

function safeParse(text, fallback) {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
}

/** 诊断列表 / 按地块筛选。 */
export async function listDiagnoses({ plotCode, status, limit = 20 } = {}) {
  const filters = [];
  const params = [];
  if (plotCode) { filters.push('d.plot_code = ?'); params.push(plotCode); }
  if (status) { filters.push('d.status = ?'); params.push(status); }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const rows = await db
    .prepare(
      `SELECT d.*, i.filename AS image_filename
       FROM ai_diagnoses d LEFT JOIN disease_images i ON i.id = d.image_id
       ${where} ORDER BY d.created_at DESC, d.id DESC LIMIT ?`
    )
    .all(...params, Math.min(Math.max(Number(limit) || 20, 1), 200));
  return rows.map(hydrateDiagnosis);
}

/** 单条诊断详情（含检测框明细）。 */
export async function getDiagnosis(id) {
  const row = await db
    .prepare(
      `SELECT d.*, i.filename AS image_filename
       FROM ai_diagnoses d LEFT JOIN disease_images i ON i.id = d.image_id WHERE d.id = ?`
    )
    .get(id);
  if (!row) return null;
  const detections = await db
    .prepare('SELECT * FROM disease_detections WHERE image_id = ? ORDER BY confidence DESC')
    .all(row.image_id);
  return { ...hydrateDiagnosis(row), detections };
}

/** 地块健康总览：给 3D 大屏用，一次拿到所有地块的告警态。 */
export async function plotHealthOverview() {
  return db
    .prepare(
      `SELECT p.code, p.name, p.crop, p.moisture, p.region,
              (SELECT COUNT(*) FROM ai_diagnoses d WHERE d.plot_code = p.code) AS diagnosis_count,
              (SELECT COUNT(*) FROM ai_diagnoses d WHERE d.plot_code = p.code AND d.status = 'alert') AS alert_count,
              (SELECT MAX(d.created_at) FROM ai_diagnoses d WHERE d.plot_code = p.code) AS last_diagnosis_at,
              (SELECT d.status FROM ai_diagnoses d WHERE d.plot_code = p.code ORDER BY d.created_at DESC, d.id DESC LIMIT 1) AS latest_status,
              (SELECT m.recorded_at FROM moisture_readings m WHERE m.plot_code = p.code ORDER BY m.recorded_at DESC, m.id DESC LIMIT 1) AS last_reading_at
       FROM plots p ORDER BY p.code`
    )
    .all();
}

export default {
  MAX_IMAGE_BYTES,
  saveImage,
  getPlot,
  listPlots,
  recentReadings,
  buildEnvironmentContext,
  detectAndStore,
  runFullDiagnose,
  decideHardwareAction,
  recordReading,
  listDevices,
  listReadings,
  listCommands,
  ackCommand,
  listDiagnoses,
  getDiagnosis,
  plotHealthOverview,
};
