import { calculateHumanDesignContract } from '../src/systems/human-design';
import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { embeddedEphemeris } from '../src/systems/astrology/ephemeris';
import { houseAt, resolveHouseCusps } from '../src/systems/astrology/geometry';
import { calculateHoraryData, CLASSICAL_PLANETS, scanHoraryMoonEvents } from '../src/systems/horary';
import { extractVedicDepth, buildCrossTopicMatrix } from '../src/systems/hecan/evidence';
import type { HecanComputedEntry } from '../src/systems/hecan/meta';
import { unpackPrecomputedYearlyWindow } from '../src/systems/qizheng/period-events';
import { qizhengBirthdayMinorLimit } from '../src/systems/qizheng/time-lords';

const question = '复核命盘';
const geo = { latitude: 39.9, longitude: 116.4, timezone: 8 };
const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, ...geo };
const p1 = { ...birth, month: 1, day: 15, hour: 8, minute: 0 };
const p2 = { ...birth, year: 1993, month: 6, day: 20, latitude: 31.23, longitude: 121.47 };
const syncYears = { startYear: 2025, endYear: 2026 };
const jd = (iso: string) => Date.parse(iso) / 86_400_000 + 2_440_587.5;
const horaryAt = (divinationTime: string, latitude = 80, longitude = 0) => calculateHoraryData({
  divinationTime, horary: { latitude, longitude, quesitedHouse: 7, houseSystem: 'regiomontanus' },
});
const ziweiPerson = (b: typeof birth, gender: 'male' | 'female') => ({
  gender, birth: { year: b.year, month: b.month, day: b.day, timezone: b.timezone,
    clock: { kind: 'exact' as const, hour: b.hour, minute: b.minute, second: b.second } },
});
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

test('逆排 Regiomontanus 在本命、卜卦、Davison 与双 Marks 一致落宫', async () => {
  const polar = { ...birth, year: 2026, month: 6, day: 15, hour: 0, minute: 0, timezone: 0, latitude: 80, longitude: 0 };
  const options = { houseSystem: 'regiomontanus' as const };
  const h = horaryAt('2026-06-15T00:00:00Z');
  const natal = (await calculate('astrolabe', { question, birth: polar, options })).data;
  const { davison, marks } = (await calculate('astrolabe-synastry', {
    question, person1: polar, person2: polar, options,
  })).data;
  const houses = CLASSICAL_PLANETS.map((p) => natal.points.find(({ id }) => id === p)!.house);
  assert.ok(new Set(houses).size > 1);
  assert.deepEqual(CLASSICAL_PLANETS.map((p) => h.planets[p].house), houses);
  assert.equal(h.houseSystemRequested, options.houseSystem);
  assert.equal(h.houseSystem, options.houseSystem);
  for (const chart of [davison!, marks!.person1ToPerson2, marks!.person2ToPerson1]) {
    assert.equal(chart.houseSystemRequested, options.houseSystem);
    assert.equal(chart.houseSystem, options.houseSystem);
    assert.deepEqual(CLASSICAL_PLANETS.map((p) => chart.points.find(({ id }) => id === p)!.house), houses);
  }
  const mixed = [0, 30, 60, 100, 90, 150, 180, 210, 240, 270, 300, 330];
  assert.throws(() => houseAt(10, mixed), /混序/);
  const fallback = resolveHouseCusps(mixed, 46, 'regiomontanus');
  assert.equal(fallback.houseSystem, 'whole_sign');
  assert.match(fallback.fallbackReason!, /混序/);
  assert.equal(houseAt(30, fallback.cusps), 1);
});

test('东京以日出的当地星期定日主，午夜后仍沿用前一日主', async () => {
  const horary = { latitude: 35.6762, longitude: 139.6503 };
  const run = async (divinationTime: string) => (await calculate('horary', { question, divinationTime, horary })).data.planetaryHour!;
  const day = await run('2026-06-15T12:00:00+09:00');
  assert.equal(day.dayRuler, 'moon');
  assert.equal(day.kind, 'day');
  assert.ok(day.start <= jd('2026-06-15T03:00:00Z') && day.end > jd('2026-06-15T03:00:00Z'));
  const night = await run('2026-06-15T02:00:00+09:00');
  assert.equal(night.dayRuler, 'sun');
  assert.equal(night.kind, 'night');
  const order = ['saturn', 'jupiter', 'mars', 'sun', 'venus', 'mercury', 'moon'];
  for (const hour of [day, night]) assert.equal(hour.ruler, order[(order.indexOf(hour.dayRuler) + hour.hour - 1) % 7]);
});

