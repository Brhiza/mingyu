import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { buildZiweiAstrolabe, buildZiweiHoroscope } from '../../src/systems/ziwei/chart';
import { getAdjectiveStars } from '../../src/systems/ziwei/stars';
import { parseSolarDate } from '../../src/systems/ziwei/calendar';
import { buildUsefulBaseline } from '../../src/systems/bazi/useful-baseline';
import { buildUsefulStrategy } from '../../src/systems/bazi/useful-strategy';
import { buildPatternPaths } from '../../src/systems/bazi/pattern-paths';
import { evaluateTaiyiConditions } from '../../src/systems/taiyi/conditions';
import { alignBaziZiweiCharts } from '../../src/systems/bazi-ziwei-alignment';
import {
  evaluateCrossSystemBalance,
  evaluateGuiRenCorroboration,
} from '../../src/systems/bazi-ziwei-corroboration';
import { buildZiweiSynastryFlyingBalance } from '../../src/systems/ziwei-synastry';

test('Wave 4A 紫微、八字、大六壬与太乙核心算法修复', async () => {
  // 1. 紫微：晦日（廿九）晚子时三台/八座按次月初一回绕，本命盘不用流年立春干支，exact 流月对齐寅月
  const eveDate = parseSolarDate('2025-01-28'); // 农历腊月廿九（小月）
  const adjForward = getAdjectiveStars({
    solarDate: eveDate,
    timeIndex: 12,
    dayDivide: 'forward',
    leapMonthMode: 'normal',
    gender: '男',
    algorithm: 'default',
    soulIndex: 0,
    bodyIndex: 0,
    natalYearBranch: '辰',
    horoscopeYearStem: '甲',
    horoscopeYearBranch: '辰',
    suiqian12: Array(12).fill('太岁'),
  });
  const adjFirstDay = getAdjectiveStars({
    solarDate: parseSolarDate('2025-01-29'), // 正月初一
    timeIndex: 0,
    dayDivide: 'forward',
    leapMonthMode: 'normal',
    gender: '男',
    algorithm: 'default',
    soulIndex: 0,
    bodyIndex: 0,
    natalYearBranch: '辰',
    horoscopeYearStem: '甲',
    horoscopeYearBranch: '辰',
    suiqian12: Array(12).fill('太岁'),
  });
  const findStarPalace = (buckets: ReturnType<typeof getAdjectiveStars>, name: string) =>
    buckets.findIndex((list) => list.some((s) => s.name === name));
  const adjCurrent = getAdjectiveStars({
    solarDate: eveDate,
    timeIndex: 12,
    dayDivide: 'current',
    leapMonthMode: 'normal',
    gender: '男',
    algorithm: 'default',
    soulIndex: 0,
    bodyIndex: 0,
    natalYearBranch: '辰',
    horoscopeYearStem: '甲',
    horoscopeYearBranch: '辰',
    suiqian12: Array(12).fill('太岁'),
  });
  // 廿九晚子时（进次日初一）与 dayDivide='current'（廿九本天）的日系三台、八座必分处不同宫位
  assert.equal(findStarPalace(adjFirstDay, '三台') >= 0, true);
  assert.notEqual(findStarPalace(adjForward, '三台'), findStarPalace(adjCurrent, '三台'));

  // 2024-02-05：yearDivide='normal'（癸卯阴男）vs horoscopeDivide='exact'（立春后甲辰），中州本命天使/天伤须依癸卯阴男对调
  const natalNormalExact = buildZiweiAstrolabe({
    solarDate: '2024-02-05',
    timeIndex: 5,
    gender: '男',
    rules: { algorithm: 'zhongzhou', yearDivide: 'normal', horoscopeDivide: 'exact' },
  });
  const tianShangIdx = natalNormalExact.palaces.findIndex((p) =>
    p.adjectiveStars.some((s) => s.name === '天伤'),
  );
  const tianShiIdx = natalNormalExact.palaces.findIndex((p) =>
    p.adjectiveStars.some((s) => s.name === '天使'),
  );
  // 癸卯阴年男命依中州派顺逆，天伤/天使互换（天伤不再在固定仆役索引 +5）
  assert.equal(natalNormalExact.palaces[tianShangIdx].name, '疾厄');
  assert.equal(natalNormalExact.palaces[tianShiIdx].name, '仆役');

  // horoscopeDivide='exact' 在 2024-02-05（立春次日、农历腊月廿六）流月为丙寅正月，流月宫位与正月初二(丙寅月同寅月)月支逻辑一致，不落十二月
  const hAfterLichun = buildZiweiHoroscope(natalNormalExact, '2024-02-05', 5);
  assert.equal(`${hAfterLichun.monthly.heavenlyStem}${hAfterLichun.monthly.earthlyBranch}`.slice(-1), '寅');
  const hInLunar1 = buildZiweiHoroscope(natalNormalExact, '2024-02-11', 5);
  assert.equal(hAfterLichun.monthly.index, hInLunar1.monthly.index);

  // 2. 八字：冬夏中和取向不自相矛盾、通关过滤忌神、pattern-paths 补伤官佩印/食神制杀/阳刃格
  const winterMetalPillars: any = {
    year: { gan: '辛', zhi: '亥', ganZhi: '辛亥', stemElement: '金', branchElement: '水', tenGod: '比肩', hiddenStems: [{ stem: '壬', tenGod: '伤官' }], selfLifeStage: '沐浴' },
    month: { gan: '己', zhi: '亥', ganZhi: '己亥', stemElement: '土', branchElement: '水', tenGod: '正印', hiddenStems: [{ stem: '壬', tenGod: '伤官' }], selfLifeStage: '沐浴' },
    day: { gan: '辛', zhi: '丑', ganZhi: '辛丑', stemElement: '金', branchElement: '土', tenGod: '日主', hiddenStems: [{ stem: '己', tenGod: '正印' }], selfLifeStage: '养' },
    hour: { gan: '丙', zhi: '申', ganZhi: '丙申', stemElement: '火', branchElement: '金', tenGod: '正官', hiddenStems: [{ stem: '庚', tenGod: '劫财' }], selfLifeStage: '帝旺' },
  };
  const balancedStrength: any = { status: '中和', support: [{}], constraint: [], roots: [{ actionable: true }] };
  const ordinaryPat: any = { pattern: '伤官格', source: '普通月令取格候选' };
  const winterBaseline = buildUsefulBaseline(winterMetalPillars, balancedStrength, ordinaryPat, null as any);
  assert.equal(winterBaseline.favorable.includes('水'), false);
  assert.equal(winterBaseline.favorable.includes('火'), true);

  const strategyNoBadBridge = buildUsefulStrategy(
    winterMetalPillars,
    { ...balancedStrength, status: '身强' },
    ordinaryPat,
    '壬',
    {
      favorable: ['木', '火', '土'],
      unfavorable: ['金', '水'],
      conditionalFavorableStems: [],
      conditionalUnfavorableStems: [],
    } as any,
  );
  // 土与水对立时，桥接五行为「金」，但「金」在 unfavorable 内，不得推荐「金」作通关候选
  assert.equal(strategyNoBadBridge.bridges.some((b) => b.bridge === '金'), false);

  const shangGuanPaths = buildPatternPaths(
    winterMetalPillars,
    '伤官格',
    '普通月令取格候选',
    [{ position: 'month', stem: '己', tenGod: '正印', rooted: true, actionable: true, monthControlled: false, effective: true }] as any,
    [],
  );
  assert.ok(shangGuanPaths.some((p) => p.key === '印配伤官'));
  const yangRenPaths = buildPatternPaths(
    winterMetalPillars,
    '阳刃格',
    '普通月令取格候选',
    [{ position: 'hour', stem: '丙', tenGod: '正官', rooted: true, actionable: true, monthControlled: false, effective: true }] as any,
    [],
  );
  assert.ok(yangRenPaths.some((p) => p.key === '官杀制比劫'));

  // 3. 大六壬：乙日初传补充 dayStemRelation（日干五行），不与寄宫辰土混淆
  const lrRes: any = await calculate('liuren', {
    question: '看看日干生克',
    currentTime: '2026-06-15T12:00:00+08:00',
  });
  assert.ok(lrRes.data.threeTransmissions[0].dayStemRelation);

  // 4. 太乙：主大将入中宫 5 检测杜塞，且时计盘注明卷一时计八门边界
  const tyCond = evaluateTaiyiConditions({
    scope: 'hour',
    ganZhi: '甲子',
    accumulatedValue: 15,
    taiyiPosition: '乾',
    taiyiPalace: 1,
    wenChangPosition: '坤',
    wenChangPalace: 7,
    shiJiPosition: '巽',
    shiJiPalace: 9,
    lordCount: 15,
    guestCount: 12,
    lordGeneral: 5,
    lordAssistant: 6,
    guestGeneral: 2,
    guestAssistant: 6,
  });
  assert.equal(tyCond.fiveGenerals.blockedInCenterPalace?.[0]?.role, '主大将');
  assert.match(tyCond.fiveGenerals.basis, /杜塞/);
  assert.match(tyCond.threeGates.basis, /时计盘/);
});

