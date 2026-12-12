import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import { lunarEclipses, solarEclipses } from 'caelus';
import { astrolabeIndependentInput, astrolabeRangeInput } from '../../src/schemas/index';
import { calculateAstrolabeIndependentData } from '../../src/systems/astrolabe';
import type { Natal } from '../../src/systems/astrolabe-flow';
import { createAstrolabePeriodCache, scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
import { embeddedEphemeris as engine } from '../../src/systems/astrology/ephemeris';
import { WESTERN_SIGNS_ZH as signs, WESTERN_PLANET_NAMES_ZH as labels } from '../../src/systems/astrology/constants';
import { houseAfterCusp } from '../../src/systems/astrology/geometry';
import {
  DAY_MS as day,
  timestampToJulianDay as toJd,
  julianDayToTimestamp as toMs,
} from '../../src/systems/astronomy/ephemeris';
import {
  normalizeDegrees as norm,
  signedDegreesDifference,
  shortestArcDegrees,
} from '../../src/systems/astronomy/circle-math';
import { bracketedRoot, cyclicResidual, findStations, splitAtStations } from '../../src/systems/astronomy/root-finder';
import {
  createTimezoneOffsetReader,
  formatCivilDateTime,
  getCivilDateTimeAtFixedOffset,
} from '../../src/systems/shared/civil-time';
import {
  DEFAULT_ASTROLABE_PERIOD_BODIES as bodies,
  RemoteBudgetError,
  checkRemoteBudget,
} from '../../src/core/worker-budget';
import { calculate, reprompt } from '../../src/core';

type Period = Parameters<typeof scanAstrolabePeriod>[0];
type Birth = Parameters<typeof scanAstrolabePeriod>[1];
type Body = NonNullable<Period['bodies']>[number];
type Event = ReturnType<typeof scanAstrolabePeriod>['events'][number];

const kinds: Event['kind'][] = ['transit_aspect', 'sky_aspect', 'station', 'sign_ingress', 'house_ingress', 'moon_phase', 'eclipse'];
const rules = [
  { id: 'conjunction', name: '合相', angle: 0 }, { id: 'sextile', name: '六合', angle: 60 },
  { id: 'square', name: '刑相', angle: 90 }, { id: 'trine', name: '拱相', angle: 120 },
  { id: 'opposition', name: '冲相', angle: 180 },
] as const;
const offsets = (angle: number) => angle === 0 || angle === 180 ? [angle] : [angle, -angle];
const signBoundaries = signs.map((_, index) => index * 30);

function referenceSamples() {
  const cache = new Map<string, number>();
  const atJd = (body: Body, jd: number) => {
    const key = `${body}:${jd}`;
    const existing = cache.get(key);
    if (existing !== undefined) return existing;
    const value = engine.longitude(body, jd);
    cache.set(key, value);
    return value;
  };
  return {
    longitude: (body: Body, time: number) => atJd(body, toJd(time)),
    speed: (body: Body, time: number) => {
      const jd = toJd(time), h = 1 / 1440;
      return signedDegreesDifference(atJd(body, jd + h), atJd(body, jd - h)) / (2 * h);
    },
  };
}

// Keep the full six-hour grid, all sign boundaries, and the original crossing
// calculation. Each candidate constructs a residual before checking its signs.
function scanReference(period: Period, birth: Birth, natal: Natal, samples = referenceSamples()): Event[] {
  const scopeStart = Date.parse(period.start), scopeEnd = Date.parse(period.end), cursor = period.cursor ? Date.parse(period.cursor) : scopeStart;
  const end = Math.min(scopeEnd, cursor + (period.pageDays ?? 7) * day);
  const selected = period.bodies ?? bodies, selectedKinds = period.kinds ?? kinds;
  const natalPoints = [...natal.points.filter((p) => bodies.includes(p.id as Body)), ...natal.derived.filter((p) => p.id === 'south_node'), ...natal.angles.filter((p) => p.id === 'asc' || p.id === 'mc')];
  const { longitude, speed } = samples;
  // The legacy midpoint was at most 5 ms from a bracketed root. Reuse its
  // rounded second only when the whole uncertainty stays inside that second.
  const aspectRoot = (left: number, right: number, f: (t: number) => number, a: number, b: number) => {
    if (Math.abs(a) < 1e-10) return left;
    if (Math.abs(b) < 1e-10) return right;
    let previous = left, previousValue = a, current = right, value = b;
    for (let i = 0; i < 6; i++) {
      const estimate = current - value * ((current - previous) / (value - previousValue));
      if (!(estimate > left && estimate < right)) break;
      if (Math.abs(estimate - current) < 100) {
        const second = Math.round(estimate / 1000) * 1000;
        const lo = second - 490, hi = second + 490;
        if (lo > left && hi < right && Math.sign(f(lo)) === Math.sign(a) && Math.sign(f(hi)) === Math.sign(b)) return second;
        break;
      }
      previous = current; previousValue = value;
      current = estimate; value = f(current);
    }
    return bracketedRoot(f, left, right, 10, a, b);
  };
  const crossing = (sample: (t: number) => number, left: number, right: number,
    from: number, to: number, target: number, roundOnly: boolean) => {
    const residual = cyclicResidual(sample, from, target);
    const before = signedDegreesDifference(from, target);
    const after = before + signedDegreesDifference(to, from);
    if (Math.sign(before) === Math.sign(after)) return null;
    return roundOnly ? aspectRoot(left, right, residual, before, after)
      : bracketedRoot(residual, left, right, 10, before, after);
  };
  const offsetAt = birth.timeZoneId ? createTimezoneOffsetReader(birth.timeZoneId) : () => birth.timezone!;
  const events: Event[] = [], seen = new Set<string>();
  const add = (raw: number, fields: Omit<Event, 'utcTimestamp' | 'utcDateTime' | 'localDateTime' | 'timezone'>) => {
    // Round before applying the half-open boundary, so neighboring pages
    // consistently assign an event whose numerical root is near the boundary.
    const utcTimestamp = Math.round(raw / 1000) * 1000;
    if (utcTimestamp < cursor || utcTimestamp >= end) return;
    const timezone = offsetAt(utcTimestamp);
    const key = [fields.kind, fields.moving, fields.target, fields.aspect, fields.direction, fields.sign, fields.house, fields.phase, fields.eclipse, utcTimestamp].join(':');
    if (seen.has(key)) return; seen.add(key);
    events.push({ ...fields, utcTimestamp, utcDateTime: new Date(utcTimestamp).toISOString(), localDateTime: formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(utcTimestamp), timezone)), timezone });
  };
  const step = 6 * 3_600_000, times = [cursor - 60_000, cursor];
  for (let t = cursor + step; t < end; t += step) times.push(t);
  times.push(end, end + 60_000);
  const scanSigns = selectedKinds.includes('sign_ingress');
  const scanTransits = selectedKinds.includes('transit_aspect');
  const scanHouses = selectedKinds.includes('house_ingress');
  const needsFullGrid = scanTransits || scanHouses || selectedKinds.includes('station');
  const turns = new Map<Body, number[]>();
  if (needsFullGrid || scanSigns) {
    for (const body of selected) {
      const velocity = (time: number) => speed(body, time);
      const found = findStations(times, velocity, 10);
      if (selectedKinds.includes('station') && body !== 'sun' && body !== 'moon'
        && (body !== 'true_node' || period.bodies?.includes(body))) {
        for (const time of found) {
          const before = velocity(time - 60_000), after = velocity(time + 60_000);
          if (before * after < 0) add(time, { kind: 'station', moving: body, movingName: labels[body], direction: after < 0 ? 'retrograde' : 'direct' });
        }
      }
      turns.set(body, found);
    }
  }
  const houseCusps = natal.houses.map((house) => house.longitude);
  for (const body of selected) {
    const targets = scanSigns ? signBoundaries : [];
    if (!scanTransits && !scanHouses && !targets.length) continue;
    const stations = turns.get(body) ?? [];
    const frames = splitAtStations(times, stations);
    const sample = (t: number) => longitude(body, t);
    for (let i = 1; i < frames.length; i++) {
      const left = frames[i - 1], right = frames[i], from = sample(left), to = sample(right);
      const arc = signedDegreesDifference(to, from);
      const direction = arc < 0 ? 'retrograde' : 'direct';
      const ingress = (target: number) => {
        if (arc === 0) return null;
        // A stationary touch at a cusp does not enter the other interval.
        if ((stations.includes(left) && shortestArcDegrees(from, target) <= 1e-10) ||
            (stations.includes(right) && shortestArcDegrees(to, target) <= 1e-10)) return null;
        return crossing(sample, left, right, from, to, target, false);
      };
      if (scanTransits) for (const natalPoint of natalPoints) for (const rule of rules) for (const offset of offsets(rule.angle)) {
        const t = crossing(sample, left, right, from, to, norm(natalPoint.longitude + offset), true);
        if (t !== null) add(t, { kind: 'transit_aspect', moving: body, movingName: labels[body], target: natalPoint.id, targetName: natalPoint.name, aspect: rule.id, aspectName: rule.name, direction: offset < 0 ? 'negative' : 'positive' });
      }
      for (const boundary of targets) {
        const sign = boundary / 30;
        const t = ingress(boundary);
        if (t !== null) add(t, { kind: 'sign_ingress', moving: body, movingName: labels[body], sign: signs[(sign + (arc < 0 ? 11 : 0)) % 12], direction });
      }
      if (scanHouses) for (const [index, cusp] of houseCusps.entries()) {
        const t = ingress(cusp);
        if (t !== null) {
          const house = houseAfterCusp(houseCusps, index, arc < 0 ? -1 : 1);
          add(t, { kind: 'house_ingress', moving: body, movingName: labels[body], house, direction });
        }
      }
    }
  }
  const scanSky = selectedKinds.includes('sky_aspect');
  const scanPhases = selectedKinds.includes('moon_phase');
  const scanPair = (first: Body, second: Body, phases: boolean) => {
    const sample = (t: number) => longitude(first, t) - longitude(second, t);
    const relative = (t: number) => speed(first, t) - speed(second, t);
    const frames = splitAtStations(times, findStations(times, relative, 10));
    for (let k = 1; k < frames.length; k++) {
      const left = frames[k - 1], right = frames[k], from = sample(left), to = sample(right);
      for (const rule of rules) for (const offset of offsets(rule.angle)) {
        const phase = phases && (offset === 0 ? '朔' : offset === 90 ? '上弦' : offset === 180 ? '望' : offset === -90 ? '下弦' : null);
        const includeSky = scanSky && (!phases || (selected.includes(first) && selected.includes(second)));
        if (!includeSky && !(scanPhases && phase)) continue;
        const t = crossing(sample, left, right, from, to, offset, !phase);
        if (t === null) continue;
        if (includeSky) add(t, { kind: 'sky_aspect', moving: first, movingName: labels[first], target: second, targetName: labels[second], aspect: rule.id, aspectName: rule.name, direction: offset < 0 ? 'negative' : 'positive' });
        if (scanPhases && phase) {
          const moon = longitude('moon', t);
          const touches = natalPoints.filter((p) => ['sun', 'moon', 'asc', 'mc', 'true_node', 'south_node'].includes(p.id)).flatMap((p) => {
            const separation = shortestArcDegrees(moon, p.longitude);
            return rules.filter((rule) => [0, 90, 180].includes(rule.angle)).flatMap((rule) => Math.abs(separation - rule.angle) <= 3 ? [{ point: p.id, pointName: p.name, aspect: rule.name, deviation: Math.abs(separation - rule.angle) }] : []);
          }).sort((a, b) => a.deviation - b.deviation);
          add(t, { kind: 'moon_phase', moving: first, movingName: labels[first], target: second, targetName: labels[second], phase, touches });
        }
      }
    }
  };
  if (scanSky) for (let i = 0; i < selected.length; i++) for (let j = i + 1; j < selected.length; j++) {
    const first = selected[i], second = selected[j];
    if ((first === 'sun' && second === 'moon') || (first === 'moon' && second === 'sun')) continue;
    scanPair(first, second, false);
  }
  if (scanPhases || (scanSky && selected.includes('sun') && selected.includes('moon'))) scanPair('moon', 'sun', true);
  if (selectedKinds.includes('eclipse')) {
    const startJd = toJd(cursor) - 0.75, endJd = toJd(end) + 0.75;
    for (const event of solarEclipses(engine, startJd, endJd)) add(toMs(event.tMax), { kind: 'eclipse', moving: 'sun', movingName: '太阳', target: 'moon', targetName: '月亮', eclipse: `solar_${event.type}` });
    for (const event of lunarEclipses(engine, startJd, endJd)) add(toMs(event.tMax), { kind: 'eclipse', moving: 'moon', movingName: '月亮', target: 'sun', targetName: '太阳', eclipse: `lunar_${event.type}` });
  }
  events.sort((a, b) => a.utcTimestamp - b.utcTimestamp || a.kind.localeCompare(b.kind) || (a.moving ?? '').localeCompare(b.moving ?? '') || (a.target ?? '').localeCompare(b.target ?? ''));
  return events;
}

