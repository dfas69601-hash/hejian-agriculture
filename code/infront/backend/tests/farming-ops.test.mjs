import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { toMysqlSql } from '../src/mysql-sql.mjs';

function allocatePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

function assertAllCamelCaseKeys(value, pathLabel = 'root') {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertAllCamelCaseKeys(item, `${pathLabel}[${idx}]`));
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    assert.equal(
      key.includes('_'),
      false,
      `Expected camelCase key without underscores at ${pathLabel}.${key}`
    );
    assertAllCamelCaseKeys(child, `${pathLabel}.${key}`);
  }
}

function removeTempDir(temp) {
  const resolved = realpathSync(temp);
  if (!resolved.startsWith(realpathSync(tmpdir()) + sep)) {
    throw new Error('unexpected test path');
  }
  rmSync(resolved, { recursive: true, force: true });
}

async function startTestServer(dataDir) {
  const port = await allocatePort();
  const backendRoot = new URL('../', import.meta.url);
  const child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: backendRoot,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      AGRI_DATA_DIR: dataDir,
      AUTH_SECRET: 'farming-ops-test-secret-at-least-32-chars',
      AGRI_DISABLE_EXTERNAL_WEATHER: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Server startup timed out. stdout=${stdout} stderr=${stderr}`));
    }, 8000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (stdout.includes('Agri backend listening on')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early with code ${code}: ${stderr}`));
    });
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  async function stop() {
    if (child.exitCode !== null) return;
    await new Promise((resolve) => {
      child.once('exit', () => resolve());
      child.kill();
    });
  }
  return { baseUrl, stop };
}

test('SCHEMA_FARMING_OPS translates cleanly for MySQL 8 without oversized TEXT UNIQUE keys', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'agri-farming-ddl-'));
  process.env.AGRI_DATA_DIR = temp;
  const { SCHEMA_FARMING_OPS, initFarmingOps } = await import('../src/farming-ops.mjs');
  const { db } = await import('../src/db.mjs');
  try {
    const statements = SCHEMA_FARMING_OPS
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    assert.ok(statements.length >= 7);

    for (const stmt of statements) {
      const mysqlStmt = toMysqlSql(stmt);
      assert.doesNotMatch(mysqlStmt, /AUTOINCREMENT/i);
      assert.doesNotMatch(mysqlStmt, /CREATE INDEX IF NOT EXISTS/i);
      assert.doesNotMatch(mysqlStmt, /\bUNIQUE\s*\(/i);
      if (/CREATE TABLE/i.test(mysqlStmt)) {
        assert.match(mysqlStmt, /INT PRIMARY KEY AUTO_INCREMENT/);
        assert.match(mysqlStmt, /created_at VARCHAR\(96\)/);
      }
    }

    // Verify idempotent re-initialization produces zero duplicates
    const countRows = async (table) => {
      const row = await db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get();
      return Number(row.cnt);
    };
    const beforeCounts = {
      batches: await countRows('yield_batches'),
      logs: await countRows('fert_pesticide_logs'),
      partners: await countRows('supply_partners'),
      orders: await countRows('supply_orders'),
    };
    assert.ok(beforeCounts.batches >= 6);
    assert.ok(beforeCounts.logs >= 6);
    assert.ok(beforeCounts.partners >= 4);
    assert.ok(beforeCounts.orders >= 5);

    await initFarmingOps();
    await initFarmingOps();

    assert.equal(await countRows('yield_batches'), beforeCounts.batches);
    assert.equal(await countRows('fert_pesticide_logs'), beforeCounts.logs);
    assert.equal(await countRows('supply_partners'), beforeCounts.partners);
    assert.equal(await countRows('supply_orders'), beforeCounts.orders);
  } finally {
    db.close();
    removeTempDir(temp);
  }
});

