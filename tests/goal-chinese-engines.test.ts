import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { SolarTerm } from 'tyme4ts';
import { calculate, reprompt } from '../src/core';
import { packRepromptToken } from '../src/compact';
import { inferFortuneScope } from '../src/router-model/fortune-scope';
import { browserStaticDataset, parseStaticDataset, type StaticDatasetName } from '../src/static-data';
import { trueSolarTime } from '../src/systems/astronomy/true-solar';
import { ensureClimateRulesLoaded } from '../src/systems/bazi/climate';
import { getFlowDayHours, getFlowMonthDays } from '../src/systems/bazi/flow-calendar';
import { getDivinationTime } from '../src/systems/calendar';
import { localStaticDataset } from '../src/systems/static-data-local';
import { calculateWuyunLiuqi } from '../src/systems/wuyun/index';

test('命录旧历法 d2 摘要可验证，追问使用当前历法并拒绝篡改', async () => {
  // Fixed digests from full calculations with the historical calendar parsers.
  const archives = [
    ['pre-v22 公历', '看公历2026年5月15日运势', 'LF9tQSjycJZ_pv7mMYSg3v7QfnuhH_YjtLK6spvUV6I', /5\/14戊子｜5\/15己丑｜5\/16庚寅/u],
    ['pre-v22 农历', '看农历2026年5月15日运势', 'IOuoBzZJ4RRubKk-QV5kXQjQXY8LloHXHGto8ne2nIM', /6\/29甲戌/u],
    ['pre-v23 农历', '看农历2026年5月15日运势', '1OY4R09HNJZrkw_tnlDlEhauXFSU8RUaKx6IeuyTDTw', /6\/29甲戌/u],
  ] as const;
  const method = 'minglu';
  const currentTime = '2026-06-15T04:00:00.000Z';
  const promptOptions = { detailMode: 'full' as const };
  const input = {
    birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 },
    gender: 'male' as const,
    location: { latitude: 39.9, longitude: 116.4 },
    include: { all: true },
  };
  const prefix = 'mingyu:v2:d2:';
  const encode = (recipe: object) => `${prefix}${deflateRawSync(JSON.stringify(recipe)).toString('base64url')}`;
  const rejectAddedInputFields = async (recipe: { input: object }, question: string, label: string) => {
    for (const [field, value] of Object.entries({
      currentTime: 0,
      question: 'tampered',
      outputLanguage: 'en',
      prompt: { detailMode: 'compact' },
      unknownField: true,
    })) {
      const tampered = { ...recipe, input: { ...recipe.input, [field]: value } };
      await assert.rejects(reprompt({ repromptToken: encode(tampered), question }),
        { code: 'REPROMPT_TOKEN_INVALID' }, `${label}: input.${field}`);
    }
  };

  for (const [archive, question, digest, currentDays] of archives) {
    const recipe = {
      version: '2.0.0', method, currentTime, promptOptions, snapshotQuestion: question, input, rebuildVersion: 2,
      staticDataVersion: '81d86a299938d6bf7ac4980e6457f9f4a224d4ba7b3e8320b53b3d5dfd380872',
      digest,
    };
    // Replay before calculating the current prompt so the first archive exercises a cold replay.
    const replay = await reprompt({ repromptToken: encode(recipe), question });
    const current = await calculate(method, { ...input, currentTime, question, prompt: promptOptions });
    assert.match(replay.prompt.text, currentDays, archive);
    assert.equal(replay.prompt.text, current.prompt.text, archive);
    for (const tampered of [
      { ...recipe, digest: `${digest[0] === 'A' ? 'B' : 'A'}${digest.slice(1)}` },
      { ...recipe, snapshotQuestion: `${question}吗` },
      { ...recipe, input: { ...input, birth: { ...input.birth, day: 16 } } },
    ]) {
      await assert.rejects(reprompt({ repromptToken: encode(tampered), question }), /重建盘面与原盘摘要不一致/u, archive);
    }
    await rejectAddedInputFields(recipe, question, archive);
  }

  const question = archives[0][1];
  const current = await calculate(method, { ...input, currentTime, question, prompt: promptOptions });
  const repromptToken = await packRepromptToken(current);
  assert.ok(repromptToken.startsWith(prefix));
  assert.equal((await reprompt({ repromptToken, question })).prompt.text, current.prompt.text);
  const recipe = JSON.parse(inflateRawSync(Buffer.from(repromptToken.slice(prefix.length), 'base64url')).toString());
  await rejectAddedInputFields(recipe, question, '当前令牌');
});

