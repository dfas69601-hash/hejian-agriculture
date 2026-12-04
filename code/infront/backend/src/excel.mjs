/**
 * excel.mjs —— Excel 零售价读取
 *
 * ⚠️ 为什么这里用「惰性动态导入」而不是顶层 import
 *
 * `@oai/artifact-tool` 是宿主环境提供的可选包，**不在本工程的 node_modules 里**，
 * package.json 也没有声明它。而 `server.mjs` 会**静态** `import './excel.mjs'`。
 *
 * 因此若此处写成顶层 `import { ... } from '@oai/artifact-tool'`，Node 在加载
 * server.mjs 的那一刻就会抛 ERR_MODULE_NOT_FOUND 并让进程直接退出 ——
 * **整个后端都起不来**（实测：进程立即结束，8787 端口不监听），
 * 而实际上只有 `/api/import/excel` 这一个端点用到 Excel 能力。
 *
 * 改为在函数内部动态 import：服务照常启动，只有真正调用 Excel 导入时
 * 才抛出可读的错误。这与本项目「一切能力均可降级」的设计原则一致。
 */

const numberOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export async function readRetailPriceRows(filePath, options = {}) {
  let FileBlob;
  let SpreadsheetFile;
  try {
    ({ FileBlob, SpreadsheetFile } = await import('@oai/artifact-tool'));
  } catch (error) {
    throw new Error(
      'EXCEL_TOOL_UNAVAILABLE: 缺少可选依赖 @oai/artifact-tool，Excel 导入功能不可用；'
      + '后端其它功能不受影响。原始错误：' + error.message
    );
  }

  const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(filePath));
  const sheet = workbook.worksheets.getItem('数据表') ?? workbook.worksheets.getItemAt(0);
  const values = sheet.getUsedRange().values;
  if (!values?.length) return [];

  const header = values[0].map((value) => String(value ?? '').trim());
  const index = new Map(header.map((name, column) => [name, column]));
  const get = (row, name) => row[index.get(name)];
  const importedAt = options.priceDate ?? new Date().toISOString().slice(0, 10);
  return values.slice(1)
    .filter((row) => String(get(row, '名称') ?? '').trim() !== '')
    .map((row) => ({
      name: String(get(row, '名称') ?? '').trim(),
      spec: String(get(row, '规格') ?? '').trim(),
      unit: String(get(row, '单位') ?? '').trim(),
      weightKg: numberOrNull(get(row, '重量(kg)')),
      retailPricePerKg: numberOrNull(get(row, '零售指导价(元/kg)')),
      region: options.region ?? '东北',
      city: options.city ?? '待核实',
      market: options.market ?? '',
      priceDate: importedAt,
      sourceType: options.sourceType ?? 'user_excel',
      source: String(get(row, '来源') ?? '').trim(),
      sourceUrl: options.sourceUrl ?? '',
      reviewStatus: options.reviewStatus ?? 'pending',
    }))
    .filter((row) => row.retailPricePerKg !== null);
}
