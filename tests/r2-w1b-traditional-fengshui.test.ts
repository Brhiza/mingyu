import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { zhouyiInput } from '../src/schemas/reference';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, KE_MAP, SHENG_MAP, SIXTY_CYCLE, getVoidBranches } from '../src/systems/ganzhi-foundation';
import * as huangji from '../src/systems/huangji/ganzhi';
import { analyzeJinkoujueRelations } from '../src/systems/jinkoujue';
import { getLiuyaoChangeRelation } from '../src/systems/liuyao/change';
import { generateLiurenChart } from '../src/systems/liuren/chart';
import { buildHeavenlyPlate, placeLiurenXunStems } from '../src/systems/liuren/plate';
import { BAZI_RELATION_MAPPINGS, GANZHI_RELATION_TABLES, getYiMa } from '../src/systems/liuren/relations';
import legacyLiurenTables from '../src/systems/liuren/relations-data.json';
import { analyzeMagneticChainRelations } from '../src/systems/number-energy';
import { getQimenJuShu } from '../src/systems/qimen/jushu';
import { calculateLifetime } from '../src/systems/qimen/lifetime/chart';
import { listCivilTimeCandidates } from '../src/systems/shared/civil-time';
import { generateTaiyi } from '../src/systems/taiyi/chart';
import * as wuyun from '../src/systems/wuyun/relations';
import { calculateXuanKongPlate } from '../src/systems/xuankong/foundation';
import { searchWings } from '../src/systems/zhouyi-text';

const question = '请核对盘面';
const birth = { year: 1990, month: 7, day: 15, hour: 12, minute: 0, second: 0 };
const ju = (year: number, month: number, day: number) =>
  getQimenJuShu({ year, month, day, hour: 12, minute: 0, second: 0 }, 'zhirun');

test('奇门置闰以芒种或大雪本节上元符头计日，闰满十五日回到二至', () => {
  const cases = [
    [2013, 6, 11, '芒种', '下元', 9, true, false],
    [2013, 6, 12, '夏至', '上元', 9, false, false],
    [2016, 6, 11, '芒种', '上元', 6, true, true],
    [2016, 6, 25, '芒种', '下元', 9, true, true],
    [2016, 6, 26, '夏至', '上元', 9, false, false],
    [2001, 12, 12, '大雪', '上元', 4, false, true],
    [2001, 12, 26, '大雪', '下元', 1, false, true],
    [2001, 12, 27, '冬至', '上元', 1, true, false],
  ] as const;
  for (const [year, month, day, jieQi, yuan, juShu, isYangDun, isZhiRun] of cases) {
    const result = ju(year, month, day);
    assert.deepEqual([result.jieQi, result.yuan, result.juShu, result.isYangDun, result.isZhiRun],
      [jieQi, yuan, juShu, isYangDun, isZhiRun], [year, month, day].join('-'));
  }
});

test('奇门终身局用民用出生日期锚定分限，以标准时排盘，精确点与范围候选一致', async () => {
  const civil = { ...birth, timeZoneId: 'Asia/Shanghai' };
  const standard = await calculateLifetime({ birth: { ...birth, hour: 11, timezone: 8 } });
  const exact = await calculateLifetime({ birth: civil });
  assert.equal(exact.basis.birthTimestamp, Date.parse('1990-07-15T03:00:00Z'));
  assert.equal(exact.basis.localDateTime, '1990-07-15T11:00:00');
  assert.deepEqual(exact.baseChart.ganzhi, standard.baseChart.ganzhi);
  const ranged = await calculateLifetime({
    birth: civil,
    birthRange: { start: '1990-07-15T03:00:00Z', end: '1990-07-15T03:00:02Z', index: 1 },
  });
  const later = await calculateLifetime({ birth: { ...civil, second: 1 } });
  assert.deepEqual(ranged.baseChart, later.baseChart);
  assert.deepEqual(ranged.stages, later.stages);

  const midnight = await calculateLifetime({ birth: { ...civil, hour: 0, minute: 30 } });
  assert.equal(midnight.basis.localDateTime, '1990-07-14T23:30:00');
  assert.equal(midnight.stages[0].calendarStart, '1990-07-15');
});

