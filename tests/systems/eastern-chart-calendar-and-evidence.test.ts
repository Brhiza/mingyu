import assert from 'node:assert/strict';
import test from 'node:test';
import { SolarTerm } from 'tyme4ts';
import { calculate as calculateMethod, inputSchemas, reprompt } from '../../src/core';
import type { z } from 'zod';
import type { baziIndependent } from '../../src/systems/bazi';
import type { baziReverse } from '../../src/systems/bazi-reverse';
import type { fortune } from '../../src/systems/fortune';
import type { liuyao } from '../../src/systems/liuyao';
import type { LiuyaoData } from '../../src/systems/liuyao/types';
import type { qimen } from '../../src/systems/qimen';
import type { QimenData } from '../../src/systems/qimen/types';
import type { calculateSanshanShengbei } from '../../src/systems/sanshan-shengbei';
import type { suyao } from '../../src/systems/suyao';
import type { calculateXiaoliuren } from '../../src/systems/xiaoliuren';
import type { ziweiIndependent } from '../../src/systems/ziwei';
import type { zhouyi } from '../../src/systems/zhouyi';
import { suyaoInput } from '../../src/schemas/birth';
import { baziBirthRange } from '../../src/schemas/shared';
import { buildClimateCandidates, ensureClimateRulesLoaded } from '../../src/systems/bazi/climate';
import { buildPillarFacts } from '../../src/systems/bazi/pillars';
import { termTimestamp } from '../../src/systems/bazi/season';
import { buildDayMasterStrength } from '../../src/systems/bazi/strength';
import { resolveBirthClock } from '../../src/systems/birth-time';
import { getLifeStage } from '../../src/systems/ganzhi-foundation';
import { analyzeMagneticChainRelations, numberEnergy } from '../../src/systems/number-energy';
import { getQimenJuShu } from '../../src/systems/qimen/jushu';
import { randomContext } from '../../src/systems/random';
import { calculateSuyaoData } from '../../src/systems/suyao';
import { calculateWuyunLiuqi } from '../../src/systems/wuyun/index';
import { findHexagram } from '../../src/systems/zhouyi-text';
import { buildZiweiAstrolabe, buildZiweiHoroscope } from '../../src/systems/ziwei/index';

type Results = {
  bazi: Awaited<ReturnType<typeof baziIndependent>>;
  'bazi-reverse': ReturnType<typeof baziReverse>;
  fortune: Awaited<ReturnType<typeof fortune>>;
  liuyao: Extract<Awaited<ReturnType<typeof liuyao>>, { data: LiuyaoData }>;
  qimen: Extract<Awaited<ReturnType<typeof qimen>>, { data: QimenData }>;
  'sanshan-shengbei': Awaited<ReturnType<typeof calculateSanshanShengbei>>;
  suyao: Awaited<ReturnType<typeof suyao>>;
  xiaoliuren: ReturnType<typeof calculateXiaoliuren>;
  ziwei: Awaited<ReturnType<typeof ziweiIndependent>>;
  zhouyi: Awaited<ReturnType<typeof zhouyi>>;
};

async function calculate<M extends keyof Results>(method: M, input: z.input<(typeof inputSchemas)[M]>) {
  const result = await calculateMethod(method, input);
  assert.equal(result.method, method);
  return result as unknown as Results[M] & { method: M };
}

async function calculateExactZiwei(input: z.input<typeof inputSchemas.ziwei>) {
  const { data } = await calculate('ziwei', input);
  assert.ok('reference' in data);
  return data;
}

const question = '东方术数审计回归';
const clock = (hour: number, minute = 0, second = 0) => ({ kind: 'exact' as const, hour, minute, second });
const birth = { year: 1990, month: 1, day: 27, clock: clock(10), timezone: 8 };
const lichun = Date.parse('2025-02-03T22:10:28+08:00');
const exactZiwei = { yearDivide: 'exact', horoscopeDivide: 'exact' } as const;

test('数字能量只把连续考验星计入风险段，伏位单列为后接星', () => {
  const result = (value: string) => analyzeMagneticChainRelations(numberEnergy({ value, question }).data).unrescuedRiskSegments[0];
  assert.deepEqual(result('1211'), {
    startIndex: 1, endIndex: 2, length: 2, stars: ['绝命', '绝命'], spans: ['12', '21'],
    tailReason: '后接伏位（守成），无助益星直接衔接',
  });
  assert.equal(result('1218').length, 3);
  assert.equal(result('1218').tailReason, '落于序列末尾，无助益星衔接');
});