test('public overview & weather-impact routes and authenticated farming inputs route work end-to-end', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'agri-farming-http-'));
  const { baseUrl, stop } = await startTestServer(temp);
  try {
    // 1) Unauthenticated GET /api/farming/overview returns 200 camelCase JSON
    const overviewRes = await fetch(`${baseUrl}/api/farming/overview`);
    assert.equal(overviewRes.status, 200);
    const overview = await overviewRes.json();
    assert.equal(overview.ok, true);
    assertAllCamelCaseKeys(overview);

    // Farmer positioning contract
    const fp = overview.farmerPositioning;
    assert.equal(fp.connectedFarmers, 26);
    assert.equal(fp.coveredAreaMu, 240);
    assert.equal(fp.costReductionPercent, 16.5);
    assert.equal(fp.pesticideReductionPercent, 22);
    assert.equal(fp.pricePremiumPercent, 18);
    assert.equal(fp.weeklySalesTon, 12.0);
    assert.equal(fp.weeklyRevenueYuan, 64450);
    assert.equal(fp.weeklyNetProfitYuan, 26830);
    assert.ok(Array.isArray(fp.roles) && fp.roles.length >= 3);
    assert.ok(Array.isArray(fp.stages) && fp.stages.length >= 4);

    // Yield summary contract
    const ys = overview.yieldSummary;
    assert.equal(ys.sevenDayTotalTon, 16.7);
    assert.equal(ys.warehousedSalesTon, 12.0);
    assert.deepEqual(ys.dates, ['09-06', '09-07', '09-08', '09-09', '09-10', '09-11', '09-12']);
    assert.deepEqual(ys.dailyTon, [2.1, 2.3, 2.0, 2.5, 2.4, 2.6, 2.8]);
    const dailySum = Number(ys.dailyTon.reduce((s, v) => s + v, 0).toFixed(1));
    assert.equal(dailySum, 16.7);
    const byCropSum = Number(ys.byCrop.reduce((s, c) => s + c.actualTon, 0).toFixed(1));
    assert.equal(byCropSum, 16.7);

    // Quality batches contract (>= 6, includes HJ-20260912-G01, lettuce & corn, 100% pass)
    assert.ok(overview.qualityBatches.length >= 6);
    assert.ok(overview.qualityBatches.some((b) => b.batchCode === 'HJ-20260912-G01'));
    assert.ok(overview.qualityBatches.some((b) => b.crop === '生菜'));
    assert.ok(overview.qualityBatches.some((b) => b.crop === '玉米'));
    assert.ok(overview.qualityBatches.every((b) => b.pesticidePass === true && b.phiCompliant === true));

    // Fertilization & pesticide logs contract (>= 6, covers key methods/products, active PHI lock + harvestable)
    assert.ok(overview.fertPesticideLogs.length >= 6);
    const allLogText = JSON.stringify(overview.fertPesticideLogs);
    assert.match(allLogText, /EC 1\.8mS\/cm/);
    assert.match(allLogText, /pH 6\.2/);
    assert.match(allLogText, /植保无人机雾化/);
    assert.match(allLogText, /枯草芽孢杆菌/);
    assert.match(allLogText, /苦参碱/);
    assert.match(allLogText, /钙镁/);
    assert.ok(overview.fertPesticideLogs.some((l) => l.canHarvestNow === true));
    assert.ok(overview.fertPesticideLogs.some((l) => l.canHarvestNow === false));

    // Supply chain contract (>= 4 upstream, >= 5 downstream orders totaling 64,450 CNY & 12,000 kg)
    assert.ok(overview.supplyChain.upstream.length >= 4);
    assert.ok(overview.supplyChain.downstreamOrders.length >= 5);
    const totalOrderYuan = overview.supplyChain.downstreamOrders.reduce((s, o) => s + o.amountYuan, 0);
    const totalOrderKg = overview.supplyChain.downstreamOrders.reduce((s, o) => s + o.quantityKg, 0);
    assert.equal(totalOrderYuan, 64450);
    assert.equal(totalOrderKg, 12000);

    // Weather scenarios contract
    assert.equal(overview.weatherScenarios.currentKey, 'sunny');
    for (const key of ['sunny', 'rainy', 'coldwave', 'heat']) {
      const sc = overview.weatherScenarios.scenarios[key];
      assert.ok(sc, `Missing weather scenario ${key}`);
      assert.equal(typeof sc.label, 'string');
      assert.equal(typeof sc.tempC, 'number');
      assert.equal(typeof sc.humidityPercent, 'number');
      assert.equal(typeof sc.canSprayDrone, 'boolean');
      assert.equal(typeof sc.canFertigate, 'boolean');
      assert.ok(Array.isArray(sc.cropImpacts) && sc.cropImpacts.length > 0);
    }

    // 2) Unauthenticated GET /api/farming/weather-impact
    for (const key of ['sunny', 'rainy', 'coldwave', 'heat']) {
      const res = await fetch(`${baseUrl}/api/farming/weather-impact?scenario=${key}`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.equal(data.scenarioKey, key);
      assert.equal(data.scenario.label, overview.weatherScenarios.scenarios[key].label);
      assertAllCamelCaseKeys(data);
    }

    const badWeatherRes = await fetch(`${baseUrl}/api/farming/weather-impact?scenario=sandstorm`);
    assert.equal(badWeatherRes.status, 400);

    const emptyWeatherRes = await fetch(`${baseUrl}/api/farming/weather-impact?scenario=`);
    assert.equal(emptyWeatherRes.status, 400);

    // 3) POST /api/farming/inputs auth, RBAC, validation, persistence & audit
    const validPayload = {
      plotCode: 'G01',
      crop: '番茄',
      opType: 'biopesticide',
      productName: '1000亿CFU/g 枯草芽孢杆菌悬浮剂',
      categoryTag: '生物制剂',
      dosage: '85 g/亩',
      phiDays: 4,
      note: '农户巡检预防灰霉病补喷',
    };

    // Unauthenticated -> 401
    const unauthPost = await fetch(`${baseUrl}/api/farming/inputs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload),
    });
    assert.equal(unauthPost.status, 401);

    async function login(username, password) {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      assert.equal(r.status, 200);
      const body = await r.json();
      return body.token;
    }

    // Buyer -> 403 Forbidden
    const buyerToken = await login('buyer', 'buyer123');
    const buyerPost = await fetch(`${baseUrl}/api/farming/inputs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${buyerToken}`,
      },
      body: JSON.stringify(validPayload),
    });
    assert.equal(buyerPost.status, 403);

    // Farmer -> validation failures -> 400
    const farmerToken = await login('farmer', 'farmer123');
    for (const invalid of [
      { ...validPayload, plotCode: '' },
      { ...validPayload, crop: '' },
      { ...validPayload, opType: 'unknown_op' },
      { ...validPayload, productName: '' },
      { ...validPayload, dosage: '' },
      { ...validPayload, phiDays: -1 },
      { ...validPayload, phiDays: 31 },
      { ...validPayload, phiDays: 1.5 },
      { ...validPayload, phiDays: '' },
    ]) {
      const badRes = await fetch(`${baseUrl}/api/farming/inputs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${farmerToken}`,
        },
        body: JSON.stringify(invalid),
      });
      assert.equal(badRes.status, 400);
    }

    // Farmer -> valid input with phiDays=4 -> 201 + PHI locked
    const farmerCreateRes = await fetch(`${baseUrl}/api/farming/inputs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${farmerToken}`,
      },
      body: JSON.stringify(validPayload),
    });
    assert.equal(farmerCreateRes.status, 201);
    const createdFarmerBody = await farmerCreateRes.json();
    assert.equal(createdFarmerBody.ok, true);
    assertAllCamelCaseKeys(createdFarmerBody);
    assert.equal(createdFarmerBody.item.plotCode, 'G01');
    assert.equal(createdFarmerBody.item.phiDays, 4);
    assert.equal(createdFarmerBody.item.canHarvestNow, false);

    // Manager -> valid input with phiDays=0 -> 201 + harvestable immediately
    const managerToken = await login('manager', 'manager123');
    const managerCreateRes = await fetch(`${baseUrl}/api/farming/inputs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        plotCode: 'G05',
        crop: '番茄',
        opType: 'fertigation',
        productName: '高钾水溶肥补施',
        dosage: '4.5 kg/亩',
        phiDays: 0,
      }),
    });
    assert.equal(managerCreateRes.status, 201);
    const createdManagerBody = await managerCreateRes.json();
    assert.equal(createdManagerBody.ok, true);
    assert.equal(createdManagerBody.item.canHarvestNow, true);

    // Overview reflects newly inserted records
    const afterOverview = await (await fetch(`${baseUrl}/api/farming/overview`)).json();
    assert.equal(afterOverview.fertPesticideLogs.length, overview.fertPesticideLogs.length + 2);
    assert.equal(afterOverview.fertPesticideLogs[0].id, createdManagerBody.item.id);
    assert.equal(afterOverview.fertPesticideLogs[1].id, createdFarmerBody.item.id);
  } finally {
    await stop();
  }

  // Verify audit_log persistence after server shutdown releases SQLite WAL locks
  const sqlite = new DatabaseSync(join(temp, 'agri-warehouse.sqlite'));
  try {
    const audits = sqlite
      .prepare("SELECT action, entity, entity_id, detail FROM audit_log WHERE entity = 'fert_pesticide_logs' ORDER BY id ASC")
      .all();
    assert.equal(audits.length, 2);
    assert.equal(audits[0].action, 'create');
    assert.match(audits[0].detail, /G01/);
    assert.match(audits[1].detail, /G05/);
  } finally {
    sqlite.close();
    removeTempDir(temp);
  }
});