const question = '我的事业和未来大运如何？';
const currentTime = '2025-01-10T13:00:00+08:00';
const iso = (ts: number) => new Date(ts).toISOString();
const manual = { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] };

test('六爻范围与单点使用同一真太阳时口径，交节按真实瞬时', async () => {
  const settings = { ...manual, timeStandard: 'true-solar', longitude: 90 };
  const start = '2024-02-09T16:30:00+08:00';
  const end = '2024-02-09T18:30:00+08:00';
  const single = await calculate('liuyao', { question, currentTime, divinationTime: start, liuyao: settings });
  assert.equal(single.data.ganzhi.hour, '己未');
  for (const timezoneOffsetMinutes of [480, 345, 330]) {
    const liuyao = { ...settings, timezoneOffsetMinutes };
    const range = await calculate('liuyao', { question, currentTime, range: { start, end }, liuyao });
    const branches = range.data.branches;
    assert.equal(branches[0].startTimestamp, Date.parse(start));
    assert.equal(branches.at(-1).endTimestamp, Date.parse(end));
    assert.equal(branches[0].data.ganzhi.hour, '己未');
    for (const branch of branches) {
      for (const timestamp of [branch.startTimestamp, branch.endTimestamp - 1000]) {
        const point = await calculate('liuyao', { question, currentTime, divinationTime: iso(timestamp), liuyao });
        assert.deepEqual(point.data.ganzhi, branch.data.ganzhi);
        assert.deepEqual(point.data.yaoArray, branch.data.yaoArray);
      }
    }
    assert.match((await reprompt({ method: 'liuyao', result: range, question })).prompt.text, /真太阳时/);
  }
  const boundary = Date.parse('2024-02-04T16:27:07+08:00');
  const cross = await calculate('liuyao', { question, currentTime, liuyao: settings, range: { start: iso(boundary - 1000), end: iso(boundary + 1000) } });
  assert.deepEqual(cross.data.branches.map((branch: any) => branch.data.ganzhi.month), ['乙丑', '丙寅']);
  assert.equal(cross.data.branches[1].startTimestamp, boundary);
});

test('奇门瞬时大运在交运秒切换，日期级阶段在出生地零点切换', async () => {
  const birth = { year: 1990, month: 6, day: 16, hour: 15, minute: 30, second: 0, timezone: 8 };
  const input = { question, birth, gender: 'male', stagePolicy: { model: 'decadalGanzhi' } };
  const first = Date.parse('1997-06-24T04:26:00+08:00');
  const before = await calculate('qimen-lifetime', { ...input, currentTime: iso(first - 1000) });
  const after = await calculate('qimen-lifetime', { ...input, currentTime: iso(first) });
  assert.equal(before.data.basis.decadalLuck.startDateTime, '1997-06-24T04:26:00+08:00');
  assert.match(before.prompt.text, /童限·起运前\(0-7·当前\)/);
  assert.match(after.prompt.text, /第1步·癸未\(7-17·当前\)/);

  const local = { ...input, birth: { ...birth, timezone: -4, timeZoneId: 'America/New_York' }, stagePolicy: { model: 'palaceWalk', yearsPerStage: 10 } };
  const beforeDate = await calculate('qimen-lifetime', { ...local, currentTime: '2000-06-16T03:59:59Z' });
  const afterDate = await calculate('qimen-lifetime', { ...local, currentTime: '2000-06-16T04:00:00Z' });
  assert.equal(beforeDate.data.stages[1].calendarStart, '2000-06-16');
  assert.match(beforeDate.prompt.text, /阶段：[^｜]+\(0-9·当前\)/);
  assert.match(afterDate.prompt.text, /阶段：[^｜]+\(0-9\)｜[^｜]+\(10-19·当前\)/);
});