test('Wave 4B-1 跨体系对齐、八字紫微互证与命录综合修复', async () => {
  // 1. alignBaziZiweiCharts 拦截乱序段与 timeStandard 不一致
  const badOrder = alignBaziZiweiCharts(
    {
      unknown: {
        source: { startTimestamp: 0, endTimestamp: 7200_000, excludedSeconds: 0, timeStandard: 'civil' },
        segments: [
          { startTimestamp: 3600_000, endTimestamp: 7200_000, timezone: 8 },
          { startTimestamp: 0, endTimestamp: 3600_000, timezone: 8 },
        ],
      },
    },
    {
      unknown: {
        source: { startTimestamp: 0, endTimestamp: 7200_000, excludedSeconds: 0, timeStandard: 'civil' },
        candidates: [{ startTimestamp: 0, endTimestamp: 7200_000, timezone: 8 }],
      },
    },
  );
  assert.equal(badOrder.kind, 'incompatible');

  // 2. evaluateCrossSystemBalance 不把“八字兼有协同与未救破格”误判为“格局清纯”；
  //    evaluateGuiRenCorroboration 透传 reference 运限化忌，使贵人运限化忌被拦为 conflict / 不满足
  const mkPalace = (idx: number, name: string, major: any[] = [], minor: any[] = []) => ({
    index: idx,
    name,
    isBodyPalace: idx === 0,
    earthlyBranch: '寅',
    majorStars: major,
    minorStars: minor,
    adjectiveStars: [],
  });
  const palaces12 = [
    mkPalace(0, '命', [{ name: '紫微', type: 'major', brightness: '庙' }], [{ name: '右弼', type: 'soft', scope: 'origin' }]),
    mkPalace(1, '兄弟'),
    mkPalace(2, '夫妻'),
    mkPalace(3, '子女'),
    mkPalace(4, '财帛'),
    mkPalace(5, '疾厄'),
    mkPalace(6, '迁移'),
    mkPalace(7, '交友'),
    mkPalace(8, '官禄', [{ name: '天府', type: 'major', brightness: '庙' }]),
    mkPalace(9, '田宅'),
    mkPalace(10, '福德'),
    mkPalace(11, '父母'),
  ];
  const guiRes = evaluateGuiRenCorroboration(
    {
      isThreePillars: false,
      pillars: {
        year: { gan: '甲', zhi: '子' },
        month: { gan: '丙', zhi: '寅' },
        day: { gan: '甲', zhi: '寅' },
        hour: { gan: '庚', zhi: '午' },
      },
      shensha: { entries: [{ name: '天乙贵人', position: 'day' }] },
    },
    {
      natal: { palaces: palaces12, patterns: [{ id: 'p1', name: '紫府同宫', kind: 'auspicious', matchingPalaces: ['命'] }] },
      reference: {
        localDateTime: '2026-06-15T12:00',
        layers: {
          decadal: {
            index: 8,
            name: '大限',
            mutagenPlacements: [{ star: '右弼', mutagen: '忌', targetIndex: 0, natalPalace: '命' }],
          },
        },
      },
    },
  );
  assert.equal(guiRes.relation, 'conflict');
  assert.equal(guiRes.effectConditions.find((c) => c.key === 'timing.period')?.status, '不满足');

  const bzWithSynergyAndBreak: any = {
    isThreePillars: false,
    pillars: {
      year: { gan: '庚', zhi: '寅', ganZhi: '庚寅', stemElement: '金', branchElement: '木', tenGod: '七杀', hiddenStems: [{ stem: '甲', tenGod: '比肩' }] },
      month: { gan: '丙', zhi: '子', ganZhi: '丙子', stemElement: '火', branchElement: '水', tenGod: '食神', hiddenStems: [{ stem: '癸', tenGod: '正印' }] },
      day: { gan: '甲', zhi: '子', ganZhi: '甲子', stemElement: '木', branchElement: '水', tenGod: '日主', hiddenStems: [{ stem: '癸', tenGod: '正印' }] },
      hour: { gan: '戊', zhi: '辰', ganZhi: '戊辰', stemElement: '土', branchElement: '土', tenGod: '偏财', hiddenStems: [{ stem: '戊', tenGod: '偏财' }] },
    },
    strength: { status: '偏强' },
    patternOverview: { pattern: '食神格', source: '普通月令取格候选' },
    ordinaryPattern: { status: '成中有病', candidate: '食神格' },
    usefulGod: { useful: '水', favorableWuxing: ['水', '木'], unfavorableWuxing: ['土', '金'], incrementStatus: '完整裁定' },
  };
  const crossBal = evaluateCrossSystemBalance(bzWithSynergyAndBreak, {
    natal: { palaces: palaces12, patterns: [{ id: 'p1', name: '君臣庆会', kind: 'auspicious', matchingPalaces: ['命'] }] },
  });
  // 如果存在未救破格，绝不能被标成「格局清纯与协同增力」
  const hasPureResonance = crossBal.resonances.some((r) => r.topic === '格局清纯与协同增力');
  assert.equal(hasPureResonance, false);

  // 3. minglu 全量开启七政四余 + 真太阳时 + 跨年本地年份 + 缺坐山边界提示
  const mlRes: any = await calculate('minglu', {
    question: '综合全盘看看',
    gender: 'male',
    birth: { year: 1990, month: 5, day: 15, timezone: 8, longitude: 87.61, timeStandard: 'true-solar', clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
    location: { latitude: 43.82, longitude: 87.61, locationName: '乌鲁木齐' },
    referenceTime: '2026-01-01T01:00:00+08:00',
    include: { all: true },
  });
  assert.ok(mlRes.summary.tags.includes('七政四余'));
  assert.ok(mlRes.summary.tags.includes('奇门终身局'));
  assert.deepEqual(mlRes.data.qizheng.input.flow, { kind: 'instant', at: '2026-01-01T01:00:00+08:00' });
  assert.equal(mlRes.data.qizheng.flowing.time.flowYear, 2026);
  assert.ok(mlRes.data.qizheng.timeLords);
  assert.equal(mlRes.data.qizheng.basis.palaceTimeStandard, 'true-solar');
  assert.match(mlRes.prompt.text, /八宅资料边界/);
});

test('Wave 4B-2 八字/紫微/西占双人合盘对称与边界修复', async () => {
  // 1. bazi-synastry：姓名包含"第二人"时不交叉损坏；且缺参考时刻时如实标明未展开
  const bzSyn: any = await calculate('bazi-synastry', {
    question: '双方契合如何？',
    relationship: 'marriage',
    person1: { name: '第二人(甲)', gender: 'male', year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 } },
    person2: { name: '乙造', gender: 'female', year: 1992, month: 8, day: 12, timezone: 8, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 } },
    referenceTime: '2026-06-15T12:00:00+08:00',
  });
  assert.equal(bzSyn.prompt.text.includes('乙造(甲)'), false);
  assert.equal(bzSyn.prompt.text.includes('第二人(甲)'), true);
  assert.match(bzSyn.prompt.text, /参考时刻：2026-06-15/);
  assert.match(bzSyn.prompt.text, /流年：丙午/);

  // 2. ziwei-synastry：annualSync 含 decadalOverlap 互落宫且无“流年同支叠合”共振标签；飞忌平衡检出叠忌/煞星
  const zwSyn: any = await calculate('ziwei-synastry', {
    question: '看看多年同步和大限互落',
    relationship: 'marriage',
    person1: { name: '甲方', gender: 'female', birth: { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } } },
    person2: { name: '乙方', gender: 'male', birth: { year: 1992, month: 8, day: 12, timezone: 8, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 } } },
    syncYears: { startYear: 2026, endYear: 2027 },
  });
  assert.ok(zwSyn.data.annualSync.years[0].decadalOverlap);
  assert.equal(zwSyn.prompt.text.includes('流年同支叠合'), false);
  assert.match(zwSyn.prompt.text, /大限互落：/);

  const mkZwNatal = (jiAtZi: boolean) => ({
    soulBranch: '子',
    bodyBranch: '寅',
    fiveElementsClass: '水二局',
    soul: '贪狼',
    body: '火星',
    palaces: [...'寅卯辰巳午未申酉戌亥子丑'].map((earthlyBranch, index) => ({
      index,
      name: ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '交友', '官禄', '田宅', '福德', '父母'][index],
      isBodyPalace: index === 0,
      heavenlyStem: '甲',
      earthlyBranch,
      majorStars: index === 0 ? [{ name: '天机', type: 'major', ...(jiAtZi ? { mutagen: '忌' } : {}) }] : [],
      minorStars: index === 0 ? [{ name: '文曲', type: 'soft' }, { name: '擎羊', type: 'tough' }] : [],
      adjectiveStars: [],
    })),
  });
  const flyBal = buildZiweiSynastryFlyingBalance(mkZwNatal(true) as any, mkZwNatal(true) as any, 'marriage', {
    paths: [
      { sourcePerson: 'person1', sourcePalace: '夫妻', targetPerson: 'person2', targetPalace: '命宫', targetBranch: '寅', targetBody: true, star: '太阳', mutagen: '忌' },
    ],
  } as any, [] as any);
  assert.ok(flyBal.jiModulations[0].aggravationFactors?.some((f) => f.includes('叠忌')));
  assert.equal(flyBal.jiModulations[0].status, '吉煞并见（须防叠忌/交战）');

  // 3. astrolabe-synastry：比较盘不再重复生成 desc/ic/south_node 等对立镜像点相位
  const astSyn: any = await calculate('astrolabe-synastry', {
    question: '看看比较盘相位',
    person1: { name: '甲', year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
    person2: { name: '乙', year: 1992, month: 8, day: 12, hour: 9, minute: 0, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
    options: { maxAspects: 200 },
  });
  assert.equal(astSyn.data.aspects.some((a: any) => ['desc', 'ic', 'south_node'].includes(a.person1Point) || ['desc', 'ic', 'south_node'].includes(a.person2Point)), false);
});
