import { repromptFallbackOptions } from './shared/declarative';
import { timestampToJulianDay } from './astronomy/ephemeris';
import { resolveFortuneTimingMode, type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { zodiacSignIndex, normalizeLongitude as normalize } from './astronomy/circle-math';
import { WESTERN_SIGNS_ZH as signs, WESTERN_PLANETS, WESTERN_PLANET_NAMES_ZH } from './astrology/constants';
import { Engine, isDayChart, lotFortune, lotSpirit, type EngineData } from 'caelus';
import { isFrozenDataset } from '../lib/frozen';
import { embeddedEphemeris, refineStationMotion } from './astrology/ephemeris';
import { embeddedData } from 'caelus/data-embedded';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { inputError, serviceUnavailableError } from '../core/domain-error-base';
import { browserAsteroidData } from '../data/loaders/asteroid-data';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { correctBirthClock, resolveBirthClock } from './birth-time';
import type { AstrolabeFlow, AstrolabeFlowCache, Natal } from './astrolabe-flow';
import { houseAt, westernChartAt } from './astrology/geometry';
import { natalAspectRules } from './astrology/natal-aspects';
import { findPrenatalSyzygy } from './astrology/advanced';
import { CLASSICAL_DIGNITY_SCORING, CLASSICAL_PLANETS, calculateAlmutenFiguris, calculateClassicalReceptions, scoreClassicalDignity } from './astrology/dignities';
import { PLANETARY_HOUR_DAY_NIGHT_BASIS, solarPlanetaryHour } from './astrology/planetary-hour';
import { evaluateAspectContact } from './astrology/aspects';
import { natalEvidence } from './astrology/natal-evidence';
import { formatAstroHouseSystem } from './prompt-format';
import { formatAstrolabeClassics, renderAstrolabeIndependentData } from './astrolabe/prompt';
import { copyChartWarnings, copySolarReturnFlow, type CalculatedFlow, type NatalGeometry } from './astrolabe/copy';

export { formatAstrolabeClassics, renderAstrolabeIndependentData };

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
    throw serviceUnavailableError('小行星星历资源加载器未配置。');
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
    const value = refineStationMotion(baseEngine.position(id, jd), baseEngine, id, jd);
    return { id, name, ...position(value.lon), retrograde: value.retrograde };
  });
}

const natalGeometryByEngine = new WeakMap<Engine, Map<string, NatalGeometry>>();
const recentSolarReturns = new WeakMap<NatalGeometry, { key: string; flow: Promise<CalculatedFlow> }>();
const dayChartByGeometry = new WeakMap<NatalGeometry, boolean>();
type CachedNatalCore = {
  dayChart: boolean;
  points: Array<{
    id: string; name: string; longitude: number; sign: string; signIndex: number; degreeInSign: number;
    latitude: number; distance: number | null; speed: number; retrograde: boolean; house: number; dignities: string[];
  }>;
  derived: Array<{ id: string; name: string; longitude: number; sign: string; signIndex: number; degreeInSign: number; house: number }>;
  angles: Array<{ id: string; name: string; longitude: number; sign: string; signIndex: number; degreeInSign: number; house: number }>;
  houses: Array<{ house: number; longitude: number; sign: string; signIndex: number; degreeInSign: number }>;
  aspects: Array<{
    first: string; second: string; type: string; name: string; angle: number;
    separation: number; deviation: number; allowedOrb: number; strength: number; applying: boolean | null;
  }>;
  evidence: ReturnType<typeof natalEvidence>;
};
const natalCoreByGeometry = new WeakMap<NatalGeometry, CachedNatalCore>();