test('奇门终身局以洛杉矶后天的年份起算，保留流日窗口及两种追问回放', async () => {
  const method = 'qimen-lifetime';
  const question = '后天运势';
  const result = await calculate(method, {
    question, currentTime: '2025-12-31T02:00:00Z', gender: 'male',
    birth: { year: 1990, month: 6, day: 16, hour: 15, minute: 30, second: 0, timeZoneId: 'America/Los_Angeles' },
  });
  const repromptToken = await packRepromptToken(result);
  assert.match(repromptToken, /^mingyu:v2:d1:/);
  for (const replay of [
    result,
    await reprompt({ method, result: JSON.parse(JSON.stringify(result)), question }),
    await reprompt({ repromptToken, question }),
  ]) {
    const annualLine = replay.prompt.text.split('\n').find((line) => line.startsWith('流年：'));
    assert.deepEqual(annualLine?.match(/\d{4}/g), ['2026', '2027'], annualLine);
  }

  const reference = { year: 2025, month: 12, day: 30 };
  const scope = inferFortuneScope(question, undefined, reference);
  assert.deepEqual(scope.dates, [
    { year: 2025, month: 12, day: 31 }, { year: 2026, month: 1, day: 1 },
    { year: 2026, month: 1, day: 2 }, { year: 2026, month: 1, day: 3 },
  ]);
  assert.deepEqual(scope.anchorDate, { year: 2026, month: 1, day: 1 });
  assert.deepEqual(inferFortuneScope('大后天运势', undefined, reference).anchorDate, { year: 2026, month: 1, day: 2 });
  assert.deepEqual(inferFortuneScope('下周三运势', undefined, reference).anchorDate, { year: 2026, month: 1, day: 7 });
});

test('岁运推断区分带历法前缀的出生日期与推运日期', () => {
  const reference = { year: 2026, month: 6, day: 15 };
  for (const question of [
    '公历1990年5月15日出生今年运势',
    '阳历1992年3月8日今年运势',
    '农历2014年5月15日生人，今年运势',
    '生于阴历2014年5月15日，今年运势',
    '公历 2024-05-15T19:00:00-07:00 出生，今年运势',
    '出生日期：公历2014年5月15日，想看今年运势',
    '公历2014年5月15日上午9点出生，想看今年运势',
    '农历五月初五巳时出生，今年运势',
  ]) {
    const scope = inferFortuneScope(question, undefined, reference);
    assert.equal(scope.focus, 'short-term', question);
    assert.equal(scope.years[0], 2026, question);
    assert.deepEqual(scope.explicitYears, [], question);
    assert.deepEqual(scope.dates, [], question);
  }
  for (const year of [2012, 2014]) {
    assert.deepEqual(
      inferFortuneScope('看阳历' + year + '年5月15日运势', undefined, reference).anchorDate,
      { year, month: 5, day: 15 },
    );
  }
});

test('岁运推断按公历日期锚定明示、相对年份和无年份的农历目标', () => {
  const reference = { year: 2026, month: 6, day: 15 };
  for (const [question, year, month, day] of [
    ['看农历2026年5月15日运势', 2026, 6, 29],
    ['看阴历2026年5月15日运势', 2026, 6, 29],
    ['看农历5月15日运势', 2026, 6, 29],
    ['看农历五月初五运势', 2026, 6, 19],
    ['看农历正月十五运势', 2027, 2, 20],
    ['看明年农历五月十五运势', 2027, 6, 19],
    ['看农历2025年闰6月1日运势', 2025, 7, 25],
  ] as const) {
    const scope = inferFortuneScope(question, undefined, reference);
    assert.equal(scope.focus, 'explicit-dates', question);
    assert.deepEqual(scope.anchorDate, { year, month, day }, question);
  }
  for (const question of ['看农历2026年2月30日运势', '看阴历2026年闰5月15日运势']) {
    const scope = inferFortuneScope(question, undefined, reference);
    assert.deepEqual(scope.dates, [], question);
    assert.deepEqual(scope.explicitYears, [], question);
  }
});

