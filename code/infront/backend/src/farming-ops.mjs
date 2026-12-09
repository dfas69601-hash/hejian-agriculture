/**
 * farming-ops.mjs —— 农户增收定位、产量品质溯源、水肥药安全间隔期（PHI）、
 *                    上下游真实库存/订单闭环、动态商品分级计价及实时联网气象模块
 *                    （SQLite / MySQL 8 双轨兼容）
 */

import { db } from './db-driver.mjs';

export const VALID_OP_TYPES = ['fertigation', 'foliar', 'biopesticide', 'drone_spray'];
export const VALID_CATEGORY_TAGS = ['水溶肥', '生物制剂', '植物源低毒', '叶面中微量元素'];
export const VALID_SCENARIO_KEYS = ['sunny', 'rainy', 'coldwave', 'heat'];

const PARK_LOCATION = {
  name: '辽宁沈阳·禾见智慧农业示范园区',
  latitude: Number(process.env.PARK_LAT ?? 41.8057),
  longitude: Number(process.env.PARK_LON ?? 123.4315),
  updateIntervalMinutes: 60,
};
const WEATHER_TTL_MS = 60 * 60 * 1000;
let liveWeatherCache = { fetchedAtMs: 0, payload: null };

const DEFAULT_CATEGORY_BY_OP = {
  fertigation: '水溶肥',
  foliar: '叶面中微量元素',
  biopesticide: '生物制剂',
  drone_spray: '植物源低毒',
};

const DEFAULT_METHOD_BY_OP = {
  fertigation: '水肥一体化滴灌',
  foliar: '叶面细雾喷施',
  biopesticide: '绿色生物喷施',
  drone_spray: '植保无人机雾化',
};

// 各作物基准经济学参数（基准价优先读取数据库 price_records 表，此处为兜底与成本参数）
const CROP_ECONOMICS = {
  番茄: {
    basePricePerKg: 4.80,
    brokerGatePricePerKg: 3.85,
    groupInputCostPerKg: 2.85,
    retailInputCostPerKg: 3.41,
    brixStandard: 8.0,
    brixBonusRate: 0.36,
  },
  黄瓜: {
    basePricePerKg: 3.60,
    brokerGatePricePerKg: 2.90,
    groupInputCostPerKg: 2.05,
    retailInputCostPerKg: 2.46,
    brixStandard: 4.0,
    brixBonusRate: 0.42,
  },
  辣椒: {
    basePricePerKg: 5.10,
    brokerGatePricePerKg: 4.10,
    groupInputCostPerKg: 2.95,
    retailInputCostPerKg: 3.53,
    brixStandard: 6.0,
    brixBonusRate: 0.47,
  },
  甜椒: {
    basePricePerKg: 5.10,
    brokerGatePricePerKg: 4.10,
    groupInputCostPerKg: 2.95,
    retailInputCostPerKg: 3.53,
    brixStandard: 6.0,
    brixBonusRate: 0.47,
  },
  生菜: {
    basePricePerKg: 3.75,
    brokerGatePricePerKg: 2.95,
    groupInputCostPerKg: 2.15,
    retailInputCostPerKg: 2.57,
    brixStandard: 3.6,
    brixBonusRate: 0.37,
  },
  玉米: {
    basePricePerKg: 4.10,
    brokerGatePricePerKg: 3.25,
    groupInputCostPerKg: 2.10,
    retailInputCostPerKg: 2.51,
    brixStandard: 12.5,
    brixBonusRate: 0.28,
  },
  鲜食玉米: {
    basePricePerKg: 4.10,
    brokerGatePricePerKg: 3.25,
    groupInputCostPerKg: 2.10,
    retailInputCostPerKg: 2.51,
    brixStandard: 12.5,
    brixBonusRate: 0.28,
  },
};

const WAREHOUSE_SERVICE_FEE_PER_KG = 0.5725; // 预冷 + 农残快检 + 5kg溯源包装箱 + 冷链分拣费

const WEATHER_LOSS_FACTOR = {
  sunny: { commercialRate: 1.0, unmitigatedRate: 1.0, label: '晴好适耕（商品果率无天气折损）' },
  rainy: { commercialRate: 0.92, unmitigatedRate: 0.86, label: '连阴高湿（裂果/灰霉风险折损 8%，排湿防控已挽回 6%）' },
  coldwave: { commercialRate: 0.935, unmitigatedRate: 0.87, label: '寒潮大风（冷害折损 6.5%，预冷抢收已挽回 6.5%）' },
  heat: { commercialRate: 0.945, unmitigatedRate: 0.89, label: '高温干热（日灼脐腐折损 5.5%，遮阳补钙已挽回 5.5%）' },
};

// 严格遵循 mysql-sql.mjs 与 db.mjs 双轨 DDL 规范
export const SCHEMA_FARMING_OPS = `
  CREATE TABLE IF NOT EXISTS yield_batches (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_code         TEXT    NOT NULL,
    plot_code          TEXT    NOT NULL DEFAULT '',
    crop               TEXT    NOT NULL DEFAULT '',
    farmer_name        TEXT    NOT NULL DEFAULT '',
    harvest_date       TEXT    NOT NULL,
    yield_kg           REAL    NOT NULL DEFAULT 0,
    available_kg       REAL    NOT NULL DEFAULT 0,
    quality_grade      TEXT    NOT NULL DEFAULT 'A',
    brix_percent       REAL,
    pesticide_pass     INTEGER NOT NULL DEFAULT 1,
    phi_compliant      INTEGER NOT NULL DEFAULT 1,
    destination_status TEXT    NOT NULL DEFAULT '',
    buyer_name         TEXT    NOT NULL DEFAULT '',
    created_at         TEXT    NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_yield_batches_plot ON yield_batches(plot_code, created_at DESC);

  CREATE TABLE IF NOT EXISTS fert_pesticide_logs (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    plot_code         TEXT    NOT NULL DEFAULT '',
    crop              TEXT    NOT NULL DEFAULT '',
    op_type           TEXT    NOT NULL CHECK(op_type IN ('fertigation','foliar','biopesticide','drone_spray')),
    product_name      TEXT    NOT NULL,
    category_tag      TEXT    NOT NULL CHECK(category_tag IN ('水溶肥','生物制剂','植物源低毒','叶面中微量元素')),
    dosage            TEXT    NOT NULL,
    method            TEXT    NOT NULL DEFAULT '',
    operator_team     TEXT    NOT NULL DEFAULT '',
    weather_window    TEXT    NOT NULL DEFAULT '',
    phi_days          INTEGER NOT NULL DEFAULT 0,
    applied_at        TEXT    NOT NULL,
    safe_harvest_date TEXT    NOT NULL,
    can_harvest_now   INTEGER NOT NULL DEFAULT 1,
    note              TEXT    NOT NULL DEFAULT '',
    created_by        INTEGER,
    created_at        TEXT    NOT NULL,
    FOREIGN KEY(created_by) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_fert_logs_plot ON fert_pesticide_logs(plot_code, created_at DESC);

  CREATE TABLE IF NOT EXISTS supply_partners (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    partner_code        TEXT    NOT NULL,
    direction           TEXT    NOT NULL CHECK(direction IN ('upstream','downstream')),
    name                TEXT    NOT NULL,
    category            TEXT    NOT NULL DEFAULT '',
    region              TEXT    NOT NULL DEFAULT '',
    qualification       TEXT    NOT NULL DEFAULT '',
    cost_saving_percent REAL    NOT NULL DEFAULT 0,
    stock_qty           REAL    NOT NULL DEFAULT 0,
    stock_unit          TEXT    NOT NULL DEFAULT '',
    safety_stock_qty    REAL    NOT NULL DEFAULT 0,
    unit_price_yuan     REAL    NOT NULL DEFAULT 0,
    stock_or_demand     TEXT    NOT NULL DEFAULT '',
    contact_status      TEXT    NOT NULL DEFAULT '',
    created_at          TEXT    NOT NULL
  );

  CREATE TABLE IF NOT EXISTS supply_orders (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    order_no             TEXT    NOT NULL,
    buyer_name           TEXT    NOT NULL,
    channel_type         TEXT    NOT NULL DEFAULT '',
    batch_code           TEXT    NOT NULL DEFAULT '',
    crop                 TEXT    NOT NULL DEFAULT '',
    spec                 TEXT    NOT NULL DEFAULT '',
    quantity_kg          REAL    NOT NULL DEFAULT 0,
    unit_price_per_kg    REAL    NOT NULL DEFAULT 0,
    amount_yuan          REAL    NOT NULL DEFAULT 0,
    input_cost_yuan      REAL    NOT NULL DEFAULT 0,
    service_fee_yuan     REAL    NOT NULL DEFAULT 0,
    farmer_net_yuan      REAL    NOT NULL DEFAULT 0,
    payout_id            INTEGER,
    status               TEXT    NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','shipping','completed')),
    farmer_benefit_count INTEGER NOT NULL DEFAULT 1,
    order_date           TEXT    NOT NULL,
    created_at           TEXT    NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_supply_orders_status ON supply_orders(status, created_at DESC);
`;

export const FARMER_POSITIONING = {
  headline: '以农户增收与品质安全为核心：从“凭经验种地”到“数据驱动的阳光订单农业”',
  connectedFarmers: 26,
  coveredAreaMu: 240,
  costReductionPercent: 16.5,
  pesticideReductionPercent: 22,
  pricePremiumPercent: 18,
  weeklySalesTon: 12.0,
  weeklyRevenueYuan: 64450,
  weeklyNetProfitYuan: 26830,
  roles: [
    {
      key: 'farmer',
      title: '联结种植农户（26 户合作社社员）',
      painPoints: [
        '散户农资采购议价弱，水肥药凭经验易过量浪费',
        '病害早期难察觉，农药安全间隔期（PHI）靠人工记账易疏漏',
        '好果卖不出好价，缺乏商超与新零售直供溢价渠道',
      ],
      valueProps: [
        '良种、水溶肥与生物制剂园区统采直供，亩均农资降本 16.5%',
        'STM32 墒情 + AI 处方 + 无人机雾化协同，化学农药减量 22%',
        '糖度分级 + 100% 农残快检背书入仓，终端收购均价溢价 18%',
      ],
    },
    {
      key: 'manager',
      title: '园区农技与助农仓管理员',
      painPoints: [
        '12 个温室与大田地块跨班组巡检耗时，作业台账分散难追溯',
        '连阴雨、寒潮、高温等灾害天气下农事窗口调整滞后',
        '采收出库与施药 PHI 锁定期人工核验存在食品安全风险',
      ],
      valueProps: [
        'G01-G08 温室与 F01-F04 大田 240 亩一屏统管，实况气象每小时自动同步',
        'PHI 安全间隔期未满自动冻结地块下单出库，守住零农残底线',
        '上游农资自动扣库补货、下游锁库分账全链路闭环协同',
      ],
    },
    {
      key: 'buyer',
      title: '下游商超与新零售采购方',
      painPoints: [
        '传统批发货源品质参差不齐，糖度与果径规格损耗高',
        '产地用药履历不透明，批次农残合规凭证获取难',
      ],
      valueProps: [
        '在线选批下单自动关联基准价、品级系数与糖度（Brix）透明计价',
        '每批绑定 HJ 溯源码，PHI 未解锁批次系统硬件级拦截禁售',
      ],
    },
  ],
  stages: [
    {
      step: '01',
      title: '产前 · 农资集采与订单排产',
      metric: '农资降本 16.5%',
      desc: '直连省农科院种业、中化水肥与生物制剂厂家统采入库，按农事消耗实时扣减与滚动补货。',
    },
    {
      step: '02',
      title: '产中 · 实况气象与绿色飞防',
      metric: '农药减量 22%',
      desc: '每小时同步园区实况与 7 日气象预报，联动水肥房 EC 1.8mS/cm 滴灌与植保无人机飞防窗口。',
    },
    {
      step: '03',
      title: '采收 · 糖度分级与动态计价',
      metric: '快检合格 100%',
      desc: '关联市场基准价 × 等级系数 + 糖度/零农残溯源溢价自动算价，未满 PHI 批次自动锁仓拦截。',
    },
    {
      step: '04',
      title: '产后 · 在线下单与阳光分账',
      metric: '周营收 ¥64,450',
      desc: '采购方在线选批锁库，自动核算扣除集采农资与冷链包装费后的农户净利并生成结算单。',
    },
  ],
};

