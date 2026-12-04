import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/calculate';

import { reprompt } from '../../src/reprompt';

import { baziIndependent } from '../../src/systems/bazi';
import { isChinaHistoricalDstZone, resolveBirthCivilDay, resolveBirthClock } from '../../src/systems/birth-time';
import { getSolarTermBoundary } from '../../src/systems/calendar';

import { getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';
import { suyao } from '../../src/systems/suyao';
import { ziweiIndependent } from '../../src/systems/ziwei';

const question = '请复核盘面';
const currentTime = '2026-06-15T04:00:00Z';
const location = { latitude: 31.2, longitude: 121.5 };
const dstDate = { year: 1990, month: 5, day: 15 };
const dstClock = { hour: 0, minute: 30, second: 0 };
const dstWall = { ...dstDate, ...dstClock, timeZoneId: 'Asia/Shanghai' };
const dstAstroBirth = { ...dstWall, ...location };

const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };

function follow(result: { method: string }, followup = question) {
  return reprompt({ method: result.method, result, question: followup });
}

function annualProfection(text: string, year: number) {
  const entry = text.match(new RegExp(`${year}\\((\\d+)岁·(\\d+)宫`));
  assert.ok(entry, `小限年运缺少 ${year} 年`);
  return { age: Number(entry[1]), house: Number(entry[2]) };
}

test('R4 #1 星盘单盘、范围与明确瞬时按目标日期取小限，生日月显示两段', async () => {
  const birth = { ...dstAstroBirth, hour: 12, minute: 0 };
  const range = { start: '1990-05-15T03:00:00Z', end: '1990-05-15T03:00:01Z' };
  const initial = { question, currentTime, birth };
  const single = await calculate('astrolabe', initial);
  const sampled = await calculate('astrolabe-range', { ...initial, range });
  const direct = await calculate('astrolabe', {
    ...initial, flow: { reference: { kind: 'instant', at: '2027-03-15T04:00:00Z' }, techniques: ['profection'] },
  });
  const actual = direct.data.flow?.profection;
  assert.ok(actual?.status === 'calculated');
  const march = { age: actual.ageYears, house: actual.annual.house };
  assert.deepEqual(march, { age: 36, house: 1 });
  for (const result of [single, sampled, direct]) {
    const month = await follow(result, '明年 3 月事业');
    assert.deepEqual(annualProfection(month.prompt.text, 2027), march);
    assert.doesNotMatch(month.prompt.text, /生日切换/);
    const afterMonth = await follow(result, '明年 6 月事业');
    assert.deepEqual(annualProfection(afterMonth.prompt.text, 2027), { age: 37, house: 2 });
    const before = await follow(result, '2027年5月14日事业');
    const after = await follow(result, '2027年5月15日事业');
    assert.deepEqual(annualProfection(before.prompt.text, 2027), march);
    assert.deepEqual(annualProfection(after.prompt.text, 2027), { age: 37, house: 2 });
    assert.doesNotMatch(after.prompt.text, /生日切换/);
    const birthdayMonth = await follow(result, '明年 5 月事业');
    assert.match(birthdayMonth.prompt.text, /2027\(36岁·1宫[^\n]+ → 37岁·2宫/);
    assert.match(birthdayMonth.prompt.text, /生日切换（出生地当地时间）：2027-05-15T12:00:00 起为37岁·2宫/);
    assert.doesNotMatch(birthdayMonth.prompt.text, /2026-05-15T12:00:00/);
  }
  const leap = await calculate('astrolabe', { ...initial, birth: { ...birth, year: 2000, month: 2, day: 29 }, question: '明年2月事业' });
  assert.match(leap.prompt.text, /生日切换（出生地当地时间）：2027-02-28T12:00:00 起为27岁/);

  const beforeInstant = await follow(single, '2027-05-15T03:59:59Z 事业');
  const atInstant = await follow(single, '2027-05-15T04:00:00Z 事业');
  assert.deepEqual(annualProfection(beforeInstant.prompt.text, 2027), { age: 36, house: 1 });
  assert.deepEqual(annualProfection(atInstant.prompt.text, 2027), { age: 37, house: 2 });
  assert.deepEqual(annualProfection((await follow(sampled, '2027-05-15T03:59:59Z 事业')).prompt.text, 2027), { age: 36, house: 1 });
  assert.deepEqual(annualProfection((await follow(sampled, '2027-05-15T04:00:00Z 事业')).prompt.text, 2027), { age: 37, house: 2 });

  const nyBirth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timeZoneId: 'America/New_York', latitude: 40.7128, longitude: -74.006 };
  const nyCurrent = '2026-12-31T21:30:00Z';
  const nyNatal = await calculate('astrolabe', { question, currentTime: nyCurrent, birth: nyBirth });
  const nyFlow = await calculate('astrolabe', { question, currentTime: nyCurrent, birth: nyBirth, flow: { reference: { kind: 'instant', at: nyCurrent }, techniques: ['profection'] } });
  const nyNatalNext = await follow(nyNatal, '明年 3 月事业');
  const nyFlowNext = await follow(nyFlow, '明年 3 月事业');
  assert.deepEqual(annualProfection(nyNatalNext.prompt.text, 2027), { age: 36, house: 1 });
  assert.deepEqual(annualProfection(nyFlowNext.prompt.text, 2027), { age: 36, house: 1 });
});

