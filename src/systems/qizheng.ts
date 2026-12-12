import { withPromptMeta } from '../prompt/reprompt/shared';
import copy from './qizheng/qizheng-interpretation.json';
import qizhengData from './qizheng/qizheng-tables.json';
import { indexBy, repromptFallbackOptions } from './shared/declarative';
import { cloneJsonValue } from './shared/clone';
import { resolveFortuneTimingMode, type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import type { z } from 'zod';
import type { qizhengInput } from '../schemas/index';
import { serviceUnavailableError } from '../core/domain-error-base';
import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { resolveQizhengOptions } from './defaults';
import { birthTimezoneMinutes, correctBirthClock, normalizeChinaHistoricalDstOffset, resolveBirthClock } from './birth-time';
import { getTwentyEightStarSevenStar } from './ganzhi-foundation';
import { EARTHLY_BRANCHES, getVoidBranches } from './calendar';
import { angularSeparation } from './astrology/aspects';
import { locateInCyclicIntervals, normalizeDegrees, shortestArcDegrees } from './astronomy/circle-math';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from './shared/civil-time';
import { mansionBoundaries, locateMansion } from './qizheng/mansions';
import { ascendantLongitude, positionsAt, skyAt } from './qizheng/positions';
import { resolveFlowTime, resolveFlowWindow } from './qizheng/flow-time';
import { timeLords } from './qizheng/time-lords';
import { decodeBrowserQizhengPeriodDataset, qizhengPeriodDataVersion, qizhengPeriodShardName, type QizhengPeriodShard } from '../data/loaders/qizheng-period-data';
import type { RuntimeContext } from '../core/runtime-context';
import { scanPeriodEvents, unpackPrecomputedYearlyWindow } from './qizheng/period-events';
import { createSolarIlluminationCalculator, solarIllumination } from './astronomy/solar-illumination';
import { QIZHENG_PALACE_RULERS as masters, evaluateQizhengDingDuAndFlanking, qizhengDignityLabels, qizhengDignityStates, qizhengEnNan, qizhengShensha, qizhengTenStemTransforms } from './qizheng/tradition';
import { detectQizhengPatterns } from './qizheng/patterns';
import { qizhengMoonPhase } from './qizheng/moon-phase';
import { formatQizhengClock, qizhengUpgradeHighlights, renderQizhengData } from './qizheng/prompt';

export { renderQizhengData };

type Input = z.infer<typeof qizhengInput>;
type Source = Pick<Input, 'birth' | 'gender' | 'flow' | 'periodEvents' | 'options' | 'prompt'>;
const signs = [...copy.signOrder];
const palaces = qizhengData.palaces;
const aspects = qizhengData.aspects as readonly { type: '同宫' | '六合' | '四正' | '三方' | '对照'; angle: 0 | 60 | 90 | 120 | 180; orb: number }[];

type Palace = { palace: string; signIndex: number; signBranch: string };
const FIVE_PLANET_KEYS = new Set(['水', '金', '火', '木', '土']);
function starsAt(natalPalaces: ReadonlyMap<number, Palace>, { positions, boundaries, mansionLongitudes }: FlowSky) {
  const sunLon = positions[0]?.longitude;
  return positions.map((star) => {
    // These longitudes come from the sorted, continuous mansion model. Share
    // the longitude table across every star in this sample.
    const target = normalizeDegrees(star.longitude);
    const mansion = boundaries[locateInCyclicIntervals(target, mansionLongitudes, 1, 1e-9)];
    const xiuDegree = shortestArcDegrees(target, mansion.longitude) <= 1e-9 ? 0 : normalizeDegrees(target - mansion.longitude);
    const signIndex = Math.floor(target / 30) % 12, signBranch = signs[signIndex];
    const dignityStates = star.key ? qizhengDignityStates(star.key, signBranch) : [];
    const sunSep = star.key && FIVE_PLANET_KEYS.has(star.key) && sunLon !== undefined
      ? Number(shortestArcDegrees(target, sunLon).toFixed(4))
      : undefined;
    const solarState = sunSep === undefined ? undefined
      : sunSep <= 3 ? ('伏日焦伤' as const)
        : sunSep <= 5 ? ('伏日' as const)
          : ('显明' as const);
    return { ...star, xiu: mansion.mansion, xiuDegree, sevenStar: getTwentyEightStarSevenStar(mansion.mansion), signIndex, signBranch,
      palace: natalPalaces.get(signIndex)!.palace, dignityStates, dignity: star.key ? dignityStates.map((state) => qizhengDignityLabels[state]).join('/') || '平' : '—',
      ...(solarState !== undefined ? { sunSeparationDeg: sunSep, solarState } : {}) };
  });
}
type Star = ReturnType<typeof starsAt>[number];
function matchAspect(first: Star, second: Star, cross: boolean) {
  const angle = angularSeparation(first.longitude, second.longitude);
  // The aspect windows are disjoint, so at most one rule can match.
  const rule = aspects.find(({ angle: exact, orb }) => Math.abs(angle - exact) <= orb);
  if (!rule) return [];
  const deviation = Math.abs(angle - rule.angle);
  const ratio = deviation / rule.orb;
  return [{ star1: `${cross ? '流曜' : ''}${first.name}`, star2: `${cross ? '本命' : ''}${second.name}`, type: rule.type, exactAngle: rule.angle,
    actualAngle: Number(angle.toFixed(4)), orb: Number(deviation.toFixed(4)), allowedOrb: rule.orb, orbRatio: Number(ratio.toFixed(4)),
    closeness: ratio <= 1 / 3 ? '紧密' as const : ratio <= 2 / 3 ? '中等' as const : '宽松' as const,
    precisionClass: first.precision === '现代天文计算' && second.precision === '现代天文计算' ? '同层现代天文' as const : '混合模型' as const }];
}
const sortAspects = (items: ReturnType<typeof matchAspect>) => items.sort((a, b) => a.orbRatio - b.orbRatio || a.orb - b.orb);

type FlowSky = {
  positions: ReturnType<typeof positionsAt>;
  boundaries: ReturnType<typeof mansionBoundaries>;
  mansionLongitudes: number[];
};
const recentSky = new Map<string, FlowSky>();

function exactSky(timestamp: number, options: ReturnType<typeof resolveQizhengOptions>) {
  // Geocentric samples depend only on the instant and node model. They contain
  // no palaces or request-specific data, and starsAt copies them for each chart.
  const key = `${options.nodeModel}:${timestamp}`;
  let sky = recentSky.get(key);
  if (!sky) {
    const boundaries = mansionBoundaries(new Date(timestamp));
    sky = { positions: positionsAt(timestamp, options), boundaries, mansionLongitudes: boundaries.map(({ longitude }) => longitude) };
    if (recentSky.size >= 128) recentSky.delete(recentSky.keys().next().value!);
    recentSky.set(key, sky);
  }
  return sky;
}

const recentSolarDays = new Map<string, ReturnType<typeof createSolarIlluminationCalculator>>();

function natalIllumination(input: Parameters<typeof solarIllumination>[0]) {
  const { year, month, day, latitude, longitude, timeZoneId, timezone } = input;
  const key = JSON.stringify([year, month, day, latitude, longitude, timeZoneId ?? timezone]);
  let calculate = recentSolarDays.get(key);
  if (!calculate) {
    calculate = createSolarIlluminationCalculator();
    if (recentSolarDays.size >= 32) recentSolarDays.delete(recentSolarDays.keys().next().value!);
    recentSolarDays.set(key, calculate);
  }
  return calculate(input);
}
type CalculationContext = Pick<RuntimeContext, 'qizhengPeriodData'> & {
  solarIllumination?: typeof solarIllumination;
  moonPhase?: typeof qizhengMoonPhase;
  flowSky?: Map<string, FlowSky>;
  resolvedFlowTime?: ReturnType<typeof resolveFlowTime>;
};
function qizhengBirthBasis(
  birth: Source['birth'],
  resolved: Pick<ReturnType<typeof resolveBirthClock>, 'utcTimestamp' | 'localDateTime' | 'timezone'>,
  civilTimezone: number,
  palaceClock: ReturnType<typeof getCivilDateTimeAtFixedOffset>,
  trueSolarCorrection: Awaited<ReturnType<typeof correctBirthClock>>['correction'],
  timeBranchIndex: number,
) {
  const { utcTimestamp, localDateTime, timezone } = resolved;
  return { utcTimestamp, utcDateTime: new Date(utcTimestamp).toISOString(), localDateTime, timezone,
    ...(civilTimezone !== timezone ? { civilTimezone } : {}),
    timeZoneId: birth.timeZoneId ?? null, latitude: birth.latitude, longitude: birth.longitude, palaceTimeStandard: birth.timeStandard ?? 'civil',
    palaceClock, trueSolarCorrection: trueSolarCorrection ?? null, timeBranchIndex };
}

type QizhengCalculationOptions = {
  resolvedInstant?: { timestamp: number; civilTimezone: number };
  verifyNatal?: (basis: ReturnType<typeof qizhengBirthBasis>, stars: Star[]) => void;
};

type CachedQizhengNatal = {
  boundaries: ReturnType<typeof exactSky>['boundaries'];
  stars: Star[];
  mingGong: number;
  shenGong: number;
  mingZhu: string;
  mingDuDegreeInSign: number;
  mingDu: {
    method: '地平真上升点（ASC）立命' | '太阳同度立命';
    longitude: number;
    degreeInSign: number;
    signBranch: string;
    xiu: string;
    xiuDegree: number;
    duZhu: string;
  };
  twelvePalaces: Array<{ palace: string; signIndex: number; signBranch: string }>;
  relations: ReturnType<typeof sortAspects>;
  illumination: ReturnType<typeof natalIllumination>;
  moonPhase: ReturnType<typeof qizhengMoonPhase>;
  shensha: ReturnType<typeof qizhengShensha>;
  enNan: ReturnType<typeof qizhengEnNan>;
  tenStemTransforms: ReturnType<typeof qizhengTenStemTransforms>;
  patterns: ReturnType<typeof detectQizhengPatterns>;
  dingDuFlanking: ReturnType<typeof evaluateQizhengDingDuAndFlanking>;
  sky: ReturnType<typeof skyAt> & { moonPhaseDegrees: number; moonIlluminationFraction: number };
};
const qizhengNatalCache = new Map<string, CachedQizhengNatal>();

export async function calculateQizhengData(source: Source, context?: CalculationContext, options?: QizhengCalculationOptions) {
  const { resolvedInstant } = options ?? {};
  const input = { birth: source.birth, ...(source.gender ? { gender: source.gender } : {}), ...(source.flow ? { flow: source.flow } : {}), ...(source.periodEvents !== undefined ? { periodEvents: source.periodEvents } : {}), ...(source.options ? { options: source.options } : {}), ...(source.prompt ? { prompt: source.prompt } : {}) }, birth = input.birth;
  const clock = { year: birth.year, month: birth.month, day: birth.day, hour: birth.hour, minute: birth.minute, second: birth.second ?? 0,
    timezone: birth.timezone, timeZoneId: birth.timeZoneId, timeStandard: birth.timeStandard, ...(birth.timeStandard === 'true-solar' ? { longitude: birth.longitude } : {}) };
  const resolved = resolvedInstant ? (() => {
    const { timestamp: utcTimestamp, civilTimezone } = resolvedInstant;
    const timezone = birth.timeZoneId
      ? normalizeChinaHistoricalDstOffset(birth.timeZoneId, civilTimezone, utcTimestamp)
      : birthTimezoneMinutes(civilTimezone) / 60;
    const localTime = getCivilDateTimeAtFixedOffset(new Date(utcTimestamp), timezone);
    return { utcTimestamp, utcDateTime: new Date(utcTimestamp).toISOString(), localTime,
      localDateTime: formatCivilDateTime(localTime), timezone, civilTimezone };
  })() : resolveBirthClock(clock);
  const corrected = await correctBirthClock(clock, resolved), timestamp = resolved.utcTimestamp;
  const civilTimezone = ('civilTimezone' in resolved ? resolved.civilTimezone : undefined) ?? resolved.timezone;
  const wall = getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), resolved.timezone);
  const timeBranchIndex = Math.floor((wall.hour + 1) / 2) % 12;
  const resolvedOptions = resolveQizhengOptions(source.options);
  const useAscendant = resolvedOptions.mingGongMethod === 'ascendant';
  const basis = qizhengBirthBasis(birth, resolved, civilTimezone, wall, corrected.correction, timeBranchIndex);
  const cacheableNatal = !context?.solarIllumination && !context?.moonPhase;
  const natalKey = cacheableNatal
    ? JSON.stringify([timestamp, civilTimezone, resolved.timezone, birth.year, birth.month, birth.day, birth.latitude, birth.longitude, birth.timeZoneId ?? null, timeBranchIndex, resolvedOptions.nodeModel, resolvedOptions.mingGongMethod])
    : undefined;
  let cachedNatal = natalKey ? qizhengNatalCache.get(natalKey) : undefined;
  if (cachedNatal && natalKey) {
    qizhengNatalCache.delete(natalKey);
    qizhengNatalCache.set(natalKey, cachedNatal);
  } else {
    const natalSky = exactSky(timestamp, resolvedOptions);
    const { positions: locations, boundaries } = natalSky;
    const sunSign = Math.floor((((locations[0].longitude % 360) + 360) % 360) / 30) % 12;
    const moonSign = Math.floor((((locations[1].longitude % 360) + 360) % 360) / 30) % 12;
    const rawAscLon = useAscendant ? ((ascendantLongitude(timestamp, birth.latitude, birth.longitude) % 360) + 360) % 360 : undefined;
    const mingGong = useAscendant ? Math.floor(rawAscLon! / 30) % 12 : (sunSign - 3 + timeBranchIndex + 12) % 12;
    const shenGong = (moonSign - timeBranchIndex + 9 + 12) % 12;
    const twelvePalaces = palaces.map((palace, index) => ({ palace, signIndex: (mingGong + index) % 12, signBranch: signs[(mingGong + index) % 12] }));
    const palacesBySign = indexBy(twelvePalaces, (palace) => palace.signIndex);
    const stars = starsAt(palacesBySign, natalSky);
    const sunDegreeInSign = locations[0].longitude % 30;
    const mingDuDegreeInSign = useAscendant ? rawAscLon! % 30 : sunDegreeInSign;
    const mingDuLongitude = useAscendant ? rawAscLon! : (mingGong * 30 + sunDegreeInSign) % 360;
    const mingDuMansion = locateMansion(mingDuLongitude, boundaries);
    const mingDu = {
      method: useAscendant ? ('地平真上升点（ASC）立命' as const) : ('太阳同度立命' as const),
      longitude: Number(mingDuLongitude.toFixed(6)),
      degreeInSign: Number(mingDuDegreeInSign.toFixed(6)),
      signBranch: signs[mingGong],
      xiu: mingDuMansion.xiu,
      xiuDegree: Number(mingDuMansion.xiuDegree.toFixed(6)),
      duZhu: getTwentyEightStarSevenStar(mingDuMansion.xiu),
    };
    const relations = sortAspects(stars.flatMap((first, index) => stars.slice(index + 1).flatMap((second) => matchAspect(first, second, false))));
    const solarInput = { timestamp, year: birth.year, month: birth.month, day: birth.day, latitude: birth.latitude, longitude: birth.longitude, timezone: resolved.timezone, timeZoneId: birth.timeZoneId };
    const illumination = (context?.solarIllumination ?? natalIllumination)(solarInput);
    const moonPhase = (context?.moonPhase ?? qizhengMoonPhase)(timestamp);
    const mingZhu = masters[signs[mingGong]];
    const shensha = qizhengShensha(timestamp, civilTimezone, { hourBranch: EARTHLY_BRANCHES[timeBranchIndex] }, birth.timeZoneId, illumination.daylight);
    const enNan = qizhengEnNan({ daylight: illumination.daylight, mingZhu, stars, aspects: relations });
    const tenStemTransforms = qizhengTenStemTransforms({ yearStem: shensha.basis.yearGanZhi[0], mingZhu, mingDu, stars, palaces: twelvePalaces });
    const patterns = detectQizhengPatterns({
      stars, palaces: twelvePalaces, daylight: illumination.daylight, monthBranch: shensha.douBiaoBasis?.monthBranch,
      mingZhu, mingDu, transforms: tenStemTransforms.transforms, shensha: [...shensha.stars, ...shensha.extendedStars],
      voidBranches: getVoidBranches(shensha.basis.dayGanZhi),
    }).filter((pattern) => pattern.matched);
    const dingDuFlanking = evaluateQizhengDingDuAndFlanking({ mingZhu, mingDu, stars });
    const sky = { ...skyAt(timestamp, birth.latitude, birth.longitude), moonPhaseDegrees: moonPhase.phaseAngleDegrees, moonIlluminationFraction: moonPhase.illuminationFraction };
    cachedNatal = { boundaries, stars, mingGong, shenGong, mingZhu, mingDuDegreeInSign, mingDu, twelvePalaces, relations, illumination, moonPhase, shensha, enNan, tenStemTransforms, patterns, dingDuFlanking, sky };
    if (natalKey) {
      if (qizhengNatalCache.size >= 32) qizhengNatalCache.delete(qizhengNatalCache.keys().next().value!);
      qizhengNatalCache.set(natalKey, cachedNatal);
    }
  }
  const natalPart = natalKey ? cloneJsonValue(cachedNatal) : cachedNatal;
  const { boundaries, stars, mingGong, shenGong, mingZhu, mingDuDegreeInSign, mingDu, twelvePalaces, relations, illumination, moonPhase, shensha, enNan, tenStemTransforms, patterns, dingDuFlanking, sky } = natalPart;
  options?.verifyNatal?.(basis, stars);
  const palacesBySign = indexBy(twelvePalaces, (palace) => palace.signIndex);
  const flowTime = input.flow ? context?.resolvedFlowTime ?? resolveFlowTime(input.flow, birth) : null;
  const canComputeTimeLords = Boolean(input.gender) || (flowTime !== null && flowTime.timestamp >= timestamp && flowTime.flowYear >= birth.year);
  const limits = canComputeTimeLords ? timeLords({
    gender: input.gender, birthYear: birth.year, flowYear: flowTime?.flowYear ?? birth.year,
    birthTimestamp: timestamp, flowTimestamp: flowTime?.timestamp ?? timestamp, palaces: twelvePalaces,
    birthTimezone: civilTimezone, flowTimezone: flowTime?.timezone ?? civilTimezone, timeZoneId: birth.timeZoneId,
    mingDu: { degreeInSign: mingDuDegreeInSign }, mansionBoundaries: boundaries,
  }) : null;
  const flowing = flowTime ? await (async () => {
    const key = `${resolvedOptions.nodeModel}:${flowTime.timestamp}`;
    let sky = context?.flowSky?.get(key);
    if (!sky) {
      sky = exactSky(flowTime.timestamp, resolvedOptions);
      context?.flowSky?.set(key, sky);
    }
    const flowStars = starsAt(palacesBySign, sky);
    let period: ReturnType<typeof scanPeriodEvents> | null = null;
    if (input.periodEvents && input.flow) {
      const window = resolveFlowWindow(input.flow, birth, flowTime);
      const { nodeModel } = resolvedOptions;
      let precomputedWindow: ReturnType<typeof unpackPrecomputedYearlyWindow> | undefined;
      if (input.flow.kind === 'year') {
        const { year } = input.flow;
        const shard = qizhengPeriodShardName(year);
        if (shard) {
          const load = context?.qizhengPeriodData;
          const decode = (data: QizhengPeriodShard) =>
            unpackPrecomputedYearlyWindow(data, year, nodeModel, window.startUtcMs, window.endUtcMs, qizhengPeriodDataVersion);
          if (load) {
            precomputedWindow = decode(await load(shard));
          } else if (typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__) {
            throw serviceUnavailableError('七政周期资源加载器未配置。');
          } else if (typeof __MINGYU_BROWSER_ASSETS__ !== 'undefined' && __MINGYU_BROWSER_ASSETS__) {
            precomputedWindow = await decodeBrowserQizhengPeriodDataset(shard, decode);
          }
        }
      }
      period = scanPeriodEvents({ ...window, timezone: birth.timezone ?? flowTime.timezone, timeZoneId: birth.timeZoneId, nodeModel, natalStars: stars, palaces: twelvePalaces, precomputedWindow });
    }
    return { time: { ...flowTime }, mansionBoundaries: sky.boundaries.map((boundary) => ({ ...boundary })), stars: flowStars,
      transits: sortAspects(flowStars.flatMap((first) => stars.flatMap((second) => matchAspect(first, second, true)))), period,
      limitation: period ? '流曜盘为单点；周期事件仅覆盖所列星曜与相位。' : '仅列目标时刻流曜与本命吊照，不代表整个周期；未启用周期事件扫描。' }; })() : null;
  return { input, basis,
    mansionModel: { epoch: 'J2000 / ICRS', source: 'SIMBAD 距星坐标和自行；Astronomy Engine J2000 到目标日期真黄道变换', limitation: '现代距星坐标复原不等于某一历史历元的古赤道距度表；距宿界 1e-9° 内按边界处理。' },
    mansionBoundaries: boundaries.map((boundary) => ({ ...boundary })), stars, mingGong, shenGong, mingZhu, mingDu, twelvePalaces, aspects: relations, shensha, enNan, tenStemTransforms, patterns, dingDuFlanking,
    illumination, moonPhase, flowing, timeLords: limits,
    sky,
    limitations: ['洞微命宫年分采用近似式 10 + 宫内命度 / 3；童限岁数及化曜格局按所列规则解释。', '紫炁为传统均速模型，罗睺/计都取北交点（升交点）/南交点（降交点）；安身宫依《星平会海》逆数法（《果老星宗》另重太阴所躔之宫），庙旺与吊照为传统规则，不证明现实结果。', ...(useAscendant && Math.abs(birth.latitude) > 66.5 ? ['纬度绝对值超过66.5度时，地平真上升点存在拱极跳变风险，立命度仅供参考。'] : []), '真太阳时仅用于命身宫与斗杓的生时，不改变天体计算瞬时或神煞的民用日干。'] };
}
export type QizhengData = Awaited<ReturnType<typeof calculateQizhengData>>;
type Data = QizhengData;