test('太乙前为外、后为内，分别核对间辰和宫位', () => {
  for (const [year, eyePosition, targetPosition, direction, classification] of [
    [1907, '丑', '艮', '内', '内辰迫'],
    [1924, '子', '乾', '外', '外宫迫'],
  ] as const) {
    const fact = generateTaiyi({ scope: 'year', year }).adjudication.formations.find((item) => item.kind === '迫');
    assert.ok(fact);
    assert.deepEqual([fact.eyePosition, fact.targetPosition, fact.direction, fact.classification],
      [eyePosition, targetPosition, direction, classification]);
  }
});

test('六爻休囚化回头克的明动爻不能扶起日冲静爻或参与三合', async () => {
  const result = await calculate('liuyao', {
    question, divinationTime: '2024-01-02T12:00:00+08:00', liuyao: { method: 'manual', yaos: [7, 7, 7, 8, 9, 7] },
  });
  const [, , , fourth, fifth] = result.data.yaosDetail;
  assert.equal(fifth.seasonState, '死');
  assert.equal(fifth.isChanging, true);
  assert.ok(fifth.changeRelations.includes('回头克'));
  assert.equal(fourth.najiaDizhi, '未');
  assert.equal(fourth.isDayClash, true);
  assert.equal(fourth.isDayBreak, true);
  assert.equal(fourth.isHiddenMove, false);
  assert.equal(result.data.sanheWithDay, null);
  assert.equal(result.data.sanheWithMonth, null);
  assert.equal(result.data.sanheInHexagram, undefined);
  assert.match((await reprompt({ method: 'liuyao', result, question })).prompt.text, /日冲成破/);

  const blockedTrine = await calculate('liuyao', {
    question, divinationTime: '2024-01-02T12:00:00+08:00', liuyao: { method: 'manual', yaos: [8, 6, 6, 6, 6, 6] },
  });
  const second = blockedTrine.data.yaosDetail[1];
  assert.equal(second.seasonState, '死');
  assert.ok(second.changeRelations.includes('回头克'));
  assert.equal(blockedTrine.data.sanheWithDay, null);
});

test('玄空交立春当日按指定北京时间整点切换年星、月星及入囚', async () => {
  const home = { question, construction: { year: 2005 }, orientation: { kind: 'mountain', sitMountain: '辰' } };
  const flow = { kind: 'date', year: 2024, month: 2, day: 4 };
  for (const [hour, year, annualStar, branch, monthlyStar, confined] of [
    [undefined, 2023, 4, '丑', 6, false],
    [15, 2023, 4, '丑', 6, false],
    [18, 2024, 3, '寅', 5, true],
  ] as const) {
    const { data } = await calculate('xuankong', { ...home, flow: { ...flow, hour } });
    assert.deepEqual([data.flow.year.year, data.flow.year.centerStar, data.flow.month.monthBranch, data.flow.month.centerStar],
      [year, annualStar, branch, monthlyStar]);
    assert.equal(data.charts[0].combinations.some(({ name }: { name: string }) => name === '向星入囚'), confined);
  }
});

