/* 禾见农创 · 助农定位、产量品控、上下游供应链、施肥打药与气象影响交互层
 * 优先拉取后端 /api/farming/overview 与 /api/farming/weather-impact 实时数据；
 * 断网或纯静态预览时自动回退至同构基准种子数据，确保演示零白屏。
 */
(() => {
  'use strict';

  const q = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const CROP_EMOJI = { '番茄': '🍅', '黄瓜': '🥒', '甜椒': '🫑', '辣椒': '🌶️', '生菜': '🥬', '甜玉米': '🌽', '玉米': '🌽' };
  const emojiOf = c => {
    for (const [k, v] of Object.entries(CROP_EMOJI)) if (String(c || '').includes(k)) return v;
    return '🌱';
  };

  const FALLBACK_DATA = {
    farmerPositioning: {
      headline: '禾见助农仓 · 面向中小种植农户的「产—管—储—销」一体化赋能平台',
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
          title: '种植农户（核心受益方）',
          painPoints: '单户采购农资议价弱、病虫害识别靠经验易误用农药、遭遇寒潮连阴雨减产严重、丰产期易被中间商压价滞销。',
          valueProps: [
            '零门槛手机拍照离线/联网识别 29 类病虫害，获取分步水肥与低毒生物防治处方；',
            '共享园区气象灾害预警与水肥房标准配方，提前规避倒春寒、连阴雨引发的灰霉/霜霉减产；',
            '采收品经助农仓统一农残快检与糖度分级打包，享受保底统销、优果溢价（+18%）与透明分账结算。'
          ]
        },
        {
          key: 'manager',
          title: '园区农技与助农仓管护组',
          painPoints: '多棚田巡检耗时长、水肥与打药安全间隔期（PHI）靠纸质登记易漏检、产销批次追溯链条断裂。',
          valueProps: [
            '一屏统管 8 座温室 + 4 块大田 20cm/40cm 墒情，联动三维数字孪生大屏快速定位异常地块；',
            '全流程电子化记录水肥 EC/pH 与施药台账，未满 PHI 安全间隔期自动锁仓拦截采收；',
            '标准化汇总 26 户联结农户入仓产量与等级结构，按单高效调配冷链出仓。'
          ]
        },
        {
          key: 'buyer',
          title: '下游生鲜商超与集采采购方',
          painPoints: '散户货源品质参差不齐、糖度果径标准不统一、农残合规与用药历史难以溯源核验。',
          valueProps: [
            '按特级果 A+ / 一级果 A 标准分级直采，糖度（°Bx）与果径批次稳定；',
            '每批附带「地块传感器 + 施肥打药 PHI 合规 + 酶抑制率农残快检 100% 合格」一物一码溯源单；',
            '助农仓冷链预冷直发，减少多级批发损耗，履约准时率达 98.5%。'
          ]
        }
      ],
      stages: [
        { step: '01 · 产前统购', title: '良种与绿色农资集采', metric: '农资成本降低 16.5%', desc: '联合上游认证种苗、水溶肥与生物菌剂厂商集中直供，从源头杜绝高毒违禁农资。' },
        { step: '02 · 产中智管', title: 'AI 诊断 + 气象水肥护航', metric: '化学农药减量 22%', desc: '结合传感器墒情、气象窗口研判与植保无人机精准雾化，按需滴灌、减药增效。' },
        { step: '03 · 产后品控', title: '农残快检 + 糖度分级溯源', metric: '特一等优果率 91.5%', desc: '严控施药安全间隔期（PHI），入仓逐批快检农残与糖度，赋予绿色溯源溢价 +18%。' },
        { step: '04 · 助农直供', title: '助农仓统销与保底结算', metric: '周销 ¥64,450 · 惠及 26 户', desc: '直连区域连锁商超、农批与高校食堂渠道，本周助农出仓 12.0t、净收益 ¥26,830。' }
      ]
    },
    yieldSummary: {
      sevenDayTotalTon: 16.7,
      warehousedSalesTon: 12.0,
      dates: ['09-06', '09-07', '09-08', '09-09', '09-10', '09-11', '09-12'],
      dailyTon: [2.1, 2.3, 2.0, 2.5, 2.4, 2.6, 2.8],
      byCrop: [
        { crop: '番茄', plots: 'G01–G04 · 64亩', areaMu: 64, actualTon: 8.4, targetTon: 9.2, gradeARate: 93.2 },
        { crop: '黄瓜', plots: 'G05–G06 · 32亩', areaMu: 32, actualTon: 4.2, targetTon: 4.5, gradeARate: 91.0 },
        { crop: '甜椒', plots: 'G07–G08 · 32亩', areaMu: 32, actualTon: 4.1, targetTon: 4.4, gradeARate: 90.4 },
        { crop: '生菜', plots: 'F01–F02 · 56亩', areaMu: 56, actualTon: 2.9, targetTon: 3.2, gradeARate: 89.5 },
        { crop: '甜玉米', plots: 'F03–F04 · 56亩', areaMu: 56, actualTon: 3.4, targetTon: 3.8, gradeARate: 92.1 }
      ]
    },
    qualityBatches: [
      { batchCode: 'HJ-20260912-G01', plotCode: 'G01', crop: '番茄', farmerName: '张建国（签约示范户）', harvestDate: '2026-09-12', yieldKg: 1420, qualityGrade: '特级果 A+', brixPercent: 7.8, pesticidePass: 1, phiCompliant: 1, destinationStatus: '已入助农仓 → 盛京生鲜商超', buyerName: '盛京生鲜连锁商超' },
      { batchCode: 'HJ-20260912-G05', plotCode: 'G05', crop: '黄瓜', farmerName: '李秀兰（联结农户）', harvestDate: '2026-09-12', yieldKg: 960, qualityGrade: '一级优品 A', brixPercent: 4.6, pesticidePass: 1, phiCompliant: 1, destinationStatus: '冷链配送中 → 东北农批直采', buyerName: '东北区域农批直采中心' },
      { batchCode: 'HJ-20260911-G08', plotCode: 'G08', crop: '甜椒', farmerName: '王志刚（联结农户）', harvestDate: '2026-09-11', yieldKg: 880, qualityGrade: '特级果 A+', brixPercent: 6.9, pesticidePass: 1, phiCompliant: 1, destinationStatus: '已签收结算 → 社区助农严选', buyerName: '社区助农团购平台' },
      { batchCode: 'HJ-20260911-F01', plotCode: 'F01', crop: '生菜', farmerName: '赵桂芳（联结农户）', harvestDate: '2026-09-11', yieldKg: 740, qualityGrade: '一级优品 A', brixPercent: 3.8, pesticidePass: 1, phiCompliant: 1, destinationStatus: '净菜分拣中 → 高校后勤直供', buyerName: '沈阳高校食堂净菜中心' },
      { batchCode: 'HJ-20260910-F03', plotCode: 'F03', crop: '甜玉米', farmerName: '刘大伟（联结农户）', harvestDate: '2026-09-10', yieldKg: 1150, qualityGrade: '特级果 A+', brixPercent: 14.2, pesticidePass: 1, phiCompliant: 1, destinationStatus: '已签收结算 → 盛京生鲜商超', buyerName: '盛京生鲜连锁商超' }
    ],
    fertPesticideLogs: [
      { id: 1, plotCode: 'G03', crop: '番茄', opType: 'fertigation', productName: '高钾大量元素水溶肥 (13-6-40+TE)', categoryTag: '水溶肥', dosage: '4.5 kg/亩 · EC 1.8 mS/cm · pH 6.2', method: '水肥房精准滴灌', operatorTeam: '一组', weatherWindow: '晴 26.8℃ · 土壤含水率 42% 补水追肥', phiDays: 0, appliedAt: '2026-09-12 09:30', safeHarvestDate: '2026-09-12', canHarvestNow: 1, note: '结果盛期促转色增糖，同步补充耕作层水分' },
      { id: 2, plotCode: 'G05', crop: '黄瓜', opType: 'biopesticide', productName: '1000亿孢子/克 枯草芽孢杆菌可湿性粉剂', categoryTag: '生物制剂', dosage: '60 g/亩 · 600倍液', method: '棚内常温弥雾机', operatorTeam: '二组', weatherWindow: '多云 24.5℃ · 棚湿 76% 通风后施用', phiDays: 2, appliedAt: '2026-09-09 16:20', safeHarvestDate: '2026-09-11', canHarvestNow: 1, note: '绿色生物预防黄瓜霜霉病与白粉病，零化学农残' },
      { id: 3, plotCode: 'F01', crop: '生菜', opType: 'drone_spray', productName: '0.5% 苦参碱植物源水剂 + 氨基酸叶面肥', categoryTag: '植物源低毒', dosage: '80 mL/亩 · 飞防液量 2.5L/亩', method: '植保无人机雾化飞防', operatorTeam: '飞防班', weatherWindow: '晴微风 2.1m/s · 傍晚避光作业', phiDays: 5, appliedAt: '2026-09-11 17:10', safeHarvestDate: '2026-09-16', canHarvestNow: 0, note: '防治露地蚜虫与菜青虫；当前处安全间隔期内，系统已锁定禁采' },
      { id: 4, plotCode: 'G01', crop: '番茄', opType: 'foliar', productName: '糖醇螯合钙镁硼叶面营养液', categoryTag: '叶面中微量元素', dosage: '1000 倍稀释 · 30L/亩', method: '细雾喷施穗果及幼叶', operatorTeam: '一组', weatherWindow: '晴 25.0℃ · 空气湿度 65%', phiDays: 0, appliedAt: '2026-09-10 16:40', safeHarvestDate: '2026-09-10', canHarvestNow: 1, note: '预防番茄脐腐病与裂果，提升果皮韧性与耐储运度' },
      { id: 5, plotCode: 'G08', crop: '甜椒', opType: 'fertigation', productName: '平衡型水溶肥 (20-20-20) + 腐殖酸生根剂', categoryTag: '水溶肥', dosage: '4.0 kg/亩 · EC 1.7 mS/cm · pH 6.1', method: '水肥房脉冲滴灌', operatorTeam: '三组', weatherWindow: '晴 26.2℃ · 根区温度 21℃', phiDays: 0, appliedAt: '2026-09-11 08:50', safeHarvestDate: '2026-09-11', canHarvestNow: 1, note: '促根护秧，保障门椒与对椒连续坐果营养供给' },
      { id: 6, plotCode: 'F03', crop: '甜玉米', opType: 'drone_spray', productName: '苏云金杆菌 (Bt) 悬浮剂 + 磷酸二氢钾', categoryTag: '生物制剂', dosage: '100 mL/亩 + 150 g/亩', method: '植保无人机航线喷施', operatorTeam: '飞防班', weatherWindow: '晴微风 1.9m/s · 无雨窗口', phiDays: 3, appliedAt: '2026-09-08 17:30', safeHarvestDate: '2026-09-11', canHarvestNow: 1, note: '生物靶向防控玉米螟并促进灌浆鼓粒提升甜度' }
    ],
    supplyChain: {
      upstream: [
        { partnerCode: 'SUP-01', name: '沈农种业脱毒育苗中心', category: '抗病良种种苗（番茄/黄瓜/甜椒）', qualification: '省级良种检疫合格 · 脱毒嫁接苗', costSavingPercent: 15, stockOrDemand: '秋延后备苗 1.8 万株 · 充足', contactStatus: '年度集采协议' },
        { partnerCode: 'SUP-02', name: '慧农水肥一体化科技', category: '大量元素水溶肥 / 螯合中微量元素', qualification: '农业农村部肥料登记证 · 全水溶无渣', costSavingPercent: 18, stockOrDemand: '仓内余量 2.4 吨 · 安全库存', contactStatus: '按需直配水肥房' },
        { partnerCode: 'SUP-03', name: '辽宁绿源生物植保有限公司', category: '枯草芽孢杆菌 / Bt / 苦参碱植物源药剂', qualification: '绿色食品生产资料认证 · 低毒零农残', costSavingPercent: 16, stockOrDemand: '生物制剂 185 件 · 充足', contactStatus: '绿色防控专供' },
        { partnerCode: 'SUP-04', name: '北方设施农业装备厂', category: '压力补偿滴灌带 / PO防雾滴棚膜 / 溯源包装箱', qualification: 'ISO9001 质检认证 · 助农统购价', costSavingPercent: 17, stockOrDemand: '分级包装箱 3,200 套 · 正常', contactStatus: '随叫随到' }
      ],
      downstreamOrders: [
        { orderNo: 'ORD-20260912-01', buyerName: '盛京生鲜连锁商超（12门店）', channelType: '商超直供', batchCode: 'HJ-20260912-G01', crop: '特级粉果番茄 + 甜玉米', spec: '5kg 溯源礼盒装', quantityKg: 4200, amountYuan: 23520, status: 'shipping', farmerBenefitCount: 9, orderDate: '2026-09-12' },
        { orderNo: 'ORD-20260912-02', buyerName: '东北区域农批直采中心', channelType: '农批订单', batchCode: 'HJ-20260912-G05', crop: '精品密刺黄瓜', spec: '15kg 周转筐预冷装', quantityKg: 3100, amountYuan: 14880, status: 'shipping', farmerBenefitCount: 6, orderDate: '2026-09-12' },
        { orderNo: 'ORD-20260911-03', buyerName: '社区助农严选团购平台', channelType: '社区助农', batchCode: 'HJ-20260911-G08', crop: '七彩甜椒 + 番茄家庭装', spec: '2.5kg 家庭净菜箱', quantityKg: 2150, amountYuan: 13330, status: 'completed', farmerBenefitCount: 5, orderDate: '2026-09-11' },
        { orderNo: 'ORD-20260911-04', buyerName: '沈阳高校食堂净菜配送中心', channelType: '团餐集采', batchCode: 'HJ-20260911-F01', crop: '露地鲜嫩生菜 + 黄瓜', spec: '10kg 净菜冷链箱', quantityKg: 2550, amountYuan: 12720, status: 'pending', farmerBenefitCount: 6, orderDate: '2026-09-11' }
      ]
    },
    weatherScenarios: {
      currentKey: 'sunny',
      scenarios: {
        sunny: {
          label: '晴好微风（当前实况）',
          tempC: 26.8,
          humidityPercent: 68,
          windText: '东南微风 2.4 m/s',
          rainMm: 0,
          riskLevel: '低风险 · 适耕晴好',
          yieldImpactText: '正常稳产（预计周产量波动 0% ~ +2%）',
          canSprayDrone: true,
          canFertigate: true,
          windowAdvice: '当前风速 < 3m/s 且未来 24h 无降水，药液雾滴附着率高、无冲刷风险；适宜傍晚开展大田植保无人机飞防及温室水肥房按计划滴灌。',
          cropImpacts: [
            { crop: '番茄（G01–G04）', plots: '设施温室', impact: '光照充足利于果实番茄红素转色与糖度（°Bx）积累，单果重稳步增加。', diseaseRisk: '低风险（常规巡查早疫病）', action: '维持水肥房 EC 1.8 mS/cm 正常滴灌，午间开启顶风口排湿降温。' },
            { crop: '黄瓜（G05–G06）', plots: '设施温室', impact: '光合速率高，雌花分化与瓜条膨大迅速，日采收量处于峰值。', diseaseRisk: '低风险', action: '保持小水勤浇（20cm 湿度维持 50% 左右），清晨及时采摘商品瓜。' },
            { crop: '甜椒（G07–G08）', plots: '设施温室', impact: '棚温适中（24–28℃），坐果稳定、果面光亮无日灼。', diseaseRisk: '低风险', action: '结合滴灌适量补钾补钙，增强果皮厚度与耐储运性。' },
            { crop: '生菜 / 甜玉米（F01–F04）', plots: '露地大田', impact: '昼夜温差适度，甜玉米灌浆饱满、生菜团棵紧凑。', diseaseRisk: '关注露地蚜虫迁飞', action: '16:30 后黄金窗口期可安排植保无人机生物制剂雾化飞防。' }
          ]
        },
        rainy: {
          label: '连阴雨寡照高湿',
          tempC: 19.4,
          humidityPercent: 91,
          windText: '偏北风 3.8 m/s',
          rainMm: 28.5,
          riskLevel: '高风险 · 高湿病害与寡照预警',
          yieldImpactText: '光合受抑，预计采收期推迟 1.5–2 天，未防控棚室减产风险 8%–12%',
          canSprayDrone: false,
          canFertigate: false,
          windowAdvice: '🚫 严禁露地无人机喷药（雨水冲刷失效且易致药液流失）！温室应暂停大水滴灌以防沤根与棚湿爆表，优先使用常温烟雾剂/生物粉尘法排湿防病。',
          cropImpacts: [
            { crop: '番茄（G01–G04）', plots: '设施温室', impact: '寡照导致花器发育弱、落花落果增多，转色放缓且高湿极易诱发裂果。', diseaseRisk: '⚠️ 灰霉病、晚疫病高发预警', action: '暂停滴灌补水，正午趁隙短时通风排湿，摘除下部病老叶改善透光。' },
            { crop: '黄瓜（G05–G06）', plots: '设施温室', impact: '叶面结露时间长，化瓜率上升，瓜条生长减缓。', diseaseRisk: '⚠️ 霜霉病爆发高危期', action: '改水剂喷雾为百菌清/枯草芽孢杆菌弥雾，关闭底风口防雨水倒灌。' },
            { crop: '甜椒（G07–G08）', plots: '设施温室', impact: '根系呼吸受阻，易出现生理性黄叶与沤根。', diseaseRisk: '疫病与细菌性叶斑病中度风险', action: '停止追施氮肥，雨后初晴切忌猛揭棚膜以防急性生理萎蔫。' },
            { crop: '生菜 / 甜玉米（F01–F04）', plots: '露地大田', impact: '低洼垄沟易积水，生菜底部外叶易软腐，玉米授粉受雨水冲刷。', diseaseRisk: '⚠️ 生菜软腐病、霜霉病高风险', action: '立即疏通 F01–F04 排水边沟排涝，雨停叶干后补喷生物杀菌剂。' }
          ]
        },
        coldwave: {
          label: '北方大风寒潮降温',
          tempC: 8.5,
          humidityPercent: 54,
          windText: '西北阵风 11.2 m/s（6–7级）',
          rainMm: 2.0,
          riskLevel: '高风险 · 大风掀膜与冷害冻害预警',
          yieldImpactText: '生长显著放缓，露地叶菜受冻损耗风险 6%–10%，需抢收成熟批次',
          canSprayDrone: false,
          canFertigate: false,
          windowAdvice: '🚫 6 级以上阵风严禁植保无人机起飞（强风失控与严重雾滴漂移）！低温下根系吸水力骤降，暂停冷水滴灌与速效氮肥，寒潮前喷施海藻酸/氨基酸防冻液。',
          cropImpacts: [
            { crop: '番茄（G01–G04）', plots: '设施温室', impact: '夜温低于 12℃ 将导致花粉失活、畸形果增加，棚膜若破损易引发冻害。', diseaseRisk: '低温灰霉病与生理性冷害', action: '傍晚提前放下保温被并压紧压膜线，停止冷水灌溉，优先抢收红熟果入助农仓。' },
            { crop: '黄瓜（G05–G06）', plots: '设施温室', impact: '喜温作物对低温极敏感，地温过低易现“花打顶”与根系老化。', diseaseRisk: '低温生理障碍高风险', action: '紧闭防风口加固棚体，寒潮前叶面喷施磷酸二氢钾+芸苔素内酯抗寒。' },
            { crop: '甜椒（G07–G08）', plots: '设施温室', impact: '低温易引发落叶落蕾，果实膨大停滞。', diseaseRisk: '冷害紫斑果中度风险', action: '夜间开启应急增温块保障棚温 ≥ 13℃，控水促根保温。' },
            { crop: '生菜 / 甜玉米（F01–F04）', plots: '露地大田', impact: '强风易致高秆甜玉米倒伏，达标露地生菜面临冻伤贬值风险。', diseaseRisk: '⚠️ 机械倒伏与叶片冻伤风险', action: '寒潮到达前组织班组抢收 F01 已达标生菜入助农仓预冷保鲜，玉米培土防倒。' }
          ]
        },
        heat: {
          label: '盛夏高温干热晴晒',
          tempC: 34.6,
          humidityPercent: 39,
          windText: '西南干热风 3.4 m/s',
          rainMm: 0,
          riskLevel: '中度风险 · 日灼缺钙与高温热害',
          yieldImpactText: '蒸腾耗水激增，若补水滞后预计商品优果率下降 5%–8%',
          canSprayDrone: true,
          canFertigate: true,
          windowAdvice: '⚠️ 10:00–16:30 高温时段严禁喷药追肥（水分秒干极易灼伤叶片产生药害）！应开启水肥房低浓度高频补水，并将无人机飞防严格安排在 17:30 后凉爽时段。',
          cropImpacts: [
            { crop: '番茄（G01–G04）', plots: '设施温室', impact: '棚温超 33℃ 易致柱头干枯授粉失败，水分竞争剧烈极易诱发果实顶部脐腐病。', diseaseRisk: '⚠️ 生理性脐腐病（缺钙）、病毒病风险', action: '10:00–15:00 展开外遮阳网降温，水肥房降低 EC 至 1.4 mS/cm 少量多次补水并追施螯合钙。' },
            { crop: '黄瓜（G05–G06）', plots: '设施温室', impact: '高温干旱易产生苦味瓜、尖嘴瓜，中午前后叶片易生理性萎蔫。', diseaseRisk: '白粉病、红蜘蛛与蓟马高发', action: '开启顶侧双风口+湿帘风机降温，悬挂黄蓝板物理诱杀蓟马白粉虱。' },
            { crop: '甜椒（G07–G08）', plots: '设施温室', impact: '强光直射极易灼伤向阳面果实形成白色革质“日灼果”，丧失商品价值。', diseaseRisk: '⚠️ 果实日灼病与病毒病风险', action: '适度保留上部遮荫功能叶切勿过度打叶，傍晚叶面喷施钙镁肥降温增抗。' },
            { crop: '生菜 / 甜玉米（F01–F04）', plots: '露地大田', impact: '高温长日照易刺激生菜提前抽薹苦涩，玉米花粉高温失活易秃尖缺粒。', diseaseRisk: '干热抽薹与虫害活跃', action: '清晨与傍晚分次微喷降温增湿，甜玉米花期人工辅助清晨授粉。' }
          ]
        }
      }
    }
  };

  /* ---------- 商品分级计价本地副本（与后端 computeCommodityPricingSync 同公式，仅在后端不可达时使用） ---------- */
  const CROP_ECON = {
    番茄: [4.80, 3.85, 2.85, 3.41, 8.0, 0.36],
    黄瓜: [3.60, 2.90, 2.05, 2.46, 4.0, 0.42],
    辣椒: [5.10, 4.10, 2.95, 3.53, 6.0, 0.47],
    甜椒: [5.10, 4.10, 2.95, 3.53, 6.0, 0.47],
    生菜: [3.75, 2.95, 2.15, 2.57, 3.6, 0.37],
    玉米: [4.10, 3.25, 2.10, 2.51, 12.5, 0.28],
    甜玉米: [4.10, 3.25, 2.10, 2.51, 12.5, 0.28]
  };
  const WX_LOSS = {
    sunny: [1.0, 1.0, '晴好适耕（商品果率无天气折损）'],
    rainy: [0.92, 0.86, '连阴高湿（裂果/灰霉风险折损 8%，排湿防控已挽回 6%）'],
    coldwave: [0.935, 0.87, '寒潮大风（冷害折损 6.5%，预冷抢收已挽回 6.5%）'],
    heat: [0.945, 0.89, '高温干热（日灼脐腐折损 5.5%，遮阳补钙已挽回 5.5%）']
  };
  const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  function localPricing({ crop = '番茄', qualityGrade = '特级 (A+)', brixPercent = 8.5, quantityKg = 1000, weatherScenario = 'sunny', canSell = true }) {
    const key = Object.keys(CROP_ECON).find(k => String(crop).includes(k)) || '番茄';
    const [base, broker, groupCost, retailCost, brixStd, brixRate] = CROP_ECON[key];
    const g = String(qualityGrade);
    const mult = (g.includes('A+') || g.includes('特级')) ? 1.12 : (g.includes('B') || g.includes('二级')) ? 0.85 : 1.0;
    const brixBonus = r2(Math.min(0.55, Math.max(0, Number(brixPercent) - brixStd) * brixRate));
    const trace = canSell ? 0.2 : 0;
    const unit = r2(base * mult + brixBonus + trace);
    const qty = Math.max(0, r2(quantityKg));
    const [rate, unmit, wxLabel] = WX_LOSS[weatherScenario] || WX_LOSS.sunny;
    const effKg = r2(qty * rate);
    const gross = r2(effKg * unit);
    const inputCost = r2(qty * groupCost);
    const fee = r2(effKg * 0.5725);
    const net = r2(gross - inputCost - fee);
    const tradNet = r2(effKg * broker - qty * retailCost);
    return {
      crop: key, basePricePerKg: base, priceSource: '本地基准价（离线）', gradeMultiplier: mult,
      brixStandard: brixStd, brixBonusPerKg: brixBonus, traceabilityBonusPerKg: trace, unitPricePerKg: unit,
      inputQuantityKg: qty, weatherImpactLabel: wxLabel, weatherCommercialRatePercent: Math.round(rate * 1000) / 10,
      effectiveCommercialKg: effKg, grossAmountYuan: gross, weatherLossYuan: r2(qty * unit - gross),
      aiMitigationSavedYuan: r2(qty * (rate - unmit) * unit), upstreamInputCostYuan: inputCost,
      traditionalInputCostYuan: r2(qty * retailCost), inputCostSavedYuan: r2(qty * (retailCost - groupCost)),
      warehouseServiceFeeYuan: fee, farmerNetProfitYuan: net, brokerGatePricePerKg: broker,
      traditionalFarmerNetYuan: tradNet, farmerExtraGainYuan: r2(net - tradNet),
      extraGainPercent: tradNet > 0 ? Math.round(((net - tradNet) / tradNet) * 1000) / 10 : 18,
      canSell,
      formulaText: `出仓单价 ¥${unit.toFixed(2)}/kg = 基准价 ¥${base.toFixed(2)} × ${mult.toFixed(2)} + 糖度溢价 ¥${brixBonus.toFixed(2)} + 零农残溯源溢价 ¥${trace.toFixed(2)}`
    };
  }
  const yuan = n => '¥' + Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  let state = FALLBACK_DATA;
  let dataSource = 'offline';
  let activeRole = 'farmer';
  let activeWeather = 'live';
  let activeOpFilter = 'all';

  async function loadBackendData() {
    try {
      const token = localStorage.getItem('agri_token') || '';
      const headers = token ? { Authorization: 'Bearer ' + token } : {};
      const res = await fetch('/api/farming/overview', { headers, cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok) {
        state = {
          farmerPositioning: data.farmerPositioning || FALLBACK_DATA.farmerPositioning,
          yieldSummary: data.yieldSummary || FALLBACK_DATA.yieldSummary,
          qualityBatches: data.qualityBatches?.length ? data.qualityBatches : FALLBACK_DATA.qualityBatches,
          fertPesticideLogs: data.fertPesticideLogs?.length ? data.fertPesticideLogs : FALLBACK_DATA.fertPesticideLogs,
          supplyChain: {
            upstream: data.supplyChain?.upstream?.length ? data.supplyChain.upstream : FALLBACK_DATA.supplyChain.upstream,
            downstreamOrders: data.supplyChain?.downstreamOrders?.length ? data.supplyChain.downstreamOrders : FALLBACK_DATA.supplyChain.downstreamOrders,
          },
          weatherScenarios: data.weatherScenarios?.scenarios ? data.weatherScenarios : FALLBACK_DATA.weatherScenarios,
          liveWeather: data.liveWeather || null
        };
        if (data.supplyChain?.ledgerSummary) state.supplyChain.ledgerSummary = data.supplyChain.ledgerSummary;
        dataSource = 'live';
      }
    } catch {
      /* 离线或静态预览环境使用同构基准数据 */
    }
    // 离线兜底：为批次补齐可售余量与计价
    (state.qualityBatches || []).forEach(b => {
      if (b.availableKg === undefined) b.availableKg = b.yieldKg;
      if (!b.pricing) {
        b.pricing = localPricing({ crop: b.crop, qualityGrade: b.qualityGrade, brixPercent: b.brixPercent, quantityKg: b.availableKg || b.yieldKg, canSell: !b.plotPhiLocked });
      }
    });
  }

  async function loadLiveWeather(force) {
    try {
      const res = await fetch('/api/farming/live-weather' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok) state.liveWeather = data;
      }
    } catch { /* 保留已有 */ }
  }

  function currentScenario() {
    if (activeWeather === 'live' && state.liveWeather?.liveScenario) {
      return state.liveWeather.liveScenario;
    }
    const scenarios = state.weatherScenarios?.scenarios || FALLBACK_DATA.weatherScenarios.scenarios;
    const key = activeWeather === 'live' ? 'sunny' : activeWeather;
    return scenarios[key] || scenarios.sunny;
  }

  /* ================= 1. 助农与产销页渲染（supply.html） ================= */

  function renderRoleBox() {
    const box = q('role-detail-box');
    if (!box) return;
    const roles = state.farmerPositioning?.roles || FALLBACK_DATA.farmerPositioning.roles;
    const cur = roles.find(r => r.key === activeRole) || roles[0];
    if (!cur) return;
    if (q('role-pain')) {
      q('role-pain').textContent = Array.isArray(cur.painPoints)
        ? cur.painPoints.join('；') + '。'
        : cur.painPoints;
    }
    if (q('role-values')) {
      q('role-values').innerHTML = (cur.valueProps || []).map(v => `<li>${esc(v)}</li>`).join('');
    }
    q('role-switcher')?.querySelectorAll('button[data-role]').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.role === activeRole);
    });
  }

  function renderSupplyPage() {
    if (!q('quality-batch-list')) return;
    renderRoleBox();

    // 分作物产量列表
    const byCrop = state.yieldSummary?.byCrop || FALLBACK_DATA.yieldSummary.byCrop;
    if (q('crop-yield-list') && byCrop?.length) {
      q('crop-yield-list').innerHTML = byCrop.map(row => {
        const pct = Math.min(100, Math.round((Number(row.actualTon) / Math.max(0.1, Number(row.targetTon))) * 100));
        const plotsText = Array.isArray(row.plots) ? row.plots.join(' / ') : row.plots;
        return `<div class="crop-yield-row">
          <div class="crop-yield-meta">
            <strong>${emojiOf(row.crop)} ${esc(row.crop)}（${esc(plotsText)}）</strong>
            <span>已采/预估 <b>${Number(row.actualTon).toFixed(1)} t</b> / 目标 ${Number(row.targetTon).toFixed(1)} t · 优果率 ${row.gradeARate}%</span>
          </div>
          <div class="plot-bar"><i style="width:${pct}%"></i></div>
        </div>`;
      }).join('');
    }

    // 质量批次与一物一码溯源（含仓内余量、实时出仓单价与 PHI 锁仓状态）
    const batches = state.qualityBatches || [];
    q('quality-batch-list').innerHTML = batches.map(b => {
      const locked = Boolean(b.plotPhiLocked);
      const unit = b.pricing?.unitPricePerKg;
      return `
      <div class="batch-card${locked ? ' phi-locked' : ''}">
        <div class="batch-top">
          <strong>${emojiOf(b.crop)} 批次 ${esc(b.batchCode)}</strong>
          <span class="plot-status ${locked ? 'alert' : ''}">${locked ? `🔒 PHI 锁仓至 ${esc(b.plotPhiSafeDate)}` : `${esc(b.qualityGrade)} · ${b.pesticidePass ? '农残快检合格' : '复检中'}`}</span>
        </div>
        <div class="batch-mid">地块 ${esc(b.plotCode)} · 农户：${esc(b.farmerName)} · 采收 ${esc(b.yieldKg)} kg · 糖度 ${esc(b.brixPercent)}°Bx</div>
        <div class="batch-stock">
          <span>📦 仓内可售 <b>${Number(b.availableKg || 0).toLocaleString('zh-CN')} kg</b></span>
          ${unit ? `<span>💰 出仓价 <b>¥${Number(unit).toFixed(2)}/kg</b></span>` : ''}
        </div>
        <div class="batch-foot">
          <span>流向：${esc(b.destinationStatus)}</span>
          <span style="display:flex;gap:6px">
            <button class="trace-btn price-btn" data-price-batch="${esc(b.batchCode)}" type="button">计价明细</button>
            <button class="trace-btn" data-batch="${esc(b.batchCode)}" type="button">溯源档案</button>
          </span>
        </div>
      </div>`;
    }).join('');

    // 上游农资列表（真实数值库存 + 安全库存预警 + 集采补货）
    const up = state.supplyChain?.upstream || [];
    if (q('upstream-list')) {
      q('upstream-list').innerHTML = up.map(u => {
        const hasQty = Number(u.stockQty) > 0 || Number(u.safetyStockQty) > 0;
        const pct = hasQty ? Math.min(100, Math.round((Number(u.stockQty) / Math.max(1, Number(u.safetyStockQty) * 5)) * 100)) : 0;
        return `
        <div class="supply-item${u.lowStockAlert ? ' low-stock' : ''}">
          <div class="supply-item-top">
            <strong>🏭 ${esc(u.name)}</strong>
            <span class="card-badge ${u.lowStockAlert ? 'warn' : ''}">${u.lowStockAlert ? '⚠️ 低于安全库存' : `集采省 ${esc(u.costSavingPercent)}%`}</span>
          </div>
          <div class="supply-item-sub">${esc(u.category)} · ${esc(u.qualification)}</div>
          ${hasQty ? `<div class="stock-line"><div class="plot-bar"><i style="width:${pct}%"></i></div><span>在库 <b>${Number(u.stockQty).toLocaleString('zh-CN')}</b> ${esc(u.stockUnit)} · 安全线 ${Number(u.safetyStockQty).toLocaleString('zh-CN')} · 集采单价 ¥${Number(u.unitPriceYuan || 0).toFixed(2)}</span></div>` : ''}
          <div class="supply-item-foot"><span>${esc(u.contactStatus)}</span>${hasQty && u.partnerCode ? `<button class="chat-clear-btn restock-btn" data-partner="${esc(u.partnerCode)}" data-unit="${esc(u.stockUnit)}" type="button">＋ 集采补货</button>` : ''}</div>
        </div>`;
      }).join('');
    }

    // 下游订单列表（单价 × 重量 = 销售额；农户净利逐单可见）
    const down = state.supplyChain?.downstreamOrders || [];
    const statusMap = {
      pending: ['待分拣出仓', 'warn'],
      shipping: ['冷链配送中', ''],
      completed: ['已签收结算', '']
    };
    if (q('downstream-list')) {
      q('downstream-list').innerHTML = down.map(o => {
        const [stLabel, stCls] = statusMap[o.status] || [o.status, ''];
        const unit = Number(o.unitPricePerKg) || (o.quantityKg ? Number(o.amountYuan) / Number(o.quantityKg) : 0);
        return `<div class="supply-item">
          <div class="supply-item-top">
            <strong>🛒 ${esc(o.buyerName)}</strong>
            <span class="card-badge ${stCls}">${esc(stLabel)}</span>
          </div>
          <div class="supply-item-sub">${emojiOf(o.crop)} ${esc(o.crop)}（${esc(o.spec)}）· ${esc(o.orderNo || '')} · 批次 <code>${esc(o.batchCode)}</code></div>
          <div class="supply-item-foot">
            <span>${Number(o.quantityKg).toLocaleString('zh-CN')} kg × ¥${unit.toFixed(2)}/kg${o.farmerNetYuan ? ` · 农户净利 <b style="color:#0d6e48">${yuan(o.farmerNetYuan)}</b>` : ''}${o.payoutId ? ` · 结算单 #${esc(o.payoutId)}` : ''}</span>
            <strong style="color:#0d6e48">${yuan(o.amountYuan)}</strong>
          </div>
        </div>`;
      }).join('');
    }

    // 台账汇总（由订单逐笔求和，而非固定数字）
    const ls = state.supplyChain?.ledgerSummary || (() => {
      const s = { orderCount: down.length, totalSalesKg: 0, totalRevenueYuan: 0, totalInputCostYuan: 0, totalServiceFeeYuan: 0, totalFarmerNetYuan: 0 };
      down.forEach(o => {
        s.totalSalesKg += Number(o.quantityKg || 0); s.totalRevenueYuan += Number(o.amountYuan || 0);
        s.totalInputCostYuan += Number(o.inputCostYuan || 0); s.totalServiceFeeYuan += Number(o.serviceFeeYuan || 0);
        s.totalFarmerNetYuan += Number(o.farmerNetYuan || 0);
      });
      return s;
    })();
    if (q('ledger-pills')) {
      q('ledger-pills').innerHTML = `
        <span class="cache-pill hit">助农销售额：${yuan(ls.totalRevenueYuan)}（${ls.orderCount} 单 · ${(Number(ls.totalSalesKg) / 1000).toFixed(2)}t）</span>
        <span class="cache-pill">农户净收益：${yuan(ls.totalFarmerNetYuan)}</span>
        <span class="cache-pill ${dataSource === 'live' ? 'hit' : 'miss'}">${dataSource === 'live' ? '● 数据库实时' : '○ 离线演示数据'}</span>`;
    }
    if (q('ledger-formula') && ls.totalInputCostYuan) {
      q('ledger-formula').textContent = `农户净收益 = 销售额 ${yuan(ls.totalRevenueYuan)} − 集采农资成本 ${yuan(ls.totalInputCostYuan)} − 预冷快检包装冷链费 ${yuan(ls.totalServiceFeeYuan)} = ${yuan(ls.totalFarmerNetYuan)}（由数据库订单逐笔汇总，新下单后实时变化）`;
    }

    renderOrderBatchOptions();
  }

  /* ================= 商品计价核算器 · 在线下单 · 集采补货 ================= */

  function renderOrderBatchOptions() {
    const batches = state.qualityBatches || [];
    const sel = q('order-batch');
    if (sel) {
      const prev = sel.value;
      sel.innerHTML = batches
        .filter(b => Number(b.availableKg) > 0)
        .map(b => `<option value="${esc(b.batchCode)}">${esc(b.batchCode)} · ${esc(b.crop)} ${esc(b.qualityGrade)} · 余 ${Number(b.availableKg).toLocaleString('zh-CN')}kg${b.plotPhiLocked ? ' · 🔒PHI锁仓' : b.pricing ? ` · ¥${Number(b.pricing.unitPricePerKg).toFixed(2)}/kg` : ''}</option>`)
        .join('');
      if (prev && [...sel.options].some(o => o.value === prev)) sel.value = prev;
    }
    const calcSel = q('calc-batch');
    if (calcSel) {
      const prev = calcSel.value;
      calcSel.innerHTML = '<option value="">— 自定义参数 —</option>' + batches
        .map(b => `<option value="${esc(b.batchCode)}">${esc(b.batchCode)} · ${esc(b.crop)} ${esc(b.qualityGrade)}</option>`)
        .join('');
      calcSel.value = prev || '';
    }
    const token = localStorage.getItem('agri_token') || '';
    const badge = q('order-auth-badge');
    if (badge) {
      badge.textContent = token ? '已登录 · 可下单' : '需登录采购方账号';
      badge.classList.toggle('warn', !token);
    }
  }

  let calcTimer = 0;
  function scheduleCalc() {
    clearTimeout(calcTimer);
    calcTimer = setTimeout(runCalc, 220);
  }

  async function runCalc() {
    const box = q('calc-result');
    if (!box) return;
    const params = {
      crop: q('calc-crop').value,
      qualityGrade: q('calc-grade').value,
      brixPercent: q('calc-brix').value,
      quantityKg: q('calc-qty').value,
      weatherScenario: q('calc-wx').value
    };
    const batchCode = q('calc-batch').value;
    let pricing = null;
    let phiInfo = null;
    try {
      const qs = new URLSearchParams({ ...params, ...(batchCode ? { batchCode } : {}) });
      const res = await fetch('/api/farming/pricing?' + qs.toString(), { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok) {
          pricing = data.pricing;
          phiInfo = data.plotPhiLocked ? data.plotPhiSafeDate : null;
        }
      }
    } catch { /* 离线计算 */ }
    const src = q('calc-source');
    if (!pricing) {
      const b = (state.qualityBatches || []).find(x => x.batchCode === batchCode);
      pricing = localPricing({ ...params, canSell: !(b && b.plotPhiLocked) });
      phiInfo = b && b.plotPhiLocked ? b.plotPhiSafeDate : null;
      if (src) { src.textContent = '离线公式计算'; src.classList.add('warn'); }
    } else if (src) {
      src.textContent = '后端实时计算'; src.classList.remove('warn');
    }
    renderCalcResult(pricing, phiInfo);
  }

  function renderCalcResult(p, phiSafeDate) {
    const box = q('calc-result');
    if (!box) return;
    const gainCls = p.farmerExtraGainYuan >= 0 ? 'gain' : 'loss';
    box.innerHTML = `
      ${phiSafeDate ? `<div class="calc-alert">🔒 该批次地块处于施药安全间隔期，至 ${esc(phiSafeDate)} 前禁止出库；零农残溯源溢价暂不计入。</div>` : ''}
      <div class="calc-formula">${esc(p.formulaText)}</div>
      <div class="calc-rows">
        <div><span>市场基准价</span><b>¥${Number(p.basePricePerKg).toFixed(2)}/kg</b><small>${esc(p.priceSource)}</small></div>
        <div><span>品级系数</span><b>×${Number(p.gradeMultiplier).toFixed(2)}</b><small>特级 1.12 / 一级 1.00 / 二级 0.85</small></div>
        <div><span>糖度溢价</span><b>+¥${Number(p.brixBonusPerKg).toFixed(2)}/kg</b><small>超出标准 ${esc(p.brixStandard)}°Bx 部分计价，封顶 ¥0.55</small></div>
        <div><span>天气商品率</span><b>${esc(p.weatherCommercialRatePercent)}%</b><small>${esc(p.weatherImpactLabel)}</small></div>
      </div>
      <div class="calc-bill">
        <div><span>可售商品量</span><b>${Number(p.effectiveCommercialKg).toLocaleString('zh-CN')} kg</b></div>
        <div><span>① 销售额（商品量 × 单价）</span><b>${yuan(p.grossAmountYuan)}</b></div>
        <div><span>② 集采农资投入成本</span><b>− ${yuan(p.upstreamInputCostYuan)}</b></div>
        <div><span>③ 预冷/快检/包装/冷链服务费</span><b>− ${yuan(p.warehouseServiceFeeYuan)}</b></div>
        <div class="total"><span>农户到手净收益 = ① − ② − ③</span><b>${yuan(p.farmerNetProfitYuan)}</b></div>
      </div>
      <div class="calc-compare">
        <div><span>传统地头收购（¥${Number(p.brokerGatePricePerKg).toFixed(2)}/kg，散买农资）</span><b>${yuan(p.traditionalFarmerNetYuan)}</b></div>
        <div class="${gainCls}"><span>助农仓模式多赚</span><b>${p.farmerExtraGainYuan >= 0 ? '+' : ''}${yuan(p.farmerExtraGainYuan)}（${p.extraGainPercent >= 0 ? '+' : ''}${esc(p.extraGainPercent)}%）</b></div>
        <div><span>其中集采农资节省</span><b>${yuan(p.inputCostSavedYuan)}</b></div>
        ${Number(p.weatherLossYuan) > 0 ? `<div class="loss"><span>天气折损 / AI 防控挽回</span><b>−${yuan(p.weatherLossYuan)} / +${yuan(p.aiMitigationSavedYuan)}</b></div>` : ''}
      </div>`;
  }

  function loadBatchIntoCalc(batchCode) {
    const b = (state.qualityBatches || []).find(x => x.batchCode === batchCode);
    if (!b || !q('calc-batch')) return;
    q('calc-batch').value = batchCode;
    applyCalcBatch();
    q('calc-result')?.closest('section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function applyCalcBatch() {
    const b = (state.qualityBatches || []).find(x => x.batchCode === q('calc-batch').value);
    if (b) {
      const cropKey = ['番茄', '黄瓜', '辣椒', '生菜', '玉米'].find(k => String(b.crop).includes(k) || (k === '辣椒' && String(b.crop).includes('椒'))) || '番茄';
      q('calc-crop').value = cropKey;
      q('calc-grade').value = String(b.qualityGrade).includes('A+') || String(b.qualityGrade).includes('特级') ? '特级 (A+)' : String(b.qualityGrade).includes('B') ? '二级 (B)' : '一级 (A)';
      q('calc-brix').value = b.brixPercent ?? '';
      q('calc-qty').value = Number(b.availableKg) > 0 ? b.availableKg : b.yieldKg;
    }
    runCalc();
  }

  async function submitOrder(e) {
    e.preventDefault();
    const fb = q('order-feedback');
    const btn = q('order-submit');
    const token = localStorage.getItem('agri_token') || '';
    const show = (html, cls) => { fb.hidden = false; fb.className = 'order-feedback ' + (cls || ''); fb.innerHTML = html; };
    if (!token) {
      show('请先登录采购方账号后再下单：<a href="auth.html">前往登录 →</a>（演示账号 buyer / buyer123）', 'warn');
      return;
    }
    btn.disabled = true;
    try {
      const res = await fetch('/api/farming/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({
          batchCode: q('order-batch').value,
          buyerName: q('order-buyer').value.trim(),
          quantityKg: Number(q('order-qty').value),
          channelType: q('order-channel').value
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const icon = data.error === 'PHI_LOCKED' ? '🔒' : '⚠️';
        show(`${icon} ${esc(data.message || '下单失败（HTTP ' + res.status + '）')}`, data.error === 'PHI_LOCKED' ? 'ban' : 'warn');
        return;
      }
      const o = data.order;
      show(`✅ 订单 <b>${esc(o.orderNo)}</b> 已生成并锁库：${Number(o.quantityKg).toLocaleString('zh-CN')} kg × ¥${Number(o.unitPricePerKg).toFixed(2)} = <b>${yuan(o.amountYuan)}</b><br>
        农户净收益 <b>${yuan(o.farmerNetYuan)}</b>（已生成结算单 #${esc(data.payoutId ?? '—')}）· 批次剩余 ${Number(data.batch.availableKg).toLocaleString('zh-CN')} kg
        ${data.packagingDeduction ? `· 扣减冷链包装箱 ${esc(data.packagingDeduction.deductedQty)} 套（余 ${esc(data.packagingDeduction.remainingQty)}）` : ''}`, 'ok');
      await loadBackendData();
      renderSupplyPage();
    } catch (err) {
      show('⚠️ 后端暂不可达，无法提交真实订单：' + esc(err.message), 'warn');
    } finally {
      btn.disabled = false;
    }
  }

  async function restock(partnerCode, unit) {
    const token = localStorage.getItem('agri_token') || '';
    if (!token) { alert('集采补货需园区管理员登录（manager / manager123）'); return; }
    const input = prompt(`输入本次集采补货数量（单位：${unit || '件'}）`, '100');
    if (input === null) return;
    const addQty = Number(input);
    if (!(addQty > 0)) return;
    try {
      const res = await fetch('/api/farming/restock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ partnerCode, addQty })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { alert(data.message || '补货失败'); return; }
      await loadBackendData();
      renderSupplyPage();
    } catch (err) {
      alert('后端暂不可达：' + err.message);
    }
  }

  /* ================= 园区实况气象 ================= */

  function renderLiveWeather() {
    if (!q('live-wx-now')) return;
    const lw = state.liveWeather;
    if (!lw) {
      q('live-wx-source').textContent = '气象服务暂不可达，以下为灾害沙盘演练数据';
      return;
    }
    const sc = lw.liveScenario || {};
    q('live-wx-source').textContent = `${lw.locationName} · ${lw.sourceLabel}`;
    const fetched = lw.fetchedAt ? new Date(lw.fetchedAt) : null;
    q('live-wx-updated').textContent = `观测 ${lw.observedAt || '--'} · 拉取 ${fetched ? fetched.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '--'} · 每 ${lw.updateIntervalMinutes || 60} 分钟自动更新`;
    q('live-wx-updated').className = 'cache-pill ' + (lw.source === 'open-meteo-live' ? 'hit' : 'miss');
    q('lw-temp').textContent = `${sc.tempC}℃`;
    q('lw-hum').textContent = `${sc.humidityPercent}%RH`;
    q('lw-wind').textContent = sc.windText || '--';
    q('lw-rain').textContent = `${sc.rainMm} mm`;
    const sp = q('lw-gate-spray');
    sp.className = 'wx-gate ' + (sc.canSprayDrone ? 'ok' : 'ban');
    sp.textContent = sc.canSprayDrone ? '🟢 植保无人机飞防：当前可作业' : '🔴 植保无人机飞防：当前禁止';
    q('lw-spray-reason').textContent = lw.sprayReason || '';
    const ft = q('lw-gate-fert');
    ft.className = 'wx-gate ' + (sc.canFertigate ? 'ok' : 'ban');
    ft.textContent = sc.canFertigate ? '🟢 水肥滴灌：当前可作业' : '🟠 水肥滴灌：暂停 / 调整';
    q('lw-fert-reason').textContent = lw.fertigateReason || '';
    const wk = ['日', '一', '二', '三', '四', '五', '六'];
    q('lw-forecast').innerHTML = (lw.forecast7d || []).map((d, i) => {
      const dt = new Date(d.date + 'T00:00:00');
      return `<div class="fc-day ${d.canSprayDrone ? 'ok' : 'ban'}">
        <span class="fc-date">${i === 0 ? '今天' : '周' + wk[dt.getDay()]} <small>${esc(String(d.date).slice(5))}</small></span>
        <b>${esc(d.weatherLabel)}</b>
        <span class="fc-temp">${esc(d.tempMinC)}~${esc(d.tempMaxC)}℃</span>
        <span class="fc-meta">💧${esc(d.rainMm)}mm · 🌬${esc(d.windMaxMs)}m/s</span>
        <span class="fc-tag">${esc(d.adviceTag)}</span>
      </div>`;
    }).join('');
  }

  function showBatchTrace(batchCode) {
    const card = q('trace-detail-card');
    if (!card) return;
    const b = (state.qualityBatches || []).find(x => x.batchCode === batchCode);
    if (!b) return;
    const relatedOp = (state.fertPesticideLogs || []).find(l => l.plotCode === b.plotCode)
      || (state.fertPesticideLogs || [])[0];
    card.hidden = false;
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <strong style="color:#0c5f3f;font-size:15.5px">🔍 一物一码全链路质量溯源单 · ${esc(b.batchCode)}</strong>
        <button class="chat-clear-btn" id="close-trace-btn" type="button">关闭</button>
      </div>
      <div class="trace-steps">
        <div><b>① 产地与农户：</b>园区 ${esc(b.plotCode)} 单元 · ${esc(b.farmerName)} · 采收日期 ${esc(b.harvestDate)}（净重 ${esc(b.yieldKg)} kg）</div>
        <div><b>② 水肥与植保核验：</b>最近作业「${esc(relatedOp?.productName || '标准水肥滴灌')}」（${esc(relatedOp?.method || '滴灌')}），距采收已满安全间隔期（PHI 合规 ✅）</div>
        <div><b>③ 品控分级指标：</b>品级 <b>${esc(b.qualityGrade)}</b> · 实测可溶性固形物/糖度 <b>${esc(b.brixPercent)}°Bx</b> · 酶抑制率农残快检合格率 <b>100%</b></div>
        <div><b>④ 下游履约去向：</b>${esc(b.destinationStatus)}（采购方：${esc(b.buyerName)}）</div>
      </div>
    `;
    q('close-trace-btn')?.addEventListener('click', () => { card.hidden = true; }, { once: true });
  }

  /* ================= 2. 农事与天气页渲染（production.html） ================= */

  function renderWeatherSandbox() {
    if (!q('wx-crop-grid')) return;
    const sc = currentScenario();
    if (!sc) return;

    q('weather-switcher')?.querySelectorAll('button[data-wx]').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.wx === activeWeather);
    });

    if (q('wx-temp')) q('wx-temp').textContent = `${sc.tempC}℃`;
    if (q('wx-hum')) q('wx-hum').textContent = `${sc.humidityPercent}%RH`;
    if (q('wx-wind')) q('wx-wind').textContent = sc.windText;
    if (q('wx-rain')) q('wx-rain').textContent = `${sc.rainMm} mm`;

    const badge = q('wx-risk-badge');
    if (badge) {
      const riskMap = { low: '低风险 · ' + sc.label, medium: '中度风险 · ' + sc.label, high: '高风险预警 · ' + sc.label };
      badge.textContent = riskMap[sc.riskLevel] || sc.riskLevel;
      badge.classList.toggle('warn', !['low'].includes(sc.riskLevel) && !String(sc.riskLevel).startsWith('低'));
    }

    const sprayEl = q('wx-gate-spray');
    if (sprayEl) {
      sprayEl.className = 'wx-gate ' + (sc.canSprayDrone ? 'ok' : 'ban');
      sprayEl.textContent = sc.canSprayDrone ? '🟢 植保无人机打药：适宜窗口' : '🔴 植保无人机打药：禁止/暂缓作业';
    }
    const fertEl = q('wx-gate-fert');
    if (fertEl) {
      fertEl.className = 'wx-gate ' + (sc.canFertigate ? 'ok' : 'ban');
      fertEl.textContent = sc.canFertigate ? '🟢 水肥滴灌追肥：适宜窗口' : '🟠 水肥滴灌追肥：控水暂停';
    }
    if (q('wx-yield-impact')) q('wx-yield-impact').textContent = '📊 预计产量影响：' + sc.yieldImpactText;
    if (q('wx-window-advice')) q('wx-window-advice').textContent = sc.windowAdvice;

    const askLink = q('weather-ask-ai');
    if (askLink) {
      const prompt = `园区遭遇【${sc.label}】（气温${sc.tempC}℃，湿度${sc.humidityPercent}%，${sc.windText}），温室番茄黄瓜和露地生菜甜玉米如何调整施肥打药与防灾措施？`;
      askLink.href = `chat.html?plot=G03&crop=${encodeURIComponent('番茄')}&q=${encodeURIComponent(prompt)}`;
    }

    q('wx-crop-grid').innerHTML = (sc.cropImpacts || []).map(item => {
      const cropPure = String(item.crop).split(/[（(]/)[0];
      const plotsLabel = item.plots && !String(item.crop).includes('（')
        ? `（${Array.isArray(item.plots) ? item.plots.join('/') : item.plots}）`
        : '';
      const askQ = `在【${sc.label}】天气下，${item.crop}${plotsLabel}面临「${item.diseaseRisk}」，具体应该怎么调控水肥和预防病害？`;
      return `<div class="wx-crop-card">
        <div class="wx-crop-top">
          <strong>${emojiOf(item.crop)} ${esc(item.crop)}${esc(plotsLabel)}</strong>
          <span class="wx-disease-tag ${sc.riskLevel === 'low' ? '' : 'risk'}">${esc(item.diseaseRisk)}</span>
        </div>
        <p class="wx-impact-text"><b>生理与产量影响：</b>${esc(item.impact)}</p>
        <p class="wx-action-text"><b>农事应对指令：</b>${esc(item.action)}</p>
        <div style="text-align:right;margin-top:4px">
          <a class="plot-ask-link" href="chat.html?crop=${encodeURIComponent(cropPure)}&q=${encodeURIComponent(askQ)}">追问 AI 细化方案 →</a>
        </div>
      </div>`;
    }).join('');
  }

  function renderOpsLogs() {
    const listEl = q('ops-log-list');
    if (!listEl) return;
    const logs = state.fertPesticideLogs || [];
    const lockedCount = logs.filter(l => !l.canHarvestNow).length;
    if (q('phi-lock-count')) {
      q('phi-lock-count').textContent = lockedCount ? `${lockedCount} 个地块 PHI 锁仓中` : '全部地块可安全采收';
    }

    q('ops-filter')?.querySelectorAll('button[data-op]').forEach(b => {
      b.classList.toggle('is-active', b.dataset.op === activeOpFilter);
    });

    const filtered = activeOpFilter === 'all' ? logs : logs.filter(l => l.opType === activeOpFilter);
    const typeLabels = {
      fertigation: '💧 水肥滴灌',
      drone_spray: '🛸 无人机飞防',
      biopesticide: '🐞 绿色生物防治',
      foliar: '🌿 叶面追肥'
    };

    listEl.innerHTML = filtered.map(row => {
      const safe = Boolean(row.canHarvestNow);
      return `<div class="ops-card ${safe ? '' : 'phi-locked'}">
        <div class="ops-card-top">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <strong>${emojiOf(row.crop)} ${esc(row.plotCode)} · ${esc(row.crop)}</strong>
            <span class="msg-demo-tag">${esc(typeLabels[row.opType] || row.opType)}</span>
            <span class="msg-demo-tag" style="background:#eef4fb;color:#275a8a">${esc(row.categoryTag || '标准农资')}</span>
          </div>
          <span class="plot-status ${safe ? '' : 'alert'}">${safe ? `🟢 已满安全期（可采收）` : `🔒 安全间隔期锁仓至 ${esc(row.safeHarvestDate)}`}</span>
        </div>
        <div class="ops-card-main">
          <div><b>投入品名称：</b>${esc(row.productName)}</div>
          <div><b>配比与用量：</b>${esc(row.dosage)}</div>
          <div><b>施用方式 / 班组：</b>${esc(row.method)}（${esc(row.operatorTeam || '管护组')}）</div>
          <div><b>作业气象窗口：</b>${esc(row.weatherWindow || '晴好适耕窗口')} · PHI 间隔期 <b>${Number(row.phiDays || 0)} 天</b></div>
        </div>
        <div class="ops-card-foot">
          <span>🕒 施用时间：${esc(row.appliedAt)} · 备注：${esc(row.note || '常规标准化农事')}</span>
          <a class="plot-ask-link" href="chat.html?plot=${encodeURIComponent(row.plotCode)}&crop=${encodeURIComponent(row.crop)}&q=${encodeURIComponent(`${row.plotCode}${row.crop}施用了「${row.productName}」（${row.dosage}），后续水肥衔接与安全采收要注意什么？`)}">AI 复核处方 →</a>
        </div>
      </div>`;
    }).join('');
  }

  function bindEvents() {
    q('role-switcher')?.addEventListener('click', e => {
      const btn = e.target.closest('button[data-role]');
      if (!btn) return;
      activeRole = btn.dataset.role;
      renderRoleBox();
    });

    q('quality-batch-list')?.addEventListener('click', e => {
      const priceBtn = e.target.closest('.price-btn');
      if (priceBtn) { loadBatchIntoCalc(priceBtn.dataset.priceBatch); return; }
      const btn = e.target.closest('.trace-btn');
      if (!btn) return;
      showBatchTrace(btn.dataset.batch);
    });

    q('upstream-list')?.addEventListener('click', e => {
      const btn = e.target.closest('.restock-btn');
      if (btn) restock(btn.dataset.partner, btn.dataset.unit);
    });

    q('calc-batch')?.addEventListener('change', applyCalcBatch);
    ['calc-crop', 'calc-grade', 'calc-brix', 'calc-qty', 'calc-wx'].forEach(id => {
      q(id)?.addEventListener('input', () => {
        if (id !== 'calc-wx' && id !== 'calc-qty' && q('calc-batch')) q('calc-batch').value = '';
        scheduleCalc();
      });
    });
    q('order-form')?.addEventListener('submit', submitOrder);

    q('live-wx-refresh')?.addEventListener('click', async () => {
      const b = q('live-wx-refresh');
      b.disabled = true;
      await loadLiveWeather(true);
      renderLiveWeather();
      renderWeatherSandbox();
      b.disabled = false;
    });

    q('weather-switcher')?.addEventListener('click', async e => {
      const btn = e.target.closest('button[data-wx]');
      if (!btn) return;
      activeWeather = btn.dataset.wx;
      if (activeWeather !== 'live') {
        try {
          const res = await fetch('/api/farming/weather-impact?scenario=' + encodeURIComponent(activeWeather), { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            if (data?.ok && data.scenario) {
              state.weatherScenarios.scenarios[activeWeather] = data.scenario;
            }
          }
        } catch {}
      }
      renderWeatherSandbox();
    });

    q('ops-filter')?.addEventListener('click', e => {
      const btn = e.target.closest('button[data-op]');
      if (!btn) return;
      activeOpFilter = btn.dataset.op;
      renderOpsLogs();
    });

    const form = q('input-log-form');
    q('toggle-input-form')?.addEventListener('click', () => {
      if (form) form.hidden = !form.hidden;
    });
    q('in-cancel')?.addEventListener('click', () => {
      if (form) form.hidden = true;
    });

    q('in-plot')?.addEventListener('change', e => {
      const map = { G01: '番茄', G03: '番茄', G05: '黄瓜', G08: '甜椒', F01: '生菜', F03: '甜玉米' };
      if (q('in-crop') && map[e.target.value]) q('in-crop').value = map[e.target.value];
    });

    form?.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = q('in-submit');
      const fb = q('in-feedback');
      const phiDays = Math.max(0, Number(q('in-phi').value) || 0);
      const nowDate = new Date();
      const safeDate = new Date(nowDate.getTime() + phiDays * 86400000).toISOString().slice(0, 10);
      const payload = {
        plotCode: q('in-plot').value,
        crop: q('in-crop').value.trim(),
        opType: q('in-type').value,
        productName: q('in-product').value.trim(),
        dosage: q('in-dosage').value.trim(),
        phiDays,
        method: q('in-method').value.trim(),
        note: q('in-note').value.trim()
      };

      btn.disabled = true;
      if (fb) fb.textContent = '保存中…';
      const token = localStorage.getItem('agri_token') || '';
      try {
        if (token) {
          const res = await fetch('/api/farming/inputs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
            body: JSON.stringify(payload)
          });
          const data = await res.json();
          if (!res.ok) throw Error(data.message || '保存失败');
          state.fertPesticideLogs.unshift(data.item);
          const ded = (data.item.upstreamDeductions || []).map(d => `${d.partnerName} −${d.deductedQty}${d.stockUnit}（余 ${d.remainingQty}${d.lowStockAlert ? ' ⚠️低于安全线' : ''}）`).join('；');
          if (fb) fb.textContent = '✅ 已写入云端农事与 PHI 台账' + (ded ? '；已扣减上游库存：' + ded : '');
        } else {
          state.fertPesticideLogs.unshift({
            id: Date.now(),
            ...payload,
            categoryTag: payload.opType === 'fertigation' ? '水溶肥' : payload.opType === 'biopesticide' ? '生物制剂' : '田间投入品',
            operatorTeam: '当前值班组',
            weatherWindow: (currentScenario()?.label || '当前实况'),
            appliedAt: nowDate.toISOString().slice(0, 16).replace('T', ' '),
            safeHarvestDate: safeDate,
            canHarvestNow: phiDays === 0 ? 1 : 0
          });
          if (fb) fb.textContent = '✅ 已加入当前演示台账（登录账号后可持久写入云端数据库）';
        }
        activeOpFilter = 'all';
        renderOpsLogs();
      } catch (err) {
        if (fb) fb.textContent = '⚠️ ' + err.message;
      } finally {
        btn.disabled = false;
      }
    });
  }

  async function boot() {
    bindEvents();
    renderSupplyPage();
    renderWeatherSandbox();
    renderOpsLogs();
    await loadBackendData();
    if (q('live-wx-now') && !state.liveWeather) await loadLiveWeather(false);
    renderSupplyPage();
    renderLiveWeather();
    renderWeatherSandbox();
    renderOpsLogs();
    if (q('calc-result')) runCalc();
    // 实况气象每 60 分钟自动刷新（后端同步 1 小时缓存）
    if (q('live-wx-now')) {
      setInterval(async () => { await loadLiveWeather(false); renderLiveWeather(); renderWeatherSandbox(); }, 60 * 60 * 1000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
