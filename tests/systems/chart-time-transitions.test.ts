import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';
import { calculateFirdaria, calculateFirdariaTimeline } from '../../src/systems/astrology/firdaria';
import { classicalRulersAt } from '../../src/systems/astrology/dignities';
import { calculateBaziFortune, intersectBaziFortuneYear } from '../../src/systems/bazi/fortune';
import { calculateBaziPillars } from '../../src/systems/bazi/pillars';
import { getProlepticGregorianDaySixtyCycle, getSolarTermBoundaries } from '../../src/systems/calendar';
import { resolveDailyRange, getExactDayGanZhi } from '../../src/systems/daily-range';
import { buildDailyHoursTimeline } from '../../src/systems/fortune/timeline';
import { calculateFullHecan } from '../../src/systems/hecan/calculate';
import { calculateDecadalRange } from '../../src/systems/luck';
import { civilDateTimeToUtcTimestamp } from '../../src/systems/shared/civil-time';
import { civilDayHour } from '../../src/systems/shared/divination-clock';
import { julianDayToUtcIso } from '../../src/systems/shared/julian-day';

const currentTime = '2026-06-15T04:00:00Z';
const birth = { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } } as const;

test('真太阳时换算保留夏令时退一日，且 UTC+14 中央经线 -150° 不再误退两日', async () => {
  for (const [birth, longitude, shift] of [
    [{ year: 1991, month: 9, day: 14, hour: 0, minute: 30, second: 0, timeZoneId: 'Asia/Shanghai' }, 121.47, -1],
    [{ year: 2026, month: 2, day: 10, hour: 0, minute: 1, second: 0, timezone: 14 }, -150, -1],
    [{ year: 2026, month: 2, day: 10, hour: 0, minute: 1, second: 0, timezone: 14 }, -150.01, -1],
  ] as const) {
    const { data, prompt } = await calculate('calendar', {
      question: '真太阳跨日', currentTime, calendar: { kind: 'true-solar', birth, longitude },
    });
    assert.ok('dayChange' in data.result);
    assert.equal(data.result.dayChange, shift);
    assert.match(prompt.text, /退一日/);
  }
});

test('六爻零点换日时，东经 120 度的真太阳时和民用时在晚子时同日', async () => {
  const divinationTime = '2026-01-01T15:30:00Z';
  const liuyao = { method: 'manual', yaos: [7, 8, 7, 8, 7, 8], ziHourMode: '00:00' };
  const input = { question: '零点换日', currentTime: divinationTime, divinationTime };
  const civil = await calculate('liuyao', { ...input, liuyao });
  const solar = await calculate('liuyao', { ...input, liuyao: { ...liuyao, timeStandard: 'true-solar', longitude: 120 } });
  const day = getExactDayGanZhi(2026, 1, 1);
  for (const { data } of [civil, solar]) assert.partialDeepStrictEqual(data, { ganzhi: { day } });
});

test('外推格里历十月四日和五日连续，公元 50 年不映射为 1950 年', () => {
  const oct4 = civilDayHour({ year: 1582, month: 10, day: 4, hour: 12 });
  const oct5 = civilDayHour({ year: 1582, month: 10, day: 5, hour: 12 });
  assert.equal(oct4.day, getProlepticGregorianDaySixtyCycle({ year: 1582, month: 10, day: 4, hour: 12 }));
  assert.equal(oct5.day, getProlepticGregorianDaySixtyCycle({ year: 1582, month: 10, day: 5, hour: 12 }));
  const range50 = resolveDailyRange({ startDate: '0050-01-01', endDate: '0050-01-03' });
  assert.equal(range50.daysCount, 3);
  assert.equal(getExactDayGanZhi(50, 1, 1), getProlepticGregorianDaySixtyCycle({ year: 50, month: 1, day: 1, hour: 12 }));
});

test('节气查询拒绝公元零年，儒略日保留负年份', () => {
  assert.throws(() => getSolarTermBoundaries(civilDateTimeToUtcTimestamp({ year: 0, month: 6, day: 1 }, 0)));
  assert.match(julianDayToUtcIso(1720694.5), /^-0001-\d{2}-\d{2}T/);
});