test('择日严格模式排除五不遇和日破，无可用时辰则给出空列表和原因', async () => {
  const input = { question, topic: 'travel', timePreferences: ['work-hours'], startDate: '2024-05-18', endDate: '2024-05-18' };
  const { data } = await calculate('almanac', { ...input, screeningMode: 'strict' });
  const day = data.days[0];
  for (const [ganzhi, text] of [['戊申', '五不遇时'], ['庚子', '日破时']]) {
    const hour = day.hours.find((item: { ganzhi: string }) => item.ganzhi === ganzhi);
    assert.equal(hour.screening.status, '有明确限制');
    assert.ok(hour.screening.reasons.some((reason: { source: string; text: string }) => reason.source === '时段限制' && reason.text === text));
  }
  assert.deepEqual(data.recommendations.preferredDays, []);
  assert.deepEqual(data.recommendations.ranked[0].bestHours, []);
  assert.match(data.recommendations.ranked[0].bestHoursReason, /未筛出/);
  const standard = await calculate('almanac', input);
  assert.ok(standard.data.recommendations.ranked[0].bestHours.some((hour: { ganzhi: string }) => hour.ganzhi === '戊申'));
  const old = structuredClone(await calculate('almanac', { ...input, screeningMode: 'strict' }));
  old.data.recommendations = standard.data.recommendations;
  old.data.days[0].hours = standard.data.days[0].hours;
  const screening = old.data.days[0].screening;
  screening.status = standard.data.days[0].screening.status;
  screening.reasons = standard.data.days[0].screening.reasons;
  assert.match((await reprompt({ method: 'almanac', result: old, question })).prompt.text, /优选日期（0天）/);
});

test('大六壬十支旬遁、两支旬空和旬丁入课入传同源', async () => {
  const base = buildHeavenlyPlate({ monthLeader: '丑', divinationBranch: '亥', noblemanBranch: '卯', dayNight: '夜占' });
  for (const [dayIndex, ganzhi] of SIXTY_CYCLE.entries()) {
    const plate = placeLiurenXunStems(base, ganzhi);
    assert.deepEqual(plate.filter((item) => item.isVoid).map((item) => item.branch).sort(), getVoidBranches(ganzhi).sort());
    for (const [index, stem] of HEAVENLY_STEMS.entries()) {
      assert.equal(plate.find((item) => item.xunStem === stem)?.branch, SIXTY_CYCLE[dayIndex - dayIndex % 10 + index][1]);
    }
  }
  const result = await calculate('liuren', { question, divinationTime: '2024-01-09T00:00:00+08:00' });
  assert.deepEqual(result.data.threeTransmissions.map(({ branch, xunStem }: { branch: string; xunStem: string }) => [branch, xunStem]),
    [['丑', '乙'], ['寅', '丙'], ['卯', '丁']]);
  assert.match((await reprompt({ method: 'liuren', result, question })).prompt.text, /旬丁在卯/);
  const lessonChart = generateLiurenChart(new Date('2024-01-02T12:00:00+08:00'));
  const ding = lessonChart.shenShaFacts.find((fact) => fact.name === '旬丁');
  assert.ok(ding && 'lessonNames' in ding && 'transmissionStages' in ding);
  assert.deepEqual(ding.lessonNames, ['四课']);
  assert.deepEqual(ding.transmissionStages, ['初传']);
});

test('金口诀发用分别列日旬空与四大空亡，反证命中发用位', async () => {
  const result = await calculate('jinkoujue', {
    question, divinationTime: '2024-01-01T12:00:00+08:00', jinkoujue: { method: 'branch', branch: '巳' },
  });
  const analysis = analyzeJinkoujueRelations(result.data);
  assert.equal(analysis.usePosition, '将神');
  assert.equal(analysis.useIsVoid, false);
  assert.equal(analysis.useIsFourGreatVoid, true);
  assert.equal(result.data.evidenceAnalysis.fourGreatVoid.usePositionIsVoid, true);
  assert.ok(result.data.evidenceAnalysis.counterEvidenceFacts.some((fact: { type: string; ownerKey: string }) =>
    fact.type === '四大空亡' && fact.ownerKey === 'jinkoujue:position:将神'));
  assert.match(result.prompt.text, /用爻将神不落日旬空.*用爻将神落四大空亡（水）/);
  assert.doesNotMatch(result.prompt.text, /用爻将神不空/);
  assert.match(result.data.mainLine, /未落日旬空；落四大空亡（水）/);
  assert.doesNotMatch(result.data.mainLine, /不空/);

  const dayVoid = await calculate('jinkoujue', {
    question, divinationTime: '2024-01-01T12:00:00+08:00', jinkoujue: { method: 'branch', branch: '卯' },
  });
  const dayVoidAnalysis = analyzeJinkoujueRelations(dayVoid.data);
  assert.equal(dayVoidAnalysis.useIsVoid, true);
  assert.equal(dayVoidAnalysis.useIsFourGreatVoid, false);
  assert.ok(dayVoid.data.evidenceAnalysis.counterEvidenceFacts.some((fact: { type: string; ownerKey: string }) =>
    fact.type === '旬空' && fact.ownerKey === 'jinkoujue:position:将神'));
});