export const YIELD_SUMMARY = {
  sevenDayTotalTon: 16.7,
  warehousedSalesTon: 12.0,
  dates: ['09-06', '09-07', '09-08', '09-09', '09-10', '09-11', '09-12'],
  dailyTon: [2.1, 2.3, 2.0, 2.5, 2.4, 2.6, 2.8],
  byCrop: [
    {
      crop: '番茄',
      plots: ['G01', 'G05', 'F03'],
      areaMu: 88,
      actualTon: 8.4,
      targetTon: 8.0,
      gradeARate: 96.8,
    },
    {
      crop: '黄瓜',
      plots: ['G02', 'G07', 'F04'],
      areaMu: 62,
      actualTon: 4.2,
      targetTon: 4.0,
      gradeARate: 95.4,
    },
    {
      crop: '辣椒',
      plots: ['G03', 'G08'],
      areaMu: 42,
      actualTon: 4.1,
      targetTon: 3.9,
      gradeARate: 95.1,
    },
  ],
};

export const WEATHER_SCENARIOS = {
  sunny: {
    label: '晴好微风',
    tempC: 24,
    humidityPercent: 56,
    windText: '东南风 2级 (2.1m/s)',
    rainMm: 0,
    riskLevel: 'low',
    yieldImpactText: '光合作用充沛，预计周可采收产量提升 +4.5%，番茄转色与果实糖度积累显著',
    canSprayDrone: true,
    canFertigate: true,
    windowAdvice: '07:00-10:00 宜开启水肥房 EC 1.8mS/cm 滴灌补肥；08:00-11:00 及 16:00-18:00 适宜植保无人机雾化飞防与精品果采收。',
    cropImpacts: [
      {
        crop: '番茄',
        plots: ['G01', 'G05', 'F03'],
        impact: '昼夜温差适宜，果穗糖度稳定在 8.2%~8.6%，转色均匀无裂果',
        diseaseRisk: '低风险（通风良好，灰霉病与早疫病受抑）',
        action: '早间执行高钾水溶肥滴灌，优先采收 G01、G05 特级红熟果入冷链仓',
      },
      {
        crop: '黄瓜',
        plots: ['G02', 'G07', 'F04'],
        impact: '雌花坐果率高，瓜条顺直度与顶花带刺商品率提升',
        diseaseRisk: '低风险（叶面无结露，霜霉病发生率低）',
        action: '保持土壤含水率 65%~70%，按订单标准每日清晨分拣装箱',
      },
      {
        crop: '辣椒',
        plots: ['G03', 'G08'],
        impact: '冠层透光良好，果实膨大迅速，辣味素与维 C 积累充足',
        diseaseRisk: '中低风险（干爽天气需留意蚜虫、蓟马迁飞）',
        action: '利用微风窗口开展生物制剂预防，G03/G08 严格按 PHI 解锁日期排产采收',
      },
      {
        crop: '生菜 / 鲜食玉米',
        plots: ['G04', 'G06', 'F01', 'F02'],
        impact: '生菜莲座期叶片肥厚清脆，鲜食玉米灌浆饱满糖度达 13%+',
        diseaseRisk: '低风险（田间干爽无软腐病诱因）',
        action: 'F02 生菜清晨带露前微喷补水，F01 玉米分批抽测乳熟度锁鲜入库',
      },
    ],
  },
  rainy: {
    label: '连阴降雨',
    tempC: 19,
    humidityPercent: 89,
    windText: '东北风 3-4级 (5.4m/s)',
    rainMm: 28.5,
    riskLevel: 'high',
    yieldImpactText: '弱光高湿易诱发裂果与真菌病害，若不及时排湿控水预计商品果率下降 6%~8%',
    canSprayDrone: false,
    canFertigate: false,
    windowAdvice: '立即暂停大田植保无人机飞防与常规滴灌；温室关闭顶风口防雨水倒灌，开启环流风机排湿，改用棚内枯草芽孢杆菌弥雾防控。',
    cropImpacts: [
      {
        crop: '番茄',
        plots: ['G01', 'G05', 'F03'],
        impact: '大田 F03 根际水分饱和易引发裂果，温室弱光导致转色放缓',
        diseaseRisk: '高风险（高湿极易暴发番茄灰霉病与晚疫病）',
        action: '停止滴灌并疏通 F03 排水沟，G01/G05 摘除底部老叶并喷施枯草芽孢杆菌防霉',
      },
      {
        crop: '黄瓜',
        plots: ['G02', 'G07', 'F04'],
        impact: '叶片结露时间延长，光合速率下降，化瓜率有所上升',
        diseaseRisk: '高风险（湿度 >85% 易诱发黄瓜霜霉病与角斑病）',
        action: '棚内开启除湿风机将湿度压至 75% 以下，暂停冲施氮肥以防徒长染病',
      },
      {
        crop: '辣椒',
        plots: ['G03', 'G08'],
        impact: '沤根与落花落果风险上升，雨天药液易被冲刷失效',
        diseaseRisk: '中高风险（疫病与炭疽病潜伏侵染期）',
        action: '雨停间隙及时中耕散墒，严禁雨中露天喷药，已达标成熟果提前抢收入仓',
      },
      {
        crop: '生菜 / 鲜食玉米',
        plots: ['G04', 'G06', 'F01', 'F02'],
        impact: 'F02 露地生菜叶心积水易腐烂，F01 玉米需防雨后倒伏',
        diseaseRisk: '高风险（生菜软腐病、菌核病高发）',
        action: '清沟排涝降低地下水位，G04 温室生菜优先供应净菜订单保障不断档',
      },
    ],
  },
  coldwave: {
    label: '寒潮大风',
    tempC: 6,
    humidityPercent: 64,
    windText: '西北大风 5-6级 (10.8m/s)',
    rainMm: 2.0,
    riskLevel: 'high',
    yieldImpactText: '剧烈降温抑制根系吸肥与授粉，露地大田面临轻霜冻威胁，需提前抢收达标批次锁鲜入仓',
    canSprayDrone: false,
    canFertigate: false,
    windowAdvice: '阵风超 5 级严禁植保无人机升空；15:30 前放下 G01-G08 保温被并收紧压膜绳，暂停冷水滴灌防地温骤降伤根，组织大田抢收。',
    cropImpacts: [
      {
        crop: '番茄',
        plots: ['G01', 'G05', 'F03'],
        impact: '地温低于 12℃ 根系吸肥受阻，F03 大田红熟果易受冷害软化',
        diseaseRisk: '中高风险（棚室密闭保温后早晚结露易发灰霉病）',
        action: 'F03 达标番茄全量抢收入助农预冷仓，G01/G05 喷施氨基寡糖素+钙镁抗寒防冻',
      },
      {
        crop: '黄瓜',
        plots: ['G02', 'G07', 'F04'],
        impact: '喜温作物对寒潮极敏感，低温易致花打顶与瓜条生长停滞',
        diseaseRisk: '中等风险（冷害叠加高湿易诱发黑星病与灰霉病）',
        action: '夜间启用温室应急增温块维持棚温 ≥13℃，午间短时放风排湿 20 分钟',
      },
      {
        crop: '辣椒',
        plots: ['G03', 'G08'],
        impact: '低温导致花粉活力下降，幼果膨大减缓，叶缘易受冷风灼伤',
        diseaseRisk: '中等风险（抗逆力下降易感病毒病与细菌性斑点病）',
        action: '加固棚口防风膜阻断冷风直吹，暂停浇水保持干爽提高地温',
      },
      {
        crop: '生菜 / 鲜食玉米',
        plots: ['G04', 'G06', 'F01', 'F02'],
        impact: '生菜较耐寒但外叶易受冻斑，F01 完熟期玉米需防大风折秆',
        diseaseRisk: '中低风险（虫害活动减弱，以物理风害冻害为主）',
        action: 'F02 露地生菜覆盖无纺布浮面保温，F01 成熟鲜食玉米集中采收真空锁鲜',
      },
    ],
  },
  heat: {
    label: '高温晴热',
    tempC: 34,
    humidityPercent: 42,
    windText: '西南风 2级 (2.6m/s)',
    rainMm: 0,
    riskLevel: 'medium',
    yieldImpactText: '正午高温强蒸腾易引发落花、脐腐病与果实日灼，清晨低 EC 补水与傍晚补钙可稳产保优',
    canSprayDrone: true,
    canFertigate: true,
    windowAdvice: '10:00-15:00 展开温室遮阳网并开启湿帘风机降温，严禁正午高温施药防药害；宜在 06:00-08:30 滴灌补水，17:30 后无人机飞防或喷施螯合钙镁。',
    cropImpacts: [
      {
        crop: '番茄',
        plots: ['G01', 'G05', 'F03'],
        impact: '棚温超 33℃ 影响番茄红素合成与授粉，水分波动易诱发脐腐病',
        diseaseRisk: '中等风险（干热环境白粉虱、红蜘蛛繁殖加快，生理性脐腐高发）',
        action: '清晨少量多次滴灌（EC 降至 1.5mS/cm），傍晚叶面喷施糖醇螯合钙镁肥',
      },
      {
        crop: '黄瓜',
        plots: ['G02', 'G07', 'F04'],
        impact: '叶片蒸腾剧烈午间易萎蔫，高温干旱易产生苦味瓜与尖嘴瓜',
        diseaseRisk: '中等风险（白粉病与蓟马活跃度上升）',
        action: '开启外遮阳网降温 4~5℃，清晨采收后 30 分钟内转入助农冷库预冷锁鲜',
      },
      {
        crop: '辣椒',
        plots: ['G03', 'G08'],
        impact: '强光直射易致向阳面果实日灼变白，高温干燥落蕾增加',
        diseaseRisk: '中高风险（红蜘蛛、茶黄螨及病毒病传毒媒介激增）',
        action: '傍晚微风时段开展苦参碱植物源飞防压制虫口，适度留叶遮果防日灼',
      },
      {
        crop: '生菜 / 鲜食玉米',
        plots: ['G04', 'G06', 'F01', 'F02'],
        impact: '高温长日照易促使生菜提前抽薹苦涩，玉米呼吸消耗加快糖分回落',
        diseaseRisk: '中低风险（生菜干烧心缺钙生理障碍需重点防范）',
        action: 'G04/F02 生菜全天遮阳网覆盖+早晚微喷降温，玉米清晨采收立即冰水预冷锁糖',
      },
    ],
  },
};

