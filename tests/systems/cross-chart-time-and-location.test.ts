import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { houseAt, resolveHouseCusps } from '../../src/systems/astrology/geometry';
import { calculateHoraryData, CLASSICAL_PLANETS, scanHoraryMoonEvents } from '../../src/systems/horary';
import { extractVedicDepth, buildCrossTopicMatrix } from '../../src/systems/hecan/evidence';
import { type HecanComputedEntry } from '../../src/systems/hecan/meta';
import { unpackPrecomputedYearlyWindow } from '../../src/systems/qizheng/period-events';
import { qizhengBirthdayMinorLimit } from '../../src/systems/qizheng/time-lords';
import { readFile } from 'node:fs/promises';
import { SolarTerm } from 'tyme4ts';
import { packRepromptToken, toCompactResult, unpackRepromptToken } from '../../src/core/compact';
import { type QizhengPeriodShard } from '../../src/data/loaders/qizheng-period-data';
import { prepareReprompt, repromptPrepared } from '../../src/reprompt';
import { type RuntimeContext } from '../../src/core/runtime-context';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { resolveBaziPillarClock } from '../../src/systems/bazi/pillars';
import { resolveUnknownBaziSegments } from '../../src/systems/bazi/unknown-time';
import { correctBirthClock, resolveBirthClock } from '../../src/systems/birth-time';
import { resolveBaziRules } from '../../src/systems/defaults';
import { ziweiBirthSegments } from '../../src/systems/ziwei-birth-range';
import { checkRemoteRepromptBudget, remoteCalculationContext, RemoteBudgetError } from '../../src/core/worker-budget';
import { buildDivinationPayload, type DivinationFormStateSnapshot } from '../../src/app/components/divination/divination-form-helpers';
import { calculateFirdaria } from '../../src/systems/astrology/firdaria';
import { buildThreeTierMutagenOverlay, formatThreeTierMutagenOverlay } from '../../src/systems/ziwei-flying';
import { extractBirthProfiles } from '../../src/router-model/birth-extractor';