test('个人运势的西占、八字和紫微使用同一个夏令时校正瞬时', async () => {
  const source = {
    question,
    scope: 'daily' as const,
    target: { year: 2025, month: 2, day: 3 },
    gender: 'female' as const,
    location: { latitude: 39.9, longitude: 116.4 },
  };
  const summer = { ...birth, month: 7, day: 15, clock: clock(9) };
  const [dst, equivalent, uncorrected] = await Promise.all([
    calculate('fortune', { ...source, birth: { ...summer, applyChinaDst: true } }),
    calculate('fortune', { ...source, birth: { ...summer, clock: clock(8) } }),
    calculate('fortune', { ...source, birth: summer }),
  ]);
  assert.ok(dst.data.baziSummary && dst.data.ziweiSummary && dst.data.astrolabeSummary);
  assert.deepEqual(dst.data.baziSummary.natalPillars, equivalent.data.baziSummary!.natalPillars);
  assert.deepEqual(dst.data.ziweiSummary, equivalent.data.ziweiSummary);
  assert.deepEqual(dst.data.astrolabeSummary, equivalent.data.astrolabeSummary);
  assert.notEqual(dst.data.astrolabeSummary.ascSign, uncorrected.data.astrolabeSummary!.ascSign);
});

test('年运十二节气月按中点定位气步与紫微实际农历月，兼顾闰月和次年大寒', async () => {
  const localBirth = { ...birth, timezone: -5 };
  const { data, prompt } = await calculate('fortune', {
    question, scope: 'yearly', target: { year: 2025 }, birth: localBirth, gender: 'female',
  });
  const months = data.timeline.months!;
  assert.equal(months.length, 12);
  const qiSteps = [2025, 2026].flatMap((year) => calculateWuyunLiuqi({ year }).qiSteps);
  const firstTerm = SolarTerm.fromIndex(2025, 3);
  for (const [index, month] of months.entries()) {
    const start = termTimestamp(firstTerm.next(index * 2));
    const end = termTimestamp(firstTerm.next(index * 2 + 2));
    const sample = Math.floor((start + end) / 2000) * 1000;
    assert.equal(Date.parse(month.sampleTime), sample);
    assert.ok(month.note.includes(month.sampleTime));
    assert.ok(prompt.text.includes(month.sampleTime));
    const step = qiSteps.find(({ boundaryTime }) => boundaryTime!.startTimestamp <= sample && sample < boundaryTime!.endTimestampExclusive)!;
    assert.equal(month.wuyunQiStep, step.label);
    assert.equal(month.wuyunQiRelation, step.hostGuestRelation.kind);

    const ziwei = await calculateExactZiwei({
      question, birth: localBirth, gender: 'female', referenceTime: month.sampleTime,
    });
    const flowMonth = ziwei.reference!.layers.monthly;
    assert.equal(month.ziweiLunarDate, ziwei.reference!.lunarDate);
    assert.equal(month.ziweiPalace, ziwei.natal!.palaces[flowMonth.index].name);
    assert.deepEqual(month.ziweiMutagens, flowMonth.mutagenPlacements.map(
      ({ star, mutagen, natalPalace }) => `${star}化${mutagen}→${natalPalace}`,
    ));
  }
  assert.match(months[6].ziweiLunarDate!, /闰六月廿九/);
  assert.equal(months[6].ziweiPalace, '疾厄');
  assert.equal(months[1].wuyunQiStep, '二之气');
  assert.equal(months[11].wuyunQiStep, '初之气');
});

