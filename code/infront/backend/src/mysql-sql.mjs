// Project-specific SQL compatibility, targeting MySQL 8.0.16+.
export function toMysqlSql(sql) {
  let out = sql;
  // Indexed short identifiers stay below the utf8mb4 composite-index byte limit.
  if (/^\s*(CREATE TABLE|ALTER TABLE)/i.test(out)) {
    out = out.replace(/\b(username|name|spec|unit|region|city|price_date|code|device_id|plot_code|batch_code|partner_code|order_no|recorded_at|created_at|updated_at|status)\s+TEXT\b/gi, '$1 VARCHAR(96)');
    out = out.replace(/\bTEXT(\s+NOT NULL)?\s+DEFAULT\s+('(?:[^']|'')*')/gi, 'TEXT$1 DEFAULT ($2)');
  }
  // Only change SQL outside string literals (including CHECK/default literals).
  return out.split(/('(?:[^']|'')*')/g).map((part,i) => i%2 ? part : part
    .replace(/INTEGER PRIMARY KEY AUTOINCREMENT/gi,'INT PRIMARY KEY AUTO_INCREMENT')
    .replace(/\bINTEGER\b/gi,'INT').replace(/\bREAL\b/gi,'DOUBLE')
    .replace(/ON CONFLICT\([^)]+\) DO UPDATE SET/gi,'ON DUPLICATE KEY UPDATE')
    .replace(/\bexcluded\.(\w+)/gi,'VALUES($1)')
    .replace(/INSERT OR IGNORE INTO/gi,'INSERT IGNORE INTO')
    .replace(/CREATE INDEX IF NOT EXISTS/gi,'CREATE INDEX')
  ).join('');
}