const birth = { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 };
const natal = await calculateAstrolabeIndependentData({ birth });
const example: Period = {
  start: '2026-02-01T00:00:00Z', end: '2026-02-08T00:00:00Z', bodies: bodies.slice(0, 8),
};
const flowAt = (period: Period) => ({
  reference: { kind: 'instant' as const, at: period.start }, techniques: ['transit' as const], period,
});
const fullBudgetChart: Period = { ...example, pageDays: 5, bodies: bodies.slice(0, 10) };
const compatibilityChart: Period = { ...fullBudgetChart, bodies: bodies.filter((body) => body !== 'moon') };
const range = { start: '1990-05-15T06:30:00Z', end: '1990-05-15T06:30:01Z', pageSize: 1 };

test('optimized period events match the unculled scanner across dates and seven-day pages', () => {
  const periods: Period[] = [
    example,
    { start: '2025-03-12T00:00:00Z', end: '2025-03-19T00:00:00Z' },
    { start: '2026-02-14T00:00:00Z', end: '2026-02-21T00:00:00Z', bodies: [...example.bodies!] },
    { start: '2025-11-01T00:00:00Z', end: '2025-11-08T00:00:00Z', bodies: ['moon', 'sun', 'mercury', 'saturn'] },
  ];
  const boundary = scanReference(example, birth, natal).find(({ kind }) => kind === 'transit_aspect')!;
  const boundaryScope = {
    ...example,
    start: new Date(boundary.utcTimestamp - 7 * day).toISOString(),
    end: new Date(boundary.utcTimestamp + 7 * day).toISOString(),
    pageDays: 7,
  };
  periods.push(boundaryScope, { ...boundaryScope, cursor: boundary.utcDateTime });
  for (const start of [Date.UTC(1900, 0, 1), Date.UTC(2100, 11, 25), Date.UTC(2025, 2, 27, 13, 20),
    ...Array.from({ length: 24 }, (_, i) => Date.UTC(1902 + 8 * i, (5 * i) % 12, 1 + i % 27, 3 * i % 24, i, 13))]) {
    periods.push({ start: new Date(start).toISOString(), end: new Date(start + 7 * day).toISOString(), bodies: [...bodies] });
  }

  const allEvents: Event[] = [];
  for (const period of periods) {
    const clock = period.start.startsWith('2025-11') ? { ...birth, timezone: undefined, timeZoneId: 'America/New_York' } : birth;
    const actual = scanAstrolabePeriod(period, clock, natal, createAstrolabePeriodCache());
    const expected = scanReference(period, clock, natal);
    assert.deepEqual(actual.events, expected, period.cursor ?? period.start);
    assert.equal(JSON.stringify(actual.events), JSON.stringify(expected), period.cursor ?? period.start);
    allEvents.push(...actual.events);
  }
  const isBoundary = (event: Event) => event.kind === boundary.kind && event.moving === boundary.moving &&
    event.target === boundary.target && event.aspect === boundary.aspect && event.utcTimestamp === boundary.utcTimestamp;
  assert.equal(scanAstrolabePeriod(boundaryScope, birth, natal).events.filter(isBoundary).length, 0);
  assert.equal(scanAstrolabePeriod({ ...boundaryScope, cursor: boundary.utcDateTime }, birth, natal).events.filter(isBoundary).length, 1);
  assert.deepEqual(new Set(allEvents.map(({ kind }) => kind)), new Set(kinds));
  assert.ok(allEvents.some(({ eclipse }) => eclipse === 'lunar_total'));
  assert.ok(allEvents.some(({ eclipse }) => eclipse === 'solar_annular'));
  assert.ok(allEvents.some(({ kind, direction }) => kind === 'station' && direction === 'retrograde'));
  assert.ok(allEvents.some(({ kind, touches }) => kind === 'moon_phase' && touches?.length));
});