test('紫微本命和流盘按真实瞬时跨立春，安星时辰仍用当地或真太阳时', async () => {
  const common = { question, gender: 'female' as const, rules: exactZiwei };
  const date = { year: 2025, month: 2, day: 3 };
  const [before, after, apparent] = await Promise.all([
    calculateExactZiwei({ ...common, birth: { ...date, timezone: -5, clock: clock(9, 10, 27) } }),
    calculateExactZiwei({ ...common, birth: { ...date, timezone: -5, clock: clock(9, 11) }, referenceTime: '2025-02-03T09:11:00-05:00' }),
    calculateExactZiwei({ ...common, birth: { ...date, timezone: 8, clock: clock(22, 11), timeStandard: 'true-solar', longitude: 75 }, referenceTime: '2025-02-03T22:11:00+08:00' }),
  ]);
  assert.match(before.natal!.chineseDate, /^甲辰 丁丑 /);
  assert.match(after.natal!.chineseDate, /^乙巳 戊寅 .*丁巳$/);
  assert.notEqual(after.natal!.fiveElementsClass, before.natal!.fiveElementsClass);
  assert.equal(after.natal!.fiveElementsClass, '水二局');
  assert.equal(apparent.natal!.chineseDate, '乙巳 戊寅 癸卯 辛酉');
  assert.equal(apparent.natal!.fiveElementsClass, '金四局');
  assert.equal(apparent.reference!.timeIndex, 9);
  for (const data of [after, apparent]) {
    const { yearly, monthly } = data.reference!.layers;
    assert.equal(yearly.heavenlyStem + yearly.earthlyBranch, '乙巳');
    assert.equal(monthly.heavenlyStem + monthly.earthlyBranch, '戊寅');
  }
});

test('紫微亥时候选在立春交节秒拆成两盘，按各段首秒排盘', async () => {
  const date = { year: 2025, month: 2, day: 3, timezone: 8 };
  const { data } = await calculate('ziwei', {
    question, birth: { ...date, clock: { kind: 'shichen', index: 11 } }, gender: 'female', rules: exactZiwei,
  });
  assert.ok('unknown' in data);
  const candidates = data.unknown.candidates;
  assert.deepEqual(candidates.map(({ startTimestamp, endTimestamp }) => [startTimestamp, endTimestamp]), [
    [Date.parse('2025-02-03T21:00:00+08:00'), lichun],
    [lichun, Date.parse('2025-02-03T23:00:00+08:00')],
  ]);
  assert.deepEqual(candidates.map(({ chart }) => chart.natal.chineseDate), [
    '甲辰 丁丑 癸卯 癸亥', '乙巳 戊寅 癸卯 癸亥',
  ]);
  assert.deepEqual(candidates.map(({ chart }) => chart.natal.fiveElementsClass), ['火六局', '土五局']);
  assert.equal(candidates[1].chart.basis.utcDateTime, new Date(lichun).toISOString());
});

test('紫微按公历生日换岁，跨春节保持生日虚岁，normal 保持农历年差', async () => {
  const ageAt = async (referenceTime: string, ageDivide: 'normal' | 'birthday') => (await calculateExactZiwei({
    question, birth, gender: 'female', referenceTime, rules: { ageDivide },
  })).reference!.layers.age.nominalAge;
  assert.equal(await ageAt('1991-01-26T12:00:00+08:00', 'birthday'), 1);
  assert.equal(await ageAt('1991-01-27T12:00:00+08:00', 'birthday'), 2);
  assert.equal(await ageAt('1991-02-16T12:00:00+08:00', 'birthday'), 2);
  assert.equal(await ageAt('1991-01-27T12:00:00+08:00', 'normal'), 1);
  assert.equal(await ageAt('1991-02-16T12:00:00+08:00', 'normal'), 2);

  const lateZi = buildZiweiAstrolabe({
    solarDate: '2024-12-31', timeIndex: 12, gender: 'female', rules: { ageDivide: 'birthday', dayDivide: 'forward' },
  });
  assert.equal(buildZiweiHoroscope(lateZi, '2024-12-31', 12).age.nominalAge, 1);
  assert.equal(buildZiweiHoroscope(lateZi, '2025-12-31', 6).age.nominalAge, 2);
});

test('紫微流年表当前行复用参考瞬时，并将 126 虚岁所在大限平移 120 年', async () => {
  const early = (await calculateExactZiwei({
    question, birth, gender: 'female', referenceTime: '2024-06-15T12:00:00+08:00', includeTimeline: true,
  })).reference!;
  const current = early.yearlyTimeline!.find((row) => row.isReferenceAge)!;
  assert.equal(current.solarYear, 2024);
  assert.equal(current.ganZhi, '甲辰');
  assert.equal(current.index, early.layers.yearly.index);
  assert.deepEqual(current.mutagen, early.layers.yearly.mutagen);

  const older = await calculateExactZiwei({
    question, birth: { ...birth, year: 1900, month: 5, day: 15 }, gender: 'female',
    referenceTime: '2025-06-15T12:00:00+08:00', includeTimeline: true,
  });
  const ref = older.reference!;
  const [start, end] = older.natal!.palaces[ref.layers.decadal.index].decadal.range;
  assert.equal(ref.layers.age.nominalAge, 126);
  assert.deepEqual(ref.yearlyTimeline!.map(({ age }) => age), Array.from({ length: 10 }, (_, i) => start + 120 + i));
  assert.equal(ref.yearlyTimeline!.at(-1)!.age, end + 120);
  assert.equal(ref.yearlyTimeline!.find((row) => row.isReferenceAge)!.ganZhi, '乙巳');
});