const ziweiBirth = { year: 2024, month: 1, day: 1, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 };
const ziweiInput = { question, currentTime, birth: ziweiBirth, gender: 'male', includeTimeline: true };

test('紫微时间线从实际童限或大限区间取年', async () => {
  const child = await calculate('ziwei', { ...ziweiInput, referenceTime: currentTime });
  assert.equal(child.data.reference.layers.age.nominalAge, 2);
  assert.equal(child.data.reference.layers.decadal.name, '童限');
  assert.deepEqual(child.data.reference.decadalPeriod, { kind: 'childhood', range: [1, 5] });
  assert.deepEqual(child.data.reference.yearlyTimeline.map((year: any) => year.age), [1, 2, 3, 4, 5]);
  assert.match(child.prompt.text, /当前童限流年时间线/);
  assert.match(child.prompt.text, /2024年（虚岁2，当前）甲辰/);
  const adult = await calculate('ziwei', { ...ziweiInput, referenceTime: '2151-03-01T13:00:00+08:00' });
  const { decadalPeriod, yearlyTimeline } = adult.data.reference;
  assert.equal(decadalPeriod.kind, 'decadal');
  assert.equal(yearlyTimeline[0].age, decadalPeriod.range[0]);
  assert.equal(yearlyTimeline.at(-1).age, decadalPeriod.range[1]);
  assert.equal(yearlyTimeline.length, 10);
  assert.ok(yearlyTimeline[0].age > 120);
});

test('紫微交节流月与农历闰月分别标注', async () => {
  const exact = await calculate('ziwei', { ...ziweiInput, rules: { horoscopeDivide: 'exact' }, referenceTime: '2024-02-05T12:00:00+08:00' });
  assert.equal(exact.data.reference.monthLabel, '节气寅月');
  assert.equal(exact.data.reference.monthlyTimeline[0].solarTermMonth, 1);
  assert.match(exact.prompt.text, /节气寅月（丙寅）/);
  assert.doesNotMatch(exact.prompt.text, /农历1月（丙寅）/);
  for (const [leapMonthMode, expected] of [['same', ['乙卯']], ['next', ['丙辰']], ['split-15', ['乙卯', '丙辰']]] as const) {
    const normal = await calculate('ziwei', { ...ziweiInput, birth: { ...ziweiBirth, year: 2000 },
      rules: { horoscopeDivide: 'normal', leapMonthMode }, referenceTime: '2023-04-09T12:00:00+08:00' });
    const leap = normal.data.reference.monthlyTimeline.filter((item: any) => item.isLeapMonth);
    assert.deepEqual(leap.map((item: any) => item.heavenlyStem + item.earthlyBranch), [...expected]);
    assert.match(normal.prompt.text, /农历闰2月/);
    if (leapMonthMode === 'split-15') {
      assert.deepEqual(leap.map((item: any) => item.monthLabel), ['农历闰2月（初一至十五）', '农历闰2月（十六至月末）']);
      assert.equal(normal.data.reference.monthLabel, leap[1].monthLabel);
      assert.equal(normal.data.reference.layers.monthly.index, leap[1].index);
    }
  }
});