test('八字按冬至换年时首个岁运区间从出生时刻起算', async () => {
  const b23 = await calculateBaziPillars({
    year: 2023, month: 12, day: 25, calendar: 'solar', timezone: 8, timeStandard: 'civil',
    clock: { kind: 'exact', hour: 12, minute: 0, second: 0 },
  }, 'male', { yearBoundary: 'dongzhi' });
  const f23 = calculateBaziFortune(b23, 'male');
  assert.ok(intersectBaziFortuneYear(2024, [f23], 'dongzhi')?.startTimestamp === b23.basis.utcTimestamp);
});

test('立春按民用日换年，双人合盘仅在共同有效年份取样', async () => {
  const person = { timezone: 8, year: 2024, month: 2, day: 4, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } };
  const { data, prompt } = await calculate('bazi-synastry', {
    question: 'civil-day 跨年检验', currentTime,
    person1: { ...person, gender: 'male' }, person2: { ...person, gender: 'female' },
    rules: { solarTermMode: 'civil-day' }, syncYears: { startYear: 2023, endYear: 2024 },
  });
  const rows = data.compatibility?.annualSync?.years;
  assert.ok(rows);
  assert.deepEqual(rows.map(row => 'yearGanZhi' in row ? [row.year, row.startTimestamp, row.endTimestamp, row.yearGanZhi] : [row.year, row.reason]), [
    [2023, '该流年与双方有效岁运没有共同时间区间。'],
    [2024, Date.parse('2024-02-04T04:00:00Z'), Date.parse('2025-02-02T16:00:00Z'), '甲辰'],
  ]);
  assert.match(prompt.text, /2023 年：[^\n]*没有共同时间区间/);
});

test('八字海外民用日换年按出生地计算小运虚岁', async () => {
  const bzSmall = await calculate('bazi', {
    question: '海外小运',
    gender: 'male',
    birth: { year: 2024, month: 2, day: 3, calendar: 'solar', timezone: -8, clock: { kind: 'exact', hour: 20, minute: 0, second: 0 } },
    rules: { solarTermMode: 'civil-day' },
    referenceTime: '2025-06-01T00:00:00Z',
    currentTime: '2025-06-01T00:00:00Z',
  });
  assert.equal(bzSmall.data.located?.smallFortune?.nominalAge, 3);
});

test('UTC+14 闰日完整范围保留第二步大运的最早和最晚起点', async () => {
  const start = Date.parse('2024-01-18T04:54:00Z');
  const end = Date.parse('2024-01-18T04:56:01Z');
  const source = { year: 2024, month: 1, day: 18, timezone: 14, clock: { kind: 'exact', hour: 18, minute: 54, second: 0 } } as const;
  const { monthCommander } = await calculateBaziPillars(source, 'male');
  const range = calculateDecadalRange([{ startTimestamp: start, endTimestamp: end, monthCommander }], 'male',
    { yearStem: '癸', monthPillar: '乙丑' });
  const { startTimestamp: minCycle2, latestStartTimestamp: maxCycle2 } = range.cycles[1]!;
  const samples = [];
  for (let t = start; t < end; t += 1000) {
    const chart = await calculateBaziPillars({ ...source, clock: { ...source.clock, minute: 54 + Math.floor((t - start) / 60000), second: t / 1000 % 60 } }, 'male');
    samples.push(calculateBaziFortune(chart, 'male').cycles[1]!.startTimestamp);
  }
  assert.equal(minCycle2, Math.min(...samples));
  assert.equal(maxCycle2, Math.max(...samples));
  assert.ok(minCycle2 <= Date.parse('2038-02-27T16:00:55Z'));
  assert.ok(maxCycle2 >= Date.parse('2038-02-28T15:58:54Z'));
});