test('八字时辰候选复用晚子五鼠遁、神煞、格局和土行长生规则', async () => {
  const date = { ...birth, month: 5, day: 15 };
  const rules = {
    ziHourMode: 'split-zi', nightZiStemMode: 'current-day', patternMode: 'main-qi-first',
    kongWangMode: 'day-and-year', yangRenMode: 'yang-only', shenshaBaseMode: 'day-only', earthRule: 'follow-water',
  } as const;
  const [candidate, exact] = await Promise.all([
    calculate('bazi', { question, birth: { ...date, clock: { kind: 'shichen', index: 12 } }, gender: 'male', rules }),
    calculate('bazi', { question, birth: { ...date, clock: clock(23) }, gender: 'male', rules }),
  ]);
  assert.equal(candidate.data.unknown!.segments.length, 1);
  const segment = candidate.data.unknown!.segments[0];
  assert.equal(segment.pillars.day.ganZhi, '庚辰');
  assert.equal(segment.pillars.hour.ganZhi, '丙子');
  assert.deepEqual(segment.pillars, exact.data.chart!.pillars);
  assert.deepEqual(segment.shensha, exact.data.chart!.shensha);
  assert.deepEqual(segment.patternOverview, exact.data.chart!.patternOverview);
  assert.match(segment.shensha.rule, /羊刃仅取五阳干/);
});

test('八字范围按所选规则跨冬至、春节、立春和子时界', async () => {
  const winterSolstice = termTimestamp(SolarTerm.fromIndex(2025, 0));
  const winter = (await calculate('bazi', {
    question, rules: { yearBoundary: 'dongzhi' },
    birthRange: { start: new Date(winterSolstice - 1000).toISOString(), end: new Date(winterSolstice + 1000).toISOString() },
  })).data.unknown!.segments;
  assert.deepEqual(winter.map((segment) => segment.startTimestamp), [winterSolstice - 1000, winterSolstice]);
  assert.deepEqual(winter.map((segment) => segment.pillars.year.ganZhi), ['甲辰', '乙巳']);

  const lunarMidnight = '2025-01-29T00:00:00+08:00';
  const lny = (await calculate('bazi', {
    question, rules: { yearBoundary: 'lunar-new-year', ziHourMode: 'split-zi', nightZiStemMode: 'current-day' },
    birthRange: { start: '2025-01-28T22:59:59+08:00', end: '2025-01-29T00:00:01+08:00' },
  })).data.unknown!.segments;
  assert.deepEqual(lny.map((segment) => segment.startTimestamp), [
    Date.parse('2025-01-28T22:59:59+08:00'), Date.parse('2025-01-28T23:00:00+08:00'), Date.parse(lunarMidnight),
  ]);
  assert.deepEqual(lny.map((segment) => segment.pillars.year.ganZhi), ['甲辰', '甲辰', '乙巳']);
  assert.equal(lny[0].pillars.day.ganZhi, lny[1].pillars.day.ganZhi);
  assert.notEqual(lny[1].pillars.day.ganZhi, lny[2].pillars.day.ganZhi);

  const birthRange = { start: '2025-02-03T22:00:00+08:00', end: '2025-02-03T22:30:00+08:00' };
  const [exact, byDay] = await Promise.all([
    calculate('bazi', { question, birthRange }),
    calculate('bazi', { question, birthRange, rules: { solarTermMode: 'civil-day', commanderMode: 'yuanhai' } }),
  ]);
  assert.deepEqual(exact.data.unknown!.segments.map((segment) => segment.pillars.month.ganZhi), ['丁丑', '戊寅']);
  assert.equal(exact.data.unknown!.segments[1].startTimestamp, lichun);
  assert.deepEqual(byDay.data.unknown!.segments.map((segment) => segment.pillars.month.ganZhi), ['戊寅']);
  assert.match(byDay.data.unknown!.segments[0].monthCommander.rule, /渊海子平/);
});

