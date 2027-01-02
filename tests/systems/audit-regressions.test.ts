import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { describe, test } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import worker from '../../src/worker';
import { simultaneousTransits } from '../../src/systems/astrolabe/annual-sky';
import { simultaneousWindows } from '../../src/systems/astrolabe/annual-windows';
import { bracketedAngleSecond } from '../../src/systems/astrolabe/angle-brackets';
import { buildLightweightOuterTransitSection, type AstrolabeIndependentData } from '../../src/systems/astrolabe/compact-transit';
import { stationEnd, stationStart } from '../../src/systems/astrolabe/station-format';
import { westernStations } from '../../src/systems/astrolabe/station-index';
import { longitudeArc } from '../../src/systems/astronomy/longitude-arc';
import { normalizeDegrees, signedDegreesDifference } from '../../src/systems/astronomy/circle-math';
import { DAY_MS, timestampToJulianDay } from '../../src/systems/astronomy/ephemeris';
import { bracketedRoot, monotoneBracketedRoot } from '../../src/systems/astronomy/root-finder';
import { embeddedEphemeris } from '../../src/systems/astrology/ephemeris';
import { calculateLifeReturns } from '../../src/systems/human-design/cycles';
import { vedicTransitYear } from '../../src/systems/vedic/gochara-events';
import type { VedicChartData } from '../../src/systems/vedic/gochara-adjudication';
import { createPeriodSampleCache, prepareWindow, refinePeriodStations } from '../../src/systems/qizheng/period-events';
import { getSolarDateFromLunarDate, lunarYearStartBeijing } from '../../src/systems/lunar-calendar';
import { createUtcTimestamp } from '../../src/systems/shared/fixed-offset-time';
import { calculateFullHecan } from '../../src/systems/hecan/index';