describe("cross chart time and location", () => {
  const question = '复核命盘';
  const geo = { latitude: 39.9, longitude: 116.4, timezone: 8 };
  const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, ...geo };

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
    const p95BudgetMs = process.env.CI ? 10 : 3;
    assert.ok(p95 < p95BudgetMs, `事件扫描 P95 为 ${p95.toFixed(3)} ms`);
  });

  describe('antimeridian charts and compact', () => {
    const question = '核对盘面';
    const currentTime = '2026-06-15T04:00:00Z';
    const followup = { question: '请复核这张盘', currentTime };
    const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED', path: 'result.data' };
    const baseBirth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0 };
    const solar = { timeStandard: 'true-solar' } as const;

    async function remoteReprompt(request: unknown, context: RuntimeContext = {}) {
      const prepared = await prepareReprompt(request, undefined, { context, remote: true });
      checkRemoteRepromptBudget(prepared.method, prepared.result.data, prepared.prompt ?? prepared.result.promptOptions);
      return repromptPrepared(prepared, remoteCalculationContext(prepared.method, context));
    }

    test('Adak ±180° agrees in standard time and DST for exact Bazi and Bazi/Ziwei candidate boundaries', async () => {
      for (const [month, offset] of [[1, -10], [7, -9]] as const) {
        const date = { year: 2024, month, day: 15, timeZoneId: 'America/Adak' };
        const clock = { hour: 1, minute: 30, second: 0 };
        const births = [-180, 180].map((longitude) => ({ ...date, ...solar, longitude }));
        const [west, east] = await Promise.all(births.map(async (birth) => {
          const exact = { ...birth, ...clock };
          const resolved = resolveBirthClock(exact);
          assert.equal(resolved.timezone, offset);
          const corrected = await correctBirthClock(exact, resolved);
          const bazi = await resolveBaziPillarClock({ ...birth, clock: { kind: 'exact', ...clock } });
          const { states } = await resolveUnknownBaziSegments(birth, resolveBaziRules());
          const { segments } = await ziweiBirthSegments({ ...birth, clock: { kind: 'unknown' } });
          assert.equal(corrected.correction?.longitudeCorrectionMinutes, (-12 - offset) * 60);
          assert.equal(bazi.calculationClock.day, 14);
          return { timestamp: corrected.timestamp, wall: bazi.calculationClock, pillars: bazi.names, states, segments };
        }));
        assert.deepEqual(west, east);
      }
      for (const longitude of [-118, -157.8]) {
        const birth = { ...baseBirth, ...solar, timezone: 8, longitude };
        const resolved = resolveBirthClock(birth);
        const corrected = await correctBirthClock(birth, resolved);
        assert.equal(corrected.dateLineDays, 0);
        assert.equal(corrected.timestamp, trueSolarTime(new Date(resolved.utcTimestamp), longitude).effectiveTimestamp);
      }
    });

    test("Fiji ±180° uses the same Qimen term clock and intercalary palace layout", async () => {
      const birth = { ...solar, year: 2013, month: 6, day: 12, hour: 12, minute: 0, second: 0, timeZoneId: 'Pacific/Fiji' };
      const input = { question, currentTime, birth: { ...birth, longitude: -180 }, juMethod: 'zhirun' } as const;
      const [west, east] = await Promise.all([
        calculate('qimen-lifetime', input),
        calculate('qimen-lifetime', { ...input, birth: { ...birth, longitude: 180 } }),
      ]);
      const [a, b] = [west.data.baseChart, east.data.baseChart];
      assert.equal(a.timestamp, b.timestamp);
      assert.equal(a.termReferenceTimestamp, b.termReferenceTimestamp);
      assert.equal(a.timeInfo.solarTerm, '芒种');
      assert.equal(a.juShu, 6);
      assert.equal(a.timeInfo.isZhiRun, 'true');
      assert.deepEqual(a.timeInfo, b.timeInfo);
      assert.deepEqual(a.ganzhi, b.ganzhi);
      assert.deepEqual(a.jiuGongGe, b.jiuGongGe);
      assert.match((await remoteReprompt({ ...followup, method: west.method, result: west })).prompt.text, /复核/);
    });

    const wallis = { ...solar, year: 2024, month: 6, day: 15, hour: 11, minute: 15, second: 0, timeZoneId: 'Pacific/Wallis', longitude: -176.2 };

    test('remote Qimen rejects bad birth anchors before term work and bounds plausible historical replays', async (t) => {
      const result = await calculate('qimen-lifetime', { question, currentTime, juMethod: 'zhirun',
        birth: { ...baseBirth, ...solar, timeZoneId: 'Asia/Shanghai', longitude: 121.5 } });
      const termSteps = t.mock.method(SolarTerm.prototype, 'next');
      const call = (saved: typeof result) => remoteReprompt({ ...followup, method: result.method, result: saved });
      const badAnchor = structuredClone(result);
      badAnchor.data.basis.birthTimestamp += 1000;
      await assert.rejects(call(badAnchor), tampered);
      assert.equal(termSteps.mock.callCount(), 0);

      await call(result);
      const onePass = termSteps.mock.callCount();
      assert(onePass > 0);
      termSteps.mock.resetCalls();
      const forged = structuredClone(result);
      forged.data.stages[0].calendarStart = '1900-01-01';
      await assert.rejects(call(forged), tampered);
      assert(termSteps.mock.callCount() <= 2 * onePass);
    });

    test('remote Qizheng rejects a bad endpoint before fetching the annual ephemeris', async () => {
      const shard: QizhengPeriodShard = JSON.parse(await readFile(
        new URL('../../src/systems/qizheng/period-data/shard-2025-2049.json', import.meta.url), 'utf8',
      ));
      let loads = 0;
      const context = { qizhengPeriodData: async () => { loads++; return shard; } };
      const result = await calculate('qizheng-range', { question, currentTime, birth: { ...wallis, latitude: -13.3 },
        flow: { kind: 'year', year: 2026 }, periodEvents: true,
        range: { start: '2024-06-14T23:15:00Z', end: '2024-06-14T23:15:01Z' },
      }, context);
      const call = () => remoteReprompt({ ...followup, method: result.method, result }, context);
      loads = 0;
      await call();
      assert.equal(loads, 1);
      loads = 0;
      result.data.branches[0].first.basis.utcDateTime = '2024-06-13T23:15:00.000Z';
      await assert.rejects(call(), tampered);
      assert.equal(loads, 0);
    });

    test("remote astrolabe checks birth anchors before loading asteroid data", async () => {
      const input = {
        question, currentTime, birth: { ...baseBirth, latitude: 31.2, longitude: 121.5, timeZoneId: 'PRC' },
        options: { houseSystem: 'whole_sign', includeAsteroids: true },
        flow: { reference: { kind: 'instant', at: currentTime }, techniques: ['profection'],
          period: { start: '2026-06-15T00:00:00Z', end: '2026-06-16T00:00:00Z', pageDays: 1, bodies: ['moon'], kinds: ['house_ingress'] } },
      } as const;
      const result = await calculate('astrolabe', input);
      const methods = {
        ceres: () => import('../../src/systems/astrology/data/ceres_cheb.js'),
        pallas: () => import('../../src/systems/astrology/data/pallas_cheb.js'),
        juno: () => import('../../src/systems/astrology/data/juno_cheb.js'),
        vesta: () => import('../../src/systems/astrology/data/vesta_cheb.js'),
      };
      let loads = 0;
      const context: RuntimeContext = { asteroidData: async (name) => { loads++; return (await methods[name]()).default; } };
      const call = (saved: typeof result) => remoteReprompt({ ...followup, method: result.method, result: saved }, context);

      const badAnchor = structuredClone(result);
      badAnchor.data.basis.utcDateTime = '1990-05-15T00:00:00.000Z';
      await assert.rejects(call(badAnchor), tampered);
      assert.equal(loads, 0);
      const forged = structuredClone(result);
      forged.data.limitations.push('伪造');
      await assert.rejects(call(forged), tampered);
      assert.equal(loads, 4);
    });

    test('user prompts retain the actual UTC instant and the true-solar clock basis for three methods', async () => {
      const divinationTime = '2024-06-20T20:50:50Z';
      for (const method of ['qimen', 'liuren', 'jinkoujue'] as const) {
        const result = await calculate(method, { question, currentTime, divinationTime, [method]: { ...solar, longitude: 105 } },
          { promptProfile: 'user' });
        const text = result.prompt.text;
        assert.match(text, /真太阳时(?:钟表)?：2024-06-21 [\d:]+（[^）]*北京时间[^）]*）/);
        assert.doesNotMatch(text, /经度修正|均时差|提示词时间/);
        assert.match(text, /(?:节气|年月)[^。\n]*(?:实际(?:起[局课]|节气瞬时))/);
      }
    });

    test('Bazi-Ziwei returns the same candidateIndex validation on full and d2 reprompts', async () => {
      for (const clock of [{ kind: 'unknown' }, { kind: 'exact', hour: 14, minute: 30, second: 0 }]) {
        const result = await calculate('bazi-ziwei', { question, currentTime, gender: 'female',
          birth: { year: 1990, month: 5, day: 15, timezone: 8, clock } });
        const token = await packRepromptToken(result, 4096);
        assert.match(token, /^mingyu:v2:d2:/);
        const prompt = { candidateIndex: clock.kind === 'exact' ? 0 : 200 };
        const error = { code: 'INPUT_VALIDATION_ERROR', path: 'prompt.candidateIndex',
          message: clock.kind === 'exact' ? '精确出生不接受候选索引。' : '合参出生候选索引超出范围。' };
        await assert.rejects(remoteReprompt({ ...followup, prompt, method: result.method, result }), error);
        await assert.rejects(remoteReprompt({ ...followup, prompt, repromptToken: token }), error);
      }
    });

    test('compacting detaches prompt and summary and captures each in-flight d1 point snapshot', async () => {
      const result = await calculate('qimen', { question, currentTime, divinationTime: '2026-06-17T04:00:00Z',
        qimen: { ...solar, longitude: 105 } });
      const original = structuredClone(result);
      const compact = await toCompactResult(result);
      const compactSummary = compact.summary as typeof result.summary;
      compactSummary.lines.push('caller edit');
      compact.prompt.text = 'caller edit';
      assert.deepEqual(result.prompt, original.prompt);
      assert.deepEqual(result.summary, original.summary);

      const first = packRepromptToken(result);
      result.currentTime = '2026-06-18T04:00:00Z';
      result.data.pointSnapshotTime.timestamp += 1000;
      const second = packRepromptToken(result);
      const [firstToken, secondToken] = await Promise.all([first, second]);
      assert.match(firstToken, /^mingyu:v2:d1:/);
      const [a, b] = await Promise.all([unpackRepromptToken(firstToken), unpackRepromptToken(secondToken)]);
      assert.deepEqual(a.timeBasis, original.timeBasis);
      assert.deepEqual(a.pointTimeInput, original.pointTimeInput);
      assert.deepEqual(a.data.pointSnapshotTime, original.data.pointSnapshotTime);
      assert.deepEqual(b.data.pointSnapshotTime, result.data.pointSnapshotTime);
      assert.equal(a.currentTime, original.currentTime);
      assert.equal(b.currentTime, result.currentTime);
      assert.deepEqual(await reprompt({ ...followup, repromptToken: firstToken }),
        await reprompt({ ...followup, method: original.method, result: original }));
    });

    test('overlapping d2 recipes snapshot their time, envelope metadata and byte limit', async () => {
      const point = await calculate('qimen', { question, currentTime, divinationTime: '2026-06-17T04:00:00Z' });
      const natal = await calculate('bazi-ziwei', { question, currentTime, gender: 'female',
        birth: { year: 1990, month: 5, day: 15, timezone: 8, clock: { kind: 'unknown' } } });
      // d2 recipes are reserved for birth methods. Test that their optional envelope metadata also survives.
      const result = { ...natal, timeBasis: structuredClone(point.timeBasis), pointTimeInput: point.pointTimeInput };
      const originalBasis = structuredClone(result.timeBasis);
      const first = packRepromptToken(result, 4096);
      result.currentTime = '2026-06-18T04:00:00Z';
      result.timeBasis.originalInput.timezoneOffsetMinutes = 0;
      const second = packRepromptToken(result, 4096);
      await assert.rejects(packRepromptToken(result, 50), RemoteBudgetError);
      const [a, b] = await Promise.all([first, second].map(async (pending) => {
        const token = await pending;
        assert.match(token, /^mingyu:v2:d2:/);
        return unpackRepromptToken(token);
      }));
      assert.equal(a.currentTime, currentTime);
      assert.equal(b.currentTime, result.currentTime);
      assert.deepEqual(a.timeBasis, originalBasis);
      assert.deepEqual(b.timeBasis, result.timeBasis);
      assert.deepEqual(a.pointTimeInput, point.pointTimeInput);
      assert.deepEqual(b.pointTimeInput, point.pointTimeInput);
    });
  });
});