test('上海夏令时交节日零点半和一点均按丙午月排盘', async () => {
  for (const [hour, minute] of [[0, 30], [1, 0]]) {
    const { data } = await calculate('bazi', {
      question: '夏令时月柱', gender: 'male', currentTime, rules: { solarTermMode: 'civil-day' },
      birth: { year: 1987, month: 7, day: 7, timeZoneId: 'Asia/Shanghai', clock: { kind: 'exact', hour, minute, second: 0 } },
    });
    assert.equal(data.chart?.pillars.month.ganZhi, '丙午');
  }
});

test('紫微合盘未知时辰候选沿用中州四化', async () => {
  const zwSyn = await calculate('ziwei-synastry', {
    question: '合盘测试',
    person1: {
      gender: 'male',
      candidateIndex: 0,
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' } },
      rules: { mutagenSchool: 'zhongzhou' },
    },
    person2: {
      gender: 'female',
      birth: { year: 1992, month: 8, day: 20, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 } },
      rules: { mutagenSchool: 'zhongzhou' },
    },
    currentTime: '2028-06-01T12:00:00+08:00',
  });
  assert.match(zwSyn.prompt.text, /第一人：[\s\S]*2028戊申[\s\S]*科太阳/);
});

for (const [question, rules, referenceTime, expected] of [
  ['2024年2月事业运如何？', { horoscopeDivide: 'exact' }, '2024-02-08T04:00:00Z', /02-04[\s\S]*大财帛[\s\S]*大疾厄/],
  ['2032年事业如何？', { horoscopeDivide: 'exact' }, '2024-02-08T04:00:00Z', /2032[\s\S]*落福德子(?!·岁限同宫)/],
  ['2024年5月事业运如何？', { ageDivide: 'birthday' }, '2024-05-15T04:00:00Z', /05-15[\s\S]*大夫妻/],
] as const) {
  test('紫微按节气或生日切换大限 · ' + question, async () => {
    const result = await calculate('ziwei', { birth, gender: 'male', question, rules, referenceTime, currentTime: referenceTime });
    assert.match(result.prompt.text, expected);
  });
}

test('纽约夏令时流月显示当地交节时刻', async () => {
  const zwNyDst = await calculate('ziwei', {
    question: '2026年5月工作如何？',
    gender: 'female',
    birth: { year: 1990, month: 1, day: 21, calendar: 'solar', timeZoneId: 'America/New_York', clock: { kind: 'exact', hour: 8, minute: 0, second: 0 } },
    rules: { horoscopeDivide: 'exact' },
    referenceTime: '2026-05-01T04:00:00Z',
    currentTime: '2026-05-01T04:00:00Z',
  });
  assert.match(zwNyDst.prompt.text, /05-05 07:48/);
});

