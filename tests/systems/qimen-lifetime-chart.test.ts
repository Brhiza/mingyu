import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateLifetime } from '../../src/systems/qimen/lifetime/chart';
import { generateQimen } from '../../src/systems/qimen/chart';
import { computeQimen } from '../../src/systems/qimen/compute';
import { buildTopicCandidates, lifetimeTopics } from '../../src/systems/qimen/lifetime/markers';
import { buildLifetimeStages, locateQimenLifetimeStage } from '../../src/systems/qimen/lifetime/stages';

test('本命时局与出生资料、主题宫和四种阶段模型组合', async () => {
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 };
  for (const model of ['pillarFourLimits', 'palaceWalk', 'fushiAlternating', 'decadalGanzhi'] as const) {
    const result = await calculateLifetime({ birth, gender: 'male', stagePolicy: { model }, topics: ['career', 'marriage'] });
    assert.equal(result.baseChart.ganzhi.year, '庚午');
    assert.equal(result.basis.birthTimestamp, Date.parse('1990-05-15T06:30:00Z'));
    assert.deepEqual(result.topicCandidates.map((t) => t.topic), ['career', 'marriage']);
    assert.ok(result.personalMarkers.some((m) => m.markerType === 'yearStem'));
    assert.equal(result.stages.length, model === 'pillarFourLimits' ? 4 : model === 'palaceWalk' ? 9 : model === 'fushiAlternating' ? 8 : 13);
    if (model === 'decadalGanzhi') assert.equal(result.basis.decadalLuck?.direction, 'forward');
  }
});

test('公历、农历、时区及真太阳时保留同一真实出生瞬时', async () => {
  const civil = await calculateLifetime({ birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 } });
  const lunar = await calculateLifetime({ birth: { year: 1990, month: 4, day: 21, hour: 14, minute: 30, second: 0, timezone: 8, calendar: 'lunar' } });
  const london = await calculateLifetime({ birth: { year: 1990, month: 5, day: 15, hour: 7, minute: 30, second: 0, timeZoneId: 'Europe/London' } });
  const solar = await calculateLifetime({ birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8, timeStandard: 'true-solar', longitude: 105 } });
  for (const result of [lunar, london, solar]) assert.equal(result.basis.birthTimestamp, civil.basis.birthTimestamp);
  assert.deepEqual(lunar.baseChart, civil.baseChart);
  assert.equal(london.baseChart.timezoneOffsetMinutes, 60);
  assert.equal(solar.baseChart.termReferenceTimestamp, civil.basis.birthTimestamp);
  assert.equal(solar.baseChart.timeContext?.longitude, 105);
});

test('真太阳时置闰按同一交节日计算时局和本命局的阴阳遁', async () => {
  const instant = new Date('1993-06-21T16:59:44+08:00');
  const settings = { juMethod: 'zhirun', timeStandard: 'true-solar', longitude: 75 } as const;
  const chart = await computeQimen(instant, settings);
  const { baseChart } = await calculateLifetime({
    juMethod: settings.juMethod,
    birth: { year: 1993, month: 6, day: 21, hour: 16, minute: 59, second: 44, timezone: 8,
      timeStandard: settings.timeStandard, longitude: settings.longitude },
  });
  assert.equal(chart.isYangDun, false);
  assert.equal(chart.juShu, 3);
  assert.equal(chart.timeInfo.juTerm, '夏至');
  assert.equal(chart.timeInfo.epoch, '中元');
  assert.equal(chart.timeInfo.isZhiRun, 'false');
  assert.equal(chart.termReferenceTimestamp, instant.getTime());
  assert.equal(chart.timestamp, baseChart.timestamp);
  assert.deepEqual(chart.timeInfo, baseChart.timeInfo);
  assert.deepEqual(chart.jiuGongGe, baseChart.jiuGongGe);
});

test('无效出生资料、夏令时歧义和缺少顺逆取法明确拒绝', async () => {
  const base = { year: 2024, month: 1, day: 1, hour: 12, minute: 0, second: 0 };
  await assert.rejects(() => calculateLifetime({ birth: { ...base, month: 2, day: 30 } }));
  await assert.rejects(() => calculateLifetime({ birth: { ...base, leapMonth: true } }));
  await assert.rejects(() => calculateLifetime({ birth: { ...base, timeStandard: 'true-solar' } }));
  await assert.rejects(() => calculateLifetime({ birth: base, stagePolicy: { model: 'decadalGanzhi' } }));
  await assert.rejects(() => calculateLifetime({ birth: base, topics: ['unknown' as any] }));
  await assert.rejects(() => calculateLifetime({ birth: { ...base, month: 11, day: 3, hour: 1, minute: 30, timeZoneId: 'America/New_York' } }));
  await assert.rejects(() => calculateLifetime({ birth: { ...base, month: 3, day: 10, hour: 2, minute: 30, timeZoneId: 'America/New_York' } }));
});

