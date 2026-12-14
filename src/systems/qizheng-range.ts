import { withPromptMeta } from '../prompt/reprompt/shared';
import { resolveFortuneTimingMode, type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import type { RuntimeContext } from '../core/runtime-context';
import { inputError } from '../core/domain-error-base';
import type { PromptMeta } from '../prompt/prompt-meta';
import { checkRemoteRangeMetricCount } from '../core/worker-budget';
import { defaultQizhengRangePageSize } from '../core/range-page';
import { replaySavedRange } from '../core/range/saved-snapshot';
import type { z } from 'zod';
import type { qizhengRangeInput } from '../schemas/index';
import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
import { resolveBirthRangePage, scanBirthRangePage } from './shared/range/birth-page';
import { birthTimezoneMinutes, correctBirthClock, normalizeChinaHistoricalDstOffset } from './birth-time';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from './shared/civil-time';
import { resolveOffsetAtInstant } from './shared/resolved-instant';
import { calculateQizhengData } from './qizheng';
import { createQizhengMoonPhaseCalculator } from './qizheng/moon-phase';
import { sampleLongitudes } from './qizheng/positions';
import { resolveQizhengOptions } from './defaults';
import { resolveFlowTime } from './qizheng/flow-time';
import { discreteAspects, discreteStars, qizhengPeriodEventOccurrences, renderQizhengRange, } from './qizheng/range-prompt';

export { qizhengPeriodEventOccurrences, renderQizhengRange };

export type QizhengRangeInput = z.infer<typeof qizhengRangeInput>;
type Input = QizhengRangeInput;
type Chart = Awaited<ReturnType<typeof calculateQizhengData>>;
export type QizhengRangeMetric = { first: number; last: number; min: number; max: number; circularPeriod?: number };
type Metric = QizhengRangeMetric;
export type QizhengRangeBranch = { startIndex: number; endIndex: number; fingerprint: string; first: Chart; last: Chart; metrics: Record<string, Metric> };

// 指纹只包含离散事实；连续数值另外逐秒统计，避免每秒都产生一个分支。
export function qizhengRangeFingerprint(chart: Chart) {
  const limits = chart.timeLords, major = limits?.currentMajorLimit;
  return JSON.stringify({
    localDate: chart.basis.localDateTime.slice(0, 10), timezone: chart.basis.timezone, timeBranchIndex: chart.basis.timeBranchIndex, ...(chart.basis.civilTimezone !== undefined ? { civilTimezone: chart.basis.civilTimezone } : {}),
    mingGong: chart.mingGong, shenGong: chart.shenGong, mingZhu: chart.mingZhu, twelvePalaces: chart.twelvePalaces,
    mingDu: { xiu: chart.mingDu.xiu, duZhu: chart.mingDu.duZhu },
    // 同宫且吊照类别未变，也可能跨过顶度 1° / 3° 的断点。偏差值另行逐秒累计。
    dingDu: chart.dingDuFlanking.dingDuHits.map(({ star, target, tightness, sameSign, polarity }) =>
      [star, target, tightness, sameSign, polarity]).sort(),
    tenStemTransforms: chart.tenStemTransforms, patterns: chart.patterns,
    stars: discreteStars(chart.stars), aspects: discreteAspects(chart.aspects),
    shensha: chart.shensha, enNan: chart.enNan,
    moonPhase: { eightPhaseName: chart.moonPhase.eightPhaseName, waxing: chart.moonPhase.waxing, previous: chart.moonPhase.previous.name, current: chart.moonPhase.current?.name ?? null, next: chart.moonPhase.next.name },
    illumination: {
      dayStartUtcMs: chart.illumination.window.startUtcMs,
      daylight: chart.illumination.daylight, sunriseSunset: chart.illumination.sunriseSunset.status, civilTwilight: chart.illumination.civilTwilight.status,
      nauticalTwilight: chart.illumination.nauticalTwilight.status, astronomicalTwilight: chart.illumination.astronomicalTwilight.status,
    },
    flowing: chart.flowing ? { time: chart.flowing.time, stars: discreteStars(chart.flowing.stars), transits: discreteAspects(chart.flowing.transits),
      period: chart.flowing.period ? { mode: chart.flowing.period.mode, startUtcMs: chart.flowing.period.startUtcMs, endUtcMs: chart.flowing.period.endUtcMs, movingStars: chart.flowing.period.movingStars, natalStars: chart.flowing.period.natalStars, aspectTypes: chart.flowing.period.aspectTypes, identities: qizhengPeriodEventOccurrences(chart.flowing.period.events).map((item) => item.identity).sort() } : null } : null,
    timeLords: limits ? {
      gender: limits.gender, model: limits.model, nominalAge: limits.nominalAge, annualGanZhi: limits.annualGanZhi,
      annualPalace: limits.annualPalace, currentMinorLimit: limits.currentMinorLimit, lichunMinorLimit: limits.lichunMinorLimit,
      standardPalace: limits.dongweiStandard?.activeLimit.palace, childLimitEndNominalAge: limits.childLimitEndNominalAge,
      major: major ? { palace: major.palace, cycleNumber: major.cycleNumber, limitXiu: major.limitXiu, limitDuZhu: major.limitDuZhu } : null,
    } : null,
  });
}

export function qizhengRangeSamples(chart: Chart): Array<[string, number, number?]> {
  const limits = chart.timeLords, major = limits?.currentMajorLimit;
  const starMetrics = (stars: Chart['stars'], prefix: string) => stars.flatMap((star): Array<[string, number, number?]> => {
    const key = `${prefix}.${star.name}`;
    const metrics: Array<[string, number, number?]> = [[`${key}.longitude`, star.longitude, 360], [`${key}.xiuDegree`, star.xiuDegree]];
    if (star.sunSeparationDeg !== undefined) metrics.push([`${key}.sunSeparationDeg`, star.sunSeparationDeg]);
    return metrics;
  });
  const metrics: Array<[string, number, number?]> = [
    ['mingDu.longitude', chart.mingDu.longitude, 360], ['mingDu.degreeInSign', chart.mingDu.degreeInSign], ['mingDu.xiuDegree', chart.mingDu.xiuDegree],
    ...chart.dingDuFlanking.dingDuHits.map(({ star, target, orbDeg }): [string, number] =>
      [`dingDu.${star}.${target}.orbDeg`, orbDeg]),
  ];
  if (major && limits) {
    for (const field of ['mingDegree', 'mingYears', 'totalCycleYears'] as const) {
      if (limits[field] !== null) metrics.push([`timeLords.${field}`, limits[field]]);
    }
    for (const field of ['years', 'startAge', 'endAge', 'startNominalAge', 'endNominalAge', 'effectiveAge', 'progress', 'degreeInPalace', 'limitXiuDegree'] as const) {
      metrics.push([`timeLords.currentMajorLimit.${field}`, major[field]]);
    }
    metrics.push(['timeLords.currentMajorLimit.limitLongitude', major.limitLongitude, 360]);
  }
  return [
    ...(metrics),
    ...starMetrics(chart.stars, 'stars'),
    ...chart.aspects.flatMap((aspect): Array<[string, number, number?]> => [[`aspects.${aspect.star1}.${aspect.star2}.${aspect.type}.actualAngle`, aspect.actualAngle], [`aspects.${aspect.star1}.${aspect.star2}.${aspect.type}.orb`, aspect.orb]]),
    ...(chart.flowing ? starMetrics(chart.flowing.stars, 'flowing.stars') : []),
    ...(chart.flowing?.transits.flatMap((aspect): Array<[string, number, number?]> => [[`flowing.transits.${aspect.star1}.${aspect.star2}.${aspect.type}.actualAngle`, aspect.actualAngle], [`flowing.transits.${aspect.star1}.${aspect.star2}.${aspect.type}.orb`, aspect.orb], [`flowing.transits.${aspect.star1}.${aspect.star2}.${aspect.type}.orbRatio`, aspect.orbRatio]]) ?? []),
    ...(chart.flowing?.period ? qizhengPeriodEventOccurrences(chart.flowing.period.events).map(({ identity, event }): [string, number] => [`period.events.${identity}.utcTimestamp`, event.utcTimestamp]) : []),
    ['sun.geometricAltitudeDegrees', chart.illumination.sun.geometricAltitudeDegrees], ['sun.azimuthDegrees', chart.illumination.sun.azimuthDegrees, 360],
    ['moon.phaseAngleDegrees', chart.moonPhase.phaseAngleDegrees, 360], ['moon.illuminationFraction', chart.moonPhase.illuminationFraction], ['moon.approximateMoonAgeDays', chart.moonPhase.approximateMoonAgeDays],
    ...(chart.moonPhase.trueMoonAgeDays !== undefined ? [['moon.trueMoonAgeDays', chart.moonPhase.trueMoonAgeDays] as [string, number]] : []),
  ];
}

export function qizhengRangePageInput(input: Input) {
  return { birth: input.birth, range: input.range, ...(input.gender ? { gender: input.gender } : {}),
    ...(input.flow ? { flow: input.flow } : {}), ...(input.periodEvents !== undefined ? { periodEvents: input.periodEvents } : {}),
    ...(input.options ? { options: input.options } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) };
}

async function calculateRange(input: Input, runtime?: RuntimeContext) {
  const clock = { ...input.birth, second: input.birth.second ?? 0, ...(input.birth.timeStandard === 'true-solar' ? {} : { longitude: undefined }) };
  const window = resolveBirthRangePage(input.range, clock, {
    defaultPageSize: defaultQizhengRangePageSize(input),
    maxYear: 2200,
    spanError: '七政出生范围必须为 1 至 7200 秒的半开区间。',
    cursorError: '范围游标超出待计算的秒数。',
    yearError: '七政出生范围必须完全位于当地 1900 至 2200 年。',
  });
  const { lastInstant, coverage } = window;
  const birth = input.birth.timeZoneId ? input.birth : { ...input.birth, timezone: lastInstant.offsetHours };
  const resolvedFlowTime = input.flow ? resolveFlowTime(input.flow, birth) : undefined;
  if (input.gender && resolvedFlowTime && (resolvedFlowTime.timestamp < lastInstant.utcMs || resolvedFlowTime.flowYear < lastInstant.civilParts.year)) {
    throw inputError('行限的流曜时刻不得早于出生时刻；出生范围的所有候选均须满足。', 'flow');
  }
  const context = { qizhengPeriodData: runtime?.qizhengPeriodData, moonPhase: createQizhengMoonPhaseCalculator(), resolvedFlowTime,
    ...(input.flow && coverage.endIndex - coverage.startIndex > 1 ? { flowSky: new Map() } : {}) };
  const limitation = `逐秒采样仅覆盖本页；相邻页指纹相同的边界分支属于同一连续分支。连续指标为采样最小最大值；圆周指标相对分支首值展开，可能超出 0–360。${input.periodEvents ? '周期事件仅覆盖结果列出的星曜与相位；时间范围为出生采样所得最小值和最大值。' : '流曜仅为指定瞬时，未扫描周期事件。'}`;
  return scanBirthRangePage(window, qizhengRangePageInput(input), limitation, {
    calculate: (candidate, { utcMs, offsetHours }) => calculateQizhengData(
      { birth: candidate, gender: input.gender, flow: input.flow, periodEvents: input.periodEvents, options: input.options, prompt: input.prompt },
      context, { resolvedInstant: { timestamp: utcMs, civilTimezone: offsetHours } },
    ),
    timestampOf: (chart) => chart.basis.utcTimestamp,
    fingerprint: qizhengRangeFingerprint,
    samples: qizhengRangeSamples,
  });
}
type RangePage = Awaited<ReturnType<typeof calculateRange>>;
export type QizhengRangeData = RangePage & { range: RangePage['range'] & { merged?: true } };
type Data = QizhengRangeData;

export function buildQizhengRangePromptMeta(
  data: Data,
  timingModeOrInput?: FortuneTimingMode | { timingMode?: FortuneTimingMode },
  scope?: string,
): PromptMeta {
  const timingMode = typeof timingModeOrInput === 'string' ? timingModeOrInput : timingModeOrInput?.timingMode;
  const effectiveScope = scope ?? data.input.prompt?.scope;
  const resolvedTimingMode = resolveFortuneTimingMode(timingMode);
  const hasExplicitFlow = effectiveScope !== 'natal' && Boolean(data.input.flow || data.input.periodEvents || data.branches[0]?.first.flowing);
  const hasBuiltInTiming = effectiveScope !== 'natal' && resolvedTimingMode !== 'natal';
  return {
    uncertainTime: true,
    hasExactCrossBalance: false,
    isPaginated: Boolean(data.range.nextCursor !== null || !data.range.complete),
    hasTiming: hasExplicitFlow || hasBuiltInTiming,
  };
}

export async function qizhengRange(input: Input, context?: RuntimeContext, options?: FortuneTimingOptions) {
  const data = await calculateRange(input, context);
  checkRemoteRangeMetricCount(data.branches, context);
  return {
    data,
    summary: { title: '七政四余出生范围', lines: [`本页 ${data.range.endIndex - data.range.startIndex}/${data.range.totalSeconds} 秒`, `本页分支：${data.branches.length}`, data.range.nextCursor === null ? '已到末页' : `下一页：${data.range.nextCursor}`] },
    prompt: renderQizhengRange(data, input.question, input.prompt, input.currentTime, options?.timingMode),
    promptMeta: buildQizhengRangePromptMeta(data, options?.timingMode, input.prompt?.scope),
  };
}

const QIZHENG_STAR_ORDER = ['太阳', '太阴', '辰星(水)', '太白(金)', '荧惑(火)', '岁星(木)', '镇星(土)', '罗睺(火余)', '计都(土余)', '月孛(水余)', '紫炁(木余)'] as const;

const savedRangeMismatch = '七政出生范围结果与输入不一致。';

function checkSavedQizhengEndpoints(input: Input) {
  const mismatch = () => snapshotTampered(savedRangeMismatch);
  const birth = input.birth;
  const zone = birth.timeZoneId ? { timeZoneId: birth.timeZoneId } : { timezone: birthTimezoneMinutes(birth.timezone ?? 8) / 60 };
  const readOffset = (timestamp: number) => resolveOffsetAtInstant(timestamp, zone);
  const correctedClocks = new Map<number, Awaited<ReturnType<typeof correctBirthClock>>>();
  const verifyPeriodNatal = input.periodEvents && input.flow?.kind === 'year';
  const natalPositions = new Map<number, Array<{ name: string; longitude: number }>>();
  const resolvedOptions = resolveQizhengOptions(input.options);
  return async (chart: Chart, timestamp: number) => {
    const basis = chart?.basis;
    if (basis?.utcTimestamp !== timestamp || basis.utcDateTime !== new Date(timestamp).toISOString()
      || basis.timeZoneId !== (birth.timeZoneId ?? null) || basis.latitude !== birth.latitude || basis.longitude !== birth.longitude) throw mismatch();
    const timezone = normalizeChinaHistoricalDstOffset(birth.timeZoneId, readOffset(timestamp), timestamp);
    const civilClock = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
    if (basis.timezone !== timezone
      || basis.localDateTime !== formatCivilDateTime(civilClock)) throw mismatch();
    // Check every branch endpoint before any annual scan can load an ephemeris shard.
    if (verifyPeriodNatal) {
      let positions = natalPositions.get(timestamp);
      if (!positions) {
        positions = sampleLongitudes(timestamp, QIZHENG_STAR_ORDER, resolvedOptions);
        natalPositions.set(timestamp, positions);
      }
      const stars = Array.isArray(chart.stars) && chart.stars.map((star) => star && { name: star.name, longitude: star.longitude });
      if (!sameJsonValue(stars, positions, 1e-9)) throw mismatch();
    }
    if (birth.timeStandard !== 'true-solar') {
      if (basis.trueSolarCorrection !== null || !sameJsonValue(basis.palaceClock, civilClock)) throw mismatch();
      return;
    }
    let corrected = correctedClocks.get(timestamp);
    if (!corrected) {
      corrected = await correctBirthClock({ ...birth, second: birth.second ?? 0 }, { utcTimestamp: timestamp, timezone });
      correctedClocks.set(timestamp, corrected);
    }
    if (!sameJsonValue(basis.trueSolarCorrection, corrected.correction, 1e-9)
      || !sameJsonValue(basis.palaceClock, getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), timezone))) throw mismatch();
  };
}

export async function promptForSavedQizhengRange(data: unknown, input: Input, question: string, options?: Input['prompt'], context?: RuntimeContext, referenceTime?: string, timingMode?: FortuneTimingMode) {
  const expected = await replaySavedRange<Input, Data>(data, input, {
    defaultPageSize: defaultQizhengRangePageSize(input),
    mismatchMessage: savedRangeMismatch,
    calculatePage: (page) => calculateRange(page, context),
    collectPages: async (source) => {
      const { collectQizhengRange } = await import('../core/qizheng-range-client');
      return (await collectQizhengRange(source, (page) => calculateRange(page, context))).data;
    },
    preflight: checkSavedQizhengEndpoints(input),
  });
  return withPromptMeta(renderQizhengRange(expected, question, options, referenceTime, timingMode), buildQizhengRangePromptMeta(expected, timingMode, options?.scope));
}