test('R4 #2 上海等价 IANA 时区共用历史夏令时，排除新疆和其他 UTC+9 时区', async () => {
  const wall = { ...dstWall, hour: 23 };
  const exact = { kind: 'exact' as const, hour: wall.hour, minute: wall.minute, second: wall.second };
  const referenceTime = '1990-05-15T14:30:00Z';
  const run = async (timeZoneId: string) => {
    const birth = { ...dstDate, clock: exact, timeZoneId };
    const input = { birth, gender: 'male' as const, question, currentTime, referenceTime };
    const ziwei = (await calculate('ziwei', input)).data;
    assert.ok(!('unknown' in ziwei));
    const qimen = (await calculate('qimen-lifetime', { question, currentTime, birth: { ...wall, timeZoneId } })).data;
    return {
      pillars: (await calculate('bazi', input)).data.chart?.pillars,
      ziweiBasis: ziwei.basis,
      ziweiNatal: ziwei.natal,
      ziweiFlow: ziwei.reference,
      qimenBasis: [qimen.basis.birthTimestamp, qimen.basis.localDateTime, qimen.basis.timezone],
      qimen: qimen.baseChart.ganzhi,
      astroBasis: (await calculate('astrolabe', { question, currentTime, birth: { ...wall, ...location, timeZoneId } })).data.basis,
    };
  };
  const expected = await run(wall.timeZoneId);
  for (const timeZoneId of ['PRC', 'Asia/Chongqing', 'Asia/Chungking', 'Asia/Harbin']) {
    assert.equal(isChinaHistoricalDstZone(timeZoneId), true);
    const resolved = resolveBirthClock({ ...wall, timeZoneId });
    assert.equal(resolved.timezone, 8);
    assert.equal(resolved.localDateTime, '1990-05-15T22:30:00');
    const window = resolveBirthCivilDay(dstDate, { timeZoneId });
    assert.equal(window.offsetAt(resolved.utcTimestamp), 8);
    assert.equal(window.civilOffsetAt(resolved.utcTimestamp), 9);
    assert.deepEqual(await run(timeZoneId), expected);
  }
  assert.equal(isChinaHistoricalDstZone('  asia/harbin '), true);
  for (const [timeZoneId, offset] of [['Asia/Urumqi', 6], ['Asia/Kashgar', 6], ['Asia/Tokyo', 9]] as const) {
    assert.equal(isChinaHistoricalDstZone(timeZoneId), false);
    assert.equal(resolveBirthClock({ ...wall, timeZoneId }).timezone, offset);
  }
  const birth = { ...dstDate, clock: exact, timeZoneId: 'Asia/Harbin' };
  const input = { birth, gender: 'male' as const, question, currentTime, referenceTime };
  const bazi = await calculate('bazi', input);
  bazi.data = (await baziIndependent(input, undefined, currentTime, { legacyAsiaShanghaiDst: true })).data;
  await follow(bazi);
  const ziwei = await calculate('ziwei', input);
  ziwei.data = (await ziweiIndependent(input, currentTime, { legacyAsiaShanghaiDst: true })).data;
  await follow(ziwei);
});

test('R4 #3 命录宿曜按出生地午夜取日，并能核验保存过旧回拨日期的盘面', async () => {
  const birth = { ...dstDate, clock: { kind: 'exact' as const, ...dstClock }, timeZoneId: dstWall.timeZoneId };
  const result = await calculate('minglu', { question, currentTime, birth, gender: 'male',
    include: { suyao: true, ziwei: false, astrolabe: false } });
  const independent = await suyao({ question, person1: dstWall }, currentTime);
  assert.deepEqual(result.data.suyao, independent.data);
  assert.equal(independent.data.person1.lunarMansion.fullName, '危宿');
  assert.equal(independent.data.person1.siderealMansion.fullName, '箕宿');
  assert.equal(independent.data.person1.utcDateTime, '1990-05-14T15:30:00.000Z');
  await follow(result);

});