test('angular culling preserves exact endpoints, wraparound, and station brackets', () => {
  const wrappedEpoch = Date.parse('2026-02-01T00:00:00Z');
  const wrapSamples = {
    longitude: (body: Body, time: number) => norm((time - wrappedEpoch) / day + (body === 'moon' ? 0 : 180)),
    speed: () => 1,
  };
  const wrapNatal: Natal = {
    ...natal,
    points: [{ id: 'sun', name: '太阳', longitude: 0 }, { id: 'moon', name: '月亮', longitude: 180 }],
    derived: [], angles: [],
    houses: Array.from({ length: 12 }, (_, i) => ({ house: i + 1, longitude: i * 30 })),
  };
  const wrapPeriod: Period = {
    ...example, bodies: ['moon', 'sun'], kinds: ['transit_aspect', 'sky_aspect', 'house_ingress', 'sign_ingress'],
  };
  const wrapped = scanAstrolabePeriod(wrapPeriod, birth, wrapNatal, wrapSamples).events;
  assert.deepEqual(wrapped, scanReference(wrapPeriod, birth, wrapNatal, wrapSamples));
  assert.ok(wrapped.some(({ kind, sign, utcTimestamp }) => kind === 'sign_ingress' && sign === '白羊' && utcTimestamp === wrappedEpoch));
  assert.ok(!wrapped.some(({ moving, aspect, target }) => moving === 'moon' && aspect === 'conjunction' && target === 'moon'));

  const cusp = 177.5121;
  const stationNatal: Natal = {
    ...wrapNatal, points: [{ id: 'sun', name: '太阳', longitude: cusp }],
    houses: wrapNatal.houses.map(({ house, longitude }) => ({ house, longitude: norm(cusp + longitude) })),
  };
  const stationPeriod: Period = {
    start: '2028-01-12T00:00:00Z', end: '2028-01-13T00:00:00Z',
    bodies: ['jupiter'], kinds: ['transit_aspect', 'house_ingress', 'station'],
  };
  const aroundStation = scanAstrolabePeriod(stationPeriod, birth, stationNatal, createAstrolabePeriodCache()).events;
  assert.deepEqual(aroundStation, scanReference(stationPeriod, birth, stationNatal));
  assert.deepEqual(aroundStation.filter(({ kind }) => kind === 'house_ingress').map(({ house }) => house), [1, 12]);
});