test('六爻回头合与回头克并存，旧单值继续优先化空和原五行关系', async () => {
  const result = await calculate('liuyao', {
    question, divinationTime: '2024-02-04T18:00:00+08:00', liuyao: { method: 'manual', yaos: [8, 8, 8, 9, 6, 6] },
  });
  const upper = result.data.yaosDetail[5];
  assert.deepEqual(upper.changeRelations, ['回头克', '回头合']);
  assert.equal(upper.changeRelation, '回头克');
  assert.equal(upper.changeCombination, '合中带克');
  assert.equal(getLiuyaoChangeRelation('土', '木', '戌', '卯', true), '化空');
  assert.match(result.prompt.text, /化兄弟卯木、回头克、回头合/);
});

test('梅花方位起卦应期取物象、方位及记录的辰时或戌时数', async () => {
  for (const [hour, timeZhiIndex, base] of [['08', 5, 10], ['20', 11, 16]] as const) {
    const result = await calculate('meihua', {
      question, divinationTime: `2024-01-01T${hour}:00:00+08:00`, meihua: { method: 'direction', objectType: 'heaven', direction: 'east' },
    });
    assert.equal(result.data.originalName, '天雷无妄');
    assert.equal(result.data.movingYao.position, 4);
    assert.equal(result.data.calculation.totalWithTime, base);
    const trigger = result.data.evidenceAnalysis.candidateTriggers[0];
    assert.deepEqual([trigger.kind, trigger.timeZhiIndex, trigger.base], ['方位数基数', timeZhiIndex, base]);
    assert.ok(result.prompt.text.includes(trigger.condition));
  }
});

test('玄空运盘与向盘同值，八运卯山酉向乾宫双九按祖绵口径记伏吟', () => {
  const plate = calculateXuanKongPlate(2005, '卯', '下卦');
  const fact = plate.combinations.find(({ evidence }) => evidence.rule === 'period-same-palace' && evidence.plate === 'water');
  assert.ok(fact?.evidence.rule === 'period-same-palace');
  assert.match(fact.evidence.source, /祖绵/);
  const qian = fact.evidence.matches.find(({ key }) => key === 'qian');
  assert.deepEqual([qian?.period, qian?.water], [9, 9]);
  assert.ok(plate.combinations.some(({ evidence }) => evidence.rule === 'same-palace' && evidence.plate === 'water'));
});