test('live weather, dynamic pricing, PHI-guarded orders, stock deduction, restock and payout run end-to-end', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'agri-farming-chain-'));
  const { baseUrl, stop } = await startTestServer(temp);
  const post = (path, token, body) => fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const login = async (username, password) => {
    const r = await post('/api/auth/login', null, { username, password });
    assert.equal(r.status, 200);
    return (await r.json()).token;
  };
  try {
    // 1) Live weather: public, hourly interval, 7-day forecast, gate booleans
    const wxRes = await fetch(`${baseUrl}/api/farming/live-weather`);
    assert.equal(wxRes.status, 200);
    const wx = await wxRes.json();
    assert.equal(wx.ok, true);
    assert.equal(wx.updateIntervalMinutes, 60);
    assert.equal(wx.forecast7d.length, 7);
    assert.equal(typeof wx.liveScenario.canSprayDrone, 'boolean');
    assert.ok(['sunny', 'rainy', 'coldwave', 'heat'].includes(wx.matchedScenarioKey));

    // 2) Overview totals are derived from DB ledger (seed: 64,450 / 26,830 / 12.0t)
    const ov = await (await fetch(`${baseUrl}/api/farming/overview`)).json();
    const ledger = ov.supplyChain.ledgerSummary;
    assert.equal(ledger.totalRevenueYuan, 64450);
    assert.equal(ledger.totalFarmerNetYuan, 26830);
    assert.equal(ledger.totalSalesKg, 12000);
    assert.equal(
      Math.round((ledger.totalRevenueYuan - ledger.totalInputCostYuan - ledger.totalServiceFeeYuan) * 100) / 100,
      ledger.totalFarmerNetYuan
    );
    assert.equal(ov.farmerPositioning.weeklyRevenueYuan, 64450);
    const g01Batch = ov.qualityBatches.find((b) => b.batchCode === 'HJ-20260912-F03');
    assert.ok(g01Batch.pricing.unitPricePerKg > g01Batch.pricing.basePricePerKg);

    // 3) Pricing engine: grade multiplier & weather loss
    const p1 = await (await fetch(`${baseUrl}/api/farming/pricing?crop=${encodeURIComponent('番茄')}&qualityGrade=${encodeURIComponent('特级 (A+)')}&brixPercent=8.6&quantityKg=1000&weatherScenario=sunny`)).json();
    assert.equal(p1.ok, true);
    assert.equal(p1.pricing.basePricePerKg, 4.8);
    assert.equal(p1.pricing.gradeMultiplier, 1.12);
    assert.equal(p1.pricing.unitPricePerKg, 5.80);
    assert.equal(p1.pricing.grossAmountYuan, 5800);
    assert.ok(p1.pricing.farmerExtraGainYuan > 0);
    const p2 = await (await fetch(`${baseUrl}/api/farming/pricing?crop=${encodeURIComponent('番茄')}&qualityGrade=${encodeURIComponent('特级 (A+)')}&brixPercent=8.6&quantityKg=1000&weatherScenario=rainy`)).json();
    assert.ok(p2.pricing.grossAmountYuan < p1.pricing.grossAmountYuan);
    assert.ok(p2.pricing.weatherLossYuan > 0);

    // 4) Orders: unauth 401, farmer 403, PHI-locked plot 409, over-stock 409
    const orderBody = { batchCode: 'HJ-20260912-F03', buyerName: '测试生鲜超市', quantityKg: 500 };
    assert.equal((await post('/api/farming/orders', null, orderBody)).status, 401);
    const farmerToken = await login('farmer', 'farmer123');
    assert.equal((await post('/api/farming/orders', farmerToken, orderBody)).status, 403);
    const buyerToken = await login('buyer', 'buyer123');
    const phiRes = await post('/api/farming/orders', buyerToken, { ...orderBody, batchCode: 'HJ-20260910-G03', quantityKg: 50 });
    assert.equal(phiRes.status, 409);
    assert.equal((await phiRes.json()).error, 'PHI_LOCKED');
    const overRes = await post('/api/farming/orders', buyerToken, { ...orderBody, quantityKg: 9999 });
    assert.equal(overRes.status, 409);
    assert.equal((await overRes.json()).error, 'INSUFFICIENT_BATCH_STOCK');

    // 5) Valid order: batch stock deducted, boxes deducted, payout created, totals grow
    const okRes = await post('/api/farming/orders', buyerToken, orderBody);
    assert.equal(okRes.status, 201);
    const okBody = await okRes.json();
    assertAllCamelCaseKeys(okBody);
    assert.equal(okBody.batch.availableKg, 2150);
    assert.equal(okBody.order.quantityKg, 500);
    assert.ok(okBody.order.farmerNetYuan > 0);
    assert.ok(okBody.payoutId > 0);
    assert.equal(okBody.packagingDeduction.deductedQty, 100);
    const ov2 = await (await fetch(`${baseUrl}/api/farming/overview`)).json();
    assert.equal(ov2.supplyChain.ledgerSummary.orderCount, ledger.orderCount + 1);
    assert.equal(
      Math.round(ov2.supplyChain.ledgerSummary.totalRevenueYuan * 100),
      Math.round((64450 + okBody.order.amountYuan) * 100)
    );

    // 6) Farming input deducts upstream stock; restock adds back (manager only)
    const before = ov2.supplyChain.upstream.find((u) => u.partnerCode === 'SUP-UP-02').stockQty;
    const inRes = await post('/api/farming/inputs', farmerToken, {
      plotCode: 'G01', crop: '番茄', opType: 'fertigation', productName: '高钾水溶肥', dosage: '5kg/亩', phiDays: 0,
    });
    assert.equal(inRes.status, 201);
    const inBody = await inRes.json();
    assert.equal(inBody.item.upstreamDeductions[0].remainingQty, before - 45);
    assert.equal((await post('/api/farming/restock', buyerToken, { partnerCode: 'SUP-UP-02', addQty: 100 })).status, 403);
    const managerToken = await login('manager', 'manager123');
    const rs = await post('/api/farming/restock', managerToken, { partnerCode: 'SUP-UP-02', addQty: 100 });
    assert.equal(rs.status, 200);
    assert.equal((await rs.json()).partner.stockQty, before - 45 + 100);
  } finally {
    await stop();
    removeTempDir(temp);
  }
});
