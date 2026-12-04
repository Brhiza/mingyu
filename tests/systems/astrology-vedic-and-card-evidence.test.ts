import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { calculateAstroZodiacalReleasing, computeLoosingOfBondTimeline } from '../../src/systems/astrology/advanced';
import { houseAt } from '../../src/systems/astrology/geometry';
import { normalizeLongitude, shortestArcDegrees, zodiacSignIndex } from '../../src/systems/astronomy/circle-math';
import { timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';
import { calculateQizhengData } from '../../src/systems/qizheng';
import { createQizhengMoonPhaseCalculator, qizhengMoonPhase } from '../../src/systems/qizheng/moon-phase';

const question = '核对盘面依据';
const beijing = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
const jd = (iso: string) => timestampToJulianDay(Date.parse(iso));
const close = (actual: number, expected: number, tolerance = 1e-8) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≈ ${expected}`);

test('极区两种宫制的天顶天底与十、四宫一致，保留原始子午圈交点', async () => {
  for (const [latitude, month] of [[67, 6], [-68, 12], [-34, 12]]) {
    const birth = { year: 2024, month, day: 21, hour: 0, minute: 0, longitude: 0, latitude, timezone: 0 };
    for (const houseSystem of ['regiomontanus', 'campanus'] as const) {
      const { data } = await calculate('astrolabe', { question, birth, options: { houseSystem },
        flow: { reference: { kind: 'instant', at: `2024-${String(month).padStart(2, '0')}-21T00:00:00Z` }, techniques: ['solar-return'] } });
      const cusps = data.houses.map(({ longitude }: { longitude: number }) => longitude);
      const mc = data.angles.find(({ id }: { id: string }) => id === 'mc');
      const ic = data.angles.find(({ id }: { id: string }) => id === 'ic');
      close(mc.longitude, cusps[9]);
      close(ic.longitude, cusps[3]);
      assert.equal(houseAt(mc.longitude, cusps), 10);
      assert.equal(houseAt(ic.longitude, cusps), 4);
      close(shortestArcDegrees(mc.longitude, data.rawMeridian.mc), Math.abs(latitude) > 66 ? 180 : 0);
      assert.equal(data.flow.solarReturn.status, 'calculated');
      for (const chart of data.flow.solarReturn.charts) {
        close(chart.angles.find(({ id }: { id: string }) => id === 'mc').longitude, chart.houses[9]);
        close(chart.angles.find(({ id }: { id: string }) => id === 'ic').longitude, chart.houses[3]);
      }
    }
    const { data } = await calculate('horary', { question, divinationTime: `2024-${String(month).padStart(2, '0')}-21T00:00:00Z`, horary: { latitude, longitude: 0 } });
    assert.equal(data.mc.lon, data.cusps[9]);
    assert.equal(data.ic.lon, data.cusps[3]);
  }
});

test('时空极点盘保留星位和相位，马克思盘沿真实球面向量取中点', async () => {
  for (const latitude of [45, -45]) {
    const person1 = { year: 2000, month: 6, day: 21, hour: 0, minute: 0, latitude, longitude: 0, timezone: 0 };
    const at = (longitude: number) => calculate('astrolabe-synastry', { question, person1, person2: { ...person1, longitude } });
    const plus = await at(180), minus = await at(-180);
    const { davison, marks, composite } = plus.data;
    assert.deepEqual(davison, minus.data.davison);
    assert.deepEqual(marks, minus.data.marks);
    assert.equal(davison.coordinates.latitude, Math.sign(latitude) * 90);
    assert.equal(davison.axisStatus, 'degenerate');
    assert.equal(davison.houseSystem, null);
    assert.equal(davison.ascendant, null);
    assert.equal(davison.mc, null);
    assert.deepEqual(davison.angles, []);
    assert.deepEqual(davison.houses, []);
    assert.equal(davison.points.length, 10);
    assert.ok(davison.points.every((point: { house?: number }) => point.house === undefined));
    assert.ok(davison.tightAspects.length && davison.tightAspects.every((aspect: { type?: string }) => aspect.type));
    close(marks.person1ToPerson2.coordinates.latitude, Math.sign(latitude) * 67.5);
    close(marks.person2ToPerson1.coordinates.latitude, Math.sign(latitude) * 67.5);
    assert.ok(marks.person1ToPerson2.houseSystem);
    assert.equal(composite.houseSystem, 'equal');
    assert.ok(composite.aspects.every((aspect: { type?: string }) => aspect.type));
    const followup = await reprompt({ method: 'astrolabe-synastry', result: plus, question });
    assert.match(followup.prompt.text, /地理极点处四轴与宫位退化/);
  }
});

test('太阳弧按推进经度重建星座与本命落宫', async () => {
  const { data } = await calculate('astrolabe', { question, birth: beijing, flow: {
    reference: { kind: 'instant', at: '2030-05-15T06:30:00Z' }, techniques: ['solar-arc'],
  } });
  const { points, arcDegrees } = data.flow.solarArc;
  const cusps = data.houses.map(({ longitude }: { longitude: number }) => longitude);
  for (const point of points) {
    const natal = [...data.points, ...data.angles].find(({ id }) => id === point.id);
    close(point.longitude, normalizeLongitude(natal.longitude + arcDegrees));
    assert.equal(point.signIndex, zodiacSignIndex(point.longitude));
    close(point.degreeInSign, point.longitude - point.signIndex * 30);
    assert.equal(point.natalHouse, houseAt(point.longitude, cusps));
    assert.equal(point.house, undefined);
  }
  assert.equal(points.find(({ id }: { id: string }) => id === 'sun').signZh, '巨蟹');
  assert.equal(points.find(({ id }: { id: string }) => id === 'asc').signZh, '天蝎');
});

test('Valens 同座释放保留落座，精神点的四层周期及解绑以次座起算', () => {
  const natal = jd('2024-04-08T18:18:00Z');
  const result = calculateAstroZodiacalReleasing(natal, natal + 1 / 24, 0, 0);
  assert.equal(result.fortune.lotSignIndex, 6);
  assert.equal(result.spirit.lotSignIndex, 6);
  assert.equal(result.fortune.releasingStartSignIndex, 6);
  assert.equal(result.spirit.releasingStartSignIndex, 7);
  assert.deepEqual(result.spirit.activeLevels.map(({ level, signIndex }) => [level, signIndex]), [[1, 7], [2, 7], [3, 7], [4, 7]]);
  assert.deepEqual(result.fortune.activeLevels.map(({ signIndex }) => signIndex), [6, 6, 6, 6]);
  assert.deepEqual(result.spirit.loosingOfBondEvents, computeLoosingOfBondTimeline(7, natal));
  assert.notDeepEqual(result.spirit.loosingOfBondEvents, result.fortune.loosingOfBondEvents);
});

test('七政跨命度宿界拆分，连续洞微限度进入范围指标', async () => {
  const crossed = await calculate('qizheng-range', { question, birth: { ...beijing, hour: 15, minute: 36, second: 18 },
    options: { mingGongMethod: 'ascendant' }, range: { start: '1990-05-15T07:36:18Z', end: '1990-05-15T07:36:20Z' } });
  assert.deepEqual(crossed.data.branches.map(({ first }: { first: Awaited<ReturnType<typeof calculateQizhengData>> }) =>
    [first.mingDu.xiu, first.mingDu.duZhu]), [['翼', '火'], ['轸', '水']]);
  assert.match(crossed.prompt.text, /度主火/);
  assert.match(crossed.prompt.text, /度主水/);
  const { data } = await calculate('qizheng-range', { question, birth: beijing, gender: 'male', flow: { kind: 'year', year: 2025 },
    range: { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:10Z' } });
  assert.equal(data.branches.length, 1);
  const { first, last, metrics } = data.branches[0];
  const metric = metrics['timeLords.currentMajorLimit.limitLongitude'];
  assert.equal(metric.first, first.timeLords.currentMajorLimit.limitLongitude);
  assert.equal(metric.last, last.timeLords.currentMajorLimit.limitLongitude);
  assert.ok(metric.max > metric.min);
});

test('七政 IANA 范围复用已解析瞬时，保留历史回拨、真太阳时和逐秒盘面', async () => {
  const input = { question, birth: { year: 2024, month: 11, day: 3, hour: 1, minute: 59, second: 45,
    latitude: 40.7, longitude: -74, timeZoneId: 'America/New_York', timezone: -4, timeStandard: 'true-solar' },
    flow: { kind: 'day', year: 2025, month: 1, day: 10 },
    range: { start: '2024-11-03T05:59:45Z', end: '2024-11-03T06:00:15Z' } };
  const original = Intl.DateTimeFormat.prototype.formatToParts;
  let probes = 0;
  Intl.DateTimeFormat.prototype.formatToParts = function (...args: Parameters<typeof original>) {
    probes++;
    return original.apply(this, args);
  };
  const result = await calculate('qizheng-range', input).finally(() => { Intl.DateTimeFormat.prototype.formatToParts = original; });
  assert.ok(probes < 700, `范围产生 ${probes} 次钟表探测`);
  assert.deepEqual([...new Set(result.data.branches.map(({ first }: { first: { basis: { timezone: number } } }) => first.basis.timezone))], [-4, -5]);
  for (const { first, last } of result.data.branches) {
    assert.deepEqual(first, await calculateQizhengData(first.input));
    assert.deepEqual(last, await calculateQizhengData(last.input));
  }
});

test('七政四正月相复用保持字节一致，返回对象互不污染', () => {
  const birth = Date.parse('1990-05-15T06:30:00Z');
  const phaseAt = createQizhengMoonPhaseCalculator();
  const expected = qizhengMoonPhase(birth);
  const bytes = JSON.stringify(expected);
  expected.previous.utcTimestamp = 0;
  assert.equal(JSON.stringify(qizhengMoonPhase(birth)), bytes);
  for (let index = 0; index < 30; index++) {
    const time = birth + index * 1000;
    assert.equal(JSON.stringify(phaseAt(time)), JSON.stringify(qizhengMoonPhase(time)));
  }
});

test('七政中国夏令时用民用钟表判神煞子初及小限生日', async () => {
  const shanghai = { ...beijing, latitude: 31.2, longitude: 121.5, timezone: undefined, timeZoneId: 'Asia/Shanghai' };
  const { data: late } = await calculate('qizheng', { question, birth: { ...shanghai, year: 1988, month: 7, day: 14, hour: 23 } });
  assert.equal(late.basis.timezone, 8);
  assert.equal(late.basis.civilTimezone, 9);
  assert.equal(late.shensha.basis.dayGanZhi, '辛未');
  assert.equal(late.shensha.stars.find(({ name }: { name: string }) => name === '天乙贵人').value, '寅午');
  const minorAt = async (at: string) => (await calculate('qizheng', { question, birth: { ...shanghai, month: 6 },
    gender: 'male', flow: { kind: 'instant', at } })).data.timeLords.currentMinorLimit;
  assert.equal((await minorAt('2025-06-15T06:29:59Z')).completedAge, 34);
  assert.equal((await minorAt('2025-06-15T06:30:00Z')).completedAge, 35);
});

test('印度占星实盘按 BPHS 36.3 排除无吉曜支持及敌座的象狮格', async () => {
  const { data } = await calculate('vedic', { question, birth: beijing, referenceTime: '2025-01-01T00:00:00Z' });
  const yoga = data.yogas.verifiedList.find(({ id }: { id: string }) => id === 'gajakesari');
  assert.equal(yoga.status, 'absent');
  assert.deepEqual(yoga.counterevidence.map(({ code }: { code: string }) => code), ['enemy_sign', 'no_benefic_support']);
});

test('卜卦整宫主星、地点时区和映点证据经过公开排盘与追问', async () => {
  for (const [quesitedHouse, expected] of [[9, 'venus'], [12, 'sun']] as const) {
    const { data } = await calculate('horary', { question, divinationTime: '2024-05-15T06:30:00Z',
      horary: { latitude: 39.9, longitude: 116.4, houseSystem: 'whole_sign', quesitedHouse } });
    assert.equal(data.quesitedLord, expected);
    assert.ok(data.cusps.every((longitude: number) => longitude % 30 === 0));
  }
  for (const zone of [{ timeZoneId: 'Pacific/Apia' }, { timezone: 13 }]) {
    const result = await calculate('horary', { question, divinationTime: '2024-05-14T23:00:00Z',
      horary: { latitude: -13.83, longitude: -171.77, ...zone } });
    assert.equal(result.data.planetaryHour.dayRuler, 'mercury');
    assert.equal(result.data.planetaryHour.ruler, 'sun');
    await reprompt({ method: 'horary', result, question });
  }
  const { data, prompt } = await calculate('horary', { question, divinationTime: '2024-01-08T18:00:00Z',
    horary: { latitude: 35, longitude: -75, houseSystem: 'whole_sign', quesitedHouse: 4 } });
  const hit = data.significatorAntiscia.antiscia.find(({ source, target }: { source: string; target: string }) => source === 'sun' && target === 'venus');
  close(hit.deviation, 0.002441, 1e-5);
  const contra = await calculate('horary', { question, divinationTime: '2024-02-10T00:00:00Z',
    horary: { latitude: 35, longitude: -75, houseSystem: 'whole_sign', quesitedHouse: 4 } });
  const [reflected] = contra.data.significatorAntiscia.contraAntiscia;
  assert.deepEqual([reflected.source, reflected.target], ['jupiter', 'moon']);
  close(reflected.deviation, 0.3606578, 1e-6);
  assert.match(contra.prompt.text, /反映点：木星 → 月亮/);
  assert.match(prompt.text, /映点：太阳 → 金星/);
});

test('西占年小限按纽约当地正午的周岁边界换宫', async () => {
  const birth = { year: 2023, month: 3, day: 10, hour: 12, minute: 0, latitude: 40.7, longitude: -74, timeZoneId: 'America/New_York' };
  const chartAt = async (at: string) => (await calculate('astrolabe', { question, birth,
    flow: { reference: { kind: 'instant', at }, techniques: ['profection'] } })).data.flow.profection;
  const prior = await chartAt('2024-03-10T15:59:59Z'), exact = await chartAt('2024-03-10T16:00:00Z');
  assert.deepEqual([prior.ageYears, prior.annual.house], [0, 1]);
  assert.deepEqual([exact.ageYears, exact.annual.house, exact.monthly.house], [1, 2, 2]);
});

test('公开星盘事件扫描返回真北交点停逆', async () => {
  const start = '2024-01-03T17:00:00Z', end = '2024-01-04T17:00:00Z';
  const { data } = await calculate('astrolabe', { question, birth: beijing, flow: {
    reference: { kind: 'instant', at: start }, techniques: ['transit'],
    period: { start, end, bodies: ['true_node'], kinds: ['station'] },
  } });
  assert.equal(data.flow.period.events.length, 1);
  const [event] = data.flow.period.events;
  assert.equal(event.kind, 'station');
  assert.equal(event.moving, 'true_node');
  assert.equal(event.direction, 'direct');
});

test('Vimshottari 三层公布边界按毫秒闭开区间回查', async () => {
  const at = async (referenceTime: string) => (await calculate('vedic', { question, birth: beijing, referenceTime })).data.dashas;
  const first = await at('1994-08-05T07:34:30.208Z');
  const boundary = first.vimshottariTimeline.find((period: { isActive: boolean }) => period.isActive).endIso;
  assert.equal(boundary, '1994-08-05T07:34:30.209Z');
  const second = await at(boundary);
  assert.equal(second.active.vimshottari.mahaKey, 'moon');
  assert.equal(second.active.vimshottari.mahaPeriod.startIso, boundary);
  for (const [key, periodKey] of [['antarKey', 'antarPeriod'], ['pratyantarKey', 'pratyantarPeriod']] as const) {
    const active = second.active.vimshottari;
    const end = active[periodKey].endIso;
    const before = await at(new Date(Date.parse(end) - 1).toISOString());
    const after = await at(end);
    assert.equal(before.active.vimshottari[key], active[key]);
    assert.notEqual(after.active.vimshottari[key], active[key]);
    assert.equal(after.active.vimshottari[periodKey].startIso, end);
  }
});

test('宿曜闰二月十六三条路径共用有效三月', async () => {
  const chartAt = async (day: number, leapMonthPolicy: string) => (await calculate('suyao', { question,
    person1: { year: 1990, month: 5, day: 15 }, targetDate: { year: 2023, month: 4, day },
    options: { leapMonthPolicy },
  })).data.timing;
  const [early, late, base] = await Promise.all([chartAt(5, 'split_15'), chartAt(6, 'split_15'), chartAt(6, 'base_month')]);
  assert.equal(early.month.lunarMonth, 2);
  assert.equal(late.month.lunarMonth, 3);
  assert.equal(late.month.mansion.name, '胃');
  assert.equal(late.day.mansion.name, '房');
  assert.deepEqual(late.month.ryohan, { startLunarDay: 13, endLunarDay: 29 });
  assert.equal(late.day.isRyohan, true);
  assert.equal(base.month.lunarMonth, 2);
  assert.equal(base.day.isRyohan, false);
});

test('人类图历史夏令时在本命 UTC 和当地 ISO 表示同一瞬时', async () => {
  const { data } = await calculate('human-design', { question, birth: { ...beijing, month: 6, latitude: 31.2,
    longitude: 121.5, timezone: undefined, timeZoneId: 'Asia/Shanghai' } });
  assert.equal(data.basis.natalLocalIso, '1990-06-15T14:30:00.000+09:00');
  assert.equal(Date.parse(data.basis.natalLocalIso), Date.parse(data.basis.natalUtcIso));
  close(Date.parse(data.basis.designLocalIso), Date.parse(data.basis.designUtcIso), 1000);
});

test('玛雅闰日本命按正午区分，日历仍为 Hunab Ku', async () => {
  const person1 = { year: 2000, month: 2, day: 29 };
  const chartAt = (hour?: number) => calculate('maya', { question, person1: { ...person1, hour }, targetDate: person1 });
  const [before, noon, unknown] = await Promise.all([chartAt(11), chartAt(12), chartAt()]);
  assert.equal(before.data.kin, 211);
  assert.equal(noon.data.kin, 212);
  assert.deepEqual(unknown.data.natalKinCandidates.map(({ kin }: { kin: number }) => kin), [211, 212]);
  assert.equal(noon.data.thirteenMoon.specialDay, 'hunab_ku_0');
  assert.equal(noon.data.dailyTransit.dayKin, 211);
  assert.match(unknown.prompt.text, /正午前取 Kin 211，正午起取 Kin 212/);
  await reprompt({ method: 'maya', result: noon, question });
});

test('塔罗逐张抽牌持久化正逆位约束，旧逐张盘可追问', async () => {
  const tarot = { spread: 'single', selectionMode: 'interactive', reversalMode: 'upright-only', manualCards: [{ id: 1, reversed: false }] };
  await assert.rejects(() => calculate('tarot', { question, tarot: { ...tarot, manualCards: [{ id: 1, reversed: true }] } }), /仅正位/);
  const result = await calculate('tarot', { question, tarot });
  assert.equal(result.data.draw.reversalMode, 'upright-only');
  const old = structuredClone(result);
  delete old.data.draw.reversalMode;
  await reprompt({ method: 'tarot', result: old, question });
  const altered = structuredClone(result);
  altered.data.cards[0].reversed = true;
  altered.data.draw.order[0].orientation = '逆位';
  await assert.rejects(() => reprompt({ method: 'tarot', result: altered, question }), /仅正位/);
});
