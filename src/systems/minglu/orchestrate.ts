import { nowWholeSecondIso } from '../../core/whole-second-iso';
import rules from '../data/minglu-copy.json';
import { mayaShichen } from '../maya/birth-time';
import { isChinaHistoricalDstZone, lunarToCivilDate, resolveBirthClock } from '../birth-time';
import type { z } from 'zod';
import type { RuntimeContext } from '../../core/runtime-context';
import { includesMingluSystem } from '../../core/worker-budget';
import type { mingluInput } from '../../schemas/birth';
import type { astrolabeIndependent } from '../astrolabe';
import type { bazhai } from '../bazhai';
import type { baziIndependent } from '../bazi';
import type { buildPatternRelations } from '../bazi/pattern-relations';
import type { qizheng } from '../qizheng';
import type { qimenLifetime } from '../qimen-lifetime';
import type { prepareZiweiCalculation } from '../ziwei';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { civilDateAtReference, createTimezoneOffsetReader, getCivilDateTimeAtFixedOffset, listCivilTimeCandidates, parseIsoTimestamp } from '../shared/civil-time';
import { isVedicEphemerisYear } from '../vedic/ephemeris-range';
import { remember, rotatingChartLimit } from './cache-store';
import { resolveRangeMidpoint } from '../shared/birth-range-midpoint';

export type MingluInput = z.infer<typeof mingluInput>;
export type MingluSource = Omit<MingluInput, 'question' | 'currentTime' | 'prompt'>;
export type MingluPromptOptions = MingluInput['prompt'];

export const topicLabels: Record<NonNullable<NonNullable<MingluInput['prompt']>['topic']>, string> = rules.topicLabels;

export type ChapterId = keyof typeof rules.chapters;
export type Chapter = { title: string; result: Extract<keyof MingluComputed, `${string}Result`>; summary: string; heading?: string; overview?: string };
export const chapters = rules.chapters as Record<ChapterId, Chapter>;
export const chapterIds = Object.keys(chapters) as ChapterId[];

export function resolveLocalYear(isoWithOffset: string, timeZoneId?: string, offsetHours?: number): number {
  return civilDateAtReference(isoWithOffset, timeZoneId ? { timeZoneId } : { timezone: offsetHours ?? 0 }, 0).year;
}

export type MingluLifetimeResult = Awaited<ReturnType<typeof qimenLifetime>>;
export type MingluLifetimeInput = Pick<Parameters<typeof qimenLifetime>[0], 'birth' | 'gender' | 'method' | 'juMethod' | 'centerPalace' | 'feipanMode' | 'question'>;
export type MingluZiweiResult = Awaited<ReturnType<typeof prepareZiweiCalculation>>;
export type MingluBaziResult = Awaited<ReturnType<typeof baziIndependent>>;
export type MingluBaziChart = {
  baziResult: MingluBaziResult;
  patternRelations?: ReturnType<typeof buildPatternRelations>;
  captionKey?: string;
};
export type MingluQizhengResult = Awaited<ReturnType<typeof qizheng>>;
export type MingluAstrolabeResult = Awaited<ReturnType<typeof astrolabeIndependent>>;
export type MingluVedicResult = Awaited<ReturnType<typeof import('../vedic')['vedic']>>;
export type MingluSuyaoResult = Awaited<ReturnType<typeof import('../suyao')['suyao']>>;
export type MingluHumanDesignResult = Awaited<ReturnType<typeof import('../human-design')['humanDesign']>>;
export type MingluMayaResult = Awaited<ReturnType<typeof import('../maya')['maya']>>;
export type MingluBazhaiResult = ReturnType<typeof bazhai>;

