import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { packRepromptToken } from '../src/compact';
import { timestampToJulianDay, julianDayToTimestamp } from '../src/systems/astronomy/ephemeris';
import { solarDayNightArc } from '../src/systems/astrology/planetary-hour';
import { embeddedEphemeris } from '../src/systems/astrology/ephemeris';
import { resolveBirthClock } from '../src/systems/birth-time';
import { legacyLiurenMonthVirtue } from '../src/systems/liuren/shensha';
import { calculateLifetime } from '../src/systems/qimen/lifetime/chart';
import { calculateQizhengData } from '../src/systems/qizheng';
import { qizhengRangeFingerprint, qizhengRangeSamples } from '../src/systems/qizheng-range';
import { ziweiIndependent, legacyZiweiSnapshotOptions } from '../src/systems/ziwei';

const question = '请复核盘面';
const currentTime = '2026-06-15T04:00:00Z';
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };
const clock = { kind: 'exact', hour: 14, minute: 30, second: 0 } as const;
const birth = { year: 1990, month: 5, day: 15, timezone: 8, clock };
const astroBirth = { year: birth.year, month: birth.month, day: birth.day, timezone: 8,
  hour: clock.hour, minute: clock.minute, second: clock.second, latitude: 31.2, longitude: 121.5 };
