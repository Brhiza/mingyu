import assert from 'node:assert/strict';
import { resolveStationRounding } from './independent-planet-rate';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { lunarEclipses, solarEclipses } from 'caelus';
import type { Natal } from '../../src/systems/astrolabe-flow';
import type { scanAstrolabePeriod } from '../../src/systems/astrolabe-period';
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
import { DEFAULT_ASTROLABE_PERIOD_BODIES as bodies } from '../../src/core/worker-budget';

type Period = Parameters<typeof scanAstrolabePeriod>[0];
type Birth = Parameters<typeof scanAstrolabePeriod>[1];
type Body = NonNullable<Period['bodies']>[number];
type Event = ReturnType<typeof scanAstrolabePeriod>['events'][number];

export const kinds: Event['kind'][] = ['transit_aspect', 'sky_aspect', 'station', 'sign_ingress', 'house_ingress', 'moon_phase', 'eclipse'];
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
      if (body === 'true_node') return engine.position(body, jd).speed;
      const v = signedDegreesDifference(atJd(body, jd + h), atJd(body, jd - h)) / (2 * h);
      if (Math.abs(v) >= 1e-6 || body === 'sun' || body === 'moon') return v;
      // 与六阶 4 小时生产公式独立：3 小时步长，三级 Richardson 外推。
      const twoSided = (dt: number) => signedDegreesDifference(atJd(body, jd + dt), atJd(body, jd - dt)) / (2 * dt);
      const fourth = (dt: number) => (4 * twoSided(dt) - twoSided(2 * dt)) / 3;
      return (16 * fourth(1 / 8) - fourth(1 / 4)) / 15;
    },
  };
}

// Keep the full six-hour grid, all sign boundaries, and the original crossing
// calculation. Each candidate constructs a residual before checking its signs.
export function scanReference(period: Period, birth: Birth, natal: Natal, samples = referenceSamples()): Event[] {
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
      // 独立按 UTC 每 11 分 15 秒枚举真交点速度；不可假设六小时内至多转向一次。
      // 这里不调用生产索引、角距包络或自适应拆格。用 1/32 格保持相同的 UTC 二分坐标。
      const fine = step / 32;
      const found = (body === 'true_node' ? findStations(Array.from({
        length: Math.ceil(times.at(-1)! / fine) - Math.floor(times[0] / fine) + 1,
      }, (_, i) => (Math.floor(times[0] / fine) + i) * fine), velocity, 0.05) : findStations(times, velocity, 0.1))
        .filter(t => t >= times[0] && t <= times.at(-1)!);
      if (selectedKinds.includes('station') && body !== 'sun' && body !== 'moon') {
        for (const root of found) {
          const time = body === 'true_node' ? root : resolveStationRounding(root, jd => longitude(body,(jd-2440587.5)*day));
          const probe = body === 'true_node' ? 10 * 60_000 : 60_000;
          const before = velocity(time - probe), after = velocity(time + probe);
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

export async function loadMinifiedWorker(audit = false): Promise<{ default: typeof import('../../src/worker').default }> {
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
        const observe = '  events.sort(';
        assert.ok(source.includes(observe));
        const sample = 'value = engine.longitude(body, jd);';
        if (audit) assert.ok(source.includes(sample));
        const analytic = 'const analytic = engine.position(body, jd).speed;';
        if (audit) assert.ok(source.includes(analytic));
        const observed = audit ? source.replace(sample, 'globalThis.auditColdPosition(body, jd); ' + sample)
          .replace(analytic, 'globalThis.auditColdPosition(body, jd); ' + analytic) : source;
        return { contents: observed.replace(defaultCache,
          'samples = (globalThis.freshPeriodBenchmark ? createAstrolabePeriodCache() : defaultSamples))')
          .replace(observe, '  globalThis.lastPeriodWeight = budget?.used;\n' + observe), loader: 'ts' };
      });
    } }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.contents).toString('base64')}`);
}
