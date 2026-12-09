/**
 * literature.mjs —— 文献 PDF 文件存储与校验（纯文件系统模块）
 *
 * 职责边界：本模块只负责 PDF 的魔数/大小校验与磁盘读写，
 * 不依赖 db.mjs（避免与 db.mjs 的种子逻辑形成循环导入）；
 * bulletins 表的查询与元数据落库见 db.mjs，HTTP 编排见 server.mjs。
 *
 * 文件落盘目录：AGRI_DATA_DIR/literature/（与 disease.mjs 的 uploads
 * 同一数据根模式，容器内为只读根文件系统下的可写卷 /app/data/literature）。
 * 数据库只存 file_name/mime_type/size_bytes，文件本体不进库。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dataRoot = path.resolve(process.env.AGRI_DATA_DIR ?? './data');
const literatureRoot = path.join(dataRoot, 'literature');
fs.mkdirSync(literatureRoot, { recursive: true });

/** 单个 PDF 上限 20MB */
export const MAX_PDF_BYTES = 20 * 1024 * 1024;

/** 演示文献的落盘文件名：db.mjs 种子记录与磁盘文件靠它保持一致 */
export const DEMO_PDF_FILE_NAME = '番茄灰霉病防治手册.pdf';

/**
 * 校验上传内容是否为可接受的 PDF：
 * 非空、≤20MB、以 %PDF- 魔数开头。
 * @returns {{ok:true} | {ok:false, code:'EMPTY'|'TOO_LARGE'|'INVALID_PDF'}}
 */
export function validatePdf(buffer) {
  if (!buffer || !buffer.length) return { ok: false, code: 'EMPTY' };
  if (buffer.length > MAX_PDF_BYTES) return { ok: false, code: 'TOO_LARGE' };
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') return { ok: false, code: 'INVALID_PDF' };
  return { ok: true };
}

/** 文献文件名由服务端生成（时间戳 + 内容摘要前 8 位），不采信客户端文件名，规避路径注入 */
export function saveLiteratureFile(buffer) {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const digest = crypto.createHash('sha256').update(buffer).digest('hex');
  const fileName = `${stamp}-${digest.slice(0, 8)}.pdf`;
  fs.writeFileSync(path.join(literatureRoot, fileName), buffer);
  return { fileName, sizeBytes: buffer.length };
}

/** 幂等写：文件已存在则跳过（种子数据重复初始化时避免覆盖） */
export function ensureLiteratureFile(fileName, buffer) {
  const target = path.join(literatureRoot, path.basename(fileName));
  if (fs.existsSync(target)) return;
  fs.writeFileSync(target, buffer);
}

/** 读取文献文件；文件名经 basename 归一，防止 DB 脏数据带路径分隔符越目录读取。缺失返回 null */
export function readLiteratureFile(fileName) {
  if (!fileName) return null;
  try {
    return fs.readFileSync(path.join(literatureRoot, path.basename(fileName)));
  } catch {
    return null;
  }
}

/** 删除文献文件；文件已不存在视为删除成功（幂等） */
export function deleteLiteratureFile(fileName) {
  if (!fileName) return;
  try {
    fs.unlinkSync(path.join(literatureRoot, path.basename(fileName)));
  } catch {
    /* 幂等：不存在即已达目标状态 */
  }
}

/**
 * 构造最小合法 PDF（结构完整：catalog/pages/page/font/content + xref + trailer），
 * 供种子数据生成演示文献，登录用户可直接下载验证整条链路。
 * 内容仅用 ASCII 文本（Helvetica 基础字体不支持中文编码）。
 * @returns {Buffer}
 */
export function buildDemoPdf() {
  const stream = 'BT /F1 24 Tf 72 760 Td (AgriWarehouse demo literature - tomato gray mold guide) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  const chunks = [Buffer.from('%PDF-1.4\n', 'binary')];
  let offset = chunks[0].length;
  const offsets = [];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(offset);
    const body = Buffer.from(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`, 'binary');
    chunks.push(body);
    offset += body.length;
  }
  const startxref = offset;
  const lines = ['xref', `0 ${objects.length + 1}`, '0000000000 65535 f '];
  for (const entry of offsets) lines.push(`${String(entry).padStart(10, '0')} 00000 n `);
  lines.push('trailer', `<< /Size ${objects.length + 1} /Root 1 0 R >>`, 'startxref', `${startxref}`, '%%EOF');
  chunks.push(Buffer.from(`${lines.join('\n')}\n`, 'binary'));
  return Buffer.concat(chunks);
}