test('奇门动态扫描跳过 Apia 缺日，Kwajalein 正午重复仍保留日期事实', async () => {
  const timeZoneId = 'Pacific/Apia';
  const scan = (startDate: string, endDate: string) => calculateLifetime({
    birth: { ...birth, timeZoneId }, periodRange: { startDate, endDate },
  });
  const spanning = await scan('2011-12-29', '2011-12-31');
  assert.ok(spanning.dynamicFacts!.some(({ kind }) => kind === 'annual'));
  assert.ok(spanning.dynamicFacts!.some(({ kind, label }) => kind === 'calendar-note' && label.includes('2011-12-30')));
  assert.ok(spanning.dynamicFacts!.flatMap(({ dates }) => dates ?? []).every(({ date }) => date !== '2011-12-30'));
  for (const [startDate, endDate, hasAnnualFact] of [
    ['2011-12-29', '2011-12-29', true], ['2011-12-30', '2011-12-30', false], ['2011-12-30', '2011-12-31', true],
  ] as const) {
    const result = await scan(startDate, endDate);
    assert.equal(result.dynamicFacts!.some(({ kind }) => kind === 'annual'), hasAnnualFact);
  }
  const repeatZone = 'Pacific/Kwajalein';
  assert.equal(listCivilTimeCandidates({ year: 1969, month: 9, day: 30, hour: 12, minute: 0, second: 0, timeZoneId: repeatZone }).length, 2);
  const repeated = await calculateLifetime({
    birth: { ...birth, timeZoneId: repeatZone }, periodRange: { startDate: '1969-09-30', endDate: '1969-09-30' },
  });
  assert.ok(repeated.dynamicFacts!.some((fact) => fact.dates?.some((date) => date.date === '1969-09-30')));
});

test('周易十翼八卦筛选校验完整值，非法输入的错误路径定位到 trigram', async () => {
  for (const trigram of ['假', '坎陷', '乾坤卦', '卦']) {
    const result = zhouyiInput.safeParse({ query: { kind: 'wings', wing: '说卦', trigram } });
    assert.equal(result.success, false);
    assert.deepEqual(result.error!.issues[0].path, ['query', 'trigram']);
    assert.throws(() => searchWings({ trigram }), /trigram/);
  }
  const search = (trigram: string) => calculate('zhouyi', { query: { kind: 'wings', wing: '说卦', trigram } });
  const canonical = await search('兑');
  for (const alias of [' 兌卦 ', '澤卦', '☱']) assert.deepEqual((await search(alias)).data.items, canonical.data.items);
});

test('数字能量二段链夹数仅来自承接组，三段链涵盖第三组的零', async () => {
  const links = async (value: string) => analyzeMagneticChainRelations((await calculate('number-energy', { question, value })).data).remedyLinks;
  const withTailZero = (await links('21304'))[0];
  assert.deepEqual(withTailZero, (await links('2134'))[0]);
  assert.equal(withTailZero.spans, '21→13');
  assert.doesNotMatch(withTailZero.effect, /含 0/);
  assert.match((await links('21034'))[0].effect, /含 0/);
  const three = (await links('18207'))[0];
  assert.equal(three.endIndex, 3);
  assert.equal(three.pattern, '五鬼→生气→天医');
  assert.match(three.effect, /含 0/);
});

test('皇极、五运六气及六壬派生表与公共干支表一致，保留非法输入行为', () => {
  assert.deepEqual(huangji.EARTHLY_BRANCHES, EARTHLY_BRANCHES);
  assert.deepEqual(huangji.SIXTY_CYCLE, SIXTY_CYCLE);
  assert.deepEqual(wuyun.SIXTY_CYCLE, SIXTY_CYCLE);
  assert.deepEqual(GANZHI_RELATION_TABLES, legacyLiurenTables);
  assert.deepEqual(BAZI_RELATION_MAPPINGS.BASIC_MAPPINGS.STEM_WUXING, legacyLiurenTables.STEM_WUXING);
  for (const [source, target] of Object.entries(SHENG_MAP)) assert.equal(wuyun.isSheng(source, target), true);
  for (const [source, target] of Object.entries(KE_MAP)) assert.equal(wuyun.isKe(source, target), true);
  assert.equal(wuyun.isSheng('假', '火'), false);
  assert.equal(wuyun.isKe('木', '假'), false);
  assert.equal(wuyun.isSheng('', '火'), true);
  assert.equal(wuyun.isKe('木火', '土'), true);
  assert.throws(() => wuyun.assertValidGanZhi('甲丑', '年柱'), /年柱组合无效：甲丑/);
  assert.throws(() => getYiMa('假'), /地支无效：假/);
});