test('生日换限前一天，紫微流年与八紫合参都按当前大限解读', async () => {
  const input = {
    gender: 'male', currentTime: '2034-04-14T04:00:00Z', question: '2034年事业如何？',
    birth: { ...birth, month: 4, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
  };
  const rules = { ageDivide: 'birthday' };
  const single = await calculate('ziwei', { ...input, rules, referenceTime: input.currentTime });
  assert.match(single.prompt.text, /2034[\s\S]*落官禄寅(?!·岁限同宫)/);
  const combined = await calculate('bazi-ziwei', { ...input, ziweiRules: rules });
  assert.match(combined.prompt.text, /35–44岁/);
});

test('命录真太阳时退入亥时，八字时柱与紫微命宫同步', async () => {
  const mlTrueSolar = await calculate('minglu', {
    question: '真太阳回跨',
    gender: 'male',
    birth: { year: 1990, month: 6, day: 22, calendar: 'solar', timezone: 8, clock: { kind: 'exact', hour: 23, minute: 10, second: 0 } },
    location: { longitude: 112.5, latitude: 30 },
    include: { ziwei: true },
    currentTime,
  });
  assert.match(mlTrueSolar.prompt.text, /八字时柱癸亥・紫微命宫未\[武曲·贪狼\]/);
});

test('命录与八紫合参以纽约冬令时确定基准日期', async () => {
  const input = {
    question: '合参冬令时',
    gender: 'female',
    birth: { year: 1990, month: 7, day: 15, calendar: 'solar', timeZoneId: 'America/New_York', clock: { kind: 'exact', hour: 14, minute: 30, second: 0 } },
    referenceTime: '2026-01-02T04:30:00Z',
    currentTime: '2026-01-02T04:30:00Z',
  };
  for (const method of ['minglu', 'bazi-ziwei'] as const) {
    const result = await calculate(method, { ...input, ...(method === 'minglu' ? { include: { ziwei: true } } : {}) });
    assert.match(result.prompt.text, /基准2026-01-01/, method);
  }
});

test('七政合参按上海夏令时出生和指定参考时间推小限', async () => {
  const hc1 = await calculateFullHecan({
    question: '合参七政与星盘',
    gender: 'male',
    birth: { year: 1990, month: 6, day: 22, calendar: 'solar', timeZoneId: 'Asia/Shanghai', clock: { kind: 'exact', hour: 23, minute: 10, second: 0 } },
    location: { latitude: 31.23, longitude: 121.47 },
    systems: ['qizheng', 'astrolabe'],
    referenceTime: '1992-06-22T14:30:00Z',
    currentTime: '1992-06-22T14:30:00Z',
  });
  const qzEntry = hc1.computedMap.qizheng?.result;
  assert.ok(qzEntry?.prompt);
  assert.match(qzEntry.prompt.text, /1992壬申\(1周岁·小限戌财帛/);
});

test('太乙真太阳时范围跨儒略历闰日保留两局', async () => {
  const tyRange = await calculate('taiyi', {
    question: '太乙范围',
    range: { start: '1500-02-28T23:00:00Z', end: '1500-03-01T00:30:00Z' },
    taiyi: { scope: 'hour', timeStandard: 'true-solar', longitude: 0 },
  });
  assert.match(tyRange.prompt.text, /48局[\s\S]*49局/);
});

test('奇门终身局只统计所选阶段内的驿马日', async () => {
  const qmStage = await calculate('qimen-lifetime', {
    question: '阶段3流日统计',
    gender: 'male',
    birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 },
    stagePolicy: { model: 'decadalGanzhi' },
    periodRange: { startDate: '2026-01-01', endDate: '2028-12-31' },
    prompt: { scope: 'stage', stageIndex: 3 },
    currentTime,
  });
  assert.match(qmStage.prompt.text, /2027年[^\n]*同本命驿马18日/);
});

test('晚子时与次日早子时的运势得分和评级一致', () => {
  const h1 = buildDailyHoursTimeline(2026, 6, 7);
  const h2 = buildDailyHoursTimeline(2026, 6, 8);
  const lateSlot = h1.find((h) => h.name === '晚子时')!;
  const earlySlot = h2.find((h) => h.name === '早子时')!;
  assert.equal(lateSlot.score, earlySlot.score);
  assert.equal(lateSlot.rating, earlySlot.rating);
});

test('多年度太阳返照在返照地保留所选宫制', async () => {
  const srMulti = await calculate('astrolabe', {
    question: '未来三年（2026、2027、2028年）的太阳返照是什么？',
    birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 2, latitude: 75, longitude: 20 },
    options: { houseSystem: 'placidus' },
    flow: {
      techniques: ['solar-return'],
      reference: { kind: 'instant', at: '2026-06-01T12:00:00Z' },
      solarReturnLocation: { latitude: 25, longitude: 121 },
    },
    currentTime: '2026-06-01T12:00:00Z',
  });
  assert.match(srMulti.prompt.text, /未来返照 2028[\s\S]*火星[^\n]*第2宫[\s\S]*土星[^\n]*第2宫/);
});

test('印占入宫时刻在日出前，月主和年主均为火星', async () => {
  const vedicSank = await calculate('vedic', {
    question: 'Sankranti 日出前日主',
    birth: { year: 1943, month: 4, day: 20, hour: 12, minute: 0, second: 0, timeZoneId: 'Asia/Shanghai', latitude: 39.47, longitude: 75.99 },
    currentTime,
  });
  assert.partialDeepStrictEqual(vedicSank.data.shadbala.sankrantiLords, { masa: 'mars', varsha: 'mars' });
});