test('remote period budget accounts for lunar aspects, other bodies, and the effective page', () => {
  const chartInput = (period: Period) => ({ birth, question: '问题', flow: flowAt(period) });
  const check = (period: Period) => checkRemoteBudget('astrolabe', astrolabeIndependentInput.parse(chartInput(period)));
  assert.throws(() => check(fullBudgetChart), RemoteBudgetError);
  assert.doesNotThrow(() => check(compatibilityChart));
  assert.doesNotThrow(() => check({ ...fullBudgetChart, pageDays: 2 }));
  const atLunarCap: Period = { ...example, pageDays: 3 };
  assert.doesNotThrow(() => check(atLunarCap));
  assert.throws(() => check({ ...atLunarCap, bodies: bodies.slice(0, 9) }), RemoteBudgetError);
  assert.throws(() => check({ ...example, bodies: ['moon'], pageDays: 6 }), RemoteBudgetError);
  assert.throws(() => check(example), RemoteBudgetError);

  const nonAspects: Period = {
    start: example.start, end: new Date(Date.parse(example.start) + 56 * day).toISOString(),
    kinds: ['sign_ingress', 'house_ingress', 'station'],
  };
  assert.throws(() => check(nonAspects), RemoteBudgetError);
  assert.doesNotThrow(() => check({ ...nonAspects, pageDays: 4 }));
  assert.doesNotThrow(() => check({ ...nonAspects, end: '2026-02-05T00:00:00Z' }));
  assert.doesNotThrow(() => check({ ...nonAspects, kinds: ['moon_phase', 'eclipse'] }));
  assert.doesNotThrow(() => check({ ...nonAspects, cursor: '2026-03-22T00:00:00Z', end: '2026-03-24T00:00:00Z' }));
  assert.throws(() => checkRemoteBudget('astrolabe', { ...chartInput(fullBudgetChart), flow: { ...flowAt(fullBudgetChart), techniques: ['transit', 'astrocartography'] } }), RemoteBudgetError);
  const withReturn = (kinds: Period['kinds']) => checkRemoteBudget('astrolabe', {
    birth, flow: { ...flowAt({ ...example, pageDays: 1, bodies: ['sun', 'moon', 'mercury'], kinds }), techniques: ['transit', 'solar-return'] },
  });
  assert.doesNotThrow(() => withReturn(['transit_aspect']));
  assert.throws(() => withReturn(['eclipse']), RemoteBudgetError);
  assert.equal(astrolabeIndependentInput.safeParse(chartInput({ ...nonAspects, pageDays: 56 })).success, false);
  assert.equal(astrolabeRangeInput.safeParse({ ...chartInput(example), range }).success, false);
});

