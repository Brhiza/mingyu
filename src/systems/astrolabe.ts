import copy from './astrolabe/astrolabe-interpretation.json';

import astrolabeDataTables from './astrolabe/astrolabe-tables.json';
import { ASTROLOGY_TOPIC_LABELS } from './situation-digest/astrology-topic-labels';
import { formatSections, indexBy, kvLines, fillTemplate } from './shared/declarative';
import astrolabeData from './classics/data/astrolabe.json';
import { timestampToJulianDay } from './astronomy/ephemeris';
import { type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { zodiacSignIndex, normalizeLongitude as normalize } from './astronomy/circle-math';
import { WESTERN_SIGNS_ZH as signs, WESTERN_PLANETS, WESTERN_PLANET_NAMES_ZH, TRADITIONAL_RULER_BY_SIGN, CLASSICAL_EXALTATION_BY_SIGN, astroDignityLabels as dignityLabels } from './astrology/constants';
import { Engine, isDayChart, lotFortune, lotSpirit, type EngineData } from 'caelus';
import { embeddedEphemeris } from './astrology/ephemeris';
import { embeddedData } from 'caelus/data-embedded';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { browserAsteroidData } from '../data/loaders/asteroid-data';
import { sameJsonValue } from '../core/json-value';
import { correctBirthClock, resolveBirthClock } from './birth-time';
import type { AstrolabeFlow, AstrolabeFlowCache, Natal } from './astrolabe-flow';
import { houseAt, westernChartAt } from './astrology/geometry';
import { astroEventLabels, astroEventDirections, astroEclipseLabels } from './astrology/event-labels';
import { natalAspectRules } from './astrology/natal-aspects';
import { findPrenatalSyzygy, anniversaryAt, calendarProfectionAge, profectionCivilClock } from './astrology/advanced';
import { CLASSICAL_DIGNITY_SCORING, CLASSICAL_PLANETS, calculateAlmutenFiguris, calculateClassicalReceptions, scoreClassicalDignity } from './astrology/dignities';
import { PLANETARY_HOUR_DAY_NIGHT_BASIS, solarPlanetaryHour } from './astrology/planetary-hour';
import { natalEvidence } from './astrology/natal-evidence';
import { buildMethodSituationDigest } from './situation-digest';
import { formatClassicExcerpts, type ClassicExcerpt } from './classics/index';
import { evaluateAstrolabeSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { inferFortuneScope, type TargetDate, type TargetMonth } from '../router-model/fortune-scope';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS } from './shared/fixed-offset-time';
import {
  formatAstroChartWarnings,
  formatAstroHouseSystem,
  formatAstroReferenceKind,
} from './prompt-format';

const WESTERN_ASTROLOGY_CLASSICS: readonly ClassicExcerpt[] = astrolabeData;

export function formatAstrolabeClassics(include?: boolean): string {
  return include
    ? formatClassicExcerpts(WESTERN_ASTROLOGY_CLASSICS, '典籍片段', copy.classics)
    : '';
}

type Input = z.infer<typeof astrolabeIndependentInput>;
export type AstrolabeSource = Pick<Input, 'birth' | 'options' | 'prompt'> & { flow?: AstrolabeFlow };
const baseEngine = embeddedEphemeris;
let extendedEngine: Promise<Engine> | undefined;
const enginesByPacks = new WeakMap<object, { packs: unknown[]; engine: Engine }>();
const frozenAsteroidPacks = new WeakSet<object>();
const mutableAsteroidEngines = new WeakSet<Engine>();
const asteroidNames = ['ceres', 'pallas', 'juno', 'vesta'] as const;
class AsteroidEngine extends Engine {
  override ecliptic(body: string, jde: number) {
    return asteroidNames.some((name) => name === body) ? super.ecliptic(body, jde) : baseEngine.ecliptic(body, jde);
  }
}
function engineFromPacks([ceres, pallas, juno, vesta]: unknown[]) {
  return new AsteroidEngine({ ...embeddedData, chebPacks: { ceres, pallas, juno, vesta } as EngineData['chebPacks'] });
}
function isFrozenDataset(value: unknown): boolean {
  return !value || typeof value !== 'object' ||
    (Object.isFrozen(value) && Object.values(value).every(isFrozenDataset));
}
function isFrozenAsteroidPack(pack: unknown): pack is object {
  if (pack === null || typeof pack !== 'object') return false;
  if (frozenAsteroidPacks.has(pack)) return true;
  if (!isFrozenDataset(pack)) return false;
  frozenAsteroidPacks.add(pack);
  return true;
}
function cacheExtendedEngine(load: () => Promise<Engine>) {
  if (!extendedEngine) {
    const pending = load();
    extendedEngine = pending;
    void pending.catch(() => { if (extendedEngine === pending) extendedEngine = undefined; });
  }
  return extendedEngine;
}
async function engineWithAsteroids(context?: RuntimeContext) {
  if (context?.asteroidData) {
    const load = context.asteroidData;
    const packs = await Promise.all(asteroidNames.map((name) => load(name)));
    if (!packs.every(isFrozenAsteroidPack)) {
      const engine = engineFromPacks(packs);
      mutableAsteroidEngines.add(engine);
      return engine;
    }
    const first = packs[0];
    const cached = enginesByPacks.get(first);
    if (cached && packs.every((pack, index) => pack === cached.packs[index])) return cached.engine;
    const engine = engineFromPacks(packs);
    enginesByPacks.set(first, { packs, engine });
    return engine;
  }
  if (typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__) {
    throw new Error('小行星星历资源加载器未配置。');
  } else if (typeof __MINGYU_BROWSER_ASSETS__ !== 'undefined' && __MINGYU_BROWSER_ASSETS__) {
    return cacheExtendedEngine(async () => engineFromPacks(await Promise.all(asteroidNames.map(browserAsteroidData))));
  } else {
    return cacheExtendedEngine(() => Promise.all([
      import('./astrology/data/ceres_cheb.js'), import('./astrology/data/pallas_cheb.js'),
      import('./astrology/data/juno_cheb.js'), import('./astrology/data/vesta_cheb.js'),
    ]).then((modules) => engineFromPacks(modules.map((module) => module.default))));
  }
}
const bodies = [...WESTERN_PLANETS, 'chiron', 'ceres', 'pallas', 'juno', 'vesta', 'true_node', 'true_lilith']
  .map((id) => [id, WESTERN_PLANET_NAMES_ZH[id]] as const);
function position(longitude: number) {
  const lon = normalize(longitude), signIndex = zodiacSignIndex(lon);
  return { longitude: lon, sign: signs[signIndex], signIndex, degreeInSign: lon - signIndex * 30 };
}
/** Geocentric moving points in the same order and longitude convention as the natal result. */
export function movingPositionsAt(jd: number, bodyIds: ReadonlySet<string>) {
  return bodies.filter(([id]) => bodyIds.has(id)).map(([id, name]) => {
    const value = baseEngine.position(id, jd);
    return { id, name, ...position(value.lon), retrograde: value.retrograde };
  });
}

type NatalGeometry = ReturnType<typeof westernChartAt>;
type CalculatedFlow = Awaited<ReturnType<typeof import('./astrolabe-flow')['calculateAstrolabeFlow']>>;
const natalGeometryByEngine = new WeakMap<Engine, Map<string, NatalGeometry>>();
const recentSolarReturns = new WeakMap<NatalGeometry, { key: string; flow: Promise<CalculatedFlow> }>();
const dayChartByGeometry = new WeakMap<NatalGeometry, boolean>();

type Warning = NatalGeometry['warnings'][number];
type ValidatedSpan = Extract<Warning, { kind: 'outside_validated_range' }>['validated'];

function copyChartWarnings(warnings: Warning[], spans?: Map<ValidatedSpan, ValidatedSpan>): Warning[] {
  return warnings.map((warning) => {
    if (warning.kind !== 'outside_validated_range') return { ...warning };
    spans ??= new Map();
    let validated = spans.get(warning.validated);
    if (!validated) spans.set(warning.validated, validated = { ...warning.validated });
    return { ...warning, validated };
  });
}

function copySolarReturnFlow(flow: CalculatedFlow): CalculatedFlow {
  // The natal flow used by Minglu contains transits, returns, profections and firdaria.
  if (flow.secondary || flow.solarArc || flow.zodiacalReleasing || flow.astrocartography || flow.period) {
    return structuredClone(flow);
  }
  const { transit, solarReturn, profection, firdaria } = flow;
  const spans = new Map<ValidatedSpan, ValidatedSpan>();
  return {
    ...flow,
    reference: { ...flow.reference },
    selected: [...flow.selected],
    transit: transit && {
      ...transit,
      points: transit.points.map((point) => ({ ...point })),
      aspects: transit.aspects.map((aspect) => ({ ...aspect })),
    },
    solarReturn: solarReturn?.status === 'calculated' ? {
      ...solarReturn,
      charts: solarReturn.charts.map((chart) => ({
        ...chart,
        points: chart.points.map((point) => ({ ...point })),
        angles: chart.angles.map((angle) => ({ ...angle })),
        houses: [...chart.houses],
        internalAspects: chart.internalAspects.map((aspect) => ({ ...aspect })),
        ...(chart.rawMeridian ? { rawMeridian: { ...chart.rawMeridian } } : {}),
        natalAspects: chart.natalAspects.map((aspect) => ({ ...aspect })),
        warnings: copyChartWarnings(chart.warnings, spans),
      })),
      location: { ...solarReturn.location },
    } : solarReturn && { ...solarReturn },
    ...(firdaria ? { firdaria: { ...firdaria } } : {}),
    profection: profection?.status === 'calculated' ? {
      ...profection,
      annual: { ...profection.annual, lordNatalState: { ...profection.annual.lordNatalState } },
      monthly: { ...profection.monthly, lordNatalState: { ...profection.monthly.lordNatalState } },
    } : profection && { ...profection },
    limitations: [...flow.limitations],
  };
}

function natalGeometry(
  engine: Engine, jd: number, birth: Input['birth'], options?: Input['options'],
) {
  const { latitude, longitude } = birth;
  const houseSystem = options?.houseSystem ?? 'placidus';
  const includesAsteroids = options?.includeAsteroids === true;
  const calculate = () => westernChartAt(engine, jd, latitude, longitude, { houseSystem, aspects: {},
    bodies: includesAsteroids ? ['true_lilith', 'ceres', 'pallas', 'juno', 'vesta'] : ['true_lilith'] });
  if (mutableAsteroidEngines.has(engine)) return calculate();
  const key = JSON.stringify([jd, latitude, longitude, houseSystem, includesAsteroids]);
  let charts = natalGeometryByEngine.get(engine);
  if (!charts) natalGeometryByEngine.set(engine, charts = new Map());
  const cached = charts.get(key);
  if (cached) return cached;
  const chart = calculate();
  // Results copy the small mutable fields they take from this geometry.
  if (charts.size >= 32) charts.delete(charts.keys().next().value!);
  charts.set(key, chart);
  return chart;
}

function resolveNatalClock(birth: Input['birth']) {
  const clock = { year: birth.year, month: birth.month, day: birth.day, hour: birth.hour, minute: birth.minute, second: birth.second ?? 0,
    timezone: birth.timezone, timeZoneId: birth.timeZoneId, ...(birth.useTrueSolarTime ? { timeStandard: 'true-solar' as const, longitude: birth.longitude } : {}) };
  return { clock, resolved: resolveBirthClock(clock) };
}

async function natalChart(birth: Input['birth'], options?: Input['options'], context?: RuntimeContext) {
  if (Math.abs(birth.latitude) === 90) throw new Error('地理极点无法确定完整星盘宫位。');
  const { clock, resolved } = resolveNatalClock(birth);
  const corrected = await correctBirthClock(clock, resolved);
  const engine = options?.includeAsteroids ? await engineWithAsteroids(context) : baseEngine;
  const jd = timestampToJulianDay(resolved.utcTimestamp);
  const chart = natalGeometry(engine, jd, birth, options);
  const requested = bodies.filter(([id]) => options?.includeAsteroids || !['ceres', 'pallas', 'juno', 'vesta'].includes(id));
  const missing = requested.filter(([id]) => !chart.bodies[id]);
  if (missing.length) throw new RangeError(`当前日期无法计算：${missing.map(([, name]) => name).join('、')}。`);
  return { resolved, corrected, engine, jd, chart, requested };
}

export async function calculateFortuneAstrolabeData(birth: Input['birth'], flow: NonNullable<Input['flow']>) {
  const { jd, chart } = await natalChart(birth);
  const astro = {
    sunSign: position(chart.bodies.sun.lon).sign,
    moonSign: position(chart.bodies.moon.lon).sign,
    ascSign: position(chart.angles.asc).sign,
  };
  const natalPoints = fortuneTransitBodies.map(([id, name]) => ({
    id, name, longitude: position(chart.bodies[id]!.lon).longitude,
  }));
  natalPoints.push(
    { id: 'south_node', name: '南交点', longitude: position(chart.bodies.true_node.lon + 180).longitude },
    { id: 'asc', name: '上升', longitude: position(chart.angles.asc).longitude },
    { id: 'mc', name: '天顶', longitude: position(chart.angles.mc).longitude },
  );
  const highlights = await (await import('./astrolabe-flow')).calculateAstrolabeFlowHighlights(flow, birth, jd, natalPoints);
  return { ...astro, ...highlights };
}
const ordinaryTransitBodies = new Set<string>([...WESTERN_PLANETS, 'true_node']);
const fortuneTransitBodies = bodies.filter(([id]) => ordinaryTransitBodies.has(id));

export async function calculateAstrolabeIndependentData(
  source: AstrolabeSource, context?: RuntimeContext, flowCache?: AstrolabeFlowCache,
) {
  const input = natalInput(source);
  const birth = input.birth;
  const { resolved, corrected, engine, jd, chart, requested } = await natalChart(birth, input.options, context);
  const correction = corrected.correction;
  const points = requested.map(([id, name]) => {
    const body = chart.bodies[id]!;
    return { id, name, ...position(body.lon), latitude: body.lat, distance: body.dist, speed: body.speed, retrograde: body.retrograde, house: body.house, dignities: [...body.dignities] };
  });
  const node = chart.bodies.true_node;
  const point = (id: string, name: string, longitude: number) => ({ id, name, ...position(longitude), house: houseAt(longitude, chart.cusps) });
  let dayChart = dayChartByGeometry.get(chart);
  if (dayChart === undefined) {
    dayChart = isDayChart(engine, jd, birth.latitude, birth.longitude);
    dayChartByGeometry.set(chart, dayChart);
  }
  const derived = [point('south_node', '南交点', node.lon + 180),
    point('fortune', '福点', lotFortune(chart.angles.asc, chart.bodies.sun.lon, chart.bodies.moon.lon, dayChart)),
    point('spirit', '精神点', lotSpirit(chart.angles.asc, chart.bodies.sun.lon, chart.bodies.moon.lon, dayChart))];
  const aspects = [];
  for (let i = 0; i < points.length; i++) {
    const first = points[i]!;
    for (let j = i + 1; j < points.length; j++) {
      const second = points[j]!;
      const direct = normalize(second.longitude - first.longitude), actual = Math.min(direct, 360 - direct);
      const relativeSpeed = second.speed - first.speed, separationSpeed = (direct > 180 ? -1 : 1) * relativeSpeed;
      for (const [type, name, angle, allowedOrb] of natalAspectRules) {
        const deviation = Math.abs(actual - angle), strength = 100 * (1 - deviation / allowedOrb);
        if (strength < 30) continue;
        const applying = relativeSpeed === 0 || actual === angle ? null : (actual - angle) * separationSpeed < 0;
        aspects.push({ first: first.id, second: second.id, type, name, angle, separation: actual, deviation, allowedOrb, strength, applying });
      }
    }
  }
  const evidence = natalEvidence(points, aspects);
  const angles = [point('asc', '上升', chart.angles.asc), point('desc', '下降', chart.angles.asc + 180), point('mc', '天顶', chart.angles.mc), point('ic', '天底', chart.angles.ic)];
  const houses = chart.cusps.map((lon, index) => ({ house: index + 1, ...position(lon) }));
  const limitations = [
    ...(source.flow ? [] : ['未提供推运参考时间，当前只计算本命盘。']),
    '出生时间范围需使用西洋星盘出生范围，不能把精确出生单盘视为整个范围。',
    '本命相位按十一种类型与固定容许度计算；格局仅使用十大星体，同座或同宫星群不要求相互合相。',
    '元素、模式与格局是盘面统计和几何事实，不代表人格强弱或现实结果。',
    ...(input.options?.includeAsteroids ? [] : ['默认未计算谷神、智神、婚神和灶神；如需查看可在小行星选项中开启。']),
    ...(chart.houseSystem !== chart.houseSystemRequested ? [chart.fallbackReason ?? `所选${formatAstroHouseSystem(chart.houseSystemRequested)}宫位制在该纬度不可用，已改用${formatAstroHouseSystem(chart.houseSystem)}。`] : []),
    ...(!birth.coordinateAccuracy || birth.coordinateAccuracy !== 'user-provided' ? ['出生地坐标精度未经确认或为近似值，宫位和四轴可能发生变化。'] : []),
  ];
  const natal = { input, basis: { utcDateTime: new Date(resolved.utcTimestamp).toISOString(), timezone: resolved.timezone, julianDay: jd,
    coordinates: { latitude: birth.latitude, longitude: birth.longitude, accuracy: birth.coordinateAccuracy ?? 'unspecified' },
    requestedHouseSystem: chart.houseSystemRequested, houseSystem: chart.houseSystem, dayChart,
    trueSolarTimeCorrection: correction ?? null, engine: 'caelus 0.24.1', zodiac: 'tropical' },
    ...(chart.rawMeridian ? { rawMeridian: { ...chart.rawMeridian } } : {}),
    points, derived, angles, houses, aspects, ...evidence, warnings: copyChartWarnings(chart.warnings), limitations };
  const flow = input.flow && await flowForNatal(input.flow, birth, natal, chart, flowCache);
  return { ...natal, ...(flow ? { flow } : {}) };
}
type Data = Awaited<ReturnType<typeof calculateAstrolabeIndependentData>>;
type ClassicalDignities = ReturnType<typeof buildClassicalDignities>;
const NATAL_DAY_NIGHT_BASIS = 'geometric-sun-center' as const;
type IndependentData = Data & {
  basis: Data['basis'] & { dayNightBasis: typeof NATAL_DAY_NIGHT_BASIS };
  classicalDignities: ClassicalDignities;
};

function classicalPlacements(data: Data) {
  const points = new Map<string, Data['points'][number]>();
  for (const point of data.points) {
    if (!points.has(point.id)) points.set(point.id, point);
  }
  return CLASSICAL_PLANETS.map((id) => ({ id, longitude: points.get(id)!.longitude }));
}

function natalInput(source: AstrolabeSource) {
  const { birth, options, flow, prompt } = source;
  return { birth, ...(options ? { options } : {}), ...(flow ? { flow } : {}), ...(prompt ? { prompt } : {}) };
}

async function flowForNatal(
  input: AstrolabeFlow, birth: Input['birth'], natal: Natal, chart: NatalGeometry,
  flowCache: AstrolabeFlowCache | undefined,
) {
  const techniques = input.techniques;
  const key = !flowCache && !input.period
      && techniques?.includes('solar-return') && !techniques.includes('astrocartography')
    ? JSON.stringify([birth.timeZoneId, birth.timezone, input]) : undefined;
  if (key === undefined) {
    const { calculateAstrolabeFlow } = await import('./astrolabe-flow');
    return calculateAstrolabeFlow(input, birth, { ...natal, placements: chart }, flowCache);
  }
  const cached = recentSolarReturns.get(chart);
  if (cached?.key === key) return copySolarReturnFlow(await cached.flow);

  // A cached return belongs to the natal geometry and flow inputs. Concurrent
  // readers share the calculation, and each gets a mutable copy of the result.
  const cachedInput = { ...input, techniques: [...techniques!] };
  const pending = import('./astrolabe-flow').then(({ calculateAstrolabeFlow }) =>
    calculateAstrolabeFlow(cachedInput, birth, { ...natal, placements: chart }));
  recentSolarReturns.set(chart, { key, flow: pending });
  try {
    return copySolarReturnFlow(await pending);
  } catch (error) {
    if (recentSolarReturns.get(chart)?.flow === pending) recentSolarReturns.delete(chart);
    throw error;
  }
}

const classicalSkyCache = new Map<string, {
  syzygy: ReturnType<typeof findPrenatalSyzygy>;
  hour: ReturnType<typeof solarPlanetaryHour>;
}>();

export function buildClassicalDignities(data: Data) {
  const { dayChart, julianDay, timezone } = data.basis;
  const { latitude, longitude, timeZoneId } = data.input.birth;
  // The root solves depend on sky coordinates, civil zone and solver version.
  // Keep a bounded cache of those facts and copy anything returned to callers.
  const key = JSON.stringify([julianDay, latitude, longitude, timeZoneId ?? timezone]);
  let sky = classicalSkyCache.get(key);
  if (!sky) {
    sky = {
      syzygy: findPrenatalSyzygy(julianDay),
      hour: solarPlanetaryHour(baseEngine, julianDay, latitude, longitude, { timeZoneId, timezone }),
    };
    if (classicalSkyCache.size >= 128) classicalSkyCache.delete(classicalSkyCache.keys().next().value!);
    classicalSkyCache.set(key, sky);
  }
  const syzygy = { ...sky.syzygy };
  const hour = sky.hour && Object.defineProperty({ ...sky.hour }, 'dayNightBasis', {
    value: PLANETARY_HOUR_DAY_NIGHT_BASIS, enumerable: false, writable: false, configurable: true,
  });
  const classicalPlanets = classicalPlacements(data);
  const result = {
    sect: dayChart ? 'day' as const : 'night' as const,
    scoring: CLASSICAL_DIGNITY_SCORING,
    planets: classicalPlanets.map(({ id, longitude: lon }) => scoreClassicalDignity(id, lon, dayChart)),
    receptions: calculateClassicalReceptions(classicalPlanets, data.aspects),
    syzygy,
    almutenFiguris: calculateAlmutenFiguris({
      sun: classicalPlanets[0].longitude, moon: classicalPlanets[1].longitude,
      asc: data.angles.find(({ id }) => id === 'asc')!.longitude,
      fortune: data.derived.find(({ id }) => id === 'fortune')!.longitude, syzygy: syzygy.longitude,
    }, dayChart, hour),
  };
  return Object.defineProperty(result, 'scoring', { enumerable: false, writable: false });
}

const modernRulers: Record<number, string> = astrolabeDataTables.modernRulers;
const classicalRulers = TRADITIONAL_RULER_BY_SIGN.map((id, index) => {
  const modernId = modernRulers[index];
  return { id, name: WESTERN_PLANET_NAMES_ZH[id], modernId, modernName: WESTERN_PLANET_NAMES_ZH[modernId] };
});
const houseDomains = astrolabeDataTables.houseDomains;
const elementHouses: Record<string, readonly number[]> = astrolabeDataTables.elementHouses;
const signDignityRulers = TRADITIONAL_RULER_BY_SIGN.map((domicile, sign) => {
  const opposite = (sign + 6) % 12;
  return {
    domicile, exaltation: CLASSICAL_EXALTATION_BY_SIGN[sign],
    detriment: TRADITIONAL_RULER_BY_SIGN[opposite], fall: CLASSICAL_EXALTATION_BY_SIGN[opposite],
  };
});
const solarConditionBodies = new Set(['mercury', 'venus', 'mars', 'jupiter', 'saturn']);

function formatPointDignityAndSolar(point: Data['points'][number], sunLon: number): string {
  const tags: string[] = [];
  if (point.retrograde) tags.push('逆行');
  const rulers = signDignityRulers[zodiacSignIndex(point.longitude)];
  for (const kind of ['domicile', 'exaltation', 'detriment', 'fall'] as const) {
    if (rulers[kind] === point.id) tags.push(dignityLabels[kind]);
  }
  if (solarConditionBodies.has(point.id)) {
    const raw = Math.abs(point.longitude - sunLon);
    const dist = Math.min(raw, 360 - raw);
    if (dist <= 0.2833) tags.push('日核（Cazimi）');
    else if (dist <= 8.5) tags.push('焦伤');
    else if (dist <= 17) tags.push('日光下');
  }
  return tags.length ? `（${tags.join('、')}）` : '';
}

function buildHouseRulerLines(houses: Data['houses'], byId: ReadonlyMap<string, Data['points'][number]>): string {
  const items = houses.map((h) => {
    const rule = classicalRulers[h.signIndex];
    const rulerPt = byId.get(rule.id);
    const classicalPlacement = rulerPt ? `${rule.name}飞第${rulerPt.house}宫（${rulerPt.sign}）` : rule.name;
    const modernPt = rule.modernId ? byId.get(rule.modernId) : undefined;
    const modernPlacement = modernPt ? `，现代共管${rule.modernName}飞第${modernPt.house}宫（${modernPt.sign}）` : '';
    return `第${h.house}宫（${houseDomains[h.house - 1].split('/')[0]}·${h.sign}）：古典宫主${classicalPlacement}${modernPlacement}`;
  });
  return [items.slice(0, 6).join('；'), items.slice(6, 12).join('；')].filter(Boolean).join('\n');
}

const aspectNames = new Map<string, string>(natalAspectRules.map(([type, label]) => [type, label]));

function formatClassicalDignities(names: Record<string, string>, dignities: ClassicalDignities, detailed: boolean) {
  const { planets, receptions, syzygy, almutenFiguris } = dignities;
  const planetsText = planets.map(({ planet, score, details }) => {
    const breakdown = detailed ? `（${details.map(({ kind, points }) => `${dignityLabels[kind]}${points > 0 ? '+' : ''}${points}`).join('、')}）` : '';
    return `${names[planet]}${score}分${breakdown}`;
  }).join('；');
  const almuten = `命盘总主星（Almuten Figuris）：${almutenFiguris.winners.map((planet) => names[planet]).join('、')}（${almutenFiguris.score}分${almutenFiguris.winners.length > 1 ? '，并列' : ''}）。`;
  const lines = ['【古典先天尊贵】', planetsText, almuten];
  if (detailed) {
    const { weights, almutenDayWeight, almutenHourWeight } = CLASSICAL_DIGNITY_SCORING;
    lines.push(`采用多罗修昼夜三分主、埃及界与迦勒底十度面。Lilly 式分值为入庙 +${weights.domicile}、曜升 +${weights.exaltation}、三分 +${weights.triplicity}、界 +${weights.term}、面 +${weights.face}、失势 ${weights.detriment}、落陷 ${weights.fall}、游离 ${weights.peregrine}，分值可叠加。Ibn Ezra 式总主星五点只计正向尊贵。`);
    lines.push('昼夜盘以太阳中心几何高度划分，行星日时以上缘地平线（含标准折射与太阳半径）划分。');
    const rulers = almutenFiguris.planetaryRulers;
    lines.push(`五点投票含出生前最近${syzygy.kind === 'new' ? '新月' : '满月'}（UTC ${syzygy.utcDateTime}，月亮黄经 ${syzygy.longitude.toFixed(2)}°）。${rulers ? `行星日主 ${names[rulers.dayRuler]} +${almutenDayWeight}，行星时主 ${names[rulers.ruler]} +${almutenHourWeight}。` : '当地日出日落不足以确定行星日时权重。'}`);
  }
  for (const reception of receptions) {
    if (!detailed && !reception.mutual) continue;
    const pair = reception.mutual
      ? `${names[reception.first]}与${names[reception.second]}${reception.mutualTypes.map((type) => dignityLabels[type]).join('／')}互容`
      : reception.directions.map(({ host, guest, by }) => `${names[host]}以${by.map((type) => dignityLabels[type]).join('／')}接纳${names[guest]}`).join('；');
    const aspect = reception.aspect && aspectNames.get(reception.aspect);
    lines.push(`${pair}（${aspect || '无主要相位'}）`);
  }
  return lines.join('\n');
}

const mainSet = new Set<string>(WESTERN_PLANETS);
const softTypes = new Set(['trine', 'sextile']);
const hardTypes = new Set(['square', 'opposition']);
const personalIds = new Set(copy.personalPlanets);
const pairKey = (first: string, second: string) => first < second ? `${first}:${second}` : `${second}:${first}`;

function buildAstrolabePatternRelations(
  data: Data, receptions: ClassicalDignities['receptions'],
  names: Record<string, string>, byId: ReadonlyMap<string, Data['points'][number]>,
): string {
  const softPairs = new Set<string>();
  const hardAspects: Data['aspects'] = [];
  type Contact = { other: string; aspect: Data['aspects'][number] };
  const softByBody = new Map<string, Contact[]>();
  const hardByBody = new Map<string, Contact[]>();
  for (const aspect of data.aspects) {
    const { first, second, type } = aspect;
    if (!mainSet.has(first) || !mainSet.has(second)) continue;
    const soft = softTypes.has(type);
    if (!soft && !hardTypes.has(type)) continue;
    if (soft) softPairs.add(pairKey(first, second));
    else hardAspects.push(aspect);
    const index = soft ? softByBody : hardByBody;
    for (const [body, other] of first === second ? [[first, second]] : [[first, second], [second, first]]) {
      const contacts = index.get(body) ?? [];
      contacts.push({ other, aspect });
      index.set(body, contacts);
    }
  }

  const outlets = (body: string, exclude: ReadonlySet<string>, soft = true) =>
    ((soft ? softByBody : hardByBody).get(body) ?? []).flatMap(({ other, aspect }) =>
      exclude.has(other) ? [] : [`${names[other]}（${aspect.name}${soft ? `，偏差${aspect.deviation.toFixed(2)}°` : ''}）`]);
  const receptionsByPair = indexBy(receptions, ({ first, second }) => pairKey(first, second));
  const hasReceptionBetween = (first: string, second: string) => {
    const reception = receptionsByPair.get(pairKey(first, second));
    if (!reception) return null;
    if (reception.mutual) return '双方互溶缓冲';
    const [{ host, guest }] = reception.directions;
    return `${names[host]}接纳${names[guest]}`;
  };

  // 1. 相位格局的张力与出口
  const geometricPatterns = data.patterns.filter((p) => !['stellium_sign', 'stellium_house'].includes(p.type));
  const patNotes = geometricPatterns.map((pattern) => {
    const memberIds = new Set(pattern.members.map((m) => m.id));
    const { type, apex, label } = pattern;
    const members = pattern.members.map((m) => m.name).join('、');
    const templates = copy.patterns;
    if ((type === 't_square' || type === 'yod') && apex) {
      const { template, fallback } = templates[type];
      return fillTemplate(template, {
        members, apex: apex.name, house: byId.get(apex.id)?.house ?? '?',
        outlets: outlets(apex.id, memberIds).join('、') || fallback,
      });
    }
    if (type === 'grand_cross' || type === 'grand_trine') {
      const { template, fallback } = templates[type];
      const outside = pattern.members.flatMap(({ id, name }) => outlets(id, memberIds, type === 'grand_cross').map((item) => `${name}→${item}`));
      return fillTemplate(template, { members, outlets: outside.slice(0, 6).join('、') || fallback });
    }
    if (type === 'kite') {
      const opp = pattern.aspects.find((a) => a.type === 'opposition');
      const axis = opp ? `对冲中轴${names[opp.first]}–${names[opp.second]}` : '对冲中轴';
      return fillTemplate(templates.kite, { members, axis });
    }
    return type === 'mystic_rectangle' ? fillTemplate(templates.mystic_rectangle, { members }) : `${label}（${members}）`;
  });
  const personalCount = ({ first, second }: Data['aspects'][number]) => Number(personalIds.has(first)) + Number(personalIds.has(second));
  const strongestHardAspects = hardAspects.sort((a, b) => personalCount(b) - personalCount(a) || a.deviation - b.deviation).slice(0, 6);

  const hardNotes = strongestHardAspects.map((ha) => {
    const mediators = WESTERN_PLANETS.filter((cid) => {
      if (cid === ha.first || cid === ha.second) return false;
      return softPairs.has(pairKey(cid, ha.first)) && softPairs.has(pairKey(cid, ha.second));
    });
    const rec = hasReceptionBetween(ha.first, ha.second);
    const excludePair = new Set([ha.first, ha.second]);
    const singleOutlets = mediators.length
      ? []
      : [...outlets(ha.first, excludePair).slice(0, 1).map((o) => `${names[ha.first]}→${o}`), ...outlets(ha.second, excludePair).slice(0, 1).map((o) => `${names[ha.second]}→${o}`)];
    const bufferText = [
      mediators.length ? `第三方调解星（拱/六合双联）：${mediators.map((id) => names[id]).join('、')}` : '',
      rec ?? '',
      !mediators.length && singleOutlets.length ? `单边和谐出口：${singleOutlets.join('、')}` : '',
    ].filter(Boolean).join('；') || '无直接和谐出口或接纳缓冲';
    return `${names[ha.first]}${ha.name}${names[ha.second]}（偏差${ha.deviation.toFixed(2)}°）→${bufferText}`;
  });
  const elemParts = kvLines([
    ['主导元素', data.distributions.elements.filter(({ members }) => members.length >= 4)
      .map(({ label, members }) => `${label}（${members.length}星：${members.map(({ name }) => name).join('、')}）`).join('；')],
    ['缺失/薄弱元素', data.distributions.elements.filter(({ members }) => members.length <= 1).map(({ label, members }) => {
      const houses = elementHouses[label];
      const stars = data.points.filter((p) => mainSet.has(p.id) && houses.includes(p.house))
        .map(({ name, house }) => `${name}（第${house}宫）`);
      return `${label}（${members.length}星${members.length ? `：${members[0].name}` : ''}；同元素对应${houses.join('/')}宫落星补位：${stars.join('、') || '无'}）`;
    }).join('；')],
    ['主导模式', data.distributions.modalities.filter(({ members }) => members.length >= 5)
      .map(({ label, members }) => `${label}（${members.length}星）`).join('、')],
    ['缺失模式', data.distributions.modalities.filter(({ members }) => members.length === 0)
      .map(({ label }) => `${label}（0星）`).join('、')],
  ]);
  return [
    patNotes.length ? `相位格局制衡：${patNotes.join('；')}。` : astrolabeDataTables.noGeometricPatterns,
    hardNotes.length ? `核心困难相位与出口：${hardNotes.join('；')}。` : astrolabeDataTables.noHardAspects,
    `元素与模式制衡：${elemParts.join('；') || '四元素与三模式分布相对均衡，无极端缺失或过载'}。`,
  ].join('\n');
}

function buildAstrolabeCompactProfection(data: Data, question: string, referenceTime?: string, timingMode?: FortuneTimingMode): string {
  const birth = data.input.birth;
  const birthYear = birth.year;
  const civil = profectionCivilClock(birth);
  const flowTs = Date.parse(data.flow?.reference.utcDateTime ?? '');
  const flowWall = Number.isFinite(flowTs) ? new Date(civil.toWall(flowTs)) : undefined;
  const flowProfection = data.flow?.profection;
  const parsedRefTs = Date.parse(referenceTime ?? data.flow?.reference.utcDateTime ?? '');
  const refTs = Number.isFinite(parsedRefTs) ? parsedRefTs : undefined;
  const refWall = refTs === undefined ? undefined : civil.toWall(refTs);
  const refYear = refWall === undefined ? undefined : new Date(refWall).getUTCFullYear();
  // Encode the native civil date for the scope parser, which reads timestamps in UTC+8.
  const scope = inferFortuneScope(question, refYear,
    refWall === undefined ? undefined : refWall - BEIJING_TIMEZONE_HOURS * HOUR_MS, birthYear, timingMode);
  if (scope.granularity === 'natal') return '';
  const questionInstants = Array.from(
    question.matchAll(/\b(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})\b/gi),
    ([raw, rawYmd]) => ({ rawYmd, ts: Date.parse(raw) }),
  ).filter((item) => Number.isFinite(item.ts));
  const dateKey = ({ year, month, day }: TargetDate) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  const dates = scope.anchorDate ? [scope.anchorDate] : scope.focus === 'full-month-days' ? [] : scope.dates;
  // A single explicit month has one lead-in month.
  const months = scope.focus === 'month-term' && scope.months.length === 4 && (question.match(/\d{1,2}\s*月/g)?.length ?? 0) === 1
    ? [scope.months[1]!] : scope.months;
  const flowYear = flowProfection?.status === 'calculated' ? flowWall?.getUTCFullYear() : undefined;
  const focusMonth = scope.focus === 'short-term' ? undefined : months[0];
  const focusYear = dates[0]?.year ?? focusMonth?.year ?? scope.explicitYears[0] ?? flowYear ?? scope.referenceYear;
  const targetYears = [...new Set([...scope.years, focusYear])].filter((y) => y >= birthYear).sort((a, b) => a - b);
  if (!targetYears.length) targetYears.push(Math.max(scope.referenceYear, birthYear));
  while (targetYears.length < 3) targetYears.push(targetYears[targetYears.length - 1]! + 1);
  if (targetYears.length > 5) {
    const removed = targetYears.splice(5);
    if (removed.includes(focusYear)) targetYears[4] = focusYear;
  }

  const natalTs = Date.parse(data.basis.utcDateTime);
  const natalWall = civil.toWall(natalTs);
  const ascSignIndex = zodiacSignIndex(data.angles.find(({ id }) => id === 'asc')!.longitude);
  const atAge = (age: number) => {
    const houseNum = (age % 12) + 1;
    const signIndex = (ascSignIndex + (age % 12)) % 12;
    return { age, houseNum, sign: signs[signIndex], ruler: classicalRulers[signIndex] };
  };
  const ageAt = (timestamp: number) => Math.max(0, calendarProfectionAge(natalTs, timestamp, birth).years);
  const current = refTs !== undefined ? atAge(ageAt(refTs)) : undefined;
  type ProfectionEntry = ReturnType<typeof atAge> & { year: number; birthday?: string; afterBirthday?: ReturnType<typeof atAge> };
  const flowTarget: ProfectionEntry | undefined = flowProfection?.status === 'calculated' && flowYear !== undefined
    ? { year: flowYear, age: flowProfection.ageYears, houseNum: flowProfection.annual.house,
      sign: flowProfection.annual.signZh, ruler: classicalRulers[flowProfection.annual.signIndex] }
    : undefined;
  const profectFor = (year: number, date?: TargetDate, month?: TargetMonth, instant?: number): ProfectionEntry => {
    if (date) {
      const timestamp = instant ?? questionInstants.find(({ rawYmd }) => rawYmd === dateKey(date))?.ts
        ?? (flowWall?.getUTCFullYear() === year && flowWall.getUTCMonth() + 1 === date.month && flowWall.getUTCDate() === date.day
          ? flowTs : civil.fromWall(Date.UTC(year, date.month - 1, date.day, 12)));
      return { year, ...atAge(ageAt(timestamp)) };
    }
    if (month) {
      const start = civil.fromWall(Date.UTC(year, month.month - 1, 1));
      const end = civil.fromWall(Date.UTC(year, month.month, 1));
      const first = atAge(ageAt(start));
      const last = atAge(ageAt(end - 1000));
      const anniversary = year === birthYear ? natalTs : civil.fromWall(anniversaryAt(natalWall, year));
      return { year, ...first, ...(anniversary >= start && anniversary < end && {
        birthday: new Date(civil.toWall(anniversary)).toISOString().slice(0, 19), afterBirthday: last,
      }) };
    }
    if (current && year === scope.referenceYear) return { year, ...current };
    if (flowTarget?.year === year) return flowTarget;
    const timestamp = civil.fromWall(anniversaryAt(refWall ?? natalWall, year));
    return { year, ...atAge(ageAt(timestamp)) };
  };

  const entries = targetYears.map((year) => profectFor(year,
    dates.find((date) => date.year === year), months.find((month) => month.year === year)));
  const describe = (e: ReturnType<typeof atAge>) => `${e.age}岁·${e.houseNum}宫${e.sign}·年主${e.ruler.name}`;
  const chainLine = `小限年运：${entries
    .map((e) => {
      const isCurrentYear = e.year === scope.referenceYear;
      const change = e.birthday && e.afterBirthday && e.age !== e.afterBirthday.age ? ` → ${describe(e.afterBirthday)}` : '';
      return `${e.year}(${isCurrentYear && current ? describe(current) : `${describe(e)}${change}`}${isCurrentYear ? '·当前' : ''})`;
    })
    .join('｜')}`;
  const boundaries = entries.flatMap((e) => e.birthday ? [`生日切换（出生地当地时间）：${e.birthday} 起为${describe(e.afterBirthday!)}。`] : []);
  const isTargetDate = (target: TargetDate | TargetMonth): target is TargetDate => 'day' in target;
  const targets = scope.focus === 'short-term' ? [] : dates.length ? dates : months;
  const seenInstants = new Set<number>();
  const expandedTargets = targets.flatMap<{ target: TargetDate | TargetMonth; instant?: number }>((target) => {
    if (!isTargetDate(target) || !questionInstants.length) return [{ target }];
    const key = dateKey(target);
    const instants = questionInstants.filter(({ rawYmd }) => rawYmd === key);
    if (!instants.length) return [{ target }];
    return instants.flatMap(({ ts }) => {
      if (seenInstants.has(ts)) return [];
      seenInstants.add(ts);
      return [{ target, instant: ts }];
    });
  });
  const comparesDates = scope.focus === 'explicit-dates' && expandedTargets.length > 1;
  const questionTargets = comparesDates
    ? expandedTargets.filter(({ target }) => target.year >= birthYear)
    : expandedTargets.filter(({ target }) => current && target.year === scope.referenceYear).slice(0, 1);
  const datedEntries = questionTargets.map(({ target, instant }) => ({ target, instant,
    entry: isTargetDate(target) ? profectFor(target.year, target, undefined, instant) : profectFor(target.year, undefined, target),
  }));
  const questionTargetLines = datedEntries.map(({ target, entry }) =>
    `推运目标：${target.year}年${target.month}月${isTargetDate(target) ? `${target.day}日` : ''} ${describe(entry)}`);

  const sameYearFlow = flowTarget?.year === refYear && flowTs !== refTs ? flowTarget : undefined;
  const flowIsFocus = sameYearFlow && !dates[0] && !focusMonth && !scope.explicitYears[0];
  const focus = flowIsFocus ? sameYearFlow : entries.find((e) => e.year === focusYear) ?? entries[0]!;
  const sunLon = data.points.find((p) => p.id === 'sun')?.longitude ?? 0;
  const describeRuler = (entry: ReturnType<typeof atAge>) => {
    const rulerPt = data.points.find((p) => p.id === entry.ruler.id);
    const dignity = rulerPt ? formatPointDignityAndSolar(rulerPt, sunLon).replace(/^（|）$/g, '') : '';
    const ruler = rulerPt ? `${entry.ruler.name}(本命${rulerPt.sign}第${rulerPt.house}宫${dignity ? `·${dignity}` : ''})` : entry.ruler.name;
    return `${ruler}，引动${entry.houseNum}宫${houseDomains[entry.houseNum - 1]}`;
  };

  let flowNote = '未附行运快照，仅按本命小限年主定位';
  if (data.flow?.transit) {
    const topAspects = [...data.flow.transit.aspects]
      .sort((a, b) => a.deviation - b.deviation)
      .slice(0, 2)
      .map((a) => `${a.movingName}${a.label}本命${a.natalName}(${a.deviation.toFixed(1)}°)`);
    flowNote = topAspects.length ? `行运焦点：${topAspects.join('、')}` : '行运快照已附（无紧密主相位）';
  } else if (data.flow) {
    flowNote = '推运快照见下方明细';
  }

  const focusLabel = flowIsFocus ? '推运目标'
    : current && focus.year === scope.referenceYear ? '当前'
    : focus.birthday && focus.age !== focus.afterBirthday?.age ? '生日前'
    : focus.year !== scope.referenceYear ? `${focus.year}年目标` : '当前';
  const detailLine = `${focusLabel}年主：${describeRuler(focusLabel === '当前' && current ? current : focus)}；${flowNote}`;
  const currentLine = current && focusLabel !== '当前' ? `当前年主：${describeRuler(current)}` : undefined;
  const flowMatchesQuestion = sameYearFlow && flowWall && datedEntries.some(({ target, entry, instant }) =>
    instant !== undefined ? instant === flowTs
      : target.year === sameYearFlow.year && entry.age === sameYearFlow.age && flowWall.getUTCMonth() + 1 === target.month
        && (!isTargetDate(target) || flowWall.getUTCDate() === target.day));
  const flowLine = sameYearFlow && flowWall && !flowMatchesQuestion
    ? `推运目标：${flowWall.toISOString().slice(0, 19).replace('T', ' ')}（当地）${describe(sameYearFlow)}`
    : undefined;
  return [chainLine, ...boundaries, ...questionTargetLines, flowLine, currentLine, detailLine].filter(Boolean).join('\n');
}