export interface MingluSubsystemRunners {
  bazi: (
    input: Parameters<typeof baziIndependent>[0],
    context: RuntimeContext | undefined,
    currentTime: string | undefined,
    timingMode: FortuneTimingMode,
    datasetId?: number,
  ) => Promise<MingluBaziChart>;
  ziwei: (
    input: Parameters<typeof prepareZiweiCalculation>[0],
    currentTime: string | undefined,
    timingMode: FortuneTimingMode,
  ) => Promise<MingluZiweiResult>;
  astrolabe: (
    input: Parameters<typeof astrolabeIndependent>[0],
    context: RuntimeContext | undefined,
    timingMode: FortuneTimingMode,
  ) => Promise<MingluAstrolabeResult>;
  bazhai: (input: Parameters<typeof bazhai>[0]) => Promise<MingluBazhaiResult>;
  qizheng: (
    input: Parameters<typeof qizheng>[0],
    context: RuntimeContext | undefined,
    timingMode: FortuneTimingMode,
  ) => Promise<MingluQizhengResult>;
  lifetime: (
    input: MingluLifetimeInput,
    referenceTime: string,
    timingMode: FortuneTimingMode,
  ) => Promise<MingluLifetimeResult>;
  vedic: (source: Parameters<typeof import('../vedic')['vedic']>[0], timingReference: string | undefined, currentTime: string | undefined) => MingluVedicResult | Promise<MingluVedicResult>;
  suyao: (source: Parameters<typeof import('../suyao')['suyao']>[0], timingReference: string | undefined) => MingluSuyaoResult | Promise<MingluSuyaoResult>;
  humanDesign: (source: Parameters<typeof import('../human-design')['humanDesign']>[0], timingReference: string | undefined) => MingluHumanDesignResult | Promise<MingluHumanDesignResult>;
  maya: (source: Parameters<typeof import('../maya')['maya']>[0], timingReference: string | undefined) => MingluMayaResult | Promise<MingluMayaResult>;
}

const recentExactBirthClocks = new Map<string, ReturnType<typeof resolveBirthClock>>();

function readExactBirthClock(birth: MingluSource['birth']) {
  if (birth?.clock.kind !== 'exact') return;
  const key = JSON.stringify(birth);
  const cached = recentExactBirthClocks.get(key);
  if (cached) return cached;
  const clock = resolveBirthClock({ ...birth, ...birth.clock });
  remember(recentExactBirthClocks, key, clock, rotatingChartLimit);
  return clock;
}

function midpointBirth(range: NonNullable<MingluSource['birthRange']>): NonNullable<MingluSource['birth']> {
  const { year, month, day, hour, minute, second, timezone } = resolveRangeMidpoint(range);
  return {
    year, month, day, calendar: 'solar', clock: { kind: 'exact', hour, minute, second },
    timezone, ...(range.timeZoneId ? { timeZoneId: range.timeZoneId } : {}),
    timeStandard: range.timeStandard ?? 'civil',
    ...(range.timeStandard === 'true-solar' ? { longitude: range.longitude } : {}),
  };
}