test('八字流日及流时用半开区间表达立春和晚子时', () => {
  const jie = Date.parse('2024-02-04T16:27:07+08:00');
  const before = getFlowMonthDays(2023, 11).at(-1)!;
  const after = getFlowMonthDays(2024, 0)[0];
  assert.equal(before.key, '2024-02-04');
  assert.equal(after.key, before.key);
  assert.equal(before.monthOverlap.endTimestamp, jie);
  assert.equal(after.monthOverlap.startTimestamp, jie);
  assert.deepEqual(after.segments.map(({ dayGanZhi, monthGanZhi }) => [dayGanZhi, monthGanZhi]), [
    ['戊戌', '乙丑'], ['戊戌', '丙寅'], ['己亥', '丙寅'],
  ]);
  const hours = getFlowDayHours(after);
  assert.deepEqual(hours[8].segments?.map((item) => item.monthGanZhi), ['乙丑', '丙寅']);
  assert.equal(hours[8].segments?.[0].endTimestamp, jie);
  assert.equal(hours[0].ganZhi, '壬子');
  assert.deepEqual([hours[12].range, hours[12].dayGanZhi, hours[12].ganZhi], ['23-24', '己亥', '甲子']);
  for (const hour of hours) for (const segment of hour.segments ?? []) {
    for (const ts of [segment.startTimestamp, segment.endTimestamp - 1000]) {
      const actual = getDivinationTime(new Date(ts)).ganzhi;
      assert.deepEqual([hour.ganZhi, segment.dayGanZhi, segment.monthGanZhi], [actual.hour, actual.day, actual.month]);
    }
  }
});

test('小六壬农历与日柱同换日，晚子时干及追问设置可核验', async () => {
  const base = { question, currentTime, divinationTime: '2024-02-09T23:15:00+08:00' };
  const midnight = await calculate('xiaoliuren', { ...base, xiaoliuren: { ziHourMode: '00:00' } });
  const lateZi = await calculate('xiaoliuren', { ...base, xiaoliuren: { ziHourMode: '23:00' } });
  const newDay = await calculate('xiaoliuren', { ...base, divinationTime: '2024-02-10T00:00:00+08:00' });
  assert.deepEqual([midnight.data.lunarMonth, midnight.data.lunarDay, midnight.data.ganzhi.day, midnight.data.ganzhi.hour], [12, 30, '癸卯', '甲子']);
  for (const result of [lateZi, newDay]) assert.deepEqual([result.data.lunarMonth, result.data.lunarDay, result.data.ganzhi.day, result.data.ganzhi.hour], [1, 1, '甲辰', '甲子']);
  const corrected = await calculate('xiaoliuren', { ...base, divinationTime: '2024-02-10T00:05:00+08:00',
    xiaoliuren: { timeStandard: 'true-solar', longitude: 120, ziHourMode: '00:00' } });
  assert.deepEqual([corrected.data.lunarDay, corrected.data.ganzhi.day, corrected.data.ganzhi.hour], [30, '癸卯', '甲子']);
  assert.match((await reprompt({ method: 'xiaoliuren', result: midnight, question })).prompt.text, /晚子时干按次日日干起子/);
  for (const settings of [{ leapMonthMode: 'typo' }, { ziHourMode: '' }, { numbers: [0, 1, 2] }]) {
    const invalid = { ...midnight, data: { ...midnight.data, ...settings } };
    await assert.rejects(reprompt({ method: 'xiaoliuren', result: invalid, question }));
  }
});

test('静态调候拒绝空表、坏字段和重复规则，失败后重试可缓存有效数据', async (t) => {
  const good = await ensureClimateRulesLoaded();
  assert.equal(good.length, 362);
  for (const invalid of [[], [{}], [{ ...good[0], months: '子' }], [{ ...good[0], policy: { mode: 'conditional' } }], [good[0], good[0]]]) {
    await assert.rejects(parseStaticDataset(Response.json(invalid), 'bazi-climate-rules'), /格式无效/);
    await assert.rejects(ensureClimateRulesLoaded(async () => invalid), /格式无效/);
  }
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async () => Response.json(++attempts <= 2 ? [] : [good[0]]));
  await assert.rejects(browserStaticDataset('bazi-climate-rules'), /格式无效/);
  const loaded = await browserStaticDataset('bazi-climate-rules');
  assert.equal(await browserStaticDataset('bazi-climate-rules'), loaded);
  assert.equal(attempts, 3);
  for (const name of ['yilin', 'zhuge-signs', 'ssgw-data', 'bazi-climate-rules', 'bazi-climate-details', 'zhouyi-texts', 'zhouyi-wings'] as const satisfies readonly StaticDatasetName[]) {
    const dataset = await localStaticDataset(name);
    assert.deepEqual(await parseStaticDataset(Response.json(dataset), name), dataset);
    await assert.rejects(parseStaticDataset(Response.json(Array.isArray(dataset) ? [] : {}), name), /格式无效/);
  }
});