describe('audit regressions: astro and classical systems', () => {
  test('tampered character-query and zhouyi reprompt return 400 REPROMPT_SNAPSHOT_TAMPERED with zero unhandled rejections', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on('unhandledRejection', onUnhandled);
    try {
      const cq = await calculate('character-query', { query: { kind: 'text', text: '知远' }, question: '测字' });
      const zy = await calculate('zhouyi', { query: { kind: 'hexagram', name: '乾' }, question: '卦象' });

      const cqTamperedVariants = [
        { ...cq, data: { ...(cq.data as Record<string, unknown>), result: null } },
        { ...cq, data: { ...(cq.data as Record<string, unknown>), result: 123 } },
        (() => {
          const data = { ...(cq.data as Record<string, unknown>) };
          delete data.result;
          return { ...cq, data };
        })(),
      ];
      const zyTamperedVariants = [
        { ...zy, data: { ...(zy.data as Record<string, unknown>), result: null } },
        (() => {
          const data = { ...(zy.data as Record<string, unknown>) };
          delete data.result;
          return { ...zy, data };
        })(),
      ];

      for (const bad of cqTamperedVariants) {
        await assert.rejects(() => reprompt({ method: 'character-query', question: '测字', result: bad }), {
          code: 'REPROMPT_SNAPSHOT_TAMPERED',
        });
      }
      for (const bad of zyTamperedVariants) {
        await assert.rejects(() => reprompt({ method: 'zhouyi', question: '卦象', result: bad }), {
          code: 'REPROMPT_SNAPSHOT_TAMPERED',
        });
      }

      const httpRes = await worker.fetch(
        new Request('https://example.com/api/prompt', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            method: 'character-query',
            question: '测字',
            result: cqTamperedVariants[0],
          }),
        }),
        {} as never,
      );
      assert.equal(httpRes.status, 400);
      assert.equal(((await httpRes.json()) as { code?: string }).code, 'REPROMPT_SNAPSHOT_TAMPERED');

      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(unhandled.length, 0);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  test('astrolabe-synastry syncYears returns consistent results and fast warm cached CPU', async () => {
    const input = {
      question: '两年合盘趋势',
      person1: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      person2: { year: 1992, month: 8, day: 12, hour: 9, minute: 0, latitude: 31.2, longitude: 121.5, timezone: 8 },
      syncYears: { startYear: 2026, endYear: 2027 },
      currentTime: '2026-06-15T04:00:00Z',
    };
    const first = await calculate('astrolabe-synastry', input);
    const startCpu = process.cpuUsage();
    const second = await calculate('astrolabe-synastry', input);
    const delta = process.cpuUsage(startCpu);
    const warmCpuMs = (delta.user + delta.system) / 1000;

    assert.deepEqual(second.data, first.data);
    assert.ok(warmCpuMs < 50, `expected warm cached CPU < 50ms, got ${warmCpuMs.toFixed(2)}ms`);
  });

  test('compact-transit includes right boundary (right - 1) approaching transit', async () => {
    const natal = await calculate('astrolabe', {
      question: '2027年运势',
      birth: { year: 1995, month: 9, day: 20, hour: 12, minute: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
    });
    const baseData = natal.data as unknown as AstrolabeIndependentData;
    const data: AstrolabeIndependentData = {
      ...baseData,
      points: baseData.points.map((point) => point.id === 'sun' ? { ...point, longitude: 177.357 } : point),
    };
    const section = buildLightweightOuterTransitSection(data, '2027年运势', '2027-12-30T00:00:00Z');
    assert.match(section, /2027-12-31 23:59:59行运木星合相本命太阳\(最紧偏差0\.0\d+°\)/);
  });

  test('human-design/cycles, vedic/gochara-events, and qizheng/period-events isolate caches properly', async () => {
    // 1. human-design mutation isolation via calculate
    const hdInput = {
      question: '今年的太阳回归与过境通道有哪些？',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      referenceTime: '2026-06-15T04:00:00Z',
    };
    const hd1 = await calculate('human-design', hdInput);
    const hd1Returns = (hd1.data as {
      lifeReturns: {
        saturnReturns: Array<{ passes: Array<{ exactTimeMs: number }> }>;
        uranusOpposition: { passes: Array<{ exactTimeMs: number }> };
      };
    }).lifeReturns;
    const origSatPass = hd1Returns.saturnReturns[0]!.passes[0]!.exactTimeMs;
    const origSatLen = hd1Returns.saturnReturns.length;
    const origUrPass = hd1Returns.uranusOpposition.passes[0]!.exactTimeMs;
    hd1Returns.saturnReturns[0]!.passes[0]!.exactTimeMs = 123;
    hd1Returns.saturnReturns.push(hd1Returns.saturnReturns[0]!);
    hd1Returns.uranusOpposition.passes[0]!.exactTimeMs = 456;

    const hd2 = await calculate('human-design', hdInput);
    const hd2Returns = (hd2.data as typeof hd1Returns).lifeReturns;
    assert.equal(hd2Returns.saturnReturns[0]!.passes[0]!.exactTimeMs, origSatPass);
    assert.equal(hd2Returns.saturnReturns.length, origSatLen);
    assert.equal(hd2Returns.uranusOpposition.passes[0]!.exactTimeMs, origUrPass);

    // 2. human-design ephemeris.longitudeAt cache scoping
    const makeStubLon = (offset: number) => (_body: string, ts: number) => ((ts / 86_400_000) + offset) % 360;
    const stubActivations = () => ({ personality: [], design: [] }) as never;
    const stubCross = { angle: 'right' as const, angleZh: '右角', personality: [], design: [] };
    const natalMs = Date.UTC(1990, 4, 15, 6, 30);
    const refMs = Date.UTC(2026, 5, 15, 4, 0);
    const lr1 = calculateLifeReturns(natalMs, refMs, [], { longitudeAt: makeStubLon(10), activationsAt: stubActivations }, stubCross, undefined, 999);
    const lr2 = calculateLifeReturns(natalMs, refMs, [], { longitudeAt: makeStubLon(40), activationsAt: stubActivations }, stubCross, undefined, 999);
    assert.notEqual(lr1.saturnReturns[0]?.targetLongitude, lr2.saturnReturns[0]?.targetLongitude);

    // 3. vedic/gochara-events mutation isolation
    const vedic = await calculate('vedic', {
      question: '行运如何？',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      referenceTime: '2028-06-15T04:00:00Z',
    });
    const vData = vedic.data as unknown as VedicChartData;
    const vy1 = vedicTransitYear(vData, 2028);
    const origIngLen = vy1.ingresses.length;
    const origSatRef = vy1.reference.saturn;
    const origSharedLen = vy1.doubleTransit[0]!.shared.length;
    vy1.ingresses.push(vy1.ingresses[0]!);
    vy1.reference.saturn = 99;
    vy1.doubleTransit[0]!.shared.push(99);
    const vy2 = vedicTransitYear(vData, 2028);
    assert.equal(vy2.ingresses.length, origIngLen);
    assert.equal(vy2.reference.saturn, origSatRef);
    assert.equal(vy2.doubleTransit[0]!.shared.length, origSharedLen);

    // 4. qizheng/period-events nodeModel & custom sampler cache isolation
    const qzInput = {
      mode: 'yearly' as const,
      startUtcMs: Date.UTC(2026, 0, 1),
      endUtcMs: Date.UTC(2026, 1, 1),
      bodies: ['罗睺(火余)'],
    };
    const baseWindow = prepareWindow(qzInput);
    const trueRefined = refinePeriodStations(baseWindow, { ...qzInput, nodeModel: 'true' });
    const meanRefined = refinePeriodStations(baseWindow, { ...qzInput, nodeModel: 'mean' });
    assert.notEqual(trueRefined, meanRefined);
    const customSampler = createPeriodSampleCache((_ts, names) => new Map(names.map((name) => [name, 42])), 64);
    const customRefined = refinePeriodStations(baseWindow, { ...qzInput, nodeModel: 'true' }, customSampler);
    assert.notEqual(customRefined, trueRefined);
  });

  test('lunarYearStartBeijing converts pre-1582 years proleptically', () => {
    for (const year of [1500, 1550, 1581, 1582, 1583]) {
      const solar = getSolarDateFromLunarDate(year, 1, 1);
      const expected = createUtcTimestamp(solar.year, solar.month - 1, solar.day, -8);
      assert.equal(lunarYearStartBeijing(year), expected, `year ${year}`);
    }
    assert.equal(new Date(lunarYearStartBeijing(1500)).toISOString(), '1500-02-08T16:00:00.000Z');
  });

  test('synastry minor guard triggers when person1 is adult and person2 is minor', async () => {
    const currentTime = '2027-01-02T02:00:00Z';
    const baziSyn = await calculate('bazi-synastry', {
      question: '合婚感情',
      relationship: 'marriage',
      currentTime,
      person1: { year: 1985, month: 6, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
      person2: { year: 2020, month: 6, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
    });
    assert.match(baziSyn.prompt.text, /成长与潜质焦点/);
    assert.doesNotMatch(baziSyn.prompt.text, /3\. 感情焦点：/);
    const baziReprompt = await reprompt({ method: 'bazi-synastry', question: '合婚感情', result: baziSyn });
    assert.match(baziReprompt.prompt.text, /成长与潜质焦点/);

    const ziweiSyn = await calculate('ziwei-synastry', {
      question: '合婚感情',
      relationship: 'marriage',
      currentTime,
      person1: { gender: 'male', birth: { year: 1985, month: 6, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 } },
      person2: { gender: 'female', birth: { year: 2020, month: 6, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 } },
    });
    assert.match(ziweiSyn.prompt.text, /成长与潜质焦点/);
    assert.doesNotMatch(ziweiSyn.prompt.text, /3\. 感情焦点：/);
    const ziweiReprompt = await reprompt({ method: 'ziwei-synastry', question: '合婚感情', result: ziweiSyn });
    assert.match(ziweiReprompt.prompt.text, /成长与潜质焦点/);
  });

  test('hasDstWarning parity across bazi-ziwei, chinese-name, chinese-naming, and qimen-lifetime DST warning', async () => {
    const birth1990 = {
      year: 1990, month: 6, day: 15,
      clock: { kind: 'exact' as const, hour: 11, minute: 30, second: 0 },
      timezone: 8, applyChinaDst: false,
    };
    const bz = await calculate('bazi-ziwei', {
      question: '命盘', birth: birth1990, gender: 'male', referenceTime: '2027-01-02T02:00:00Z',
    });
    assert.match(bz.prompt.text, /前置定盘核验[\s\S]*夏令时/);

    const cname = await calculate('chinese-name', {
      fullName: '张知远', question: '姓名', birth: birth1990,
    });
    assert.match(cname.prompt.text, /前置定盘核验[\s\S]*夏令时/);

    const cnaming = await calculate('chinese-naming', {
      surname: '张', givenNameLength: 2, limit: 3, question: '起名', birth: birth1990,
    });
    assert.match(cnaming.prompt.text, /前置定盘核验[\s\S]*夏令时/);

    const qml = await calculate('qimen-lifetime', {
      question: '终身局',
      birth: { year: 1990, month: 6, day: 15, hour: 11, minute: 30, second: 0, timezone: 8, applyChinaDst: false },
      gender: 'male',
      stagePolicy: { model: 'decadalGanzhi' },
    });
    assert.match(qml.prompt.text, /夏令时/);
  });

  test('hecan emits split-zi day-pillar divergence notice when BaZi and ZiWei day pillars differ', async () => {
    const { result } = await calculateFullHecan({
      question: '综合看盘',
      gender: 'male',
      birth: {
        year: 1995, month: 6, day: 15,
        clock: { kind: 'exact', hour: 23, minute: 30, second: 0 },
        timezone: 8,
      },
      baziRules: { ziHourMode: 'split-zi' },
      systems: ['bazi', 'ziwei'],
      referenceTime: '2027-01-02T02:00:00Z',
    });
    assert.match(result.prompt.text, /丁丑/);
    assert.match(result.prompt.text, /戊寅/);
    assert.match(result.prompt.text, /日柱/);
  });

  test('simultaneousTransits deduplicates axis mirrors, keeps exact 2045 windows, and bounds uncached CPU', async () => {
    const syn = await calculate('astrolabe-synastry', {
      question: '合盘',
      person1: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      person2: { year: 1992, month: 8, day: 12, hour: 9, minute: 0, latitude: 31.2, longitude: 121.5, timezone: 8 },
      currentTime: '2026-06-15T04:00:00Z',
    });
    const c1 = syn.data.charts.person1 as AstrolabeIndependentData;
    const c2 = syn.data.charts.person2 as AstrolabeIndependentData;
    const pick = (c: AstrolabeIndependentData) => [...c.points, ...c.derived, ...c.angles]
      .map((p) => ({ id: p.id, name: p.name, longitude: p.longitude }));
    const p1 = pick(c1);
    const p2 = pick(c2);
    const bothBornAt = Math.max(Date.parse(c1.basis.utcDateTime), Date.parse(c2.basis.utcDateTime));

    const t0 = performance.now();
    const full = simultaneousTransits(2045, bothBornAt, p1, p2, 3);
    const wallMs = performance.now() - t0;

    // Removing mirrored axis endpoints must keep identical sharedBodies, windows, and hit timestamps/deviations.
    const dropMirrors = (pts: typeof p1) => pts.filter((p) => !['desc', 'ic', 'south_node'].includes(p.id));
    const withoutMirrors = simultaneousTransits(2045, bothBornAt, dropMirrors(p1), dropMirrors(p2), 3);

    assert.deepEqual(full.sharedBodies, ['木星', '土星', '天王星', '海王星', '冥王星', '北交点']);
    assert.deepEqual(full.windows, withoutMirrors.windows);
    assert.deepEqual(full.toPerson1, withoutMirrors.toPerson1);
    assert.deepEqual(full.toPerson2, withoutMirrors.toPerson2);
    assert.equal(full.windows.length, 13);
    assert.equal(full.toPerson1.length, 14);
    assert.equal(full.toPerson2.length, 21);
    // Exact pre-optimization baseline timestamps for 2045 (includes retrograde outer planets + true_node).
    assert.equal(full.windows[0]?.from, 2366812800000);
    assert.equal(full.windows[0]?.until, 2371984403749);
    const northNodeWindow = full.windows.find((w) => w.transitName === '北交点' && w.centerPasses.includes(2391080218685));
    assert.ok(northNodeWindow, 'expected exact baseline true_node centerPass timestamp');
    assert.equal(northNodeWindow.from, 2381163836174);
    assert.ok(wallMs < 600, `expected uncached 1-year simultaneousTransits < 600ms, got ${wallMs.toFixed(2)}ms`);
  });

  test('simultaneousWindows skips out-of-range shifts and memoizes repeated crossing queries', () => {
    const start = 0;
    const end = 10_000;
    const calls: number[] = [];
    const sample = (t: number) => 100 + (t / end) * 10; // shift range [0, 10]
    const track = {
      sample,
      extrema: Object.freeze([start, end - 1]),
      ingresses: () => [],
      crossings: (target: number) => {
        calls.push(target);
        const t = ((target - 100) / 10) * end;
        return t >= start && t < end ? [{ at: t, direction: 1 as const }] : [];
      },
    };
    const windows = simultaneousWindows(track, '木星', 100, start, end, [0, 1], [0, 1], 2, 0, 10);
    assert.equal(windows.length, 1);
    // band.low = -2 (< 0) must be skipped; repeated center shifts (0, 0.5, 1) must be memoized.
    assert.ok(calls.every((target) => target >= 100 - 1e-9 && target <= 110 + 1e-9), `unexpected out-of-range call: ${calls}`);
    assert.equal(new Set(calls).size, calls.length, `expected memoized crossings, got ${calls}`);
  });

  test('longitudeArc segment bounds preserve crossings and exact turning-point touches', () => {
    const start = Date.UTC(2026, 0, 1);
    const end = start + 20 * 86_400_000;
    const mid = start + 10 * 86_400_000;
    // Quadratic parabola peaking at 110° at exact midpoint (day 10).
    const sample = (t: number) => {
      const days = (t - mid) / 86_400_000;
      return 110 - 0.05 * days * days;
    };
    const velocity = (t: number) => -0.1 * ((t - mid) / 86_400_000);
    const arc = longitudeArc(start, end, sample, 0.2, false, velocity, [mid]);
    assert.deepEqual(arc.crossings(110), [{ at: mid, direction: 0 }]);
    const twoHits = arc.crossings(108);
    assert.equal(twoHits.length, 2);
    assert.equal(twoHits[0]?.direction, 1);
    assert.equal(twoHits[1]?.direction, -1);
    assert.deepEqual(arc.crossings(112), []);
    assert.deepEqual(arc.crossings(90), []);
  });

  test('station-index and angle-brackets ignore unknown and prototype keys cleanly', () => {
    for (const key of ['toString', 'constructor', '__proto__', 'unknown_body']) {
      assert.equal(westernStations(key, stationStart, stationEnd - 1), undefined);
      assert.equal(bracketedAngleSecond(key, 'saturn', 0, stationStart, stationEnd - 1), undefined);
      assert.equal(bracketedAngleSecond('saturn', key, 0, stationStart, stationEnd - 1), undefined);
    }
  });

  test('monotoneBracketedRoot matches bracketedRoot bit-for-bit across all 6 slow bodies with >= 2.5x fewer samples', () => {
    const noop = () => 1;
    assert.equal(monotoneBracketedRoot(noop, Number.NaN, 100, 1, -1, 1), null);
    assert.equal(monotoneBracketedRoot(noop, 100, 0, 1, -1, 1), null);
    assert.equal(monotoneBracketedRoot(noop, 0, 100, 0, -1, 1), null);
    assert.equal(monotoneBracketedRoot(noop, 0, 100, 1, 0, 0), null);
    assert.equal(monotoneBracketedRoot(noop, 0, 100, 1, 0, 1), 0);
    assert.equal(monotoneBracketedRoot(noop, 0, 100, 1, -1, 0), 100);
    assert.equal(monotoneBracketedRoot(noop, 0, 100, 1, 1, 2), null);
    // Exercise coarse-band / fallback path when secant estimate overshoots the leaf bracket.
    const steep = (t: number) => Math.sinh((t - 73) / 15);
    assert.ok(Object.is(
      monotoneBracketedRoot(steep, 0, 1000, 1, steep(0), steep(1000), 16),
      bracketedRoot(steep, 0, 1000, 1, steep(0), steep(1000)),
    ));
    // Exercise coarseBand < timeTolerance guard.
    assert.ok(Object.is(
      monotoneBracketedRoot(steep, 0, 1000, 10, steep(0), steep(1000), 5),
      bracketedRoot(steep, 0, 1000, 10, steep(0), steep(1000)),
    ));

    const bodies = ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'true_node'] as const;
    const start = Date.UTC(2045, 0, 1);
    const end = Date.UTC(2046, 0, 1);
    let totalBracketedCalls = 0;
    let totalMonotoneCalls = 0;

    for (const body of bodies) {
      const source = (ms: number) => embeddedEphemeris.longitude(body, timestampToJulianDay(ms));
      const coarse = (body === 'true_node' ? 1 : 10) * DAY_MS;
      const turns = (westernStations(body, start, end)?.map((s) => s.at) ?? [])
        .filter((t) => t > start && t < end);
      const cuts = [
        ...new Set([
          start,
          end,
          ...Array.from({ length: Math.ceil((end - start) / coarse) }, (_, i) => Math.min(end, start + (i + 1) * coarse)),
          ...turns,
        ]),
      ].sort((a, b) => a - b);

      let bodyCases = 0;
      let bodyBracketedCalls = 0;
      let bodyMonotoneCalls = 0;
      for (let i = 0; i < cuts.length - 1; i++) {
        const left = cuts[i]!;
        const right = cuts[i + 1]!;
        if (right - left <= 16) continue;
        const from = source(left);
        const to = source(right);
        const arc = signedDegreesDifference(to, from);
        if (Math.abs(arc) < 1e-4) continue;
        const nearNodeNoiseFloor = body === 'true_node' && Math.abs(arc) < 0.002;
        for (const fraction of [0.27, 0.73]) {
          const target = normalizeDegrees(from + arc * fraction);
          const a = signedDegreesDifference(from, target);
          const b = signedDegreesDifference(to, target);
          if (!(a * b < 0) || Math.abs(b - a) > 180) continue;
          let callsB = 0;
          let callsM = 0;
          const rB = bracketedRoot((t) => { callsB++; return signedDegreesDifference(source(t), target); }, left, right, 1, a, b);
          const rM = monotoneBracketedRoot((t) => { callsM++; return signedDegreesDifference(source(t), target); }, left, right, 1, a, b);
          assert.ok(rB !== null, `${body} bracketedRoot returned null`);
          assert.ok(rM !== null, `${body} monotoneBracketedRoot returned null`);
          if (nearNodeNoiseFloor) {
            // Near true_node stations (|slope| ~ 1-4e-11 deg/ms), ~2e-11 deg ephemeris rounding jitter causes
            // multiple zero crossings inside a 1-4 ms band; verify tight agreement and sub-1e-10 deg residual.
            assert.ok(Math.abs(rM - rB) <= 5, `${body} near-station drift too large: ${rM} vs ${rB}`);
            assert.ok(Math.abs(signedDegreesDifference(source(rM), target)) <= 1e-10, `${body} residual too large`);
          } else {
            assert.ok(Object.is(rM, rB), `${body} root mismatch at [${left}, ${right}] target=${target}: ${rM} vs ${rB}`);
          }
          bodyCases++;
          bodyBracketedCalls += callsB;
          bodyMonotoneCalls += callsM;
        }
      }
      assert.ok(bodyCases >= 10, `expected >= 10 crossing cases for ${body}, got ${bodyCases}`);
      assert.ok(
        bodyBracketedCalls / bodyMonotoneCalls >= 2.5,
        `expected >= 2.5x fewer samples for ${body}, got ${(bodyBracketedCalls / bodyMonotoneCalls).toFixed(2)}x (${bodyBracketedCalls} -> ${bodyMonotoneCalls})`,
      );
      totalBracketedCalls += bodyBracketedCalls;
      totalMonotoneCalls += bodyMonotoneCalls;
    }

    assert.ok(
      totalBracketedCalls / totalMonotoneCalls >= 2.5,
      `expected >= 2.5x overall fewer samples, got ${(totalBracketedCalls / totalMonotoneCalls).toFixed(2)}x`,
    );

    // Also assert 2046 simultaneousTransits parity (baseline timestamps before monotoneBracketedRoot).
    const c1 = {
      basis: { utcDateTime: '1990-05-15T06:30:00.000Z' },
      points: [
        { id: 'sun', name: '太阳', longitude: 54.1 },
        { id: 'moon', name: '月亮', longitude: 298.4 },
      ],
      derived: [{ id: 'true_node', name: '北交点', longitude: 311.2 }, { id: 'south_node', name: '南交点', longitude: 131.2 }],
      angles: [{ id: 'asc', name: '上升', longitude: 170.5 }, { id: 'desc', name: '下降', longitude: 350.5 }],
    };
    const c2 = {
      basis: { utcDateTime: '1992-08-12T01:00:00.000Z' },
      points: [
        { id: 'sun', name: '太阳', longitude: 139.6 },
        { id: 'moon', name: '月亮', longitude: 311.2 },
      ],
      derived: [],
      angles: [{ id: 'mc', name: '中天', longitude: 84.3 }, { id: 'ic', name: '天底', longitude: 264.3 }],
    };
    const bothBornAt = Math.max(Date.parse(c1.basis.utcDateTime), Date.parse(c2.basis.utcDateTime));
    const p1 = [...c1.points, ...c1.derived, ...c1.angles];
    const p2 = [...c2.points, ...c2.derived, ...c2.angles];
    const full2046 = simultaneousTransits(2046, bothBornAt, p1, p2, 3);
    const noMirrors2046 = simultaneousTransits(
      2046,
      bothBornAt,
      p1.filter((p) => !['desc', 'ic', 'south_node'].includes(p.id)),
      p2.filter((p) => !['desc', 'ic', 'south_node'].includes(p.id)),
      3,
    );
    assert.deepEqual(full2046, noMirrors2046);
  });
});