export function renderAstrolabeIndependentData(data: Data & Partial<Pick<IndependentData, 'classicalDignities'>>, question: string, options?: Input['prompt'], renderOptions?: { includePeriod?: boolean; includeQuestion?: boolean; timingMode?: FortuneTimingMode; referenceTime?: string }) {
  const sunLon = data.points.find((p) => p.id === 'sun')?.longitude ?? 0;
  const location = (item: { name: string; sign: string; degreeInSign: number; house: number }) => `${item.name}${item.sign}${item.degreeInSign.toFixed(2)}°，第${item.house}宫`;
  const pointLocation = (item: Data['points'][number]) => `${location(item)}${formatPointDignityAndSolar(item, sunLon)}`;
  const names = Object.fromEntries(data.points.map((item) => [item.id, item.name]));
  const aspectText = data.aspects.map((a) => `${names[a.first]}与${names[a.second]}${a.name}（偏差${a.deviation.toFixed(2)}°${a.applying === null ? '' : a.applying ? '，入相' : '，出相'}）`).join('；');
  const distribution = (items: Array<{ label: string; members: Array<{ name: string }> }>) => items.map((item) => `${item.label}（${item.members.length}）：${item.members.map((member) => member.name).join('、') || '无'}`).join('；');
  const dignities = data.classicalDignities;
  const receptions = dignities?.receptions ?? calculateClassicalReceptions(classicalPlacements(data), data.aspects);
  const patternLines = [
    ...data.patterns.map((pattern) => `${pattern.label}：${pattern.members.map((member) => member.name).join('、')}${pattern.sign ? `，${pattern.sign}座` : ''}${pattern.house ? `，第${pattern.house}宫` : ''}${pattern.apex ? `，焦点${pattern.apex.name}` : ''}${pattern.aspects.length ? `；${pattern.aspects.map((a) => `${names[a.first]}与${names[a.second]}${a.name}（偏差${a.deviation.toFixed(2)}°）`).join('、')}` : '；同座或同宫，不要求各星体形成合相'}`),
    ...(!dignities ? receptions.filter(({ mutual }) => mutual).map(({ first, second, mutualTypes }) =>
      `互溶结构：${names[first]}与${names[second]}${mutualTypes.map((type) => dignityLabels[type]).join('／')}互溶`) : []),
  ];
  const patternText = patternLines.join('\n');
  const byId = indexBy(data.points, (point) => point.id);
  const houseRulerText = buildHouseRulerLines(data.houses, byId);
  const schools = options?.schools?.map((school) => ({ modern: '现代占星：结合星体、星座、宫位和相位讨论心理与生活议题。', traditional: '传统占星：结合昼夜盘与已列尊贵状态，不补造未计算的主星规则。', hellenistic: '希腊古典：结合昼夜星体阵营、整宫主星及福点等阿拉伯点定位论断。', timing: data.flow ? '时机：依据已列参考瞬时推运，不能将快照当作整个周期。' : '时机：本盘未计算运限，不能据此断定具体时间。' })[school]).join('\n');
  const flowText = data.flow ? (() => {
    const flow = data.flow;
    const formatAspects = (items: Array<{ movingName: string; natalName: string; label: string; deviation: number }>, target = '本命') => items.map((item) => `${item.movingName}与${target}${item.natalName}${item.label}（偏差${item.deviation.toFixed(2)}°）`).join('；') || '无符合当前容许度的相位';
    const transit = flow.transit ? `【行运快照】\n${flow.transit.points.map((p) => `${p.name}黄经${p.longitude.toFixed(2)}°，落本命第${p.natalHouse}宫${p.retrograde ? '，逆行' : ''}`).join('；')}\n${formatAspects(flow.transit.aspects)}` : '';
    const secondary = flow.secondary ? flow.secondary.status === 'calculated' ? `【次限】\n推进瞬时 ${flow.secondary.progressedUtcDateTime}；${flow.secondary.points.map((p) => `${p.name}${p.longitude.toFixed(2)}°`).join('；')}\n${formatAspects(flow.secondary.aspects)}` : `【次限】\n${flow.secondary.reason}` : '';
    const arc = flow.solarArc ? flow.solarArc.status === 'calculated' ? `【太阳弧】\n推进弧${flow.solarArc.arcDegrees.toFixed(4)}°；${flow.solarArc.points.map((p) => `${p.name}${p.longitude.toFixed(2)}°`).join('；')}\n${formatAspects(flow.solarArc.aspects)}` : `【太阳弧】\n${flow.solarArc.reason}` : '';
    const returns = flow.solarReturn ? flow.solarReturn.status === 'calculated' ? `【太阳返照】\n当前周期起点 ${flow.solarReturn.previousUtcDateTime ?? '出生时点附近未找到上一返照'}，下次 ${flow.solarReturn.nextUtcDateTime ?? '未找到'}；地点为${flow.solarReturn.location.meaning}（纬度${flow.solarReturn.location.latitude}°，经度${flow.solarReturn.location.longitude}°）。\n${flow.solarReturn.charts.map((c) => { const w = formatAstroChartWarnings(c.warnings); return `返照 ${c.utcDateTime}：${c.houseSystem ? `${formatAstroHouseSystem(c.houseSystem)}宫位` : c.axisDegeneracyReason}；${c.points.map((p) => `${p.name}${p.longitude.toFixed(2)}°${p.house === undefined ? '' : `第${p.house}宫`}`).join('；')}\n四轴：${c.angles.map((p) => `${p.name}${p.longitude.toFixed(2)}°`).join('；')}\n盘内主要相位：${formatAspects(c.internalAspects, '')}\n返照对本命：${formatAspects(c.natalAspects)}${w.length ? `；星历提醒：${w.join('；')}` : ''}`; }).join('\n')}` : `【太阳返照】\n${flow.solarReturn.reason}` : '';
    const allPeriodEvents = flow.period?.events ?? [];
    const shownPeriodEvents = options?.eventDetail === 'summary' ? allPeriodEvents.slice(0, 20) : allPeriodEvents;
    const period = flow.period && renderOptions?.includePeriod !== false ? `【周期事件】\nUTC ${flow.period.page.start} 至 ${flow.period.page.end}（不含终点）；${flow.period.page.nextCursor ? `后续游标 ${flow.period.page.nextCursor}` : '本次范围已扫描完毕'}；共 ${allPeriodEvents.length} 项，列出 ${shownPeriodEvents.length} 项。\n${shownPeriodEvents.map((e) => `${e.localDateTime} UTC${e.timezone >= 0 ? '+' : ''}${e.timezone} ${astroEventLabels[e.kind]} ${e.movingName ?? ''}${e.targetName ? `→${e.kind === 'transit_aspect' ? '本命' : ''}${e.targetName}` : ''}${e.aspectName ?? ''}${e.sign ? `进入${e.sign}` : ''}${e.house ? `进入第${e.house}宫` : ''}${e.direction ? `（${astroEventDirections[e.direction] ?? e.direction}）` : ''}${e.phase ?? ''}${e.eclipse ? astroEclipseLabels[e.eclipse] ?? e.eclipse : ''}${e.touches?.length ? `；触及本命${e.touches.map((t) => `${t.pointName}${t.aspect}（偏差${t.deviation.toFixed(2)}°）`).join('、')}` : ''}`).join('\n') || '本页无所选事件。'}\n${flow.period.limitations.join('\n')}` : '';
    const { firdaria } = flow;
    const firdariaText = firdaria ? `【古典法达星限】\n${firdaria.summaryText}。` : '';
    const profectionText = flow.profection
      ? flow.profection.status === 'calculated'
        ? `【年月小限（Profections）】\n${flow.profection.summaryText}`
        : `【年月小限（Profections）】\n${flow.profection.reason}`
      : '';
    const zrText = flow.zodiacalReleasing
      ? flow.zodiacalReleasing.status === 'calculated'
        ? `【黄道释放（Zodiacal Releasing）】\n${flow.zodiacalReleasing.summaryText}${flow.zodiacalReleasing.spirit.peakSummary.length ? `\n精神点巅峰：${flow.zodiacalReleasing.spirit.peakSummary.join('；')}` : ''}${flow.zodiacalReleasing.fortune.peakSummary.length ? `\n福点巅峰：${flow.zodiacalReleasing.fortune.peakSummary.join('；')}` : ''}${flow.zodiacalReleasing.spirit.loosingOfBondEvents.length ? `\n精神点解绑转折（LB）：${flow.zodiacalReleasing.spirit.loosingOfBondEvents.slice(0, 3).map((e) => `${e.lbJumpDate}（${e.l1SignZh}运中由${e.jumpFromSignZh}跃至${e.jumpToSignZh}）`).join('；')}` : ''}`
        : `【黄道释放（Zodiacal Releasing）】\n${flow.zodiacalReleasing.reason}`
      : '';
    const acgText = flow.astrocartography
      ? `【星图地理（Astrocartography）】\n${flow.astrocartography.summaryText}\n各星天顶/天底经度：${flow.astrocartography.bodyLines.map((b) => `${b.bodyZh}(MC ${b.mcLonEast}°/IC ${b.icLonEast}°)`).join('；')}`
      : '';
    return [`【推运参考】\n${formatAstroReferenceKind(flow.reference.kind)}，UTC ${flow.reference.utcDateTime}${flow.reference.localDateTime ? `，当地 ${flow.reference.localDateTime}` : ''}。`, firdariaText, profectionText, zrText, transit, returns, secondary, arc, acgText, period, `【推运限制】\n${flow.limitations.join('\n')}`].filter(Boolean).join('\n\n');
  })() : '';
  const pointItems = [...data.points.map(pointLocation), ...data.derived.map(location)];
  const birthMeta = [
    data.input.birth.name?.trim() ? `称谓：${data.input.birth.name.trim()}` : '',
    data.input.birth.gender === 'male' ? '性别：男' : data.input.birth.gender === 'female' ? '性别：女' : '',
    data.input.birth.locationName?.trim() ? `出生地：${data.input.birth.locationName.trim()}` : '',
  ].filter(Boolean);
  const digestLines = buildMethodSituationDigest('astrolabe', data, question);
  const natalWarnings = formatAstroChartWarnings(data.warnings);
  const evidence = formatSections([
    { title: '本命相位', lines: [aspectText || '未发现符合阈值的相位。'] },
    { title: '十大星体分布', lines: [
      `元素：${distribution(data.distributions.elements)}`,
      `模式：${distribution(data.distributions.modalities)}`,
      `逆行：${data.distributions.retrograde.map((item) => item.name).join('、') || '无'}`,
    ] },
    { title: '十大星体格局', lines: [patternText || '按当前相位及星群规则未发现格局。'] },
  ]);
  const text = [`【西洋星盘本命】\n${birthMeta.length ? `${birthMeta.join('；')}；` : ''}出生 UTC ${data.basis.utcDateTime}；${formatAstroHouseSystem(data.basis.houseSystem)}宫位制；${data.basis.dayChart ? '昼盘' : '夜盘'}。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【星体与计算点】\n${pointItems.join('；')}`,
    dignities ? formatClassicalDignities(names, dignities, options?.schools?.some((school) => school === 'traditional' || school === 'hellenistic') ?? false) : '',
    `【四轴与宫首】\n${data.angles.map(location).join('；')}\n${data.houses.map((item) => `${item.house}宫${item.sign}${item.degreeInSign.toFixed(2)}°`).join('；')}`,
    `【十二宫宫主星与飞宫】\n${houseRulerText}`,
    evidence,
    `【相位格局与能量制衡关系】\n${buildAstrolabePatternRelations(data, receptions, names, byId)}`,
    (() => {
      const prof = buildAstrolabeCompactProfection(data, question, renderOptions?.referenceTime, renderOptions?.timingMode);
      return prof ? `【小限与年运窗口（压平精要）】\n${prof}` : '';
    })(),
    flowText,
    formatSchoolAlgorithmSection(evaluateAstrolabeSchoolAlgorithms(data, options?.schools)),
    schools ? `【解读口径】\n${schools}` : '', options?.topic ? `【关注主题】\n${ASTROLOGY_TOPIC_LABELS[options.topic]}` : '',
    formatAstrolabeClassics(options?.includeClassics),
    `【任务】\n依据列出的盘面解释问题，区分计算事实与占星诠释；对缺失资料明确说明，不虚构未提供的动态运限。`,
    `【限制】\n${data.limitations.join('\n')}${natalWarnings.length ? `\n星历提醒：${natalWarnings.join('；')}` : ''}`,
    renderOptions?.includeQuestion !== false ? `【问题】\n${question}` : ''].filter(Boolean).join('\n\n');
  return { text };
}
export async function calculateStandaloneNatal(source: AstrolabeSource, context?: RuntimeContext): Promise<IndependentData> {
  const data = await calculateAstrolabeIndependentData(source, context, undefined);
  // Publish the day-night basis in the summary while preserving the chart data shape.
  const basis = { ...data.basis, dayNightBasis: NATAL_DAY_NIGHT_BASIS };
  return {
    ...data,
    basis: Object.defineProperty(basis, 'dayNightBasis', { enumerable: false, writable: false }),
    classicalDignities: buildClassicalDignities(data),
  };
}