test('八字冬至同步换本命年柱与流年柱，小运出生瞬时为一岁，大运与流柱共用土行规则', async () => {
  const { data } = await calculate('bazi', {
    question, birth: { year: 2024, month: 12, day: 22, clock: clock(12), timezone: 8 },
    gender: 'female', referenceTime: '2024-12-22T12:00:00+08:00', timelineYear: 2024,
    rules: { yearBoundary: 'dongzhi', earthRule: 'follow-water' },
  });
  assert.equal(data.chart!.pillars.year.ganZhi, '乙巳');
  assert.equal(data.fortune!.direction, 'forward');
  const flow = data.located!;
  assert.equal(flow.year.ganZhi, '乙巳');
  assert.equal(flow.smallFortune.nominalAge, 1);
  assert.equal(flow.smallFortune.pillar.ganZhi, '癸未');
  assert.ok('timeline' in data && data.timeline);
  const pillars = [
    flow.year, flow.month, flow.day, flow.hour, flow.smallFortune.pillar,
    ...data.fortune!.cycles.map(({ pillar }) => pillar),
    ...data.timeline.segments.flatMap(({ year, month }) => [year, month]),
  ];
  for (const { gan, zhi, lifeStage, selfLifeStage } of pillars) {
    assert.equal(lifeStage, getLifeStage(data.chart!.pillars.day.gan, zhi, { earthRule: 'follow-water' }));
    assert.equal(selfLifeStage, getLifeStage(gan, zhi, { earthRule: 'follow-water' }));
  }
  assert.ok(pillars.some(({ gan, zhi, selfLifeStage }) => selfLifeStage !== getLifeStage(gan, zhi)));
});

test('八字反推真太阳时的 7201 秒区间可以正排，民用区间仍限 7200 秒', async () => {
  const pillars = { year: '乙巳', month: '壬午', day: '辛酉', hour: '甲午' };
  const { data } = await calculate('bazi-reverse', { question, pillars, longitude: 120, startYear: 2025, endYear: 2025 });
  const [candidate] = data.candidates;
  assert.equal(candidate.start, '2025-06-21T11:01:47+08:00');
  assert.equal(candidate.end, '2025-06-21T13:01:48+08:00');
  assert.equal(candidate.endTimestamp - candidate.startTimestamp, 7_201_000);
  assert.ok(baziBirthRange.safeParse(candidate.birthRange).success);
  const { data: forward } = await calculate('bazi', { question, birthRange: candidate.birthRange });
  assert.deepEqual(forward.unknown!.common, pillars);

  const civil = { start: candidate.start, end: candidate.end, timezone: 8 };
  assert.equal(baziBirthRange.safeParse(civil).success, false);
  await assert.rejects(() => calculate('bazi', { question, birthRange: civil }), /两小时/);
});

test('八字调候 DTO 的推荐干、喜用顺序和政策对象与资料源隔离', async () => {
  const rules = await ensureClimateRulesLoaded();
  const pillars = buildPillarFacts({ year: '壬子', month: '戊子', day: '甲子', hour: '壬申' });
  const strength = buildDayMasterStrength(pillars, '癸');
  const pattern = { pattern: '正官格', source: '普通月令取格候选', limitation: '' };
  const build = () => buildClimateCandidates(pillars, strength, pattern, '冬至', rules);
  const baseline = build();
  const item = build().candidates.find((candidate) => candidate.id === 'jia-zi-ren-repeated-no-fire')!;
  item.recommendationStems.push('伪造天干');
  item.favorableOrder.push('伪造元素');
  item.source!.title = '伪造出处';
  item.effects![0].stem = '伪造天干';
  assert.deepEqual(build(), baseline);
  assert.ok(Object.isFrozen(rules));
  assert.ok(Object.isFrozen(rules.find((rule) => rule.id === item.id)!.recommendationStems));
});

test('周易全卦与单爻 DTO 修改后，原始爻辞和后续查询保持一致', async () => {
  const read = async (line?: number) => {
    const { data } = await calculate('zhouyi', { question, query: { kind: 'hexagram', id: 1, line } });
    assert.equal(data.result.kind, 'hexagram');
    return data.result.hexagram;
  };
  const baseline = await read();
  const result = await read();
  result.yaos[0].yaoCi = '伪造爻辞';
  result.yaos.pop();
  const single = await read(1);
  assert.deepEqual(single.yaos, baseline.yaos.slice(0, 1));
  single.yaos[0].xiaoXiang = '伪造小象';
  assert.deepEqual(await read(), baseline);
  assert.ok(Object.isFrozen(findHexagram(1)!.yaos[0]));
});