async function loadMinifiedWorker(): Promise<{ default: typeof import('../../src/worker').default }> {
  const require = createRequire(import.meta.url);
  const { build } = createRequire(require.resolve('wrangler/package.json'))('esbuild') as {
    build(options: Record<string, unknown>): Promise<{ outputFiles: [{ contents: Uint8Array }] }>;
  };
  const { outputFiles: [bundle] } = await build({
    entryPoints: ['src/worker.ts'], bundle: true, minify: true, write: false,
    platform: 'node', format: 'esm', target: 'es2022',
    define: { __MINGYU_WORKER_ASSETS__: 'true', __MINGYU_BROWSER_ASSETS__: 'false' },
    plugins: [{ name: 'period-benchmark', setup(build: {
      onResolve(options: { filter: RegExp }, load: () => { path: string }): void;
      onLoad(options: { filter: RegExp }, load: (args: { path: string }) => Promise<{ contents: string; loader: 'ts' }>): void;
    }) {
      build.onResolve({ filter: /^\.\.\/locales\/index\.js$/ }, () => ({ path: resolve('scripts/stubs/zod-locales.ts') }));
      build.onLoad({ filter: /[\\/]astrolabe-period\.ts$/ }, async ({ path }) => {
        const source = await readFile(path, 'utf8');
        const defaultCache = 'samples = defaultSamples)';
        assert.ok(source.includes(defaultCache));
        return { contents: source.replace(defaultCache,
          'samples = (globalThis.freshPeriodBenchmark ? createAstrolabePeriodCache() : defaultSamples))'), loader: 'ts' };
      });
    } }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.contents).toString('base64')}`);
}

test('minified Worker bounds fresh ephemeris windows and warm requests', async (t) => {
  const { default: worker } = await loadMinifiedWorker();
  const bench = globalThis as typeof globalThis & { freshPeriodBenchmark?: boolean };
  t.after(() => { delete bench.freshPeriodBenchmark; });
  const env = { ENABLED_METHODS: 'astrolabe,astrolabe-range', ASSETS: { fetch: async () => new Response('missing', { status: 404 }) } };
  function request(method: 'astrolabe' | 'astrolabe-range', period: Period, options: { monthReference?: boolean; timeZoneId?: string; birthYear?: number } = {}) {
    const flow = { ...flowAt(period), ...(options.monthReference ? { reference: { kind: 'month', year: 2025, month: 3 } } : {}) };
    const clock = { ...birth, year: options.birthYear ?? birth.year,
      ...(options.timeZoneId ? { timezone: undefined, timeZoneId: options.timeZoneId } : {}) };
    return new Request('https://local/api/calculate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      method, input: { birth: clock, question: '问题', flow, ...(method === 'astrolabe-range' ? { range } : {}), prompt: { eventDetail: 'full' } },
    }) });
  }
  const measure = async (req: Request) => {
    const cpuUsage = process.threadCpuUsage ?? process.cpuUsage;
    const start = performance.now(), cpuStart = cpuUsage();
    const response = await worker.fetch(req, env);
    const elapsed = cpuUsage(cpuStart);
    const result = { status: response.status, cpu: (elapsed.user + elapsed.system) / 1_000, wall: performance.now() - start };
    await response.arrayBuffer();
    return result;
  };
  const shift = (period: Period, start: number): Period => ({ ...period, start: new Date(start).toISOString(),
    end: new Date(start + (period.pageDays ?? 7) * day).toISOString() });
  const scenarios = [
    { name: 'two-day all-body aspect chart', method: 'astrolabe', period: { ...example, bodies: [...bodies], pageDays: 2 } },
    { name: 'five-day chart without Moon aspects', method: 'astrolabe', period: compatibilityChart },
    { name: 'four-day all-body ingress and station chart', method: 'astrolabe', period: { ...example, bodies: [...bodies], pageDays: 4,
      kinds: ['sign_ingress', 'house_ingress', 'station'] } },
    { name: 'one-day all-body aspect range', method: 'astrolabe-range', period: { ...example, bodies: [...bodies], pageDays: 1 } },
    { name: 'one-day all-body aspect chart with IANA time zone', method: 'astrolabe', period: { ...example, bodies: [...bodies], pageDays: 1 },
      timeZoneId: 'America/New_York' },
    { name: 'three-day eight-body aspect chart at 24 body-days', method: 'astrolabe', period: { ...example, pageDays: 3 } },
  ] satisfies Array<{ name: string; method: 'astrolabe' | 'astrolabe-range'; period: Period; timeZoneId?: string }>;
  const eclipse = { start: '2025-03-14T00:00:00Z', end: '2025-03-15T00:00:00Z', pageDays: 1, kinds: ['moon_phase', 'eclipse'] } satisfies Period;
  const warmup = { ...eclipse, start: '2026-03-03T00:00:00Z', end: '2026-03-04T00:00:00Z' };
  // Warm the ephemeris routines as well as the request handler. Repeating a
  // single date mostly exercises cache hits and leaves fresh root paths cold.
  bench.freshPeriodBenchmark = true;
  for (let i = 0; i < 24; i++) {
    for (const { method, period, timeZoneId } of scenarios) {
      const window = shift(period, Date.UTC(1990 + i % 10, i % 12, 10, 12, i));
      await measure(request(method, window, { monthReference: true, timeZoneId }));
    }
    await measure(request('astrolabe-range', warmup));
  }
  const summarize = (samples: Array<{ cpu: number; wall: number }>) => {
    const cpu = samples.map((sample) => sample.cpu).sort((a, b) => a - b);
    const wall = samples.map((sample) => sample.wall).sort((a, b) => a - b);
    const median = Math.floor(samples.length / 2), p90 = Math.floor((samples.length - 1) * .9);
    return { median: cpu[median], p90: cpu[p90], max: cpu.at(-1)!, wall: wall[median] };
  };
  const describe = (stats: ReturnType<typeof summarize>) =>
    `median ${stats.median.toFixed(3)} ms, p90 ${stats.p90.toFixed(3)} ms, max ${stats.max.toFixed(3)} ms CPU, median ${stats.wall.toFixed(3)} ms wall`;
  for (const [index, { name, method, period, timeZoneId }] of scenarios.entries()) {
    bench.freshPeriodBenchmark = true;
    const windows = Array.from({ length: 21 }, (_, i) => shift(period, Date.UTC(1902 + i * 9, (i + index * 3) % 12, 2 + index, 4, i, 19)));
    const fresh = [], accepted: Period[] = [];
    for (const window of windows) {
      const sample = await measure(request(method, window, { timeZoneId }));
      assert.ok(sample.status === 200 || sample.status === 422, `${name}: unexpected status ${sample.status}`);
      if (sample.status === 200) { fresh.push(sample); accepted.push(window); }
      if (window.start.startsWith('1911-02-02') || window.start.startsWith('2055-09-03')) {
        assert.equal(sample.status, window.start.startsWith('1911-02-02') ? 200 : 422);
        t.diagnostic(`${window.start}: HTTP ${sample.status}, ${sample.cpu.toFixed(3)} ms fresh CPU`);
      }
    }
    assert.ok(accepted.length >= 6, `${name}: only ${accepted.length} fresh windows admitted`);
    bench.freshPeriodBenchmark = false;
    const warmWindow = accepted[0];
    await measure(request(method, warmWindow, { timeZoneId }));
    const warm = [];
    for (let i = 0; i < 21; i++) {
      const sample = await measure(request(method, warmWindow, { timeZoneId }));
      assert.equal(sample.status, 200);
      warm.push(sample);
    }
    const coldStats = summarize(fresh), warmStats = summarize(warm);
    t.diagnostic(`${name} (${accepted.length}/${windows.length} admitted): fresh ${describe(coldStats)}; warm ${describe(warmStats)}`);
    const freshP90BudgetMs = process.env.CI ? 25 : 10;
    const warmP90BudgetMs = process.env.CI ? 20 : 8;
    assert.ok(coldStats.p90 < freshP90BudgetMs, `${name}: ${coldStats.p90.toFixed(3)} ms fresh p90 CPU`);
    assert.ok(warmStats.p90 < warmP90BudgetMs, `${name}: ${warmStats.p90.toFixed(3)} ms warm p90 CPU`);
  }
  bench.freshPeriodBenchmark = true;
  assert.equal((await measure(request('astrolabe', fullBudgetChart))).status, 422);
  const compatible = shift(compatibilityChart, Date.parse('2025-02-28T16:00:00Z'));
  for (const [name, req] of [
    ['existing five-day compatibility window', request('astrolabe', compatible, { monthReference: true })],
    ['documented one-day lunar eclipse range', request('astrolabe-range', eclipse)],
  ] as const) {
    const sample = await measure(req);
    assert.equal(sample.status, 200, name);
    t.diagnostic(`${name}: ${sample.cpu.toFixed(3)} ms fresh CPU, ${sample.wall.toFixed(3)} ms wall`);
  }
  const dense = shift({ ...example, pageDays: 2, bodies: [...bodies] }, Date.parse('2025-03-13T12:00:00Z'));
  assert.doesNotThrow(() => checkRemoteBudget('astrolabe', { birth, flow: flowAt(dense) }));
  assert.equal((await measure(request('astrolabe', dense))).status, 422);
  const denseWithoutMoon = shift(compatibilityChart, Date.parse('1944-03-30T22:10:00Z'));
  assert.equal((await measure(request('astrolabe', denseWithoutMoon, { birthYear: 1924 }))).status, 422);
});

const vedicBaseBirth = {
  year: 1990,
  month: 5,
  day: 15,
  hour: 12,
  minute: 0,
  second: 0,
  timezone: 8,
  latitude: 39.9042,
  longitude: 116.4074,
} as const;

test('印占支持本地 1900/2100 年跨相邻 UTC 年边界的出生时刻计算与追问，仍拒绝超界本地年份', async () => {
  const referenceTime = '2026-06-15T12:00:00Z';
  const boundaryCases = [
    {
      label: '1900-01-01 00:30 +08:00 -> 1899-12-31T16:30:00.000Z',
      birth: { ...vedicBaseBirth, year: 1900, month: 1, day: 1, hour: 0, minute: 30, timezone: 8 },
      expectedUtc: '1899-12-31T16:30:00.000Z',
    },
    {
      label: '2100-12-31 23:30 -05:00 -> 2101-01-01T04:30:00.000Z',
      birth: { ...vedicBaseBirth, year: 2100, month: 12, day: 31, hour: 23, minute: 30, timezone: -5 },
      expectedUtc: '2101-01-01T04:30:00.000Z',
    },
  ] as const;

  for (const item of boundaryCases) {
    const input = { birth: item.birth, referenceTime, question: '整体运势' };
    const result = await calculate('vedic', input);
    assert.equal(result.data.basis.utcDateTime, item.expectedUtc, item.label);
    assert.ok(Number.isFinite(result.data.lagna.lon), item.label);
    assert.ok(Number.isFinite(result.data.shadbala.ranking[0]?.totalVirupas), item.label);

    const saved = JSON.parse(JSON.stringify(result));
    const followedUp = await reprompt({ method: 'vedic', result: saved, question: '追问大运与行星力量' });
    assert.match(followedUp.prompt.text, /追问大运与行星力量/);

    saved.data.lagna.lon = (saved.data.lagna.lon + 10) % 360;
    await assert.rejects(
      () => reprompt({ method: 'vedic', result: saved, question: '篡改后追问' }),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === 'REPROMPT_SNAPSHOT_TAMPERED',
    );
  }

  for (const invalidYear of [1899, 2101]) {
    await assert.rejects(
      () => calculate('vedic', { birth: { ...vedicBaseBirth, year: invalidYear }, referenceTime, question: '边界拒绝' }),
      /1900 至 2100/,
    );
  }
});
