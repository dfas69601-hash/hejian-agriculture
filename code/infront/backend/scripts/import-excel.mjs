import path from 'node:path';
import { readRetailPriceRows } from '../src/excel.mjs';
import { audit, currentTime, db, withTransaction } from '../src/db.mjs';

const args = process.argv.slice(2);
const valueAfter = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] ?? fallback : fallback;
};
const file = valueAfter('--file', '');
if (!file) {
  console.error('Usage: npm run import -- --file <xlsx> [--city 沈阳] [--price-date YYYY-MM-DD]');
  process.exit(2);
}

const rows = await readRetailPriceRows(path.resolve(file), {
  region: valueAfter('--region', '东北'),
  city: valueAfter('--city', '待核实'),
  market: valueAfter('--market', ''),
  priceDate: valueAfter('--price-date', new Date().toISOString().slice(0, 10)),
});
const upsert = db.prepare(`
  INSERT INTO price_records(
    name, spec, unit, weight_kg, retail_price_per_kg, region, city, market,
    price_date, source_type, source, source_url, review_status, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(name, spec, unit, region, city, price_date) DO UPDATE SET
    weight_kg = excluded.weight_kg,
    retail_price_per_kg = excluded.retail_price_per_kg,
    market = excluded.market,
    source_type = excluded.source_type,
    source = excluded.source,
    source_url = excluded.source_url,
    review_status = 'pending',
    updated_at = excluded.updated_at
`);

const result = await withTransaction(async () => {
  const timestamp = currentTime();
  for (const row of rows) {
    await upsert.run(
      row.name, row.spec, row.unit, row.weightKg, row.retailPricePerKg,
      row.region, row.city, row.market, row.priceDate, row.sourceType,
      row.source, row.sourceUrl, row.reviewStatus, timestamp, timestamp,
    );
  }
  await audit(null, 'import', 'price_records', null, JSON.stringify({ file: path.resolve(file), rows: rows.length }));
  return rows.length;
});
console.log(JSON.stringify({ imported: result, city: valueAfter('--city', '待核实'), priceDate: valueAfter('--price-date', new Date().toISOString().slice(0, 10)) }));