test('R4 #4 历史 IANA 秒偏移贯通七政流曜、范围候选、奇门动态及命录', async () => {
  const timeZoneId = 'Asia/Shanghai';
  const civil = { year: 1900, month: 1, day: 15, hour: 23, minute: 0, second: 0 };
  const civilTimezone = 29143 / 3600;
  const birth = { ...civil, ...location, timeZoneId };
  const flow = { kind: 'day' as const, year: 1900, month: 1, day: 15, clock: { hour: 23, minute: 0 } };
  const args = { question, currentTime, birth, flow, periodEvents: true };
  const chart = await calculate('qizheng', args);
  assert.equal(chart.data.basis.utcDateTime, '1900-01-15T14:54:17.000Z');
  assert.equal(chart.data.basis.localDateTime, '1900-01-15T23:00:00');
  assert.equal(chart.data.basis.timezone, civilTimezone);
  assert.equal(chart.data.shensha.basis.dayGanZhi, '己丑');
  assert.equal(chart.data.flowing?.time.timezone, civilTimezone);
  assert.equal(chart.data.flowing?.time.utcDateTime, chart.data.basis.utcDateTime);
  assert.equal(chart.data.flowing?.time.localDateTime, chart.data.basis.localDateTime);
  await follow(chart);

  const early = { ...birth, hour: 22, minute: 59, second: 59 };
  const range = { start: '1900-01-15T14:54:16Z', end: '1900-01-15T14:54:18Z', pageSize: 2 };
  const sample = await calculate('qizheng-range', { ...args, birth: early, range });
  assert.equal(sample.data.branches[0]?.first.shensha.basis.dayGanZhi, '戊子');
  const last = sample.data.branches.at(-1)?.last;
  assert.deepEqual(last?.basis, chart.data.basis);
  assert.deepEqual(last?.shensha, chart.data.shensha);
  assert.deepEqual(last?.flowing, chart.data.flowing);
  await follow(sample);
  const wrongRange = structuredClone(sample);
  wrongRange.data.branches[0]!.first.shensha.basis.dayGanZhi = '己丑';
  await assert.rejects(() => follow(wrongRange), tampered);

  const lichun = getSolarTermBoundary(1900, 3).utcTimestamp;
  for (const [timestamp, year] of [[lichun - 1000, '己亥'], [lichun, '庚子']] as const) {
    const at = getCivilDateTimeAtFixedOffset(new Date(timestamp), civilTimezone);
    const { data } = await calculate('qizheng', { question, currentTime, birth: { ...birth, ...at } });
    assert.equal(data.basis.utcTimestamp, timestamp);
    assert.equal(data.shensha.basis.yearGanZhi, year);
  }
  const qimen = await calculate('qimen-lifetime', {
    question, currentTime, birth: { ...civil, timeZoneId }, periodRange: { startDate: '1900-01-15', endDate: '1900-01-15' },
  });
  assert.equal(qimen.data.dynamicFacts?.find(({ kind }) => kind === 'annual')?.interval?.startTimestamp, Date.parse('1900-01-14T15:54:17Z'));
  await follow(qimen);
  const bazi = await calculate('bazi', { question, currentTime, birthRange: { start: range.start, end: range.end, timeZoneId,
    timeStandard: 'true-solar', longitude: location.longitude } });
  assert.equal(bazi.data.unknown?.segments[0]?.timezone, civilTimezone);
  const ziwei = await calculate('ziwei', { question, currentTime, gender: 'male', birth: {
    year: civil.year, month: civil.month, day: civil.day, timeZoneId, clock: { kind: 'shichen', index: 12 },
    timeStandard: 'true-solar', longitude: location.longitude,
  } });
  assert.ok('unknown' in ziwei.data);
  assert.equal(ziwei.data.unknown.candidates[0]?.timezone, civilTimezone);

  const minglu = await calculate('minglu', { question, currentTime, referenceTime: '1900-02-05T14:54:17Z',
    birth: { year: 1900, month: 1, day: 15, clock: { kind: 'exact', hour: 23, minute: 0, second: 0 }, timeZoneId },
    location, gender: 'male', include: { all: true },
  });
  assert.deepEqual(minglu.data.omitted, []);
  assert.equal(minglu.data.qizheng?.basis.utcTimestamp, chart.data.basis.utcTimestamp);
  assert.equal(minglu.data.qizheng?.shensha.basis.dayGanZhi, '己丑');
  await follow(minglu);
  await assert.rejects(() => calculate('qizheng', { ...args, birth: { ...birth, timeZoneId: undefined, timezone: civilTimezone } }), /整分钟/);
});