export function buildAstrolabeInstantLimitations(
  options: { includeAsteroids?: boolean } | undefined,
  chart: { houseSystem: string; houseSystemRequested: string; fallbackReason?: string },
): string[] {
  return [
    ...(options?.includeAsteroids ? [] : ['默认未计算谷神、智神、婚神和灶神；如需查看可在小行星选项中开启。']),
    ...(chart.houseSystem !== chart.houseSystemRequested
      ? [chart.fallbackReason ?? `所选${formatAstroHouseSystem(chart.houseSystemRequested)}宫位制在该纬度不可用，已改用${formatAstroHouseSystem(chart.houseSystem)}。`]
      : []),
  ];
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
  if (Math.abs(birth.latitude) === 90) throw inputError('地理极点无法确定完整星盘宫位。', 'birth.latitude');
  const { clock, resolved } = resolveNatalClock(birth);
  const corrected = await correctBirthClock(clock, resolved);
  const engine = options?.includeAsteroids ? await engineWithAsteroids(context) : baseEngine;
  const jd = timestampToJulianDay(resolved.utcTimestamp);
  const chart = natalGeometry(engine, jd, birth, options);
  const requested = bodies.filter(([id]) => options?.includeAsteroids || !['ceres', 'pallas', 'juno', 'vesta'].includes(id));
  const missing = requested.filter(([id]) => !chart.bodies[id]);
  if (missing.length) throw inputError(`当前日期无法计算：${missing.map(([, name]) => name).join('、')}。`, 'birth');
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
  let core = natalCoreByGeometry.get(chart);
  if (!core) {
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
    const aspects: CachedNatalCore['aspects'] = [];
    for (let i = 0; i < points.length; i++) {
      const first = points[i]!;
      for (let j = i + 1; j < points.length; j++) {
        const second = points[j]!;
        const relativeSpeed = second.speed - first.speed;
        for (const [type, name, angle, allowedOrb] of natalAspectRules) {
          const contact = evaluateAspectContact(first.longitude, second.longitude, angle, allowedOrb, relativeSpeed);
          if (contact.strength < 30) continue;
          aspects.push({
            first: first.id, second: second.id, type, name, angle,
            separation: contact.separation, deviation: contact.deviation, allowedOrb,
            strength: contact.strength, applying: contact.applying,
          });
        }
      }
    }
    const evidence = natalEvidence(points, aspects);
    const angles = [point('asc', '上升', chart.angles.asc), point('desc', '下降', chart.angles.asc + 180), point('mc', '天顶', chart.angles.mc), point('ic', '天底', chart.angles.ic)];
    const houses = chart.cusps.map((lon, index) => ({ house: index + 1, ...position(lon) }));
    core = { dayChart, points, derived, angles, houses, aspects, evidence };
    natalCoreByGeometry.set(chart, core);
  }
  const dayChart = core.dayChart;
  const points = core.points.map((item) => ({ ...item, dignities: [...item.dignities] }));
  const derived = input.options?.lotOfFortuneMode === 'ptolemy-constant'
    ? (() => {
        const point = (id: string, name: string, longitude: number) => ({ id, name, ...position(longitude), house: houseAt(longitude, chart.cusps) });
        const node = chart.bodies.true_node;
        return [
          point('south_node', '南交点', node.lon + 180),
          point('fortune', '福点', lotFortune(chart.angles.asc, chart.bodies.sun.lon, chart.bodies.moon.lon, true)),
          point('spirit', '精神点', lotSpirit(chart.angles.asc, chart.bodies.sun.lon, chart.bodies.moon.lon, true)),
        ];
      })()
    : core.derived.map((item) => ({ ...item }));
  const angles = core.angles.map((item) => ({ ...item }));
  const houses = core.houses.map((item) => ({ ...item }));
  const aspects = core.aspects.map((item) => ({ ...item }));
  const evidence = structuredClone(core.evidence);
  const limitations = [
    ...(source.flow ? [] : ['未提供推运参考时间，当前只计算本命盘。']),
    '出生时间范围需使用西洋星盘出生范围，不能把精确出生单盘视为整个范围。',
    '本命相位按十一种类型与固定容许度计算（仅收录强度 >= 30，即有效容许度约为基础容许度的 70%）；格局仅使用十大星体，同座或同宫星群不要求相互合相。',
    '元素、模式与格局是盘面统计和几何事实，不代表人格强弱或现实结果。',
    ...buildAstrolabeInstantLimitations(input.options, chart),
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
export type AstrolabeIndependentData = Awaited<ReturnType<typeof calculateAstrolabeIndependentData>>;
type Data = AstrolabeIndependentData;
export type AstrolabeClassicalDignities = ReturnType<typeof buildClassicalDignities>;
type ClassicalDignities = AstrolabeClassicalDignities;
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
    ? JSON.stringify([birth.timeZoneId, birth.timezone, natal.input?.options?.lotOfFortuneMode ?? 'sect-reversed', input]) : undefined;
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
  const termsMode = data.input.options?.termsMode ?? 'egyptian';
  const scoring = termsMode === 'ptolemaic'
    ? { ...CLASSICAL_DIGNITY_SCORING, terms: 'ptolemaic' as const }
    : CLASSICAL_DIGNITY_SCORING;
  const result = {
    sect: dayChart ? 'day' as const : 'night' as const,
    scoring,
    planets: classicalPlanets.map(({ id, longitude: lon }) => scoreClassicalDignity(id, lon, dayChart, termsMode)),
    receptions: calculateClassicalReceptions(classicalPlanets, data.aspects),
    syzygy,
    almutenFiguris: calculateAlmutenFiguris({
      sun: classicalPlanets[0].longitude, moon: classicalPlanets[1].longitude,
      asc: data.angles.find(({ id }) => id === 'asc')!.longitude,
      fortune: data.derived.find(({ id }) => id === 'fortune')!.longitude, syzygy: syzygy.longitude,
    }, dayChart, hour, termsMode),
  };
  return Object.defineProperty(result, 'scoring', { enumerable: false, writable: false });
}

export function buildAstrolabePromptMeta(
  data: Pick<AstrolabeIndependentData, 'flow'>,
  timingMode?: FortuneTimingMode,
): PromptMeta {
  const period = data.flow?.period;
  const hasIncompletePeriodPage = Boolean(period && (period.page.nextCursor !== null || period.page.start !== period.scope.start));
  const resolvedTimingMode = resolveFortuneTimingMode(timingMode);
  return {
    uncertainTime: false,
    hasExactCrossBalance: false,
    isPaginated: hasIncompletePeriodPage,
    hasTiming: Boolean(data.flow) || resolvedTimingMode !== 'natal',
  };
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
    promptMeta: buildAstrolabePromptMeta(data, timingMode),
  };
}
export async function promptForSavedAstrolabeIndependent(data: unknown, source: AstrolabeSource, question: string, options?: Input['prompt'], context?: RuntimeContext, referenceTime?: string, timingMode?: FortuneTimingMode) {
  const birth = resolveNatalClock(source.birth).resolved;
  const saved = data as { basis?: { utcDateTime?: unknown } } | null;
  if (saved?.basis?.utcDateTime !== new Date(birth.utcTimestamp).toISOString()) throw snapshotTampered('星盘与保存的出生资料不一致。');
  const expected = await calculateStandaloneNatal(source, context);
  assertSavedSnapshotMatch(data, expected, '星盘与保存的出生资料不一致。', 1e-9);
  return { ...renderAstrolabeIndependentData(expected, question, options ?? repromptFallbackOptions(source.prompt), { referenceTime, timingMode }), promptMeta: buildAstrolabePromptMeta(expected, timingMode) };
}