test('奇门全飞值使直落中五，人盘、格局、应期和证据一致', async () => {
  const dataAt = async (divinationTime: string) => (await calculate('qimen', {
    question, divinationTime, qimen: { method: 'feipan', feipanMode: 'all-fly' },
  })).data;
  const center = await dataAt('2025-02-06T04:00:00Z');
  const palace = center.jiuGongGe.find(({ renPan }) => renPan.door === center.zhiShi)!;
  assert.equal(center.zhiShi, '中门');
  assert.equal(palace.gong, 5);
  assert.ok(center.patternTags!.some((tag) => tag.includes('符使同宫') && tag.includes('中五宫')));
  assert.ok(center.patternTags!.includes('门伏吟'));
  assert.ok(!center.yingQi!.sources.some((source) => source.includes('值使落2宫')));
  const evidence = center.evidenceAnalysis!.calculationEvidenceFacts.find(({ key }) => key === 'qimen:calculation:zhishi')!;
  assert.equal(evidence.result.palace, 5);
  assert.ok((await dataAt('2025-02-04T10:00:00Z')).patternTags!.includes('门伏吟'));
  assert.ok(!(await dataAt('2025-07-01T20:00:00Z')).patternTags!.includes('门反吟'));
  const starOnlyYin = (await calculate('qimen', {
    question, divinationTime: '2025-07-01T20:00:00Z', qimen: { method: 'feipan', feipanMode: 'star-only' },
  })).data;
  assert.ok(starOnlyYin.patternTags!.includes('门反吟'));
});

test('奇门茅山法按交节秒起算，满五日与十日的首秒切换到下一元', () => {
  const yuan = (day: number, second: number) => getQimenJuShu({ year: 2025, month: 2, day, hour: 22, minute: 10, second }, 'maoshan');
  assert.equal(yuan(3, 27).jieQi, '大寒');
  assert.equal(yuan(3, 28).jieQi, '立春');
  assert.equal(yuan(3, 28).yuan, '上元');
  assert.equal(yuan(8, 27).yuan, '上元');
  assert.equal(yuan(8, 28).yuan, '中元');
  assert.equal(yuan(13, 27).yuan, '中元');
  assert.equal(yuan(13, 28).yuan, '下元');
});

test('奇门月相接受本地 1900 与 2200 年合法边缘偏移', async () => {
  for (const [local, timezone, expected] of [
    ['1900-01-01T00:30:00+14:00', 14, '1899-12-31T10:30:00.000Z'],
    ['2200-12-31T23:59:59-12:00', -12, '2201-01-01T11:59:59.000Z'],
  ] as const) {
    const { data } = await calculate('qimen', { question, divinationTime: local, qimen: { timeStandard: 'civil', timezone } });
    assert.equal(data.seasonality!.moonPhaseEvidence.utcDateTime, expected);
  }
});

test('宿曜以月望起例日宿查甘露、金刚峰和罗刹，跳过二十八宿值日索引', async () => {
  for (const [month, day, mansion, tag, weekday] of [
    [9, 21, '轸', '甘露吉祥日', 0],
    [2, 15, '亢', '金刚峰日', 6],
    [1, 31, '奎', '罗刹日', 5],
  ] as const) {
    const date = { year: 2025, month, day };
    const { data, prompt } = await calculate('suyao', { question, person1: date, targetDate: date });
    assert.equal(data.person1.lunarMansion.name, mansion);
    assert.equal(data.targetDay!.lunarMansion.name, mansion);
    assert.equal(data.targetDay!.weekday.index, weekday);
    assert.notEqual(data.targetDay!.dutyMansion.mergedIndex27, data.targetDay!.lunarMansion.index27);
    assert.deepEqual(data.targetDay!.specialDayTags, [tag]);
    assert.ok(data.person1.specialDayTags[0].startsWith(tag));
    assert.match(prompt.text, /月望起例日宿/);
  }
});