test('五运按年干报告客运太少与直替法的实际分歧步序', async () => {
  for (const [year, divergent] of [[2024, [4, 5]], [2025, [3, 4, 5]], [2026, [2, 3, 4, 5]], [2027, []], [2028, [5]],
    [2029, [4, 5]], [2030, [3, 4, 5]], [2031, [2, 3, 4, 5]], [2032, []], [2033, [5]]] as const) {
    const chart = calculateWuyunLiuqi({ year });
    assert.deepEqual(chart.guestMovementDivergentSteps, [...divergent]);
    assert.equal(chart.movementSteps[0].guestMovement.toneStrength, chart.annualMovement.toneStrength);
  }
  const result = await calculate('wuyun-liuqi', { question, currentTime, wuyun: { year: 2025 } });
  assert.match(result.prompt.text, /第3、4、5运太少不同/);
});

function solarTermTimestamp(year: number, index: number) {
  const term = SolarTerm.fromIndex(year, index).getJulianDay().getSolarTime();
  return Date.UTC(term.getYear(), term.getMonth() - 1, term.getDay(), term.getHour() - 8, term.getMinute(), term.getSecond());
}

test('太乙时计在实际二至起直门，其后每三十时辰轮转', async () => {
  for (const [year, index, gates] of [
    [2025, 0, ['开门', '生门', '惊门', '休门']],
    [2024, 12, ['杜门', '死门', '伤门', '景门']],
  ] as const) {
    const start = solarTermTimestamp(year, index);
    const point = (timestamp: number, settings = {}) => calculate('taiyi', { question, currentTime, taiyi: { scope: 'hour', date: iso(timestamp), ...settings } });
    const before = await point(start - 1000);
    const origin = await point(start);
    assert.notEqual(before.data.chart.yinYang, origin.data.chart.yinYang);
    assert.equal(origin.data.chart.hourDirectGate.startTimestamp, start);
    assert.equal(origin.data.chart.hourDirectGate.accumulatedHours, 1);
    assert.equal(origin.data.chart.hourDirectGate.gate, gates[0]);
    assert.match(origin.prompt.text, new RegExp(`${gates[0]}直使`));
    const firstClock = Math.floor((start + 3_600_000) / 7_200_000) * 7_200_000 - 3_600_000;
    for (let i = 1; i <= 4; i++) {
      const cut = firstClock + i * 30 * 7_200_000;
      const prior = await point(cut - 1000);
      const next = await point(cut);
      assert.equal(prior.data.chart.hourDirectGate.gate, gates[i - 1]);
      assert.equal(prior.data.chart.hourDirectGate.hourInGate, 30);
      assert.equal(next.data.chart.hourDirectGate.gate, gates[i % 4]);
      assert.equal(next.data.chart.hourDirectGate.hourInGate, 1);
    }
    const corrected = await point(start, { timeStandard: 'true-solar', longitude: 30 });
    assert.equal(corrected.data.chart.hourDirectGate.startTimestamp, start);
    assert.equal(corrected.data.chart.hourDirectGate.accumulatedHours, 1);
    assert.notEqual(trueSolarTime(new Date(start), 30).effectiveTimestamp, start);
  }
  const earliest = await calculate('taiyi', { question, currentTime, taiyi: { scope: 'hour', date: '0001-02-04T04:00:00Z' } });
  assert.equal(earliest.data.chart.hourDirectGate.solstice, '冬至');
  assert.ok(earliest.data.chart.hourDirectGate.accumulatedHours > 0);
  const other = await calculate('taiyi', { question, currentTime, taiyi: { scope: 'day', date: currentTime } });
  assert.equal(other.data.chart.hourDirectGate, undefined);
});

