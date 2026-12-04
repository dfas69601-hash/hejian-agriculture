import fs from 'node:fs/promises';
import path from 'node:path';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';
import { db } from '../src/db.mjs';

const outputPath = path.resolve(process.argv[2] ?? 'outputs/东北蔬菜价格表-后台导出.xlsx');
const rows = await db.prepare('SELECT * FROM price_records ORDER BY price_date DESC, name').all();
const workbook = Workbook.create();
const sheet = workbook.worksheets.add('数据表');
const headers = [
  '序号', '名称', '规格', '单位', '重量(kg)', '零售指导价(元/kg)',
  '地区', '城市', '市场', '价格日期', '来源类型', '来源', '来源链接', '审核状态', '更新时间',
];
const values = [headers, ...rows.map((row, index) => [
  index + 1,
  row.name,
  row.spec,
  row.unit,
  row.weight_kg,
  row.retail_price_per_kg,
  row.region,
  row.city,
  row.market,
  row.price_date,
  row.source_type,
  row.source,
  row.source_url,
  row.review_status,
  row.updated_at,
])];
sheet.getRangeByIndexes(0, 0, values.length, headers.length).values = values;
sheet.getRange('A1:O1').format = {
  fill: '#2E7D32',
  font: { bold: true, color: '#FFFFFF' },
  horizontalAlignment: 'center',
  verticalAlignment: 'center',
};
sheet.getRange(`E2:F${values.length}`).format.numberFormat = '0.00';
sheet.getRange(`O2:O${values.length}`).format.numberFormat = 'yyyy-mm-dd hh:mm';
sheet.getRange(`A1:O${values.length}`).format.borders = { preset: 'insideHorizontal', style: 'thin', color: '#D9E7D9' };
sheet.getRange('A1:O1').format.rowHeight = 24;
sheet.getRange('A:O').format.autofitColumns();
sheet.getRange('A:A').format.columnWidth = 8;
sheet.getRange('B:B').format.columnWidth = 18;
sheet.getRange('F:F').format.columnWidth = 18;
sheet.getRange('L:L').format.columnWidth = 18;
sheet.getRange('N:N').format.columnWidth = 12;
sheet.freezePanes.freezeRows(1);
sheet.tables.add(`A1:O${values.length}`, true, 'RetailPriceTable');

const notes = workbook.worksheets.add('说明页');
notes.getRange('A1:A8').values = [
  ['东北蔬菜价格表 · 后台导出'],
  ['数据库是正式数据源，Excel 用于导入、核对和导出。'],
  ['零售价字段：零售指导价(元/kg)。'],
  ['导入键：名称 + 规格 + 单位 + 地区 + 城市 + 价格日期。'],
  ['审核状态为 pending 的记录不能对普通农户和采购方展示。'],
  ['来源类型 user_excel 表示来自用户上传的 Excel；不等同于官方行情。'],
  ['城市为“待核实”时，不能宣称是沈阳或大连的市场价。'],
  [`导出记录数：${rows.length}`],
];
notes.getRange('A1').format = { font: { bold: true, size: 14, color: '#2E7D32' } };
notes.getRange('A1:A8').format.columnWidth = 80;
notes.getRange('A1:A8').format.wrapText = true;

await fs.mkdir(path.dirname(outputPath), { recursive: true });
const preview = await workbook.render({ sheetName: '数据表', range: `A1:O${Math.min(values.length, 12)}`, scale: 1, format: 'png' });
await fs.writeFile(`${outputPath}.preview.png`, new Uint8Array(await preview.arrayBuffer()));
const output = await SpreadsheetFile.exportXlsx(workbook);
await output.save(outputPath);
console.log(JSON.stringify({ outputPath, rows: rows.length }));