const range = { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:01Z' };

test('相对流年追问按本轮时间同步正文与顶部锚点，省略时沿用存盘时间', async () => {
  for (const [method, input, pattern] of [
    ['bazi', { birth, gender: 'male' }, '流月[^\\n]+{year}/3月'],
    ['ziwei', { birth, gender: 'male' }, '公历{year}/3月'],
    ['astrolabe', { birth: astroBirth }, '小限年运：[^\\n]+{year}\\('],
    ['astrolabe-range', { birth: astroBirth, range }, '小限年运：[^\\n]+{year}\\('],
    ['qizheng', { birth: astroBirth }, '流年[^\\n]+{year}'],
    ['qizheng-range', { birth: astroBirth, range }, '流年[^\\n]+{year}'],
  ] as const) {
    const result = await calculate(method, { ...input, question, currentTime });
    const repromptToken = await packRepromptToken(result);
    for (const year of [2027, 2031, 2041]) {
      const effectiveTime = year === 2027 ? {} : { currentTime: `${year - 1}-06-15T04:00:00Z` };
      const args = { method, question: '请看明年 3 月的事业', ...effectiveTime };
      const context = { promptGuidance: { topTaskAnchor: true } };
      const { prompt } = await reprompt({ ...args, result }, context);
      assert.match(prompt.text, new RegExp(`【顶部任务锚点】[^]*?${year}年为`), method);
      assert.match(prompt.text, new RegExp(pattern.replace('{year}', String(year))), method);
      assert.equal((await reprompt({ ...args, repromptToken }, context)).prompt.text, prompt.text);
    }
  }
});

test('奇门终身局置闰以真太阳日核定交节，不随同一瞬时的民用时区切换', async () => {
  const base = { year: 2096, month: 6, day: 13, minute: 0, second: 0, timeStandard: 'true-solar', longitude: -180 } as const;
  const a = await calculate('qimen-lifetime', { question, birth: { ...base, hour: 12, timezone: 8 }, juMethod: 'zhirun' });
  const b = await calculate('qimen-lifetime', { question, birth: { ...base, hour: 15, timezone: 11 }, juMethod: 'zhirun' });
  const facts = ({ data: { baseChart } }: typeof a) => [baseChart.ganzhi, baseChart.timeInfo, baseChart.juShu, baseChart.zhiFu, baseChart.zhiShi];
  assert.equal(a.data.basis.birthTimestamp, b.data.basis.birthTimestamp);
  assert.equal(a.data.basis.birthTimestamp, Date.parse('2096-06-13T04:00:00Z'));
  assert.deepEqual(facts(a), facts(b));
  assert.deepEqual(facts(a).slice(2), [9, '天柱', '惊门']);
  assert.equal(a.data.baseChart.timeInfo.juTerm, '夏至');
  await reprompt({ method: 'qimen-lifetime', result: b, question });
  const archived = await calculateLifetime(b.data.input, { legacyTermClock: true });
  assert.equal(archived.baseChart.juShu, 6);
  await reprompt({ method: 'qimen-lifetime', result: { ...b, data: archived }, question });
});

test('高纬短夜的相邻日出日落与星期六第 3 行星时', async () => {
  const currentTime = '2024-07-06T06:00:00Z';
  const jd = timestampToJulianDay(Date.parse(currentTime));
  const arc = solarDayNightArc(embeddedEphemeris, jd, 66.5, 0)!;
  assert.ok(arc.isDay);
  for (const [at, expected] of [[arc.start, '2024-07-06T00:15:47.780Z'], [arc.end, '2024-07-06T23:39:46.020Z']] as const) {
    assert.ok(Math.abs(julianDayToTimestamp(at) - Date.parse(expected)) < 1000);
  }
  const night = solarDayNightArc(embeddedEphemeris, timestampToJulianDay(Date.parse('2024-07-06T00:05:00Z')), 66.5, 0)!;
  assert.equal(night.isDay, false);
  assert.ok((night.end - night.start) * 1440 < 30);
  const result = await calculate('horary', { question, currentTime, horary: { latitude: 66.5, longitude: 0, timezone: 0 } });
  assert.deepEqual([result.data.planetaryHour?.dayRuler, result.data.planetaryHour?.hour, result.data.planetaryHour?.ruler], ['saturn', 3, 'mars']);
  await reprompt({ method: 'horary', result, question });
});

test('紫微手动流日与单瞬时的斗君、流月和化忌一致，兼容无逐日样本的旧盘', async () => {
  for (const [leapMonthMode, indices] of [['same', [8, 9]], ['next', [9, 10]], ['split-15', [8, 10]]] as const) {
    const input = { birth, gender: 'male', question, rules: { mutagenSchool: 'quanshu', leapMonthMode } };
    const dailyRange = { startDate: '2023-04-05', endDate: '2023-04-06' };
    const result = await calculate('ziwei', { ...input, dailyRange, currentTime });
    assert.deepEqual(result.data.dailySamples.map(({ index }: { index: number }) => index), indices);
    for (const [i, at] of ['2023-04-05T04:00:00Z', '2023-04-06T04:00:00Z'].entries()) {
      const single = await calculate('ziwei', { ...input, referenceTime: at });
      const daily = single.data.reference.layers.daily;
      const sample = result.data.dailySamples[i];
      assert.deepEqual([sample.timestamp, sample.index, sample.jiStar], [Date.parse(at), daily.index, daily.mutagen[3]]);
      assert.ok(result.prompt.text.includes(`${sample.ganZhi}(${sample.natalPalaceName}·忌${sample.jiStar})`));
    }
    const archived = structuredClone(result);
    delete archived.data.dailySamples;
    assert.match((await reprompt({ method: 'ziwei', result: archived, question })).prompt.text, /当地民用正午取样/);
  }
});

test('八字、紫微隐式周锚点绑定原计算时间，拒绝置换另一周或剥去锚点后置换', async () => {
  for (const method of ['bazi', 'ziwei'] as const) {
    const input = { birth, gender: 'male', dailyRange: { preset: 'week' }, question };
    const original = await calculate(method, { ...input, currentTime });
    const other = await calculate(method, { ...input, currentTime: '2026-07-06T04:00:00Z' });
    assert.equal(original.data.dailyRange.anchorDate, '2026-06-15');
    const follow = (result: typeof original) => reprompt({ method, result, question, currentTime: '2040-07-06T04:00:00Z' });
    assert.match((await follow(original)).prompt.text, /2026-06-15 至 2026-06-21/);
    const swapped = structuredClone(original);
    swapped.data.dailyRange = other.data.dailyRange;
    await assert.rejects(() => follow(swapped), tampered);
    delete swapped.data.dailyRange.anchorDate;
    delete swapped.data.dailySamples;
    await assert.rejects(() => follow(swapped), tampered);
    const archived = structuredClone(original);
    delete archived.data.dailyRange.anchorDate;
    delete archived.data.dailySamples;
    await follow(archived);
  }

  const input = { birth, gender: 'male', dailyRange: { preset: 'week' }, question } as const;
  const envelope = await calculate('ziwei', { ...input, currentTime });
  const archived = await ziweiIndependent(input, '2026-06-18T04:00:00Z', legacyZiweiSnapshotOptions);
  assert.ok('dailyRange' in archived.data && archived.data.dailyRange);
  delete archived.data.dailyRange.anchorDate;
  delete archived.data.dailySamples;
  const followed = await reprompt({ method: 'ziwei', result: { ...envelope, data: archived.data }, question });
  assert.match(followed.prompt.text, /2026-06-18 至 2026-06-24/);

  const archivedBazi = await calculate('bazi', { ...input, currentTime: '2026-06-18T04:00:00Z' });
  delete archivedBazi.data.dailyRange.anchorDate;
  for (const relation of archivedBazi.data.chart.natalFacts.relations) delete relation.kind;
  const followedBazi = await reprompt({ method: 'bazi', result: { ...archivedBazi, currentTime }, question });
  assert.match(followedBazi.prompt.text, /2026-06-18 至 2026-06-24/);
});

test('命录保留玛雅闰日当地时分秒，并接受回拨日的未知时辰', async () => {
  const date = { year: 2000, month: 2, day: 29, timeZoneId: 'Asia/Shanghai' };
  const referenceTime = '2025-12-31T16:30:00Z';
  for (const [hour, minute, second, kin] of [[11, 59, 59, 211], [12, 0, 0, 212], [undefined, undefined, undefined, 211]] as const) {
    const exact = hour === undefined ? { kind: 'unknown' } : { kind: 'exact', hour, minute, second };
    const result = await calculate('minglu', { birth: { ...date, clock: exact }, gender: 'male', include: { maya: true }, question, currentTime: referenceTime, ...(hour === undefined ? {} : { referenceTime }) });
    const standalone = await calculate('maya', { person1: { ...date, hour, minute }, question, currentTime: referenceTime });
    assert.equal(result.data.maya.kin, kin);
    if (hour !== undefined) assert.equal(result.data.maya.input.person1.second, second);
    assert.deepEqual(result.data.maya.personalYear, standalone.data.personalYear);
    assert.deepEqual(result.data.maya.natalKinCandidates, standalone.data.natalKinCandidates);
    await reprompt({ method: 'minglu', result, question });
  }
  const ambiguous = await calculate('minglu', { question, currentTime, gender: 'female', include: { all: true },
    birth: { year: 1969, month: 9, day: 30, timeZoneId: 'Pacific/Kwajalein', clock: { kind: 'unknown' } } });
  assert.ok(ambiguous.data.bazi.unknown.segments.length > 1);
  assert.ok(ambiguous.data.ziwei.unknown.candidates.length > 1);
  assert.equal(ambiguous.data.astrolabe, null);
  assert.ok(ambiguous.data.maya);
  assert.ok(ambiguous.data.omitted.some(({ system, reason }: { system: string; reason: string }) => system === '宿曜占星' && reason.includes('当地正午')));
  await reprompt({ method: 'minglu', result: ambiguous, question });
});

test('两张马克思盘继承上游对跖警告，隐藏时空盘时仍显示', async () => {
  const person1 = { ...astroBirth, timezone: 0, latitude: 0, longitude: 0 };
  const input = { person1, person2: { ...person1, longitude: 180 }, options: { includeDavison: false, includeMarks: true }, question };
  const result = await calculate('astrolabe-synastry', input);
  assert.equal(result.data.davison, undefined);
  for (const chart of Object.values(result.data.marks)) {
    assert.equal(chart.coordinates.isAntipodalDegenerate, true);
    assert.match(chart.coordinates.warning, /对跖.*四轴与宫位/);
  }
  assert.equal(result.prompt.text.match(/出生地近似对跖/g)?.length, 2);
  const archived = structuredClone(result);
  for (const chart of Object.values(archived.data.marks)) {
    chart.coordinates.isAntipodalDegenerate = false;
    chart.coordinates.warning = null;
  }
  assert.equal((await reprompt({ method: 'astrolabe-synastry', result: archived, question })).prompt.text.match(/出生地近似对跖/g)?.length, 2);
  const near = await calculate('astrolabe-synastry', { ...input, person2: { ...person1, longitude: 179.999999 } });
  assert.ok(Object.values(near.data.marks).every((chart) => !chart.coordinates.isAntipodalDegenerate));
});

test('六爻月令死爻获有效明动生扶，证据注明生扶爻位', async () => {
  const result = await calculate('liuyao', { question, currentTime: '2024-06-07T04:00:00Z',
    liuyao: { method: 'manual', yaos: [6, 6, 7, 6, 6, 6] }, prompt: { schools: ['zengshanbuyi'] } });
  const line = result.data.yaosDetail[2];
  assert.deepEqual([line.seasonState, line.isHiddenMove, line.isDayBreak], ['死', true, false]);
  assert.deepEqual(result.data.evidenceAnalysis.lineFacts[2].hiddenMoveBasis, [{ kind: '明动生扶', positions: [1, 4] }]);
  const follow = await reprompt({ method: 'liuyao', result: JSON.parse(JSON.stringify(result)), question });
  assert.match(follow.prompt.text, /第3爻兄弟申月令死，逢日冲暗动.*第4爻明动生扶/);
  assert.doesNotMatch(follow.prompt.text, /第3爻兄弟申旺相逢日冲/);
  for (const [date, position, basis] of [
    ['2024-06-04', 2, { kind: '月令旺相', seasonState: '旺' }],
    ['2024-07-04', 5, { kind: '旬空冲起' }],
  ] as const) {
    const { data } = await calculate('liuyao', { question, currentTime: `${date}T04:00:00Z`,
      liuyao: { method: 'manual', yaos: [8, 8, 8, 8, 8, 8] } });
    assert.deepEqual(data.evidenceAnalysis.lineFacts[position - 1].hiddenMoveBasis, [basis]);
  }
});

test('IANA 历史带秒偏移保留准确瞬时，奇门晚子时按当地秒界换日', async () => {
  const local = { year: 1900, month: 1, day: 15, hour: 23, minute: 0, second: 0 };
  for (const [timeZoneId, utc, offsetSeconds] of [
    ['Asia/Shanghai', '1900-01-15T14:54:17Z', 29143],
    ['Asia/Kolkata', '1900-01-15T17:38:50Z', 19270],
    ['Europe/Paris', '1900-01-15T22:50:39Z', 561],
  ] as const) {
    const resolved = resolveBirthClock({ ...local, timeZoneId });
    assert.equal(resolved.utcTimestamp, Date.parse(utc));
    assert.equal(Math.round(resolved.timezone * 3600), offsetSeconds);
    const result = await calculate('qimen-lifetime', { question, birth: { ...local, timeZoneId }, juMethod: 'zhirun' });
    assert.equal(result.data.basis.birthTimestamp, Date.parse(utc));
    assert.equal(result.data.baseChart.ganzhi.day, '己丑');
    assert.equal(result.data.baseChart.timestamp, Date.parse(utc));
    await reprompt({ method: 'qimen-lifetime', result, question });
  }
  const early = await calculateLifetime({ birth: { ...local, hour: 22, minute: 59, second: 59, timeZoneId: 'Asia/Shanghai' }, juMethod: 'zhirun' });
  assert.equal(early.basis.birthTimestamp, Date.parse('1900-01-15T14:54:16Z'));
  assert.equal(early.baseChart.ganzhi.day, '戊子');
  assert.throws(() => resolveBirthClock({ ...local, timezone: 29143 / 3600 }), /整分钟/);
});

test('紫微合盘旧标签缺失只兼容已知结构，拒绝伪造流年及流月时间线', async () => {
  const result = await calculate('ziwei-synastry', { question, currentTime, referenceTime: currentTime,
    person1: { birth, gender: 'male' }, person2: { birth, gender: 'female' } });
  const archived = structuredClone(result);
  const reference = archived.data.charts.person1.reference;
  delete reference.decadalPeriod;
  delete reference.monthLabel;
  await reprompt({ method: 'ziwei-synastry', result: archived, question });
  for (const timeline of ['yearlyTimeline', 'monthlyTimeline']) {
    reference[timeline] = [{ year: 2099, earthlyBranch: '伪造' }];
    await assert.rejects(() => reprompt({ method: 'ziwei-synastry', result: archived, question }), tampered);
    delete reference[timeline];
  }
});

test('七政范围复验纽约旧日窗、分支指纹及指标', async () => {
  const result = await calculate('qizheng-range', { question, currentTime,
    birth: { year: 2024, month: 3, day: 10, hour: 12, minute: 0, second: 0, latitude: 40.7, longitude: -74, timeZoneId: 'America/New_York' },
    range: { start: '2024-03-10T16:00:00Z', end: '2024-03-10T16:00:01Z' },
    flow: { kind: 'day', year: 2024, month: 3, day: 10 }, periodEvents: true,
  });
  const archived = structuredClone(result);
  const branch = archived.data.branches[0];
  const old = await calculateQizhengData(branch.first.input, undefined, { legacyDayWindow: true });
  assert.ok(result.data.branches[0].first.illumination.window.intervals);
  assert.equal(Object.hasOwn(old.illumination.window, 'intervals'), false);
  branch.first = old;
  branch.last = structuredClone(old);
  branch.fingerprint = qizhengRangeFingerprint(old);
  branch.metrics = Object.fromEntries(qizhengRangeSamples(old).map(([key, value, period]) =>
    [key, { first: value, last: value, min: value, max: value, ...(period ? { circularPeriod: period } : {}) }]));
  const repromptToken = await packRepromptToken(archived);
  await reprompt({ repromptToken, question });
  branch.metrics['mingDu.longitude'].max += 1;
  await assert.rejects(() => reprompt({ method: 'qizheng-range', result: archived, question }), tampered);
});

test('六壬仅认可完整旧月德记录及其摘要，拒绝改规则、出处和摘要', async () => {
  const result = await calculate('liuren', { question, currentTime });
  const old = structuredClone(result);
  const virtue = old.data.shenShaFacts.find(({ name }: { name: string }) => name === '月德');
  virtue.target = legacyLiurenMonthVirtue(virtue.input);
  virtue.targetType = '地支';
  virtue.rule = '按逐月神煞表定位';
  virtue.sources = ['《六壬大全》卷一逐月表'];
  old.data.shenShaSummary = old.data.shenShaFacts.map(({ name, target }: { name: string; target: string }) => `${name}在${target}`);
  const follow = () => reprompt({ method: 'liuren', result: old, question });
  await follow();
  virtue.rule = '伪造的规则';
  await assert.rejects(follow, tampered);
  virtue.rule = '按逐月神煞表定位';
  virtue.sources = ['伪造的出处'];
  await assert.rejects(follow, tampered);
  virtue.sources = ['《六壬大全》卷一逐月表'];
  old.data.shenShaSummary[0] = '伪造的摘要';
  await assert.rejects(follow, tampered);
});