test('上升点贴近宫界时七政命度不因舍入跳宫', async () => {
  const qzAsc = await calculate('qizheng', {
    question: 'ASC边界',
    birth: { year: 2000, month: 1, day: 1, hour: 12, minute: 0, second: 0, timezone: 0, latitude: 0, longitude: 17.453793939258702 },
    options: { mingGongMethod: 'ascendant' },
    currentTime,
  });
  assert.equal(qzAsc.data.mingDu.signBranch, '戌');
});

test('法达副限在公布的起限毫秒立即生效', () => {
  const tl = calculateFirdariaTimeline('2000-01-01T12:00:00.000Z', true);
  const venusSub = tl[0]!.subPeriods[1]!;
  assert.equal(calculateFirdaria('2000-01-01T12:00:00.000Z', venusSub.startUtcIso, true)?.subRuler, venusSub.ruler);
});

test('太阳接近 360 度时七政卯宫立命不跨宫', async () => {
  const qzMao = await calculate('qizheng', {
    question: '卯宫立命边界',
    birth: { year: 2001, month: 3, day: 20, hour: 13, minute: 30, second: 51, timezone: 0, latitude: 0, longitude: 0 },
    currentTime,
  });
  assert.ok(qzMao.data.mingDu.longitude > 119 && qzMao.data.mingDu.longitude < 121);
});

test('七政范围在岁星由逆转留时拆分', async () => {
  const qzRng = await calculate('qizheng-range', {
    question: '留逆拆分支',
    // 5% × 木星平速 0.0831 = 0.004155°/日。先舍入至四位会把换挡推迟 126 秒。
    birth: { year: 2025, month: 2, day: 3, hour: 4, minute: 36, second: 5, timezone: 0, latitude: 15, longitude: 50 },
    range: { start: '2025-02-03T04:36:05Z', end: '2025-02-03T04:36:07Z' },
    currentTime,
  });
  const states = qzRng.data.branches.map(({ first }) => {
    const jupiter = first.stars.find((star) => star.name === '岁星(木)');
    assert.ok(jupiter && 'motionState' in jupiter);
    assert.equal(jupiter.motionState, Math.abs(jupiter.speedDegPerDay!) <= 0.0831 * 0.05 ? '留' : '逆');
    return jupiter.motionState;
  });
  assert.deepEqual(states, ['逆', '留']);
});

test('传统接纳变化使相邻两秒的西占盘分属两支', async () => {
  const original = {
    question: '星盘接纳拆分支',
    birth: { year: 2000, month: 1, day: 2, hour: 3, minute: 22, second: 51, timezone: 0, latitude: 35, longitude: 0 },
    range: { start: '2000-01-02T03:22:51Z', end: '2000-01-02T03:22:53Z' },
    options: { termsMode: 'ptolemaic' },
    prompt: { schools: ['traditional'] },
  };
  // 校准后月亮跨过天蝎 21° 的首个整秒为 51，保留 51、52 及新临界两秒。
  const after = await calculate('astrolabe-range', original);
  assert.equal(after.data.branches.length, 1);
  const crossing = await calculate('astrolabe-range', {
    ...original, birth:{ ...original.birth, second:50 },
    range:{ start:'2000-01-02T03:22:50Z',end:'2000-01-02T03:22:52Z' },
  });
  assert.equal(crossing.data.branches.length, 2);
  const longitudes = crossing.data.branches.map(b => b.first.points.find(p => p.id === 'moon')!.longitude);
  assert.ok(longitudes[0] < 231 && longitudes[1] >= 231);
  assert.deepEqual(longitudes.map(lon => classicalRulersAt(lon, false, 'ptolemaic').term), ['jupiter','mercury']);
  assert.equal(crossing.data.branches[1].fingerprint, after.data.branches[0].fingerprint);
  assert.match(crossing.prompt.text, /托勒密界/);
});