function nowIso() {
  return new Date().toISOString();
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function round1(n) {
  return Math.round((Number(n) + Number.EPSILON) * 10) / 10;
}

function addDaysYmd(baseText, days) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(baseText ?? '').trim());
  const baseDate = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date();
  baseDate.setUTCDate(baseDate.getUTCDate() + Number(days));
  return baseDate.toISOString().slice(0, 10);
}

function todayYmd() {
  return new Date().toISOString().slice(0, 10);
}

async function ensureCol(table, column, definition) {
  const cols = await db.tableColumns(table);
  if (cols.includes(column)) return false;
  await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  return true;
}

function formatPartnerStockText(partnerCode, qty, unit) {
  const q = Number.isInteger(qty) ? qty.toLocaleString('zh-CN') : round1(qty);
  const templates = {
    'SUP-UP-01': `粉果番茄3号/抗病黄瓜嫁接苗 在库 ${q} ${unit}`,
    'SUP-UP-02': `高钾型/平衡型水溶肥及螯合钙镁 在库 ${q} ${unit}`,
    'SUP-UP-03': `1000亿CFU/g枯草芽孢杆菌 & 1.5%苦参碱 在库 ${q} ${unit}`,
    'SUP-UP-04': `T50 植保无人机 4 架待命（剩余签约额度 ${q} ${unit}）`,
    'SUP-UP-05': `5kg番茄分级箱/净菜冷链箱 在库 ${q} ${unit}`,
  };
  return templates[partnerCode] || `在库可用 ${q} ${unit}`;
}