test('组合盘对端独立保留，主端在场时去掉同轴冗余', async () => {
  const same = { question, person1: birth, person2: birth };
  const read = async (points: string[]) => (await calculate('astrolabe-synastry', { ...same, options: {
    points, aspectOrbs: { square: 15 }, maxAspects: 200, includeDavison: false, includeMarks: false,
  } })).data.composite!;
  const oppositionEnds = await read(['desc', 'ic', 'south_node', 'sun']);
  assert.ok(oppositionEnds.aspects.some(({ point1, point2, type }) => [point1, point2].includes('desc') &&
    [point1, point2].includes('ic') && type === 'square'));
  const south = oppositionEnds.points.find(({ id }) => id === 'south_node')!;
  assert.ok(south);
  const mixed = await read(['asc', 'desc', 'ic', 'true_node', 'south_node', 'sun']);
  assert.ok(mixed.aspects.some(({ point1, point2 }) => [point1, point2].includes('ic')));
  assert.ok(mixed.aspects.every(({ point1, point2 }) => ![point1, point2].some((p) => p === 'desc' || p === 'south_node')));
});

test('历史人类图按跨年旧窗口及旧精度验盘，拒绝篡改交会', async () => {
  const source = { birth: { ...birth, month: 12, day: 31, hour: 23, timezone: 0 }, referenceTime: '2028-06-01T00:00:00Z' };
  const current = await calculate('human-design', { question, ...source });
  const data = await calculateHumanDesignContract(source, source.referenceTime, 'calendar-year');
  const saved = clone({ ...current, data });
  const solar = saved.data.lifeReturns.solarReturn.personalityReturn;
  assert.equal(solar.windowStartUtc, '2028-01-01T00:00:00.000Z');
  assert.equal(solar.windowEndUtc, '2028-12-31T23:59:59.999Z');
  assert.equal(saved.data.lifeReturns.uranusOpposition.primaryPass?.longitude, 99.72866753809265);
  assert.match((await reprompt({ method: 'human-design', result: saved, question })).prompt.text, /2028 年太阳回归/);
  solar.primaryPass!.exactTimeMs += 60_000;
  await assert.rejects(() => reprompt({ method: 'human-design', result: saved, question }), /不一致/);
});

test('历史七政保留带性别的实测洞微大限并核验旧小限', async () => {
  const saved = clone(await calculate('qizheng', { question, birth, gender: 'male', flow: { kind: 'year', year: 2026 } }));
  const data = saved.data;
  for (const star of [...data.stars, ...data.flowing!.stars]) {
    Reflect.deleteProperty(star, 'dignityStates');
    star.dignity = star.dignity.split('/').filter((tag) => tag !== '陷').join('/') || '平';
  }
  const limits = data.timeLords!;
  Object.assign(limits, {
    currentMinorLimit: { palace: '命宫', signIndex: 5, signBranch: '巳', nominalAge: 37 },
    ageNote: '民用公元年2026减出生年1990加一得名义虚岁37；小限按节令年支定位。',
    limitation: '命宫按十年加宫内命度除以三起限，各宫内等速退行，以本命实测距星定限宿。交限以年龄区间表示，童限整数虚岁为约数。',
  });
  Reflect.deleteProperty(limits.dongweiStandard, 'role');
  for (const field of ['lichunMinorLimit', 'annualGanZhi', 'minorLimitBasis']) Reflect.deleteProperty(limits, field);
  data.limitations[0] = '洞微交限采用命度三度折一年；童限岁数及化曜格局按所列规则解释。';
  assert.match((await reprompt({ method: 'qizheng', result: saved, question })).prompt.text, /洞微/);
  limits.currentMajorLimit!.limitLongitude += 1;
  await assert.rejects(() => reprompt({ method: 'qizheng', result: saved, question }), /不一致/);
});