test('六爻逐伏神给出可用、待时与难出裁决，并复算追问证据', async () => {
  for (const [yaos, verdict, pending] of [
    [[7, 7, 7, 8, 8, 7], '有用', undefined],
    [[7, 8, 8, 8, 8, 8], '待时出用', '待伏神出空、填实或冲实'],
    [[8, 8, 7, 8, 8, 8], '难出或无用', '待伏神得日月或有效动爻生扶'],
  ] as const) {
    const result = await calculate('liuyao', { question, currentTime, divinationTime: '2024-02-01T12:00:00+08:00', liuyao: { method: 'manual', yaos } });
    const rulings = result.data.evidenceAnalysis.hiddenSpiritVerdicts;
    assert.equal(rulings.length, result.data.hiddenSpirits.length);
    const ruling = rulings.find((item: any) => item.position === 2);
    assert.equal(ruling.verdict, verdict);
    assert.ok(ruling.conditions.length);
    assert.ok(ruling.counters.length);
    if (pending) assert.ok(ruling.pending.includes(pending));
    else assert.deepEqual(ruling.pending, []);
    assert.match(result.prompt.text, /伏神出用裁决/);
    result.data.evidenceAnalysis.hiddenSpiritVerdicts = [];
    assert.match((await reprompt({ method: 'liuyao', result, question })).prompt.text, /伏神出用裁决/);
  }
  const classic = await calculate('liuyao', { question: '占妻财', currentTime, divinationTime: '2024-02-05T12:00:00+08:00',
    liuyao: { method: 'manual', yaos: [8, 7, 7, 7, 7, 7] } });
  const wifeWealth = classic.data.evidenceAnalysis.hiddenSpiritVerdicts[0];
  assert.equal(classic.data.originalName, '天风姤');
  assert.deepEqual([wifeWealth.sixRelative, wifeWealth.branch, wifeWealth.verdict], ['妻财', '寅', '有用']);
  assert.ok(wifeWealth.conditions.includes('伏神于飞神得长生'));
  const clean = await calculate('liuyao', { question, currentTime, liuyao: { method: 'manual', yaos: [7, 7, 7, 7, 7, 7] } });
  assert.deepEqual(clean.data.evidenceAnalysis.hiddenSpiritVerdicts, []);
});

test('金口诀四大空亡六旬表逐位复核，并独立标明发用及日旬空', async () => {
  for (const [offset, head, element] of [[4, '甲午', '水'], [10, '甲辰', null], [20, '甲寅', '金'],
    [30, '甲子', '水'], [40, '甲戌', null], [50, '甲申', '金']] as const) {
    const result = await calculate('jinkoujue', { question, currentTime, divinationTime: iso(Date.UTC(2024, 1, offset, 4)), jinkoujue: { method: 'branch', branch: element === '金' ? '申' : '子' } });
    const evidence = result.data.evidenceAnalysis.fourGreatVoid;
    assert.deepEqual([evidence.xunHead, evidence.voidElement, evidence.positions.length], [head, element, 4]);
    assert.equal(evidence.positions.filter((pos: any) => pos.isUsePosition).length, 1);
    for (const pos of evidence.positions) assert.equal(pos.isVoid, pos.element === element);
    assert.equal(evidence.usePositionIsVoid, offset === 4 || offset === 50);
    if (element === '金') assert.deepEqual(evidence.positions.filter((pos: any) => pos.isVoid).map((pos: any) => pos.name), ['贵神', '地分']);
    assert.match(result.prompt.text, /【四大空亡】/);
    assert.match(result.prompt.text, /日旬空/);
    if (offset === 4) {
      assert.deepEqual(evidence.positions.filter((pos: any) => pos.isVoid).map((pos: any) => pos.name), ['人元', '贵神', '地分']);
      assert.match((await reprompt({ method: 'jinkoujue', result, question })).prompt.text, /发用位落四大空亡/);
    }
  }
});