test('筛选主题不改变宫位；性别未知时保留两种婚恋取法', () => {
  const chart = generateQimen(new Date('1990-05-15T04:00:00Z'));
  const all = buildTopicCandidates(chart);
  assert.deepEqual(all.map((item) => item.topic), [...lifetimeTopics]);
  assert.deepEqual(buildTopicCandidates(chart, undefined, ['career', 'marriage']), all.filter((item) => ['career', 'marriage'].includes(item.topic)));
  const unknown = all.find((item) => item.topic === 'marriage')!;
  const male = buildTopicCandidates(chart, 'male').find((item) => item.topic === 'marriage')!;
  const female = buildTopicCandidates(chart, 'female').find((item) => item.topic === 'marriage')!;
  for (const palace of [...male.primaryPalaces, ...female.primaryPalaces]) assert.ok(unknown.primaryPalaces.includes(palace));
  assert.deepEqual(unknown.alternatives, [
    { rule: 'male', primaryPalaces: male.primaryPalaces, secondaryPalaces: male.secondaryPalaces },
    { rule: 'female', primaryPalaces: female.primaryPalaces, secondaryPalaces: female.secondaryPalaces },
  ]);
  assert.match(unknown.basis, /未指定性别/);
});

test('空天盘干不虚构六亲宫位', () => {
  const chart = generateQimen(new Date('2024-01-01T00:00:00Z'), 'zhuanpan');
  const center = chart.jiuGongGe.find((item) => item.gong === 5)!;
  assert.equal(center.tianPan.stem, '');
  const candidates = buildTopicCandidates(chart, 'male');
  assert.ok(candidates.every((item) => !item.primaryPalaces.includes(5)));
});

const civil = (year: number, month: number, day: number) => ({ year, month, day, hour: 12, minute: 0, second: 0 });

test('闰日周年、末限和不同锚点均有正确的包含式日期边界', () => {
  const chart = generateQimen(new Date('2020-02-29T04:00:00Z'));
  const stages = buildLifetimeStages(chart, { birthCivilDate: civil(2020, 2, 29), timezone: 8, gender: 'male', policy: { model: 'palaceWalk' } });
  assert.deepEqual(stages.slice(0, 3).map((s) => [s.calendarStart, s.calendarEnd]), [['2020-02-29', '2030-02-27'], ['2030-02-28', '2040-02-28'], ['2040-02-29', '2050-02-27']]);
  assert.equal(stages[8].dominantPalaces[0].palace, stages[0].dominantPalaces[0].palace);
  assert.match(stages[0].limitations[0], /八宫循环/);
  const four = buildLifetimeStages(chart, { birthCivilDate: civil(2020, 2, 29), policy: { model: 'pillarFourLimits' } });
  assert.equal(four[3].calendarEnd, '2101-02-27');
  const input = { birthCivilDate: civil(2026, 6, 15), gender: 'male' as const, policy: { model: 'palaceWalk' as const, anchorRule: 'solarTermBoundary' as const } };
  assert.equal(buildLifetimeStages(chart, { ...input, timezone: 8 })[0].calendarStart, '2026-02-04');
  assert.equal(buildLifetimeStages(chart, { ...input, timezone: -6 })[0].calendarStart, '2026-02-03');
  assert.equal(buildLifetimeStages(chart, { ...input, timeZoneId: 'America/Chicago' })[0].calendarStart, '2026-02-03');
  assert.equal(buildLifetimeStages(chart, { ...input, birthCivilDate: civil(2025, 6, 15), policy: { ...input.policy, anchorRule: 'lunarNewYear' } })[0].calendarStart, '2025-01-29');
});