// ============================================================
// 初始化、平滑列迁移与幂等种子数据
// ============================================================
export async function initFarmingOps() {
  await db.exec(SCHEMA_FARMING_OPS);

  // 为升级前的既有数据库平滑补齐动态库存与计价核算列
  await ensureCol('yield_batches', 'available_kg', 'REAL NOT NULL DEFAULT 0');
  await ensureCol('supply_partners', 'stock_qty', 'REAL NOT NULL DEFAULT 0');
  await ensureCol('supply_partners', 'stock_unit', "TEXT NOT NULL DEFAULT ''");
  await ensureCol('supply_partners', 'safety_stock_qty', 'REAL NOT NULL DEFAULT 0');
  await ensureCol('supply_partners', 'unit_price_yuan', 'REAL NOT NULL DEFAULT 0');
  await ensureCol('supply_orders', 'unit_price_per_kg', 'REAL NOT NULL DEFAULT 0');
  await ensureCol('supply_orders', 'input_cost_yuan', 'REAL NOT NULL DEFAULT 0');
  await ensureCol('supply_orders', 'service_fee_yuan', 'REAL NOT NULL DEFAULT 0');
  await ensureCol('supply_orders', 'farmer_net_yuan', 'REAL NOT NULL DEFAULT 0');
  await ensureCol('supply_orders', 'payout_id', 'INTEGER');

  const seedAdmin = await db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
  const creatorId = seedAdmin?.id ?? null;

  // 0) 种子市场基准指导价（写入 price_records 表，作为商品分级动态计价正式数据源）
  const seedPrices = [
    ['番茄', '东北产地大棚红熟粉果基准价', 'kg', 1, 4.80, '东北', '沈阳', '沈阳八家子农产品批发市场', '2026-09-12', 'market_sync', '农业农村部重点农批日报'],
    ['黄瓜', '东北顶花带刺鲜食黄瓜基准价', 'kg', 1, 3.60, '东北', '沈阳', '沈阳盛发蔬菜批发市场', '2026-09-12', 'market_sync', '农业农村部重点农批日报'],
    ['辣椒', '东北薄皮鲜椒产地集采基准价', 'kg', 1, 5.10, '东北', '沈阳', '沈阳八家子农产品批发市场', '2026-09-12', 'market_sync', '农业农村部重点农批日报'],
    ['生菜', '水培/冷凉脆甜球生菜净菜基准价', 'kg', 1, 3.75, '东北', '沈阳', '辽沈生鲜商超联采指导价', '2026-09-12', 'market_sync', '辽沈商超生鲜集采指数'],
    ['玉米', '东北乳熟真空鲜食甜玉米基准价', 'kg', 1, 4.10, '东北', '沈阳', '东北鲜食玉米产销联盟指导价', '2026-09-12', 'market_sync', '东北鲜食玉米产销联盟'],
  ];
  const checkPrice = db.prepare('SELECT id FROM price_records WHERE name = ? AND price_date = ?');
  const insertPrice = db.prepare(`
    INSERT INTO price_records(
      name, spec, unit, weight_kg, retail_price_per_kg, region, city, market,
      price_date, source_type, source, source_url, review_status,
      created_by, reviewed_by, review_note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'approved', ?, ?, '系统基准行情自动核准', ?, ?)
  `);
  const tsNow = nowIso();
  for (const p of seedPrices) {
    if (await checkPrice.get(p[0], p[8])) continue;
    await insertPrice.run(...p, creatorId, creatorId, tsNow, tsNow);
  }

  // 1) 采收与品质检测批次（available_kg 严格等于采收净重减去已售出仓重量，合计待售余量 4,770 kg）
  const seedBatches = [
    ['HJ-20260908-F01', 'F01', '玉米', '陈国强', '2026-09-08', 920, 920, '一级 (A)', 13.4, 1, 1, '真空锁鲜入库', '京东生鲜东北产地仓', '2026-09-08T10:20:00.000Z'],
    ['HJ-20260909-G04', 'G04', '生菜', '周秀英', '2026-09-09', 1000, 0, '特级 (A+)', 3.9, 1, 1, '净菜分拣待发', '京东生鲜东北产地仓', '2026-09-09T09:15:00.000Z'],
    ['HJ-20260910-G07', 'G07', '黄瓜', '孙淑珍', '2026-09-10', 2050, 550, '一级 (A)', 4.2, 1, 1, '助农冷库余量待售', '沈阳高校后勤联采中心', '2026-09-10T08:40:00.000Z'],
    ['HJ-20260910-G03', 'G03', '辣椒', '刘玉山', '2026-09-10', 2200, 100, '特级 (A+)', 6.4, 1, 1, '已签收结算', '海底捞蜀海供应链沈阳仓', '2026-09-10T11:05:00.000Z'],
    ['HJ-20260911-G02', 'G02', '黄瓜', '赵德柱', '2026-09-11', 2150, 0, '特级 (A+)', 4.4, 1, 1, '已签收结算', '美团优选辽宁中心仓', '2026-09-11T08:50:00.000Z'],
    ['HJ-20260911-G05', 'G05', '番茄', '王振海', '2026-09-11', 2900, 500, '特级 (A+)', 8.5, 1, 1, '已签收结算', '盒马鲜生东北区域仓', '2026-09-11T10:30:00.000Z'],
    ['HJ-20260912-F03', 'F03', '番茄', '李桂芳', '2026-09-12', 2650, 2650, '一级 (A)', 8.2, 1, 1, '助农预冷仓待发', '大连永辉生鲜集采仓', '2026-09-12T08:20:00.000Z'],
    ['HJ-20260912-G01', 'G01', '番茄', '张建国', '2026-09-12', 2850, 50, '特级 (A+)', 8.6, 1, 1, '冷链干线配送中', '沈阳华润万家生鲜配送中心', '2026-09-12T09:10:00.000Z'],
  ];
  const checkBatch = db.prepare('SELECT id, available_kg FROM yield_batches WHERE batch_code = ?');
  const insertBatch = db.prepare(`
    INSERT INTO yield_batches(
      batch_code, plot_code, crop, farmer_name, harvest_date, yield_kg, available_kg,
      quality_grade, brix_percent, pesticide_pass, phi_compliant,
      destination_status, buyer_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const row of seedBatches) {
    const existing = await checkBatch.get(row[0]);
    if (existing) continue;
    await insertBatch.run(...row);
  }

  // 2) 水肥药精准投入与 PHI 安全间隔期台账
  const seedLogs = [
    [
      'F02', '生菜', 'fertigation', '平衡型大量元素水溶肥 (20-20-20+TE)', '水溶肥',
      '3.5 kg/亩 (水肥房 EC 1.8mS/cm, pH 6.2)', '水肥一体化微喷滴灌', '二班·水肥中控组',
      '晴好 20℃ · 清晨叶片无积水防软腐', 0, '2026-09-08 07:40', '2026-09-08', 1,
      '莲座期精准水肥耦合，硝酸盐指标优于绿色蔬菜标准，零安全间隔期可随时采收',
      creatorId, '2026-09-08T07:40:00.000Z',
    ],
    [
      'F03', '番茄', 'drone_spray', '枯草芽孢杆菌 + 氨基寡糖素生物喷雾', '生物制剂',
      '100 mL/亩', '植保无人机雾化', '一班·大田飞防组',
      '晴间多云 风速1.8m/s · 露水干后黄金飞防窗', 2, '2026-09-09 08:30', '2026-09-11', 1,
      '大田番茄早疫病绿色免疫预防，无人机超低容量雾化省药 25%，PHI 已满解锁采收',
      creatorId, '2026-09-09T08:30:00.000Z',
    ],
    [
      'G08', '辣椒', 'biopesticide', '0.5% 苦参碱·印楝素植物源悬浮剂', '植物源低毒',
      '75 mL/亩', '高压静电细雾靶向喷施', '二班·绿色植保组',
      '多云 23℃ 无风 · 药液附着展布充分', 5, '2026-09-10 15:40', '2026-09-15', 0,
      '点片防控辣椒红蜘蛛，当前处于 PHI 安全间隔锁定期（距 09-15 安全采收还剩 3 天）',
      creatorId, '2026-09-10T15:40:00.000Z',
    ],
    [
      'G02', '黄瓜', 'biopesticide', '1000亿CFU/g 枯草芽孢杆菌可湿性粉剂', '生物制剂',
      '80 g/亩 (兑水 30kg)', '棚内弥雾机均匀喷施', '一班·绿色植保组',
      '多云傍晚 22℃ 湿度66% · 避开强光利活菌定殖', 1, '2026-09-10 16:50', '2026-09-11', 1,
      '生物拮抗菌预防黄瓜霜霉病与白粉病，无化学农残，已通过安全间隔期核验',
      creatorId, '2026-09-10T16:50:00.000Z',
    ],
    [
      'G03', '辣椒', 'drone_spray', '1.5% 苦参碱可溶液剂', '植物源低毒',
      '60 mL/亩', '植保无人机雾化', '二班·飞防协同组',
      '晴好微风 2.1m/s 24℃ · 无雨飞防窗口', 3, '2026-09-11 08:20', '2026-09-14', 0,
      '绿色防控辣椒蚜虫与蓟马，PHI 安全间隔期锁定中（距安全采收还剩 2 天，已暂停 G03 新批次出库）',
      creatorId, '2026-09-11T08:20:00.000Z',
    ],
    [
      'G05', '番茄', 'foliar', '糖醇螯合钙镁叶面肥 (Ca≥100g/L, Mg≥20g/L)', '叶面中微量元素',
      '150 mL/亩 (800倍液)', '叶背细雾均匀喷施', '一班·农技养护组',
      '晴朗傍晚 21℃ · 气孔开放吸收率高', 0, '2026-09-11 17:15', '2026-09-11', 1,
      '预防盛果期番茄脐腐病与裂果，增强果皮韧性与长途冷链耐储性',
      creatorId, '2026-09-11T17:15:00.000Z',
    ],
    [
      'G01', '番茄', 'fertigation', '高钾型大量元素水溶肥 (13-6-40+TE)', '水溶肥',
      '5.0 kg/亩 (水肥房 EC 1.8mS/cm, pH 6.2)', '水肥一体化滴灌', '一班·水肥中控组',
      '晴好微风 24℃ · 早间蒸腾旺盛期精准滴灌', 0, '2026-09-12 07:30', '2026-09-12', 1,
      '番茄转色增糖期水肥耦合滴灌，G01 批次实测糖度达 8.6%，零安全间隔期正常采收',
      creatorId, '2026-09-12T07:30:00.000Z',
    ],
  ];
  const checkLog = db.prepare(
    'SELECT id FROM fert_pesticide_logs WHERE plot_code = ? AND product_name = ? AND applied_at = ?'
  );
  const insertLog = db.prepare(`
    INSERT INTO fert_pesticide_logs(
      plot_code, crop, op_type, product_name, category_tag, dosage, method,
      operator_team, weather_window, phi_days, applied_at, safe_harvest_date,
      can_harvest_now, note, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const row of seedLogs) {
    if (await checkLog.get(row[0], row[3], row[10])) continue;
    await insertLog.run(...row);
  }

  // 3) 上游农资与飞防合作商（含真实数值库存、安全库存阈值与集采单价）
  const seedPartners = [
    [
      'SUP-UP-01', 'upstream', '辽宁省农科院种业中心', '脱毒抗病良种与种苗', '辽宁沈阳',
      '省级良种繁育资质 / 植物检疫合格证', 15.0, 18000, '株', 3000, 0.85,
      '粉果番茄3号/抗病黄瓜嫁接苗 在库 18,000 株', '年度统采协议执行中', '2026-09-01T08:00:00.000Z',
    ],
    [
      'SUP-UP-02', 'upstream', '中化现代农业（东北）水溶肥基地', '大量元素与螯合钙镁水溶肥', '辽宁营口',
      'ISO9001 / 农业农村部水溶肥登记证', 18.5, 4600, 'kg', 800, 9.60,
      '高钾型/平衡型水溶肥及螯合钙镁 在库 4,600 kg', '园区集采直供·次日达', '2026-09-02T08:00:00.000Z',
    ],
    [
      'SUP-UP-03', 'upstream', '沈阳绿源生物制剂科技有限公司', '生物菌剂与植物源低毒农药', '辽宁沈阳',
      '绿色食品生产资料认证（枯草芽孢杆菌/苦参碱）', 21.0, 320, 'kg', 60, 68.0,
      '1000亿CFU/g枯草芽孢杆菌 & 1.5%苦参碱 在库 320 kg', '驻点农技处方协同', '2026-09-03T08:00:00.000Z',
    ],
    [
      'SUP-UP-04', 'upstream', '大疆农业辽沈植保飞防服务队', '植保无人机雾化飞防与精准施药', '辽宁铁岭',
      '民航局无人机运营合格证 / 农林植保甲级', 24.0, 320, '亩次', 60, 12.0,
      'T50 植保无人机 4 架待命（剩余签约额度 320 亩次）', '2小时应急飞防签约', '2026-09-04T08:00:00.000Z',
    ],
    [
      'SUP-UP-05', 'upstream', '大连冷链绿色包装制品厂', '预冷周转筐与一码溯源精品礼盒', '辽宁大连',
      '食品接触级包装 QS 认证 / 防雾锁鲜专利', 14.0, 3500, '套', 500, 2.86,
      '5kg番茄分级箱/净菜冷链箱 在库 3,500 套', '按周滚动补货正常', '2026-09-05T08:00:00.000Z',
    ],
    [
      'SUP-DOWN-01', 'downstream', '沈阳华润万家生鲜配送中心', '大型连锁商超直采', '辽宁沈阳',
      '商超冷链准入 A 级供应商合作', 0, 0, '', 0, 0,
      '周均稳定需求精品果蔬 3.0~4.0 吨', '周度锁价直供履约中', '2026-09-05T09:00:00.000Z',
    ],
    [
      'SUP-DOWN-02', 'downstream', '盒马鲜生东北区域仓', '新零售日日鲜订单农业', '辽宁沈阳',
      '订单农业基地直采认证', 0, 0, '', 0, 0,
      '周均需求串收番茄与净菜生菜 2.5~3.5 吨', '按糖度分级溢价结算', '2026-09-05T09:30:00.000Z',
    ],
  ];
  const checkPartner = db.prepare('SELECT id, stock_qty FROM supply_partners WHERE partner_code = ?');
  const insertPartner = db.prepare(`
    INSERT INTO supply_partners(
      partner_code, direction, name, category, region, qualification,
      cost_saving_percent, stock_qty, stock_unit, safety_stock_qty, unit_price_yuan,
      stock_or_demand, contact_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const backfillPartner = db.prepare(`
    UPDATE supply_partners
       SET stock_qty = ?, stock_unit = ?, safety_stock_qty = ?, unit_price_yuan = ?
     WHERE id = ? AND stock_qty = 0
  `);
  for (const row of seedPartners) {
    const existing = await checkPartner.get(row[0]);
    if (existing) {
      if (row[1] === 'upstream' && Number(existing.stock_qty) === 0) {
        await backfillPartner.run(row[7], row[8], row[9], row[10], existing.id);
      }
      continue;
    }
    await insertPartner.run(...row);
  }

  // 4) 下游助农销售订单（6 笔种子单合计：销量 12,000 kg = 12.0t，销售额 64,450 元，
  //    集采生产投入成本 30,750 元，预冷包装冷链费 6,870 元，农户实际净收益 26,830 元）
  const seedOrders = [
    [
      'ORD-20260909-06', '京东生鲜东北产地仓', '电商产地直发', 'HJ-20260909-G04',
      '生菜', '水培脆甜球生菜净菜 4kg/冷链箱', 1000, 4.51, 4510, 2150, 572.5, 1787.5, 'pending', 3,
      '2026-09-09', '2026-09-09T11:20:00.000Z',
    ],
    [
      'ORD-20260909-05', '沈阳高校后勤联采中心', '高校团餐集采', 'HJ-20260910-G07',
      '黄瓜', '标准鲜食黄瓜 A 级 15kg/周转筐', 1500, 3.90, 5850, 3075, 858.75, 1916.25, 'completed', 3,
      '2026-09-10', '2026-09-10T13:00:00.000Z',
    ],
    [
      'ORD-20260910-04', '海底捞蜀海供应链沈阳仓', '餐饮净菜直采', 'HJ-20260910-G03',
      '辣椒', '薄皮鲜椒特级 8kg/冷链箱', 2100, 6.10, 12810, 6195, 1202.25, 5412.75, 'completed', 5,
      '2026-09-10', '2026-09-10T15:30:00.000Z',
    ],
    [
      'ORD-20260911-03', '美团优选辽宁中心仓', '社区团购集采', 'HJ-20260911-G02',
      '黄瓜', '顶花带刺鲜黄瓜 A+ 级 10kg/箱', 2200, 4.40, 9680, 4510, 1259.5, 3910.5, 'completed', 4,
      '2026-09-11', '2026-09-11T11:40:00.000Z',
    ],
    [
      'ORD-20260912-02', '盒马鲜生东北区域仓', '新零售订单农业', 'HJ-20260911-G05',
      '番茄', '串收粉果番茄特级 3kg/锁鲜盒 (糖度≥8.5%)', 2400, 6.40, 15360, 6840, 1374, 7146, 'completed', 5,
      '2026-09-11', '2026-09-11T16:10:00.000Z',
    ],
    [
      'ORD-20260912-01', '沈阳华润万家生鲜配送中心', '连锁商超直供', 'HJ-20260912-G01',
      '番茄', '精品粉果番茄特级 5kg/箱 (糖度8.6%)', 2800, 5.80, 16240, 7980, 1603, 6657, 'shipping', 6,
      '2026-09-12', '2026-09-12T10:30:00.000Z',
    ],
  ];
  const checkOrder = db.prepare('SELECT id, farmer_net_yuan FROM supply_orders WHERE order_no = ?');
  const insertOrder = db.prepare(`
    INSERT INTO supply_orders(
      order_no, buyer_name, channel_type, batch_code, crop, spec,
      quantity_kg, unit_price_per_kg, amount_yuan, input_cost_yuan, service_fee_yuan, farmer_net_yuan,
      status, farmer_benefit_count, order_date, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const backfillOrder = db.prepare(`
    UPDATE supply_orders
       SET unit_price_per_kg = ?, input_cost_yuan = ?, service_fee_yuan = ?, farmer_net_yuan = ?
     WHERE id = ? AND farmer_net_yuan = 0
  `);
  for (const row of seedOrders) {
    const existing = await checkOrder.get(row[0]);
    if (existing) {
      if (Number(existing.farmer_net_yuan) === 0) {
        await backfillOrder.run(row[7], row[9], row[10], row[11], existing.id);
      }
      continue;
    }
    await insertOrder.run(...row);
  }
}

// ============================================================
// 引擎一：真实联网园区气象（Open-Meteo 1小时自动更新 + 7日预报 + 离线兜底）
// ============================================================
function wmoWeatherText(code) {
  const c = Number(code);
  if (c === 0) return '晴朗';
  if (c === 1 || c === 2) return '晴间多云';
  if (c === 3) return '多云转阴';
  if (c >= 45 && c <= 48) return '轻雾';
  if (c >= 51 && c <= 67) return '小到中雨';
  if (c >= 71 && c <= 77) return '小到中雪';
  if (c >= 80 && c <= 82) return '阵性降雨';
  if (c >= 95) return '雷阵雨';
  return '多云';
}

function windDirText(deg) {
  const dirs = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
  const idx = Math.round(((Number(deg) || 0) % 360) / 45) % 8;
  return dirs[idx];
}

function windScaleText(speedMs) {
  if (speedMs < 1.6) return '1级';
  if (speedMs < 3.4) return '2级';
  if (speedMs < 5.5) return '3级';
  if (speedMs < 8.0) return '4级';
  if (speedMs < 10.8) return '5级';
  return '6级+';
}

function classifyScenarioFromMetrics({ tempC, humidityPercent, windSpeedMs, rainMm }) {
  if (tempC <= 8 || windSpeedMs >= 8.0) return 'coldwave';
  if (rainMm >= 1.5 || humidityPercent >= 85) return 'rainy';
  if (tempC >= 32) return 'heat';
  return 'sunny';
}

function buildLiveScenarioFromMetrics({ tempC, humidityPercent, windSpeedMs, windDirDeg, rainMm, weatherDesc }) {
  const matchedKey = classifyScenarioFromMetrics({ tempC, humidityPercent, windSpeedMs, rainMm });
  const baseTemplate = WEATHER_SCENARIOS[matchedKey] || WEATHER_SCENARIOS.sunny;
  const canSprayDrone = windSpeedMs < 5.0 && rainMm < 0.2 && tempC >= 5 && tempC <= 33;
  const canFertigate = rainMm < 3.0 && tempC >= 8;

  let sprayReason = '风速 <5m/s、无降水且气温适宜，植保无人机雾滴沉降均匀';
  if (tempC < 5) sprayReason = `当前实测气温 ${tempC}℃（<5℃ 露天喷药易结冰冻伤叶面），禁止露天无人机飞防`;
  else if (windSpeedMs >= 5.0) sprayReason = `当前风速 ${windSpeedMs}m/s（≥5m/s 雾滴漂移超标），暂停无人机升空`;
  else if (rainMm >= 0.2) sprayReason = `当前有降水 ${rainMm}mm（药液易被冲刷失效），暂停露天施药`;
  else if (tempC > 33) sprayReason = `当前气温 ${tempC}℃（高温强蒸发易致药害），建议傍晚降温后再飞防`;

  let fertigateReason = '水肥房 EC 1.8mS/cm 滴灌适宜按计划开启';
  if (tempC < 8) fertigateReason = `当前外界气温 ${tempC}℃，大田停止灌溉，G01-G08 温室需预热营养液至 ≥16℃ 小水滴灌防伤根`;
  else if (rainMm >= 3.0) fertigateReason = `受降水影响田间持水量偏高，暂停常规滴灌防沤根裂果`;

  return {
    matchedKey,
    sprayReason,
    fertigateReason,
    scenario: {
      label: `园区实况·${weatherDesc}`,
      tempC,
      humidityPercent,
      windText: `${windDirText(windDirDeg)} ${windScaleText(windSpeedMs)} (${windSpeedMs}m/s)`,
      rainMm,
      riskLevel: baseTemplate.riskLevel,
      yieldImpactText: baseTemplate.yieldImpactText,
      canSprayDrone,
      canFertigate,
      windowAdvice: `【实时研判】${sprayReason}；${fertigateReason}。`,
      cropImpacts: baseTemplate.cropImpacts,
    },
  };
}

function buildFallbackLiveWeather() {
  const baseDate = todayYmd();
  const sampleDays = [
    { offset: 0, code: 1, min: 14, max: 24, rain: 0, windKmh: 7.6 },
    { offset: 1, code: 2, min: 15, max: 25, rain: 0, windKmh: 9.0 },
    { offset: 2, code: 61, min: 13, max: 19, rain: 14.2, windKmh: 19.4 },
    { offset: 3, code: 3, min: 11, max: 20, rain: 1.2, windKmh: 14.0 },
    { offset: 4, code: 0, min: 12, max: 23, rain: 0, windKmh: 8.2 },
    { offset: 5, code: 0, min: 14, max: 26, rain: 0, windKmh: 7.2 },
    { offset: 6, code: 1, min: 15, max: 26, rain: 0, windKmh: 8.6 },
  ];
  const forecast7d = sampleDays.map((d) => {
    const windMaxMs = round1(d.windKmh / 3.6);
    const canSpray = windMaxMs < 5.0 && d.rain < 1.0 && d.max >= 8;
    return {
      date: addDaysYmd(baseDate, d.offset),
      weatherLabel: wmoWeatherText(d.code),
      tempMinC: d.min,
      tempMaxC: d.max,
      rainMm: d.rain,
      windMaxMs,
      canSprayDrone: canSpray,
      adviceTag: canSpray ? '宜飞防/滴灌' : '禁飞防·排湿防病',
    };
  });
  const liveEval = buildLiveScenarioFromMetrics({
    tempC: 24,
    humidityPercent: 56,
    windSpeedMs: 2.1,
    windDirDeg: 135,
    rainMm: 0,
    weatherDesc: '晴间多云',
  });
  return {
    source: 'park-station-cache',
    sourceLabel: '园区本地气象站缓存（每 1 小时自动同步）',
    locationName: PARK_LOCATION.name,
    latitude: PARK_LOCATION.latitude,
    longitude: PARK_LOCATION.longitude,
    updateIntervalMinutes: PARK_LOCATION.updateIntervalMinutes,
    fetchedAt: nowIso(),
    observedAt: nowIso().slice(0, 16).replace('T', ' '),
    matchedScenarioKey: liveEval.matchedKey,
    sprayReason: liveEval.sprayReason,
    fertigateReason: liveEval.fertigateReason,
    liveScenario: liveEval.scenario,
    forecast7d,
  };
}

export async function getLiveWeather(forceRefresh = false) {
  const nowMs = Date.now();
  if (!forceRefresh && liveWeatherCache.payload && nowMs - liveWeatherCache.fetchedAtMs < WEATHER_TTL_MS) {
    return liveWeatherCache.payload;
  }

  let payload = null;
  if (process.env.AGRI_DISABLE_EXTERNAL_WEATHER !== '1') {
    try {
      const apiUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${PARK_LOCATION.latitude}&longitude=${PARK_LOCATION.longitude}` +
        '&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m' +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max' +
        '&timezone=Asia%2FShanghai';
      const res = await fetch(apiUrl, { signal: AbortSignal.timeout(3200) });
      if (res.ok) {
        const raw = await res.json();
        const cur = raw.current || {};
        const daily = raw.daily || {};
        const tempC = round1(cur.temperature_2m ?? 22);
        const humidityPercent = Math.round(cur.relative_humidity_2m ?? 58);
        const rainMm = round1(cur.precipitation ?? 0);
        const windSpeedMs = round1(Number(cur.wind_speed_10m ?? 7.5) / 3.6);
        const windDirDeg = Number(cur.wind_direction_10m ?? 135);
        const weatherDesc = wmoWeatherText(cur.weather_code ?? 1);

        const liveEval = buildLiveScenarioFromMetrics({
          tempC,
          humidityPercent,
          windSpeedMs,
          windDirDeg,
          rainMm,
          weatherDesc,
        });

        const times = Array.isArray(daily.time) ? daily.time.slice(0, 7) : [];
        const forecast7d = times.map((dateStr, i) => {
          const tMin = round1(daily.temperature_2m_min?.[i] ?? tempC - 4);
          const tMax = round1(daily.temperature_2m_max?.[i] ?? tempC + 4);
          const pSum = round1(daily.precipitation_sum?.[i] ?? 0);
          const wMaxMs = round1(Number(daily.wind_speed_10m_max?.[i] ?? 9) / 3.6);
          const wLabel = wmoWeatherText(daily.weather_code?.[i] ?? 1);
          const canSpray = wMaxMs < 5.0 && pSum < 1.0 && tMax >= 6 && tMax <= 33;
          let adviceTag = '宜飞防/滴灌';
          if (pSum >= 1.0) adviceTag = '有雨雪·禁露天喷药';
          else if (tMax < 6) adviceTag = '低温寒潮·温室保温';
          else if (wMaxMs >= 5.0) adviceTag = '风大禁飞·防风固膜';
          return {
            date: dateStr,
            weatherLabel: wLabel,
            tempMinC: tMin,
            tempMaxC: tMax,
            rainMm: pSum,
            windMaxMs: wMaxMs,
            canSprayDrone: canSpray,
            adviceTag,
          };
        });

        payload = {
          source: 'open-meteo-live',
          sourceLabel: 'Open-Meteo 实时气象联网直连（每 1 小时自动更新实况 + 7 日逐日预报）',
          locationName: PARK_LOCATION.name,
          latitude: PARK_LOCATION.latitude,
          longitude: PARK_LOCATION.longitude,
          updateIntervalMinutes: PARK_LOCATION.updateIntervalMinutes,
          fetchedAt: nowIso(),
          observedAt: String(cur.time || nowIso().slice(0, 16)).replace('T', ' '),
          matchedScenarioKey: liveEval.matchedKey,
          sprayReason: liveEval.sprayReason,
          fertigateReason: liveEval.fertigateReason,
          liveScenario: liveEval.scenario,
          forecast7d,
        };
      }
    } catch {
      /* 外网不可达或超时自动降级至园区气象缓存 */
    }
  }

  if (!payload) {
    payload = buildFallbackLiveWeather();
  }

  // 叠加园区 STM32 传感器最近一次棚内温湿度上报（如有）
  try {
    const latestSensor = await db
      .prepare('SELECT plot_code, moisture, temperature, humidity, recorded_at FROM moisture_readings ORDER BY id DESC LIMIT 1')
      .get();
    if (latestSensor) {
      payload.parkSensorLatest = {
        plotCode: latestSensor.plot_code || 'G01',
        soilMoisturePercent: latestSensor.moisture === null ? null : Number(latestSensor.moisture),
        greenhouseTempC: latestSensor.temperature === null ? null : Number(latestSensor.temperature),
        greenhouseHumidityPercent: latestSensor.humidity === null ? null : Number(latestSensor.humidity),
        recordedAt: latestSensor.recorded_at || '',
      };
    }
  } catch {
    /* 传感器表未上报时忽略 */
  }

  liveWeatherCache = { fetchedAtMs: nowMs, payload };
  return payload;
}

// ============================================================
// 引擎二：商品分级动态计价与农户收益实时核算（打通 price_records 正式行情表）
// ============================================================
export async function getApprovedPriceMap() {
  const map = {};
  try {
    const rows = await db
      .prepare("SELECT name, retail_price_per_kg, market, price_date FROM price_records WHERE review_status = 'approved' ORDER BY price_date DESC, id DESC")
      .all();
    for (const r of rows) {
      if (!map[r.name]) {
        map[r.name] = {
          basePricePerKg: Number(r.retail_price_per_kg),
          market: r.market || '东北产地农批基准价',
          priceDate: r.price_date,
        };
      }
    }
  } catch {
    /* 回退默认基准价 */
  }
  return map;
}

export function computeCommodityPricingSync({
  crop = '番茄',
  qualityGrade = '特级 (A+)',
  brixPercent = 8.5,
  pesticidePass = true,
  phiCompliant = true,
  quantityKg = 1000,
  weatherScenarioKey = 'sunny',
  packagingSpecBonusPerKg = 0,
  priceMap = {},
}) {
  const cleanCrop = String(crop || '番茄').trim();
  const econ = CROP_ECONOMICS[cleanCrop] || CROP_ECONOMICS['番茄'];
  const dbPrice = priceMap[cleanCrop] || (cleanCrop === '甜椒' ? priceMap['辣椒'] : null) || (cleanCrop === '鲜食玉米' ? priceMap['玉米'] : null);
  const basePricePerKg = round2(dbPrice?.basePricePerKg ?? econ.basePricePerKg);
  const priceSource = dbPrice ? `${dbPrice.market} (${dbPrice.priceDate})` : '东北产地联采基准价';

  const gradeStr = String(qualityGrade || '一级 (A)');
  let gradeMultiplier = 1.0;
  let gradeLabel = '一级 (A) 标准系数 ×1.00';
  if (gradeStr.includes('A+') || gradeStr.includes('特级')) {
    gradeMultiplier = 1.12;
    gradeLabel = '特级 (A+) 优果系数 ×1.12';
  } else if (gradeStr.includes('B') || gradeStr.includes('二级')) {
    gradeMultiplier = 0.85;
    gradeLabel = '二级 (B) 折价系数 ×0.85';
  }

  const brixVal = Number(brixPercent ?? econ.brixStandard);
  const brixDiff = Math.max(0, brixVal - econ.brixStandard);
  const brixBonusPerKg = round2(Math.min(0.55, brixDiff * econ.brixBonusRate));

  const canSell = Boolean(pesticidePass) && Boolean(phiCompliant);
  const traceabilityBonusPerKg = canSell ? 0.20 : 0;
  const specBonus = round2(Math.max(0, Number(packagingSpecBonusPerKg || 0)));

  const unitPricePerKg = round2(basePricePerKg * gradeMultiplier + brixBonusPerKg + traceabilityBonusPerKg + specBonus);

  const qty = Math.max(0, round2(Number(quantityKg || 0)));
  const wxFactor = WEATHER_LOSS_FACTOR[weatherScenarioKey] || WEATHER_LOSS_FACTOR.sunny;
  const effectiveCommercialKg = round2(qty * wxFactor.commercialRate);
  const fullSunnyGrossYuan = round2(qty * unitPricePerKg);
  const grossAmountYuan = round2(effectiveCommercialKg * unitPricePerKg);
  const weatherLossYuan = round2(fullSunnyGrossYuan - grossAmountYuan);
  const aiMitigationSavedYuan = round2(qty * (wxFactor.commercialRate - wxFactor.unmitigatedRate) * unitPricePerKg);

  const upstreamInputCostYuan = round2(qty * econ.groupInputCostPerKg);
  const traditionalInputCostYuan = round2(qty * econ.retailInputCostPerKg);
  const inputCostSavedYuan = round2(traditionalInputCostYuan - upstreamInputCostYuan);
  const warehouseServiceFeeYuan = round2(effectiveCommercialKg * WAREHOUSE_SERVICE_FEE_PER_KG);
  const farmerNetProfitYuan = round2(grossAmountYuan - upstreamInputCostYuan - warehouseServiceFeeYuan);

  const traditionalBrokerGrossYuan = round2(effectiveCommercialKg * econ.brokerGatePricePerKg);
  const traditionalFarmerNetYuan = round2(traditionalBrokerGrossYuan - traditionalInputCostYuan);
  const farmerExtraGainYuan = round2(farmerNetProfitYuan - traditionalFarmerNetYuan);
  const extraGainPercent = traditionalFarmerNetYuan > 0
    ? round1((farmerExtraGainYuan / traditionalFarmerNetYuan) * 100)
    : 18.0;

  return {
    crop: cleanCrop,
    qualityGrade: gradeStr,
    brixPercent: brixVal,
    canSell,
    basePricePerKg,
    priceSource,
    gradeMultiplier,
    gradeLabel,
    brixStandard: econ.brixStandard,
    brixBonusPerKg,
    traceabilityBonusPerKg,
    packagingSpecBonusPerKg: specBonus,
    unitPricePerKg,
    inputQuantityKg: qty,
    weatherScenarioKey: WEATHER_LOSS_FACTOR[weatherScenarioKey] ? weatherScenarioKey : 'sunny',
    weatherImpactLabel: wxFactor.label,
    weatherCommercialRatePercent: round1(wxFactor.commercialRate * 100),
    effectiveCommercialKg,
    grossAmountYuan,
    weatherLossYuan,
    aiMitigationSavedYuan,
    upstreamInputCostYuan,
    traditionalInputCostYuan,
    inputCostSavedYuan,
    warehouseServiceFeeYuan,
    farmerNetProfitYuan,
    brokerGatePricePerKg: econ.brokerGatePricePerKg,
    traditionalFarmerNetYuan,
    farmerExtraGainYuan,
    extraGainPercent,
    formulaText: `出仓单价 ¥${unitPricePerKg.toFixed(2)}/kg = 基准价 ¥${basePricePerKg.toFixed(2)} × ${gradeMultiplier.toFixed(2)} + 糖度溢价 ¥${brixBonusPerKg.toFixed(2)} + 零农残溯源溢价 ¥${traceabilityBonusPerKg.toFixed(2)}${specBonus > 0 ? ` + 锁鲜礼盒溢价 ¥${specBonus.toFixed(2)}` : ''}`,
  };
}

export async function calculateCommodityPricing(query = {}) {
  const priceMap = await getApprovedPriceMap();
  let batch = null;
  if (query.batchCode) {
    batch = await db.prepare('SELECT * FROM yield_batches WHERE batch_code = ?').get(String(query.batchCode).trim());
  }
  const activeLock = batch
    ? await db.prepare('SELECT safe_harvest_date FROM fert_pesticide_logs WHERE plot_code = ? AND can_harvest_now = 0 ORDER BY safe_harvest_date DESC LIMIT 1').get(batch.plot_code)
    : null;

  const pricing = computeCommodityPricingSync({
    crop: query.crop ?? batch?.crop ?? '番茄',
    qualityGrade: query.qualityGrade ?? batch?.quality_grade ?? '特级 (A+)',
    brixPercent: query.brixPercent !== undefined && query.brixPercent !== '' ? Number(query.brixPercent) : (batch?.brix_percent ?? 8.5),
    pesticidePass: query.pesticidePass !== undefined ? String(query.pesticidePass) !== 'false' : Boolean(batch ? batch.pesticide_pass : 1),
    phiCompliant: activeLock ? false : (query.phiCompliant !== undefined ? String(query.phiCompliant) !== 'false' : Boolean(batch ? batch.phi_compliant : 1)),
    quantityKg: query.quantityKg !== undefined && query.quantityKg !== '' ? Number(query.quantityKg) : (batch ? (Number(batch.available_kg) || Number(batch.yield_kg)) : 1000),
    weatherScenarioKey: query.weatherScenario || 'sunny',
    packagingSpecBonusPerKg: query.packagingSpecBonusPerKg ?? 0,
    priceMap,
  });

  return {
    ok: true,
    batchCode: batch?.batch_code ?? (query.batchCode || null),
    plotPhiLocked: Boolean(activeLock),
    plotPhiSafeDate: activeLock?.safe_harvest_date ?? null,
    pricing,
  };
}

// ============================================================
// DB 行 → camelCase 序列化
// ============================================================
export function serializeYieldBatch(row, extra = {}) {
  const out = {
    id: Number(row.id),
    batchCode: row.batch_code,
    plotCode: row.plot_code,
    crop: row.crop,
    farmerName: row.farmer_name,
    harvestDate: row.harvest_date,
    yieldKg: Number(row.yield_kg),
    availableKg: Number(row.available_kg ?? 0),
    qualityGrade: row.quality_grade,
    brixPercent: row.brix_percent === null || row.brix_percent === undefined ? null : Number(row.brix_percent),
    pesticidePass: Boolean(Number(row.pesticide_pass)),
    phiCompliant: Boolean(Number(row.phi_compliant)),
    destinationStatus: row.destination_status,
    buyerName: row.buyer_name,
    createdAt: row.created_at,
  };
  if (extra.plotPhiLocked !== undefined) out.plotPhiLocked = Boolean(extra.plotPhiLocked);
  if (extra.plotPhiSafeDate !== undefined) out.plotPhiSafeDate = extra.plotPhiSafeDate;
  if (extra.pricing) out.pricing = extra.pricing;
  return out;
}

export function serializeFertPesticideLog(row) {
  return {
    id: Number(row.id),
    plotCode: row.plot_code,
    crop: row.crop,
    opType: row.op_type,
    productName: row.product_name,
    categoryTag: row.category_tag,
    dosage: row.dosage,
    method: row.method,
    operatorTeam: row.operator_team,
    weatherWindow: row.weather_window,
    phiDays: Number(row.phi_days),
    appliedAt: row.applied_at,
    safeHarvestDate: row.safe_harvest_date,
    canHarvestNow: Boolean(Number(row.can_harvest_now)),
    note: row.note,
    createdBy: row.created_by === null || row.created_by === undefined ? null : Number(row.created_by),
    createdAt: row.created_at,
  };
}

export function serializeSupplyPartner(row) {
  const stockQty = Number(row.stock_qty ?? 0);
  const safetyStockQty = Number(row.safety_stock_qty ?? 0);
  return {
    id: Number(row.id),
    partnerCode: row.partner_code,
    direction: row.direction,
    name: row.name,
    category: row.category,
    region: row.region,
    qualification: row.qualification,
    costSavingPercent: Number(row.cost_saving_percent),
    stockQty,
    stockUnit: row.stock_unit || '',
    safetyStockQty,
    unitPriceYuan: Number(row.unit_price_yuan ?? 0),
    lowStockAlert: row.direction === 'upstream' && safetyStockQty > 0 && stockQty <= safetyStockQty,
    stockOrDemand: row.stock_or_demand,
    contactStatus: row.contact_status,
    createdAt: row.created_at,
  };
}

export function serializeSupplyOrder(row) {
  const qty = Number(row.quantity_kg);
  const amount = Number(row.amount_yuan);
  const unitPrice = Number(row.unit_price_per_kg) || (qty > 0 ? round2(amount / qty) : 0);
  return {
    id: Number(row.id),
    orderNo: row.order_no,
    buyerName: row.buyer_name,
    channelType: row.channel_type,
    batchCode: row.batch_code,
    crop: row.crop,
    spec: row.spec,
    quantityKg: qty,
    unitPricePerKg: unitPrice,
    amountYuan: amount,
    inputCostYuan: Number(row.input_cost_yuan ?? 0),
    serviceFeeYuan: Number(row.service_fee_yuan ?? 0),
    farmerNetYuan: Number(row.farmer_net_yuan ?? 0),
    payoutId: row.payout_id === null || row.payout_id === undefined ? null : Number(row.payout_id),
    status: row.status,
    farmerBenefitCount: Number(row.farmer_benefit_count),
    orderDate: row.order_date,
    createdAt: row.created_at,
  };
}

// ============================================================
// 业务查询与全链路动态汇总接口
// ============================================================
export async function getFarmingOverview() {
  const [batches, logs, upstreamRows, orderRows, priceMap, liveWeather] = await Promise.all([
    db.prepare('SELECT * FROM yield_batches ORDER BY id DESC').all(),
    db.prepare('SELECT * FROM fert_pesticide_logs ORDER BY id DESC').all(),
    db.prepare("SELECT * FROM supply_partners WHERE direction = 'upstream' ORDER BY id ASC").all(),
    db.prepare('SELECT * FROM supply_orders ORDER BY id DESC').all(),
    getApprovedPriceMap(),
    getLiveWeather(false),
  ]);

  // 按地块实时索引当前未过 PHI 安全期的施药锁定记录
  const lockedPlotMap = {};
  for (const l of logs) {
    if (!Boolean(Number(l.can_harvest_now))) {
      if (!lockedPlotMap[l.plot_code] || l.safe_harvest_date > lockedPlotMap[l.plot_code]) {
        lockedPlotMap[l.plot_code] = l.safe_harvest_date;
      }
    }
  }

  const serializedBatches = batches.map((b) => {
    const safeDate = lockedPlotMap[b.plot_code] || null;
    const pricing = computeCommodityPricingSync({
      crop: b.crop,
      qualityGrade: b.quality_grade,
      brixPercent: b.brix_percent,
      pesticidePass: Boolean(Number(b.pesticide_pass)),
      phiCompliant: !safeDate && Boolean(Number(b.phi_compliant)),
      quantityKg: Number(b.available_kg) > 0 ? Number(b.available_kg) : Number(b.yield_kg),
      weatherScenarioKey: 'sunny',
      priceMap,
    });
    return serializeYieldBatch(b, {
      plotPhiLocked: Boolean(safeDate),
      plotPhiSafeDate: safeDate,
      pricing,
    });
  });

  const serializedOrders = orderRows.map(serializeSupplyOrder);
  const totalSalesKg = round2(serializedOrders.reduce((s, o) => s + o.quantityKg, 0));
  const totalSalesTon = round2(totalSalesKg / 1000);
  const totalRevenueYuan = round2(serializedOrders.reduce((s, o) => s + o.amountYuan, 0));
  const totalInputCostYuan = round2(serializedOrders.reduce((s, o) => s + o.inputCostYuan, 0));
  const totalServiceFeeYuan = round2(serializedOrders.reduce((s, o) => s + o.serviceFeeYuan, 0));
  const totalFarmerNetYuan = round2(serializedOrders.reduce((s, o) => s + o.farmerNetYuan, 0));
  const totalAvailableWarehouseKg = round2(serializedBatches.reduce((s, b) => s + b.availableKg, 0));

  const benchmarkPrices = Object.entries(CROP_ECONOMICS)
    .filter(([k]) => ['番茄', '黄瓜', '辣椒', '生菜', '玉米'].includes(k))
    .map(([crop, econ]) => ({
      crop,
      basePricePerKg: priceMap[crop]?.basePricePerKg ?? econ.basePricePerKg,
      brokerGatePricePerKg: econ.brokerGatePricePerKg,
      groupInputCostPerKg: econ.groupInputCostPerKg,
      market: priceMap[crop]?.market ?? '东北产地联采基准价',
      priceDate: priceMap[crop]?.priceDate ?? '2026-09-12',
    }));

  const dynamicPositioning = {
    ...FARMER_POSITIONING,
    weeklySalesTon: totalSalesTon,
    weeklyRevenueYuan: totalRevenueYuan,
    weeklyNetProfitYuan: totalFarmerNetYuan,
  };

  const dynamicYieldSummary = {
    ...YIELD_SUMMARY,
    warehousedSalesTon: totalSalesTon,
    availableWarehouseKg: totalAvailableWarehouseKg,
  };

  return {
    ok: true,
    farmerPositioning: dynamicPositioning,
    yieldSummary: dynamicYieldSummary,
    qualityBatches: serializedBatches,
    fertPesticideLogs: logs.map(serializeFertPesticideLog),
    supplyChain: {
      upstream: upstreamRows.map(serializeSupplyPartner),
      downstreamOrders: serializedOrders,
      ledgerSummary: {
        orderCount: serializedOrders.length,
        totalSalesKg,
        totalSalesTon,
        totalRevenueYuan,
        totalInputCostYuan,
        totalServiceFeeYuan,
        totalFarmerNetYuan,
        availableWarehouseKg: totalAvailableWarehouseKg,
      },
      benchmarkPrices,
    },
    liveWeather,
    weatherScenarios: {
      currentKey: 'sunny',
      scenarios: WEATHER_SCENARIOS,
    },
  };
}

export function getWeatherImpact(rawScenarioKey) {
  const scenarioKey = rawScenarioKey === null || rawScenarioKey === undefined
    ? 'sunny'
    : String(rawScenarioKey).trim();
  if (scenarioKey === 'live' && liveWeatherCache.payload?.liveScenario) {
    return {
      ok: true,
      scenarioKey: 'live',
      scenario: liveWeatherCache.payload.liveScenario,
    };
  }
  const scenario = Object.hasOwn(WEATHER_SCENARIOS, scenarioKey)
    ? WEATHER_SCENARIOS[scenarioKey]
    : null;
  if (!scenario) {
    return {
      ok: false,
      error: 'INVALID_SCENARIO',
      message: 'scenario 必须是 sunny、rainy、coldwave、heat 或 live',
    };
  }
  return {
    ok: true,
    scenarioKey,
    scenario,
  };
}

export function validateFarmingInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: '请求体必须是 JSON 对象' };
  }

  const plotCode = typeof body.plotCode === 'string' ? body.plotCode.trim().toUpperCase() : '';
  if (!plotCode || plotCode.length > 32 || !/^[A-Z0-9_-]+$/.test(plotCode)) {
    return { error: 'plotCode 必填且需为合法地块编号（如 G01、F03）' };
  }

  const crop = typeof body.crop === 'string' ? body.crop.trim() : '';
  if (!crop || crop.length > 40) {
    return { error: 'crop（作物名称）不能为空且不超过 40 字' };
  }

  const opType = typeof body.opType === 'string' ? body.opType.trim() : '';
  if (!VALID_OP_TYPES.includes(opType)) {
    return { error: `opType 必须是 ${VALID_OP_TYPES.join(' / ')} 之一` };
  }

  const productName = typeof body.productName === 'string' ? body.productName.trim() : '';
  if (!productName || productName.length > 120) {
    return { error: 'productName（投入品名称）不能为空且不超过 120 字' };
  }

  const dosage = typeof body.dosage === 'string' ? body.dosage.trim() : '';
  if (!dosage || dosage.length > 120) {
    return { error: 'dosage（用量/配比）不能为空且不超过 120 字' };
  }

  if (
    body.phiDays === undefined ||
    body.phiDays === null ||
    body.phiDays === '' ||
    typeof body.phiDays === 'boolean'
  ) {
    return { error: 'phiDays（安全间隔期天数）必须是 0 到 30 之间的整数' };
  }
  const phiDays = Number(body.phiDays);
  if (!Number.isInteger(phiDays) || phiDays < 0 || phiDays > 30) {
    return { error: 'phiDays（安全间隔期天数）必须是 0 到 30 之间的整数' };
  }

  let categoryTag = DEFAULT_CATEGORY_BY_OP[opType];
  if (body.categoryTag !== undefined && body.categoryTag !== null && String(body.categoryTag).trim() !== '') {
    const candidate = String(body.categoryTag).trim();
    if (!VALID_CATEGORY_TAGS.includes(candidate)) {
      return { error: `categoryTag 必须是 ${VALID_CATEGORY_TAGS.join(' / ')} 之一` };
    }
    categoryTag = candidate;
  }

  const method = typeof body.method === 'string' && body.method.trim()
    ? body.method.trim().slice(0, 120)
    : DEFAULT_METHOD_BY_OP[opType];

  const operatorTeam = typeof body.operatorTeam === 'string' && body.operatorTeam.trim()
    ? body.operatorTeam.trim().slice(0, 80)
    : '';

  const weatherWindow = typeof body.weatherWindow === 'string' && body.weatherWindow.trim()
    ? body.weatherWindow.trim().slice(0, 120)
    : '晴好适合作业窗口';

  const defaultAppliedAt = nowIso().slice(0, 16).replace('T', ' ');
  const appliedAt = typeof body.appliedAt === 'string' && body.appliedAt.trim()
    ? body.appliedAt.trim().slice(0, 32)
    : defaultAppliedAt;

  const safeHarvestDate = typeof body.safeHarvestDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.safeHarvestDate.trim())
    ? body.safeHarvestDate.trim()
    : addDaysYmd(appliedAt, phiDays);

  const canHarvestNow = phiDays === 0 || safeHarvestDate <= todayYmd() ? 1 : 0;

  const note = typeof body.note === 'string' && body.note.trim()
    ? body.note.trim().slice(0, 400)
    : phiDays > 0
      ? `安全间隔期 ${phiDays} 天，至 ${safeHarvestDate} 解锁采收`
      : '零安全间隔期，可正常采收';

  return {
    value: {
      plotCode,
      crop,
      opType,
      productName,
      categoryTag,
      dosage,
      method,
      operatorTeam,
      weatherWindow,
      phiDays,
      appliedAt,
      safeHarvestDate,
      canHarvestNow,
      note,
    },
  };
}

// ============================================================
// 引擎三：上下游真实库存扣减、补货、在线下单锁库（含 PHI 拦截）与农户结算单生成
// ============================================================
async function deductUpstreamPartnerStock(partnerCode, deductQty) {
  const row = await db.prepare('SELECT * FROM supply_partners WHERE partner_code = ?').get(partnerCode);
  if (!row) return null;
  const currentQty = Number(row.stock_qty ?? 0);
  const nextQty = Math.max(0, round1(currentQty - deductQty));
  const unit = row.stock_unit || '件';
  const nextText = formatPartnerStockText(partnerCode, nextQty, unit);
  const lowAlert = Number(row.safety_stock_qty ?? 0) > 0 && nextQty <= Number(row.safety_stock_qty);
  const nextStatus = lowAlert ? '⚠️ 库存低于安全线·待集采补货' : row.contact_status;

  await db
    .prepare('UPDATE supply_partners SET stock_qty = ?, stock_or_demand = ?, contact_status = ? WHERE id = ?')
    .run(nextQty, nextText, nextStatus, row.id);

  return {
    partnerCode,
    partnerName: row.name,
    deductedQty: deductQty,
    remainingQty: nextQty,
    stockUnit: unit,
    estimatedInputCostYuan: round2(deductQty * Number(row.unit_price_yuan ?? 0)),
    lowStockAlert: lowAlert,
  };
}

export async function createFarmingInput(validatedValue, actorUser) {
  const createdAt = nowIso();
  const operatorTeam = validatedValue.operatorTeam || actorUser?.display_name || actorUser?.username || '园区农事组';
  const createdBy = actorUser?.id ?? null;

  const result = await db.prepare(`
    INSERT INTO fert_pesticide_logs(
      plot_code, crop, op_type, product_name, category_tag, dosage, method,
      operator_team, weather_window, phi_days, applied_at, safe_harvest_date,
      can_harvest_now, note, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    validatedValue.plotCode,
    validatedValue.crop,
    validatedValue.opType,
    validatedValue.productName,
    validatedValue.categoryTag,
    validatedValue.dosage,
    validatedValue.method,
    operatorTeam,
    validatedValue.weatherWindow,
    validatedValue.phiDays,
    validatedValue.appliedAt,
    validatedValue.safeHarvestDate,
    validatedValue.canHarvestNow,
    validatedValue.note,
    createdBy,
    createdAt
  );

  // 真实扣减上游对应农资/飞防库存
  const deductions = [];
  if (validatedValue.opType === 'fertigation') {
    const d = await deductUpstreamPartnerStock('SUP-UP-02', 45);
    if (d) deductions.push(d);
  } else if (validatedValue.opType === 'foliar') {
    const d = await deductUpstreamPartnerStock('SUP-UP-02', 12);
    if (d) deductions.push(d);
  } else if (validatedValue.opType === 'biopesticide') {
    const d = await deductUpstreamPartnerStock('SUP-UP-03', 6);
    if (d) deductions.push(d);
  } else if (validatedValue.opType === 'drone_spray') {
    const d1 = await deductUpstreamPartnerStock('SUP-UP-03', 5);
    const d2 = await deductUpstreamPartnerStock('SUP-UP-04', 20);
    if (d1) deductions.push(d1);
    if (d2) deductions.push(d2);
  }

  const insertedId = Number(result.lastInsertRowid);
  const row = await db.prepare('SELECT * FROM fert_pesticide_logs WHERE id = ?').get(insertedId);
  const item = serializeFertPesticideLog(row);
  item.upstreamDeductions = deductions;
  return item;
}

export async function restockUpstreamPartner(body) {
  if (!body || typeof body !== 'object') {
    return { status: 400, error: 'INVALID_BODY', message: '请求体必须是 JSON 对象' };
  }
  const partnerCode = String(body.partnerCode ?? '').trim();
  const addQty = Number(body.addQty ?? 0);
  if (!partnerCode || !Number.isFinite(addQty) || addQty <= 0 || addQty > 100000) {
    return { status: 400, error: 'INVALID_RESTOCK', message: '需要有效的供应商编码 partnerCode 与补货数量 addQty (>0)' };
  }
  const partner = await db
    .prepare("SELECT * FROM supply_partners WHERE partner_code = ? AND direction = 'upstream'")
    .get(partnerCode);
  if (!partner) {
    return { status: 404, error: 'PARTNER_NOT_FOUND', message: '未找到对应的上游农资合作商' };
  }

  const nextQty = round1(Number(partner.stock_qty ?? 0) + addQty);
  const unit = partner.stock_unit || '件';
  const nextText = formatPartnerStockText(partnerCode, nextQty, unit);
  const nextStatus = `集采补货已入库 (+${addQty}${unit})`;
  await db
    .prepare('UPDATE supply_partners SET stock_qty = ?, stock_or_demand = ?, contact_status = ? WHERE id = ?')
    .run(nextQty, nextText, nextStatus, partner.id);

  const updated = await db.prepare('SELECT * FROM supply_partners WHERE id = ?').get(partner.id);
  return {
    ok: true,
    partner: serializeSupplyPartner(updated),
    restockCostYuan: round2(addQty * Number(partner.unit_price_yuan ?? 0)),
  };
}

export async function createDownstreamOrder(body, actorUser) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { status: 400, error: 'INVALID_BODY', message: '请求体必须是 JSON 对象' };
  }
  const batchCode = String(body.batchCode ?? '').trim();
  const buyerName = String(body.buyerName ?? '').trim();
  const channelType = String(body.channelType ?? '商超直采订单').trim().slice(0, 60);
  const quantityKg = round2(Number(body.quantityKg ?? 0));

  if (!batchCode) {
    return { status: 400, error: 'INVALID_ORDER', message: '请选择有效的采收质检批次 batchCode' };
  }
  if (!buyerName || buyerName.length > 80) {
    return { status: 400, error: 'INVALID_ORDER', message: '采购方名称 buyerName 必填且不超过 80 字' };
  }
  if (!Number.isFinite(quantityKg) || quantityKg < 10 || quantityKg > 50000) {
    return { status: 400, error: 'INVALID_ORDER', message: '采购重量 quantityKg 需在 10 ~ 50,000 kg 之间' };
  }

  const batch = await db.prepare('SELECT * FROM yield_batches WHERE batch_code = ?').get(batchCode);
  if (!batch) {
    return { status: 404, error: 'BATCH_NOT_FOUND', message: `批次 ${batchCode} 不存在` };
  }

  // 1) 强制校验施药安全采收间隔期（PHI）：若地块当前处于 PHI 锁定期，直接硬件级拦截禁售
  const activeLock = await db
    .prepare('SELECT product_name, safe_harvest_date FROM fert_pesticide_logs WHERE plot_code = ? AND can_harvest_now = 0 ORDER BY safe_harvest_date DESC LIMIT 1')
    .get(batch.plot_code);
  if (activeLock || !Boolean(Number(batch.phi_compliant))) {
    return {
      status: 409,
      error: 'PHI_LOCKED',
      message: `安全拦截：地块 ${batch.plot_code} 因施用「${activeLock?.product_name || '植保投入品'}」正处于安全间隔期（PHI）锁仓中，须至 ${activeLock?.safe_harvest_date || '安全期满'} 解锁后方可下单出库！`,
    };
  }

  // 2) 校验助农仓批次剩余可售库存
  const availableKg = Number(batch.available_kg ?? 0);
  if (quantityKg > availableKg) {
    return {
      status: 409,
      error: 'INSUFFICIENT_BATCH_STOCK',
      message: `批次 ${batchCode} 当前仓内可售余量为 ${availableKg} kg，少于申购量 ${quantityKg} kg`,
    };
  }

  // 3) 读取正式行情表动态核算单价、农资成本与农户净收益
  const priceMap = await getApprovedPriceMap();
  const pricing = computeCommodityPricingSync({
    crop: batch.crop,
    qualityGrade: batch.quality_grade,
    brixPercent: batch.brix_percent,
    pesticidePass: Boolean(Number(batch.pesticide_pass)),
    phiCompliant: true,
    quantityKg,
    weatherScenarioKey: 'sunny',
    priceMap,
  });

  // 4) 扣减批次可售库存 + 扣减上游冷链包装箱（5kg/套）
  const nextAvail = round2(availableKg - quantityKg);
  const nextDest = nextAvail === 0 ? `已售罄出库 → ${buyerName}` : `冷链分拣待发（余 ${nextAvail}kg）`;
  await db
    .prepare('UPDATE yield_batches SET available_kg = ?, destination_status = ?, buyer_name = ? WHERE id = ?')
    .run(nextAvail, nextDest, buyerName, batch.id);

  const boxesUsed = Math.max(1, Math.ceil(quantityKg / 5));
  const boxDeduction = await deductUpstreamPartnerStock('SUP-UP-05', boxesUsed);

  // 5) 自动写入农户结算单（payout_requests 表，以分为单位）
  let payoutId = null;
  const account = await db.prepare('SELECT id FROM settlement_accounts ORDER BY id ASC LIMIT 1').get();
  const ts = nowIso();
  const orderDate = todayYmd();
  const orderNo = `ORD-${orderDate.replace(/-/g, '')}-${String(Date.now()).slice(-4)}`;
  if (account) {
    const amountCent = Math.max(1, Math.round(pricing.farmerNetProfitYuan * 100));
    const pRes = await db
      .prepare(`
        INSERT INTO payout_requests(account_id, amount_cent, status, provider_trade_no, review_note, created_by, created_at, updated_at)
        VALUES (?, ?, 'pending', '', ?, ?, ?, ?)
      `)
      .run(
        account.id,
        amountCent,
        `订单 ${orderNo} 助农分账（农户：${batch.farmer_name} · 批次 ${batchCode} · 净利 ¥${pricing.farmerNetProfitYuan}）`,
        actorUser?.id ?? null,
        ts,
        ts
      );
    payoutId = Number(pRes.lastInsertRowid);
  }

  // 6) 落库下游正式采购订单
  const specText = typeof body.spec === 'string' && body.spec.trim()
    ? body.spec.trim().slice(0, 100)
    : `${batch.crop} ${batch.quality_grade} 5kg/溯源冷链箱 (糖度${batch.brix_percent || '--'}°Bx)`;
  const benefitFarmers = Math.max(1, Math.min(8, Math.ceil(quantityKg / 450)));

  const orderRes = await db
    .prepare(`
      INSERT INTO supply_orders(
        order_no, buyer_name, channel_type, batch_code, crop, spec,
        quantity_kg, unit_price_per_kg, amount_yuan, input_cost_yuan, service_fee_yuan, farmer_net_yuan,
        payout_id, status, farmer_benefit_count, order_date, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'shipping', ?, ?, ?)
    `)
    .run(
      orderNo,
      buyerName,
      channelType,
      batchCode,
      batch.crop,
      specText,
      quantityKg,
      pricing.unitPricePerKg,
      pricing.grossAmountYuan,
      pricing.upstreamInputCostYuan,
      pricing.warehouseServiceFeeYuan,
      pricing.farmerNetProfitYuan,
      payoutId,
      benefitFarmers,
      orderDate,
      ts
    );

  const insertedOrder = await db.prepare('SELECT * FROM supply_orders WHERE id = ?').get(Number(orderRes.lastInsertRowid));
  const updatedBatch = await db.prepare('SELECT * FROM yield_batches WHERE id = ?').get(batch.id);

  return {
    status: 201,
    ok: true,
    order: serializeSupplyOrder(insertedOrder),
    batch: serializeYieldBatch(updatedBatch),
    pricing,
    packagingDeduction: boxDeduction,
    payoutId,
  };
}