export async function astrolabeIndependent(input: Input, context?: RuntimeContext, { timingMode }: FortuneTimingOptions = {}) {
  const currentTime = input.currentTime ?? new Date().toISOString();
  const data = await calculateStandaloneNatal(input, context);
  return {
    // Keep the clock used for natal-only profections in the calculation envelope.
    currentTime,
    data,
    summary: {
      title: '西洋星盘本命盘',
      lines: [`${formatAstroHouseSystem(data.basis.houseSystem)}宫位制`, `${data.points.length} 个星体与计算点，${data.aspects.length} 个相位`],
      dayNightBasis: { natal: NATAL_DAY_NIGHT_BASIS, planetaryHour: PLANETARY_HOUR_DAY_NIGHT_BASIS },
      classicalDignityScoring: CLASSICAL_DIGNITY_SCORING,
    },
    prompt: renderAstrolabeIndependentData(data, input.question, input.prompt, { referenceTime: currentTime, timingMode }),
  };
}
export async function promptForSavedAstrolabeIndependent(data: unknown, source: AstrolabeSource, question: string, options?: Input['prompt'], context?: RuntimeContext, referenceTime?: string, timingMode?: FortuneTimingMode) {
  const birth = resolveNatalClock(source.birth).resolved;
  const saved = data as { basis?: { utcDateTime?: unknown } } | null;
  if (saved?.basis?.utcDateTime !== new Date(birth.utcTimestamp).toISOString()) throw new Error('星盘与保存的出生资料不一致。');
  const expected = await calculateStandaloneNatal(source, context);
  if (!sameJsonValue(data, expected, 1e-9)) throw new Error('星盘与保存的出生资料不一致。');
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return renderAstrolabeIndependentData(expected, question, options ?? fallback, { referenceTime, timingMode });
}