test('不完整、冲突和不支持的运限参数被拒绝', () => {
  const chart = generateQimen(new Date('2024-01-01T00:00:00Z'));
  const birthCivilDate = civil(2024, 1, 1);
  assert.throws(() => buildLifetimeStages(chart, { birthCivilDate, policy: { model: 'palaceWalk' } }), /性别/);
  for (const yearsPerStage of [0, -1, 1.5, Number.NaN, Infinity, 101]) assert.throws(() => buildLifetimeStages(chart, { birthCivilDate, gender: 'male', policy: { model: 'palaceWalk', yearsPerStage } }));
  assert.throws(() => buildLifetimeStages(chart, { birthCivilDate, policy: { model: 'pillarFourLimits', yearsPerStage: 10 } }));
  assert.throws(() => buildLifetimeStages(chart, { birthCivilDate: civil(2024, 2, 30), policy: { model: 'pillarFourLimits' } }));
  assert.throws(() => buildLifetimeStages(chart, { birthCivilDate: { ...civil(2024, 3, 10), hour: 2, minute: 30 }, timeZoneId: 'America/New_York', policy: { model: 'pillarFourLimits' } }), /不存在/);
  assert.throws(() => buildLifetimeStages(chart, { birthCivilDate: { ...civil(2024, 11, 3), hour: 1, minute: 30 }, timeZoneId: 'America/New_York', policy: { model: 'pillarFourLimits' } }), /歧义/);
  const resolved = buildLifetimeStages(chart, { birthCivilDate: { ...civil(2024, 11, 3), hour: 1, minute: 30 }, timeZoneId: 'America/New_York', timezone: -4, policy: { model: 'pillarFourLimits' } });
  assert.equal(resolved[0].calendarStart, '2024-11-03');
});

test('P0 #5: 农历新年与立春锚点在年初出生时回溯到真实所属年份，并按目标年实际节点划分阶段', async () => {
  // 1995-01-15 在 1995 年春节 (1995-01-31) 与立春 (1995-02-04) 之前，实际属于 1994 农历年/立春年
  const birth = { year: 1995, month: 1, day: 15, hour: 12, minute: 0, second: 0, timezone: 8 };
  const lunarRes = await calculateLifetime({
    birth,
    gender: 'male',
    stagePolicy: { model: 'pillarFourLimits', anchorRule: 'lunarNewYear' },
  });
  assert.equal(lunarRes.stages[0].calendarStart, '1994-02-10');
  // 阶段0为 0-16 岁，下一边界应为 1994+17=2011 年实际春节 (2011-02-03)，而非公历周年 2011-02-10
  assert.equal(lunarRes.stages[0].calendarEnd, '2011-02-02');
  assert.equal(lunarRes.stages[1].calendarStart, '2011-02-03');
  assert.equal(locateQimenLifetimeStage(lunarRes, lunarRes.basis.birthTimestamp)?.stageIndex, 0);

  const lichunRes = await calculateLifetime({
    birth,
    gender: 'male',
    stagePolicy: { model: 'palaceWalk', anchorRule: 'solarTermBoundary', yearsPerStage: 9 },
  });
  assert.equal(lichunRes.stages[0].calendarStart, '1994-02-04');
  // 1994 + 27 = 2021 年立春在东八区为 2021-02-03（与 1994-02-04 不同），验证按目标年实际立春切换
  assert.equal(lichunRes.stages[2].calendarEnd, '2021-02-02');
  assert.equal(lichunRes.stages[3].calendarStart, '2021-02-03');
  assert.equal(locateQimenLifetimeStage(lichunRes, lichunRes.basis.birthTimestamp)?.stageIndex, 0);
});

test('P2 #25: 奇门主题候选摘要在主宫含天禽寄宫时包含随行星与随行干', () => {
  const chart = generateQimen(new Date('1990-05-15T06:30:00Z'));
  const companionPalace = chart.jiuGongGe.find((p) => p.tianPan.companionStem && p.tianPan.companionStar);
  assert.ok(companionPalace, '转盘奇门应存在天禽寄宫');
  const candidates = buildTopicCandidates(chart, 'male');
  const matched = candidates.find((c) => c.primaryPalaces.includes(companionPalace.gong));
  assert.ok(matched, '应有主题以寄宫为主宫');
  const summaryLine = matched.patternSummary.find((line) => line.startsWith(`${companionPalace.name}:`));
  assert.ok(summaryLine);
  assert.ok(summaryLine.includes(companionPalace.tianPan.companionStar!), `应含随行星：${summaryLine}`);
  assert.ok(summaryLine.includes(`寄${companionPalace.tianPan.companionStem!}`), `应含随行干：${summaryLine}`);
});