test('宿曜目标公历日期在儒略日换算前拒绝 2100 年 2 月 29 日', async () => {
  const input = { question, person1: { year: 1990, month: 5, day: 15 }, targetDate: { year: 2100, month: 2, day: 29 } };
  assert.equal(suyaoInput.safeParse(input).success, false);
  assert.ok(suyaoInput.safeParse({ ...input, targetDate: { ...input.targetDate, year: 2000 } }).success);
  await assert.rejects(() => calculateSuyaoData(input), /2100年2月不存在第29日/);
});

test('六爻离之坤同时保留内卦木局和外卦金局及原爻位置', async () => {
  const result = await calculate('liuyao', {
    question, divinationTime: '2025-02-18T04:00:00Z', liuyao: { method: 'manual', yaos: [9, 8, 9, 9, 8, 9] },
  });
  const { data, prompt } = result;
  assert.equal(data.originalName, '离为火');
  assert.equal(data.changedName, '坤为地');
  assert.equal(data.sanheInHexagram?.group, '木局');
  assert.deepEqual(data.sanheInHexagramAll!.map(({ trigram, group, positions }) => [trigram, group, positions]), [
    ['内卦', '木局', [1, 3]], ['外卦', '金局', [4, 6]],
  ]);
  assert.match(prompt.text, /内卦木局.*外卦金局/);
  const saved = structuredClone(result);
  assert.match((await reprompt({ method: 'liuyao', result: saved, question })).prompt.text, /内卦木局.*外卦金局/);
  delete saved.data.sanheInHexagramAll;
  await assert.rejects(reprompt({ method: 'liuyao', result: saved, question }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('小六壬对三个大整数分别按通行掌诀和隔宫起日精确取模', async () => {
  for (const [rule, index] of [['common', 1], ['duoneng', 2]] as const) {
    const { data } = await calculate('xiaoliuren', {
      question, currentTime: '2025-02-18T04:00:00Z',
      xiaoliuren: { rule, numbers: [9007199254740991, 9007199254740991, 2] },
    });
    assert.equal(data.calculation.monthPalaceIndex, 0);
    assert.equal(data.calculation.dayPalaceIndex, index - 1);
    assert.equal(data.primary.index, index);
    assert.equal(data.evidenceAnalysis.steps[2].index, index);
  }
});

test('出生钟表容忍整分钟偏移的浮点误差，拒绝真实秒级偏移', () => {
  const civil = { year: 1970, month: 1, day: 1, hour: 0, minute: 31, second: 0 };
  assert.equal(resolveBirthClock({ ...civil, timezone: 31 / 60 }).utcTimestamp, 0);
  assert.throws(() => resolveBirthClock({ ...civil, timezone: 31 / 60 + 1 / 3600 }), /整分钟/);
});

test('三山圣杯应期节点只随实际复掷生成，保留无复掷观测窗', async () => {
  const common = { question, currentTime: '2025-02-19T04:00:00Z' };
  const { data: noRecast } = await calculate('sanshan-shengbei', {
    ...common, sanshanShengbei: { method: 'manual', casts: ['sacred', 'yin', 'yin', 'sacred'] },
  });
  assert.equal(noRecast.timingClues.milestones.length, 2);
  assert.match(noRecast.timingClues.milestones[0], /下一节气观测窗.*惊蛰/);
  const { data: withRecast } = await calculate('sanshan-shengbei', {
    ...common, sanshanShengbei: {
      method: 'manual', casts: ['sacred', 'yin', 'laugh', 'laugh'],
      recasts: [{ slot: 2, throws: ['sacred'] }, { slot: 3, throws: ['sacred'] }],
    },
  });
  assert.equal(withRecast.timingClues.milestones.length, 3);
  assert.match(withRecast.timingClues.milestones[0], /^独山位活眼/);
  assert.match(withRecast.timingClues.milestones[1], /^巡境位活眼/);
  assert.match(withRecast.timingClues.milestones[2], /^衡平参考数/);
});

test('随机整数上限只接受 1 到 2^32 的整数，并在取样前拒绝非法上限', () => {
  let samples = 0;
  const rng = randomContext(() => { samples++; return 1 - 2 ** -32; });
  for (const max of [0, -1, 1.5, NaN, Infinity, 2 ** 32 + 1]) assert.throws(() => rng.integer(max), RangeError);
  assert.equal(samples, 0);
  assert.equal(rng.integer(1), 0);
  assert.equal(rng.integer(2 ** 32), 2 ** 32 - 1);
});