describe("natal input and chart boundaries", () => {
  test('浏览器端古典卜卦对海外地点输出 UTC 时刻，按当地经度太阳日计行星日主而非北京时间', async () => {
    // 2026-01-16 05:00 (+08:00) = 2026-01-15T21:00:00.000Z：北京已是周五（金星），火奴鲁鲁仍是周四（木星）
    const form = {
      method: 'horary',
      question: '海外签约时机如何？',
      timeMode: 'custom',
      customDate: '2026-01-16',
      customTime: '05:00',
      liveNowDate: new Date('2026-01-15T21:00:00.000Z'),
      placeLatitude: 21.3069,
      placeLongitude: -157.8583,
      horaryQuesitedHouse: 7,
      horaryHouseSystem: 'regiomontanus',
    } as DivinationFormStateSnapshot;

    const payload = buildDivinationPayload(form);
    assert.equal(payload.divinationTime, '2026-01-15T21:00:00.000Z');

    const fromUi = await calculate('horary', payload as Parameters<typeof calculate>[1]);
    const directUtc = await calculate('horary', {
      question: '海外签约时机如何？',
      divinationTime: '2026-01-15T21:00:00Z',
      horary: {
        latitude: 21.3069,
        longitude: -157.8583,
        quesitedHouse: 7,
        houseSystem: 'regiomontanus',
      },
    });
    const sameInstantBeijingOffset = await calculate('horary', {
      question: '海外签约时机如何？',
      divinationTime: '2026-01-16T05:00:00+08:00',
      horary: {
        latitude: 21.3069,
        longitude: -157.8583,
        quesitedHouse: 7,
        houseSystem: 'regiomontanus',
      },
    });

    const uiData = fromUi.data as { planetaryHour: { dayRuler: string; hourRuler: string }; radicality: { isRadical: boolean } };
    const utcData = directUtc.data as typeof uiData;
    const offsetData = sameInstantBeijingOffset.data as typeof uiData;

    assert.equal(uiData.planetaryHour.dayRuler, 'jupiter');
    assert.equal(utcData.planetaryHour.dayRuler, 'jupiter');
    assert.equal(offsetData.planetaryHour.dayRuler, 'jupiter');
    assert.equal(uiData.planetaryHour.hourRuler, utcData.planetaryHour.hourRuler);
    assert.equal(offsetData.planetaryHour.hourRuler, utcData.planetaryHour.hourRuler);
    assert.equal(uiData.radicality.isRadical, utcData.radicality.isRadical);
    assert.equal(offsetData.radicality.isRadical, utcData.radicality.isRadical);
  });

  test('A2 紫微三代四化叠宫引擎：精准检出双忌叠冲、双禄叠加与禄忌交战并进入紫微运限提示词', async () => {
    // 1. 单元测试纯逻辑：构造包含生年忌 + 大限忌同宫、生年禄 + 流年禄同宫的 12 宫
    const mockPalaces = Array.from({ length: 12 }, (_, idx) => ({
      index: idx,
      name: ['命宫', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '交友', '官禄', '田宅', '福德', '父母'][idx]!,
      earthlyBranch: ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'][idx]!,
      majorStars:
        idx === 4
          ? [{ name: '武曲', mutagen: '忌' }]
          : idx === 8
            ? [{ name: '廉贞', mutagen: '禄' }]
            : [{ name: '紫微' }],
      minorStars: [],
    }));
    const decadal = [
      { mutagen: '忌' as const, star: '武曲', targetIndex: 4, natalPalace: '财帛', targetBranch: '辰', scopePalace: '大限迁移' },
      { mutagen: '禄' as const, star: '廉贞', targetIndex: 8, natalPalace: '官禄', targetBranch: '申', scopePalace: '大限财帛' },
    ];
    const yearly = [
      { mutagen: '禄' as const, star: '武曲', targetIndex: 4, natalPalace: '财帛', targetBranch: '辰', scopePalace: '流年命宫' },
    ];
    const overlay = buildThreeTierMutagenOverlay(mockPalaces, decadal, yearly);
    assert.ok(overlay.some((item) => item.kind === 'multi-ji' && item.natalPalace === '财帛' && item.oppositeNatalPalace === '福德'));
    assert.ok(overlay.some((item) => item.kind === 'multi-lu' && item.natalPalace === '官禄'));
    assert.ok(overlay.some((item) => item.kind === 'lu-ji-clash' && item.natalPalace === '财帛'));
    const formatted = formatThreeTierMutagenOverlay(overlay);
    assert.match(formatted, /双忌叠冲.*直冲对宫本命福德/);
    assert.match(formatted, /双禄叠加/);
    assert.match(formatted, /禄忌交战/);

    // 2. 端到端真实紫微排盘（含大限+流年）正常输出无异常
    const res = await calculate('ziwei', {
      question: '看看今年流年事业与财运变化',
      gender: 'male',
      birth: {
        calendar: 'solar',
        year: 1990,
        month: 5,
        day: 15,
        timezone: 8,
        timeStandard: 'civil',
        clock: { kind: 'exact', hour: 14, minute: 30, second: 0 },
      },
      referenceTime: '2026-06-15T12:00:00+08:00',
    });
    assert.equal(res.method, 'ziwei');
    assert.ok(res.prompt.text.includes('【运限】'));
  });

  test('A4 西洋星盘古典法达星限（Firdaria）昼夜盘顺序与副限准确，并自动并入星盘推运提示词', async () => {
    // 昼盘 0–10岁太阳，10–18岁金星，18–31岁水星，31–40岁月亮
    const dayAge35 = calculateFirdaria('1990-05-15T06:30:00Z', '2025-11-15T06:30:00Z', true);
    assert.ok(dayAge35);
    assert.equal(dayAge35.majorRuler, '月亮');
    assert.equal(dayAge35.majorStartAge, 31);
    assert.equal(dayAge35.majorEndAge, 40);
    assert.ok(dayAge35.subRuler !== null);

    // 夜盘 0–9岁月亮，9–20岁土星，20–32岁木星，32–39岁火星
    const nightAge35 = calculateFirdaria('1990-05-15T14:30:00Z', '2025-11-15T14:30:00Z', false);
    assert.ok(nightAge35);
    assert.equal(nightAge35.majorRuler, '火星');
    assert.equal(nightAge35.majorStartAge, 32);
    assert.equal(nightAge35.majorEndAge, 39);

    // 端到端西洋星盘推运包含【古典法达星限】
    const astroRes = await calculate('astrolabe', {
      question: '看看2026年运势重点',
      birth: {
        year: 1990,
        month: 5,
        day: 15,
        hour: 14,
        minute: 30,
        second: 0,
        latitude: 39.9042,
        longitude: 116.4074,
        timezone: 8,
      },
      flow: { reference: { kind: 'year', year: 2026 } },
    });
    assert.ok(astroRes.prompt.text.includes('【古典法达星限】'));
  });

  test('R2 端侧生辰提取：准确分离问事目的地城市与出生地点，避免误把想去上海当成生在上海', () => {
    const destOnly = extractBirthProfiles('1992年5月12日早上10点男，想问今年去上海发展合适吗？');
    assert.equal(destOnly.profiles.length, 1);
    assert.equal(destOnly.profiles[0]!.birthPlace, undefined);

    const bothPlaces = extractBirthProfiles('1992年5月12日早上10点男，出生在成都，今年想去上海发展合适吗？');
    assert.equal(bothPlaces.profiles.length, 1);
    assert.ok(bothPlaces.profiles[0]!.birthPlace?.includes('成都'));

    const fuzzyTime = extractBirthProfiles('1995年8月20日吃完晚饭女，看看下半年感情');
    assert.equal(fuzzyTime.profiles.length, 1);
    assert.equal(fuzzyTime.profiles[0]!.timeIndex, 10);
  });
});
