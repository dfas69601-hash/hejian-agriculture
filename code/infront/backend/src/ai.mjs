/**
 * ai.mjs —— 「云 → 智」AI 服务客户端
 *
 * 职责：把 Python FastAPI AI 服务（默认 127.0.0.1:8790）封装成
 *       一组 Promise 化的函数，供 server.mjs 路由调用。
 *
 * 设计原则（与 AI 服务端一致）：
 *   1. **降级优先**：AI 服务未启动 / 超时时，不抛异常给上层业务，
 *      而是返回 { ok:false, degraded:true, ... } 结构，让业务链路继续走完，
 *      只是能力标注为降级。这保证演示时"AI 挂掉不等于系统挂掉"。
 *   2. **零依赖**：只用 Node 内置 fetch（Node 18+），不引入 axios 等。
 *   3. **可观测**：每次调用失败都会打印一次带 requestId 的告警日志。
 */

import crypto from 'node:crypto';

/** AI 服务基址，可用环境变量覆盖 */
const AI_BASE_URL = (process.env.AI_SERVICE_URL ?? 'http://127.0.0.1:8790').replace(/\/+$/, '');
/** 默认超时：YOLO 首帧 + 向量检索 + LLM 生成，给足 60s */
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS ?? 60_000);

/**
 * 统一请求封装。
 * @param {string} path      形如 /ai/health
 * @param {object} options   { method, json, formData, timeoutMs }
 * @returns {Promise<{ok:boolean, status:number, data:object|null, error:string, elapsedMs:number}>}
 */
async function callAi(path, options = {}) {
  const { method = 'GET', json, formData, timeoutMs = AI_TIMEOUT_MS } = options;
  const url = `${AI_BASE_URL}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();

  const init = { method, signal: controller.signal, headers: {} };
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json; charset=utf-8';
    init.body = JSON.stringify(json);
  } else if (formData) {
    // 交给 fetch 自动设置 multipart boundary，不要手动设 Content-Type
    init.body = formData;
  }

  try {
    const response = await fetch(url, init);
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    const elapsedMs = Date.now() - started;
    if (!response.ok) {
      const message = data?.detail ?? data?.message ?? `HTTP ${response.status}`;
      console.warn(`[ai] ${method} ${path} -> ${response.status} (${elapsedMs}ms): ${message}`);
      return { ok: false, status: response.status, data, error: String(message), elapsedMs };
    }
    return { ok: true, status: response.status, data, error: '', elapsedMs };
  } catch (error) {
    const elapsedMs = Date.now() - started;
    const reason = error.name === 'AbortError' ? `请求超时（>${timeoutMs}ms）` : error.message;
    console.warn(`[ai] ${method} ${path} 调用失败 (${elapsedMs}ms): ${reason}`);
    return { ok: false, status: 0, data: null, error: reason, elapsedMs };
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================
// 能力查询
// ============================================================

/** 健康检查。永远不抛异常。 */
export async function aiHealth() {
  const result = await callAi('/ai/health', { timeoutMs: 5_000 });
  if (!result.ok) {
    return {
      reachable: false,
      status: 'unavailable',
      error: result.error,
      capabilities: [],
      baseUrl: AI_BASE_URL,
    };
  }
  return { reachable: true, baseUrl: AI_BASE_URL, ...result.data };
}

/** 知识库统计。 */
export async function aiKbStats() {
  return callAi('/ai/kb/stats', { timeoutMs: 10_000 });
}

/** 重建知识库向量索引。 */
export async function aiKbIngest(reset = true) {
  return callAi('/ai/kb/ingest', { method: 'POST', json: { reset }, timeoutMs: 180_000 });
}

// ============================================================
// 视觉检测
// ============================================================

/**
 * 纯检测：只跑 YOLO，不做检索与生成。
 * @param {Buffer} imageBuffer 图片二进制
 * @param {object} opts        { filename, mimeType, crop }
 */
export async function aiDetect(imageBuffer, opts = {}) {
  const { filename = 'upload.jpg', mimeType = 'image/jpeg', crop } = opts;
  const form = new FormData();
  form.append('file', new Blob([imageBuffer], { type: mimeType }), filename);

  const query = crop ? `?crop=${encodeURIComponent(crop)}` : '';
  return callAi(`/ai/detect${query}`, { method: 'POST', formData: form });
}

// ============================================================
// 知识检索
// ============================================================

/**
 * RAG 检索。
 * @param {object} payload { query, top_k, crop, doc_type, disease }
 */
export async function aiRetrieve(payload) {
  return callAi('/ai/retrieve', { method: 'POST', json: payload, timeoutMs: 20_000 });
}

// ============================================================
// 完整诊断闭环
// ============================================================

/**
 * 完整诊断：YOLO + RAG + LLM 一次调用。
 * @param {object} payload {
 *   image_base64, image_path, plot_id, crop, stage, context, use_llm
 * }
 */
export async function aiDiagnose(payload) {
  return callAi('/ai/diagnose', { method: 'POST', json: payload, timeoutMs: AI_TIMEOUT_MS });
}

// ============================================================
// 工具
// ============================================================

/** 计算 sha256，用于图片去重与校验。 */
export function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/** AI 服务的实际基址（供 /api/ai/health 展示）。 */
export function aiBaseUrl() {
  return AI_BASE_URL;
}

export default {
  aiHealth,
  aiKbStats,
  aiKbIngest,
  aiDetect,
  aiRetrieve,
  aiDiagnose,
  sha256,
  aiBaseUrl,
};