export async function calculateMinglu(
  source: MingluSource,
  question: string,
  context: RuntimeContext | undefined,
  currentTime: string | undefined,
  timingMode: FortuneTimingMode,
  runners: MingluSubsystemRunners,
  datasetId?: number,
) {
  const omitted: Array<{ system: string; reason: string }> = [];
  const { gender, location, referenceTime, include } = source;
  const birth = source.estimateAtMidpoint && source.birthRange ? midpointBirth(source.birthRange) : source.birth;
  currentTime ??= nowWholeSecondIso();
  const timingReference = referenceTime ?? currentTime;
  const preResolvedBirth = readExactBirthClock(birth);
  const currentTimestamp = currentTime ? parseIsoTimestamp(currentTime) : NaN;
  const candidateBaziRef = !referenceTime && Number.isFinite(currentTimestamp)
    ? new Date(Math.floor(currentTimestamp / 1000) * 1000).toISOString().replace('.000Z', 'Z')
    : referenceTime;
  const candidateBaziRefTs = candidateBaziRef ? parseIsoTimestamp(candidateBaziRef) : Number.NaN;
  const baziReferenceTime = candidateBaziRef && (
    !preResolvedBirth || (Number.isFinite(candidateBaziRefTs) && candidateBaziRefTs >= preResolvedBirth.utcTimestamp)
  )
    ? candidateBaziRef
    : undefined;
  const baziInput = {
    question,
    birth: source.birth,
    birthRange: source.birthRange,
    gender,
    referenceTime: source.birthRange ? undefined : baziReferenceTime,
    timelineYear: source.timelineYear,
    rules: source.baziRules,
  };
  const { baziResult, patternRelations } = await runners.bazi(baziInput, context, currentTime, timingMode, datasetId);
  const baziChart = baziResult.data.chart;

  const resolved = baziChart?.basis.precision === 'exact' ? baziChart.basis : preResolvedBirth;
  const localTime = resolved && getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), resolved.timezone);
  const solarYmd = localTime
    ? { year: localTime.year, month: localTime.month, day: localTime.day }
    : birth?.calendar === 'lunar'
      ? lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth)
      : birth && { year: birth.year, month: birth.month, day: birth.day };
  const usedChinaDstCorrection = resolved !== undefined && 'usedChinaDstCorrection' in resolved
    && resolved.usedChinaDstCorrection === true;
  const zone = birth?.timeZoneId && !(usedChinaDstCorrection && isChinaHistoricalDstZone(birth.timeZoneId))
    ? { timeZoneId: birth.timeZoneId }
    : {};
  const civilBirth = resolved && localTime && {
    ...localTime, timezone: resolved.timezone, ...zone,
  };
  const dateBirth = civilBirth ?? (solarYmd && {
    ...solarYmd, ...(birth?.timeZoneId ? zone : { timezone: birth?.timezone ?? 8 }),
  });
  const useTrueSolarTime = birth?.timeStandard === 'true-solar';
  const astronomicalBirth = civilBirth && location && {
    ...civilBirth,
    ...location,
    ...(useTrueSolarTime ? { useTrueSolarTime } : {}),
  };
  const chinaDstBasis = usedChinaDstCorrection && resolved
    ? { usedChinaDstCorrection: true as const, localDateTime: resolved.localDateTime }
    : undefined;

  const want = (id: Exclude<keyof NonNullable<MingluInput['include']>, 'all'>) => includesMingluSystem(include, id);
  const missingExact = '需提供精确出生时刻。';
  const missingLocation = '需提供出生地经纬度。';
  const missingDay = '仅提供 birthRange，需补充单一出生日期。';
  const disabled = (id: 'ziwei' | 'astrolabe' | 'bazhai', system: string) =>
    includesMingluSystem(include, id) ? undefined : `调用方已关闭${system}。`;
  async function run<T>(system: string, reason: string | undefined, calculate: () => T): Promise<Awaited<T> | null> {
    if (reason) {
      omitted.push({ system, reason });
      return null;
    }
    return await calculate();
  }

  const solarYearOverflowReason = solarYmd && (solarYmd.year < 1900 || solarYmd.year > 2100)
    ? '农历转换后的公历年份超出 1900 至 2100 年支持范围。'
    : undefined;
  const vedicRefYear = timingReference ? new Date(parseIsoTimestamp(timingReference)).getUTCFullYear() : undefined;
  const vedicRefOverflowReason = vedicRefYear !== undefined && !isVedicEphemerisYear(vedicRefYear)
    ? '参考时间超出印占星历支持范围（1900–2100 年）。'
    : undefined;
  const astrolabeReason = disabled('astrolabe', '西洋星盘')
    ?? (!civilBirth ? '未提供精确时分秒出生资料，不以候选首秒或中点冒充确定本命盘。'
      : solarYearOverflowReason
        ? solarYearOverflowReason
        : !location ? '未提供出生地经纬度，无法计算西洋星盘宫位与四轴。'
          : birth?.timezone === undefined && !birth?.timeZoneId ? '未提供固定时区偏移或 IANA 时区，无法组装西洋星盘。'
            : undefined);
  const vedicSource = want('vedic') && !solarYearOverflowReason && !vedicRefOverflowReason && astronomicalBirth ? { question, birth: astronomicalBirth, referenceTime, ...(source.vedicOptions && { options: source.vedicOptions }) } : undefined;
  const historicalDst = usedChinaDstCorrection && birth?.applyChinaDst;
  const civilExactBirth = birth && resolved && localTime && (() => {
    const timezone = historicalDst ? 9 : birth.timezone;
    return {
      ...(usedChinaDstCorrection ? getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), 9) : localTime),
      ...(timezone !== undefined ? { timezone } : {}),
      ...(birth.timeZoneId !== undefined ? { timeZoneId: birth.timeZoneId } : {}),
    };
  })();
  const manualChinaZone = 'Asia/Shanghai';
  const astrolabeCivilZone = civilExactBirth?.timeZoneId ?? (
    birth?.applyChinaDst && resolved && civilExactBirth
      && createTimezoneOffsetReader(manualChinaZone)(resolved.utcTimestamp) === (civilExactBirth.timezone ?? 8)
      ? manualChinaZone : undefined
  );
  const refUtcYear = referenceTime ? new Date(parseIsoTimestamp(referenceTime)).getUTCFullYear() : undefined;
  const astrolabeFlowInRange = refUtcYear === undefined || (refUtcYear >= 1900 && refUtcYear <= 2100);
  const astrolabeBirth = astronomicalBirth && civilExactBirth && (usedChinaDstCorrection || astrolabeCivilZone)
    ? { ...astronomicalBirth, ...civilExactBirth, timezone: usedChinaDstCorrection ? 9 : astronomicalBirth.timezone,
        ...(astrolabeCivilZone ? { timeZoneId: astrolabeCivilZone } : {}) }
    : astronomicalBirth;
  if (!astrolabeReason && astrolabeBirth && referenceTime && !astrolabeFlowInRange) {
    omitted.push({ system: '西洋星盘流运', reason: '参考时间超出西洋星盘推运支持范围（1900–2100 年），仅保留本命盘。' });
  }
  if (!astrolabeReason && astrolabeBirth && source.firdariaSchool && !referenceTime) {
    omitted.push({ system: '西洋星盘法达星限', reason: '已指定法达表，缺少推运参考时刻，未排主副限。' });
  }
  const astrolabeSource = !astrolabeReason && astrolabeBirth
    ? { question, birth: astrolabeBirth, options: source.astroOptions,
        currentTime: astrolabeFlowInRange ? (referenceTime ?? currentTime) : currentTime,
        ...(referenceTime && astrolabeFlowInRange ? { flow: {
          reference: { kind: 'instant' as const, at: referenceTime },
          ...(source.firdariaSchool && { firdariaSchool: source.firdariaSchool }),
          techniques: ['transit', 'solar-return', 'profection', 'firdaria'] as Array<'transit' | 'solar-return' | 'profection' | 'firdaria'>,
        } } : {}),
      }
    : undefined;
  const suyaoNoonUnavailable = want('suyao') && !solarYearOverflowReason && !civilBirth && solarYmd && birth?.timeZoneId
    && listCivilTimeCandidates({ ...solarYmd, hour: 12, minute: 0, second: 0, timeZoneId: birth.timeZoneId }).length !== 1;
  const suyaoBirth = civilExactBirth ?? dateBirth;
  const suyaoSource = want('suyao') && !solarYearOverflowReason && !suyaoNoonUnavailable && suyaoBirth
    ? { question, person1: suyaoBirth, ...(source.suyaoOptions && { options: source.suyaoOptions }) } : undefined;
  let qizhengBirth: Omit<Parameters<typeof qizheng>[0]['birth'], 'latitude' | 'longitude'> | undefined = civilBirth;
  if (resolved && civilExactBirth) {
    if (birth?.applyChinaDst) {
      const timeZoneId = 'Asia/Shanghai';
      const timezone = createTimezoneOffsetReader(timeZoneId)(resolved.utcTimestamp);
      qizhengBirth = { ...getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), timezone), timezone, timeZoneId };
    } else if (usedChinaDstCorrection) {
      qizhengBirth = { ...civilExactBirth, timeZoneId: birth?.timeZoneId };
    }
  }
  const qizhengSourceAt = (clock: NonNullable<typeof qizhengBirth>): Parameters<typeof qizheng>[0] => ({
    question, currentTime,
    birth: {
      ...clock, latitude: location!.latitude, longitude: location!.longitude,
      ...(birth?.timeStandard ? { timeStandard: birth.timeStandard } : {}),
    },
    options: source.qizhengOptions,
    ...(referenceTime
      ? { flow: { kind: 'instant', at: referenceTime }, ...(gender ? { gender } : {}) }
      : {}),
  });
  const humanDesignSource = want('humanDesign') && !solarYearOverflowReason && civilBirth ? {
    question,
    ...(source.humanDesignOptions && { options: source.humanDesignOptions }),
    birth: {
      ...civilBirth,
      latitude: location?.latitude ?? 0,
      longitude: location?.longitude ?? birth?.longitude ?? 0,
      ...(location?.locationName ? { locationName: location.locationName } : {}),
      ...(useTrueSolarTime ? { useTrueSolarTime } : {}),
      coordinateAccuracy: location ? ('user-provided' as const) : ('unspecified' as const),
    },
  } : undefined;
  const mayaDateOnly = solarYmd && { ...solarYmd, ...mayaShichen(solarYmd, birth?.clock),
    timezone: birth?.timezone, timeZoneId: birth?.timeZoneId };
  const mayaSource = want('maya') && !solarYearOverflowReason && mayaDateOnly ? {
    question,
    person1: civilExactBirth ? {
      ...civilExactBirth,
      timezone: civilExactBirth.timezone ?? (birth?.timeZoneId ? undefined : resolved ? resolved.timezone : undefined),
    } : mayaDateOnly,
  } : undefined;

  const shichen = birth?.clock?.kind === 'shichen' ? birth.clock : undefined;
  const [
    ziweiResult, astrolabeResult, bazhaiResult, qizhengResult, qimenLifetimeResult,
    vedicResult, suyaoResult, humanDesignResult, mayaResult,
  ] = await Promise.all([
    run('紫微斗数', disabled('ziwei', '紫微斗数')
      ?? (!birth ? '仅提供 birthRange 时暂不直接组装紫微盘面，请改用 ziwei。' : !gender ? '未提供性别，无法排定紫微大限顺逆。' : undefined),
    () => runners.ziwei({ question, currentTime, birth: birth!, gender: gender!, referenceTime, rules: source.ziweiRules }, currentTime, timingMode)),
    run('西洋星盘', astrolabeReason,
    () => runners.astrolabe(astrolabeSource!, context, timingMode)),
    run('八宅命卦', disabled('bazhai', '八宅命卦')
      ?? (!solarYmd ? '仅提供 birthRange 时不推断单一年份命卦。'
        : solarYearOverflowReason
          ? solarYearOverflowReason
          : !gender ? '未提供性别，无法计算八宅命卦。' : undefined),
    () => {
      const input: Parameters<typeof bazhai>[0] = {
        question,
        person: resolved && localTime
          ? {
              kind: 'birth',
              ...localTime,
              gender: gender!,
              clock: { hour: localTime.hour, minute: localTime.minute, second: localTime.second },
              timezone: resolved.timezone,
              ...zone,
            }
          : {
              kind: 'birth',
              ...solarYmd!,
              gender: gender!,
              ...(shichen ? { clock: shichen } : {}),
              ...(birth?.applyChinaDst ? { applyChinaDst: true } : {}),
              ...(birth?.timezone !== undefined && (!birth.timeZoneId || shichen)
                ? { timezone: birth.timezone } : {}),
              ...(birth?.timeZoneId ? { timeZoneId: birth.timeZoneId } : {}),
            },
        ...(source.house ? { house: source.house } : {}),
      };
      if (source.bazhaiYearBoundary && input.person.kind === 'birth') input.person.yearBoundary = source.bazhaiYearBoundary;
      return runners.bazhai(input);
    }),
    want('qizheng') ? run('七政四余', !civilBirth ? missingExact : !location ? missingLocation : undefined,
      () => runners.qizheng(qizhengSourceAt(qizhengBirth!), context, timingMode)) : null,
    want('qimenLifetime') ? run('奇门终身局', !civilExactBirth ? missingExact : undefined,
      () => runners.lifetime({
        question,
        birth: {
          // 奇门自行回拨排盘钟表，周年分限和年龄仍需原始民用日期。
          ...civilExactBirth!,
          ...(birth?.applyChinaDst ? { timezone: 8, applyChinaDst: true } : {}),
          ...(birth?.timeStandard ? { timeStandard: birth.timeStandard } : {}),
          ...(useTrueSolarTime ? { longitude: birth?.longitude } : {}),
        },
        ...(gender ? { gender } : {}),
        ...(source.qimenJuMethod ? { juMethod: source.qimenJuMethod } : {}),
        ...(source.qimenMethod ? { method: source.qimenMethod } : {}),
        ...(source.qimenCenterPalace ? { centerPalace: source.qimenCenterPalace } : {}),
        ...(source.qimenFeipanMode ? { feipanMode: source.qimenFeipanMode } : {}),
      }, timingReference, timingMode)) : null,
    want('vedic') ? run('印度占星', !civilBirth ? missingExact : solarYearOverflowReason ?? vedicRefOverflowReason ?? (!location ? missingLocation : Math.abs(location.latitude) === 90 ? '地理极点无法确定完整印占命宫。' : undefined),
      () => runners.vedic(vedicSource!, timingReference, currentTime)) : null,
    want('suyao') ? run('宿曜占星', !dateBirth ? missingDay : suyaoNoonUnavailable
      ? '出生时辰未知，且当地正午不存在或有多个瞬时，无法定位恒星真宿。' : solarYearOverflowReason,
      () => runners.suyao(suyaoSource!, timingReference)) : null,
    want('humanDesign') ? run('人类图', !civilBirth ? missingExact
      : solarYearOverflowReason
      ?? (useTrueSolarTime && location?.longitude === undefined && birth?.longitude === undefined ? '真太阳时需提供出生地经度。' : undefined),
      () => runners.humanDesign(humanDesignSource!, timingReference)) : null,
    want('maya') ? run('玛雅历', !solarYmd ? missingDay : solarYearOverflowReason,
      () => runners.maya(mayaSource!, timingReference)) : null,
  ]);

  return {
    timingMode, chinaDstBasis, baziResult, baziQuestion: question, patternRelations, ziweiResult, bazhaiResult, qimenLifetimeResult, omitted,
    topicChapterQuestion: question,
    vedicResult, suyaoResult, humanDesignResult, mayaResult,
    subsystemSources: { timingReference, currentTime },
    astrolabeResult: astrolabeResult && {
      ...astrolabeResult, data: { ...astrolabeResult.data, basis: { ...astrolabeResult.data.basis, ...chinaDstBasis } },
    },
    qizhengResult: qizhengResult && {
      ...qizhengResult, data: { ...qizhengResult.data, basis: { ...qizhengResult.data.basis, ...chinaDstBasis } },
    },
  };
}

export type MingluComputed = Awaited<ReturnType<typeof calculateMinglu>>;