test('历史西洋 syncYears 验证先截八条再求交的版本', async () => {
  const base = { question, person1: p1, person2: p2, options: { includeComposite: false, includeMarks: false } };
  const saved = clone(await calculate('astrolabe-synastry', { ...base, syncYears }));
  Reflect.deleteProperty(saved.data.davison!, 'houseSystemRequested');
  const outer = new Set(['jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'true_node']);
  for (const year of saved.data.annualSync!.years) {
    // Calculate all year-midpoint contacts independently and apply the saved display contract.
    const { movingPositionsAt } = await import('../src/systems/astrolabe');
    const moving = movingPositionsAt(jd(`${year.year}-06-15T04:00:00Z`), outer);
    const { charts, settings } = saved.data;
    const getHits = (natal: typeof charts.person1) => moving.flatMap((tr) =>
      [...natal.points, ...natal.derived, ...natal.angles].filter((pt) => settings.points.includes(pt.id as never)).flatMap((pt) => {
        const angle = Math.abs(((tr.longitude - pt.longitude + 540) % 360) - 180);
        const rules = [[0, 'conjunction', '合相'], [60, 'sextile', '六合'], [90, 'square', '刑相'],
          [120, 'trine', '拱相'], [180, 'opposition', '冲相']] as const;
        return rules.filter(([target]) => Math.abs(angle - target) <= 3).map(([target, type, label]) => ({
          transitBody: tr.id, transitName: tr.name, natalPoint: pt.id, natalName: pt.name,
          type, label, angle: target, actualAngle: angle, deviation: Math.abs(angle - target), allowedOrb: 3,
        }));
      })).sort((a, b) => a.deviation - b.deviation).slice(0, 8);
    year.toPerson1 = getHits(charts.person1);
    year.toPerson2 = getHits(charts.person2);
    year.sharedBodies = [...new Set(year.toPerson1.map(({ transitName }) => transitName))]
      .filter((name) => year.toPerson2.some(({ transitName }) => transitName === name));
  }
  assert.match((await reprompt({ method: 'astrolabe-synastry', result: saved, question })).prompt.text, /多年外行星行运同步/);
  saved.data.annualSync!.years[0].toPerson1[0].deviation += 0.1;
  await assert.rejects(() => reprompt({ method: 'astrolabe-synastry', result: saved, question }), /不一致/);
});

test('历史紫微 syncYears 校验旧年中采样，现代按双方出生时区交集', async () => {
  const saved = clone(await calculate('ziwei-synastry', {
    question, person1: ziweiPerson(p1, 'male'), person2: ziweiPerson(p2, 'female'), syncYears,
  }));
  const annual = saved.data.annualSync!;
  for (const year of annual.years) {
    for (const field of ['status', 'sampleTimestamp', 'window']) Reflect.deleteProperty(year, field);
  }
  Reflect.deleteProperty(annual, 'timeZones');
  annual.limitation = '多年流年同步按公历年中定位双方大限与流年宫位及四化，不代表固定日期或必然结果。';
  assert.match((await reprompt({ method: 'ziwei-synastry', result: saved, question })).prompt.text, /出生时区/);
  const year = annual.years[0];
  if (!('person1' in year)) assert.fail('旧年中盘应有大限');
  year.person1.decadal = '伪造大限';
  await assert.rejects(() => reprompt({ method: 'ziwei-synastry', result: saved, question }), /不一致/);

  const baby = { ...birth, year: 2000, month: 1, day: 1, hour: 0, minute: 0, timezone: 14 };
  const result = await calculate('ziwei-synastry', {
    question, person1: ziweiPerson(baby, 'male'), person2: ziweiPerson(baby, 'female'),
    syncYears: { startYear: 1999, endYear: 2000 },
  });
  const sync = result.data.annualSync!;
  assert.deepEqual(sync.timeZones, { person1: 'UTC+14:00', person2: 'UTC+14:00' });
  assert.equal(sync.years[0].status, 'no_overlap');
  assert.deepEqual(sync.years[1].window, {
    startTimestamp: Date.parse('1999-12-31T10:00:00Z'), endTimestamp: Date.parse('2000-12-31T10:00:00Z'),
  });
  assert.match(result.prompt.text, /UTC\+14:00/);
});

test('七政小限按跳日后同一钟点与回拨的第一次出现换岁', () => {
  const palaces = Array.from({ length: 12 }, (_, signIndex) => ({ palace: String(signIndex), signIndex, signBranch: String(signIndex) }));
  const apia = Date.parse('2000-12-30T11:00:00-11:00');
  const ageAt = (iso: string) => qizhengBirthdayMinorLimit(palaces, apia, Date.parse(iso), -11, 14, 'Pacific/Apia').completedAge;
  assert.equal(ageAt('2011-12-31T00:00:00+14:00'), 10);
  assert.equal(ageAt('2011-12-31T10:59:59+14:00'), 10);
  assert.equal(ageAt('2011-12-31T11:00:00+14:00'), 11);
  const ny = Date.parse('2000-11-03T01:30:00-05:00');
  const nyAge = (iso: string, offset: number) =>
    qizhengBirthdayMinorLimit(palaces, ny, Date.parse(iso), -5, offset, 'America/New_York').completedAge;
  assert.equal(nyAge('2024-11-03T01:29:59-04:00', -4), 23);
  assert.equal(nyAge('2024-11-03T01:30:00-04:00', -4), 24);
  assert.equal(nyAge('2024-11-03T01:00:00-05:00', -5), 24);
});

test('七政周期格式合法的越界记录拒解码且不污染缓存', () => {
  const packLongitudes = (values: number[]) => {
    const head = Buffer.alloc(Math.ceil(values.length / 8));
    const bytes = Buffer.alloc(values.length * 7);
    const extras: number[] = [];
    const value = Buffer.alloc(8);
    values.forEach((lon, i) => {
      value.writeDoubleLE(lon);
      value.copy(bytes, i * 7, 0, 7);
      if (value[7] !== 0x40) { head[i >> 3] |= 1 << (i & 7); extras.push(value[7]); }
    });
    return Buffer.concat([head, bytes, Buffer.from(extras)]).toString('base64');
  };
  const start = Date.UTC(2026, 1, 4), end = start + 86_400_000;
  const ingress = (code: number, at: number) => {
    const bytes = Buffer.alloc(10);
    bytes.writeUInt16LE(code);
    bytes.writeDoubleLE(at, 2);
    return bytes.toString('base64');
  };
  const model = { coarse: 0, node: packLongitudes([32, 32]), stations: '', ingresses: ingress(1, start + 1000) };
  const packed = { start, end, planets: packLongitudes(Array(10).fill(30)), true: { ...model }, mean: { ...model } };
  const shard = { years: { 2026: packed } };
  const decode = () => unpackPrecomputedYearlyWindow(shard, 2026, 'true', start, end, 'goal-a2');
  for (const record of [ingress(15, start + 1000), ingress(4095 << 4, start), ingress(1, start - 1000), ingress(1, NaN)]) {
    packed.true.ingresses = record;
    assert.throws(decode, /格式无效/);
  }
  packed.true.ingresses = model.ingresses;
  const station = Buffer.alloc(9);
  station[0] = 254;
  station.writeDoubleLE(start, 1);
  packed.mean.stations = station.toString('base64');
  assert.throws(decode, /格式无效/);
  packed.mean.stations = '';
  packed.planets = packLongitudes([NaN, ...Array(9).fill(30)]);
  assert.throws(decode, /格式无效/);
  packed.planets = packLongitudes(Array(10).fill(30));
  packed.true.coarse++;
  assert.throws(decode, /格式无效/);
  packed.true.coarse--;
  const good = decode();
  assert.equal(good.segments[0].ingress?.sign, 1);
  assert.strictEqual(decode(), good);
  packed.true.ingresses = ingress(15, start + 1000);
  assert.throws(decode, /格式无效/);
  packed.true.ingresses = model.ingresses;
  assert.strictEqual(decode(), good);
});

test('人类图出生前标记 before_birth，出生年份不把出生等同回归', async () => {
  const run = async (referenceTime: string) => calculate('human-design', { question, birth, referenceTime });
  const early = await run('1989-06-01T00:00:00Z');
  assert.equal(early.data.lifeReturns.solarReturn.status, 'before_birth');
  assert.equal(early.data.lifeReturns.solarReturn.personalityReturn.primaryPass, null);
  assert.match(early.prompt.text, /参考时刻早于出生/);
  const natalYear = await run('1990-06-01T00:00:00Z');
  assert.deepEqual(natalYear.data.lifeReturns.solarReturn.personalityReturn.passes, []);
  const next = await run('1991-06-01T00:00:00Z');
  const returns = next.data.lifeReturns.solarReturn.personalityReturn.passes;
  assert.equal(returns.length, 1);
  assert.ok(returns[0].exactTimeMs > Date.parse(next.data.basis.natalUtcIso));
});

test('印占合参使用 Vedha 有效评价与 D10 十宫主', () => {
  const vedic = {
    lagna: { d10SignZh: '白羊' }, houses: [{ house: 10, lordZh: '土星', lordHouseD1: 8 }],
    dashamsha: { tenthLord: { nameZh: '土星', d10SignZh: '双子', d10House: 3 } },
    gochara: { jupiter: { houseFromMoon: 5, outlook: 'benefic', effectiveOutlook: 'mixed', vedhaActive: true } },
  };
  assert.match(extractVedicDepth(vedic).transit, /调整位、受阻/);
  const computed = {
    vedic: { result: { data: vedic } } as HecanComputedEntry,
    bazi: { result: { data: { chart: { pillars: {}, usefulGod: {} } } } } as HecanComputedEntry,
  };
  const matrix = buildCrossTopicMatrix(['vedic', 'bazi'], computed, 'shiye');
  assert.match(matrix, /D1十宫主土星落D10第3宫双子/);
  assert.doesNotMatch(matrix, /土星飞第8宫/);
});

test('命录追问验证分节和核心合参，允许重新选解读主题', async () => {
  const saved = clone(await calculate('minglu', { question, gender: 'male', birth: ziweiPerson(birth, 'male').birth,
    include: { ziwei: true }, prompt: { topic: 'career', detailMode: 'full' } }));
  const resume = (result: typeof saved) => reprompt({ method: 'minglu', result, question: '追问', prompt: { topic: 'timing' } });
  assert.match((await resume(saved)).prompt.text, /岁运与阶段节奏/);
  const section = clone(saved);
  section.data.sections = [];
  await assert.rejects(() => resume(section), /不一致/);
  const synthesis = clone(saved);
  synthesis.data.crossSynthesis.dimensions[0].baziFocus = '伪造日主';
  await assert.rejects(() => resume(synthesis), /不一致/);
});

test('月亮事件精确排序，同源判定空亡、出入相、传光与第三星阻隔', () => {
  const data = horaryAt('2026-06-24T01:00:00Z');
  const { moonEvents, moonFlow, jdUt, voidOfCourse } = data;
  assert.ok(moonEvents.every((event, i) => !i || event.julianDay >= moonEvents[i - 1].julianDay));
  const exacts = moonEvents.filter((event) => event.kind === 'exact_aspect');
  assert.equal(moonFlow.lastAspect?.julianDay, exacts.findLast((event) => event.julianDay <= jdUt)?.julianDay);
  assert.equal(moonFlow.nextAspectBeforeSignExit?.julianDay, exacts.find((event) => event.julianDay > jdUt)?.julianDay);
  assert.equal(voidOfCourse.nextAspect, moonFlow.nextAspectBeforeSignExit?.julianDay);
  for (const { other, aspectDeg, julianDay } of exacts) {
    const delta = embeddedEphemeris.longitude('moon', julianDay) - embeddedEphemeris.longitude(other, julianDay);
    assert.ok(Math.abs(Math.abs(((delta + 540) % 360) - 180) - aspectDeg) < 1e-5);
  }
  const transfer = data.lightTransfers.find(({ exactSequence }) => exactSequence)!;
  assert.equal(transfer.planetA, 'mercury');
  assert.equal(transfer.planetB, 'jupiter');
  assert.deepEqual(transfer.exactSequence, {
    separationJulianDay: moonFlow.lastAspect!.julianDay, perfectionJulianDay: voidOfCourse.nextAspect, completed: false,
  });
  const completed = horaryAt('2026-07-18T13:00:00Z').lightTransfers.find(({ exactSequence }) => exactSequence?.completed);
  assert.ok(completed?.exactSequence);
  const blocked = horaryAt('2026-06-02T04:00:00Z');
  assert.equal(blocked.moonFlow.lastAspect?.other, 'mercury');
  assert.equal(blocked.moonFlow.nextAspectBeforeSignExit?.other, 'mars');
  assert.ok(!blocked.lightTransfers.some(({ exactSequence }) => exactSequence && !exactSequence.completed));
  assert.equal(horaryAt('2026-06-01T00:00:00Z').voidOfCourse.isVoid, true);
  const station = horaryAt('2026-06-29T14:00:00Z').moonEvents.find((event) => event.kind === 'station');
  assert.ok(station?.kind === 'station' && station.body === 'mercury' && station.direction === 'retrograde');
});

test('月亮精确事件热态性能冒烟（不同起盘时刻）', (t) => {
  const epoch = jd('2026-02-01T00:00:00Z');
  const timings: number[] = [];
  for (let i = 0; i < 145; i++) {
    const time = epoch + i / 2;
    const raw = Object.fromEntries(CLASSICAL_PLANETS.map((body) => [body, embeddedEphemeris.position(body, time)])) as
      Parameters<typeof scanHoraryMoonEvents>[2];
    const start = process.cpuUsage();
    const result = scanHoraryMoonEvents(embeddedEphemeris, time, raw);
    const { user, system } = process.cpuUsage(start);
    if (i >= 25) timings.push((user + system) / 1000);
    assert.ok(result.events.length >= 2);
  }
  timings.sort((a, b) => a - b);
  const p95 = timings[Math.ceil(0.95 * timings.length) - 1];
  t.diagnostic(`事件扫描 CPU P95 ${p95.toFixed(3)} ms`);
  assert.ok(p95 < 3, `事件扫描 P95 为 ${p95.toFixed(3)} ms`);
});