export function buildQizhengPromptMeta(
  data: QizhengData,
  timingMode?: FortuneTimingMode,
  scope?: string,
): PromptMeta {
  const effectiveScope = scope ?? data.input.prompt?.scope;
  const resolvedTimingMode = resolveFortuneTimingMode(timingMode);
  const hasExplicitFlow = effectiveScope !== 'natal' && Boolean(data.flowing || data.input.periodEvents);
  const hasBuiltInTiming = effectiveScope !== 'natal' && resolvedTimingMode !== 'natal';
  return {
    uncertainTime: false,
    hasExactCrossBalance: false,
    isPaginated: false,
    hasTiming: hasExplicitFlow || hasBuiltInTiming,
  };
}

export async function qizheng(input: Input, context?: RuntimeContext, { timingMode }: FortuneTimingOptions = {}) {
  const data = await calculateQizhengData(input, context);
  const lines = [
    `命宫：${signs[data.mingGong]}，本命星曜${data.stars.length}颗。`,
    ...qizhengUpgradeHighlights(data, data.timeLords?.currentMajorLimit ?? null, Boolean(data.flowing)),
    `流曜：${data.flowing ? formatQizhengClock(data.flowing.time.localDateTime) : '未指定'}`,
  ];
  return {
    data,
    summary: { title: '七政四余', lines },
    prompt: renderQizhengData(data, input.question, input.prompt, input.currentTime, timingMode),
    promptMeta: buildQizhengPromptMeta(data, timingMode, input.prompt?.scope),
  };
}

export async function promptForSavedQizheng(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext, referenceTime?: string, timingMode?: FortuneTimingMode) {
  const saved = data as Partial<Data> | null;
  const fallback = repromptFallbackOptions(source.prompt);
  const mismatch = snapshotTampered('七政四余结果与出生资料不一致。');
  const expected = await calculateQizhengData(source, context, {
    verifyNatal(basis, stars) {
      if (!sameJsonValue(saved?.basis, basis, 1e-9) || !sameJsonValue(saved?.stars, stars, 1e-9)) throw mismatch;
    },
  });
  if (!sameJsonValue(data, expected, 1e-9)) throw mismatch;
  const effectivePrompt = options ?? fallback;
  return withPromptMeta(renderQizhengData(expected, question, effectivePrompt, referenceTime, timingMode), buildQizhengPromptMeta(expected, timingMode, effectivePrompt?.scope));
}
