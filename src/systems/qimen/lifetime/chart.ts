import { inputError } from '../../../core/domain-error-base';
import { parseWholeSecondIso } from '../../../core/whole-second-iso';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from '../../shared/civil-time';
import { birthTimezoneMinutes, correctBirthClock, resolveBirthClock, resolveChinaDstCandidateClock, type BirthClock } from '../../birth-time';
import { lifetimeCivilOffsetAt } from './civil-clock';
import { qimenBirthSolarTermClock, type QimenJuMethod } from '../jushu';
import type { QimenMethod, QimenFeipanMode, QimenCenterPalace } from '../layout';
import { generateQimen } from '../chart';
import { buildTopicCandidates, extractPersonalMarkers, lifetimeTopics, type LifetimeTopic } from './markers';
import { buildLifetimeStages, type StagePolicy } from './stages';
import { buildDecadalLifetimeStages } from './decadal';
import { scanLifetimeDynamic, type DynamicRange } from './dynamic';

export type LifetimeBirth = BirthClock;
export interface LifetimeInput {
  birth: LifetimeBirth;
  birthRange?: { start: string; end: string; index?: number };
  name?: string;
  gender?: 'male' | 'female';
  method?: QimenMethod;
  juMethod?: QimenJuMethod;
  centerPalace?: QimenCenterPalace;
  feipanMode?: QimenFeipanMode;
  topics?: readonly LifetimeTopic[];
  periodRange?: DynamicRange;
  stagePolicy?: StagePolicy | { model: 'decadalGanzhi'; ageSystem?: 'fullYears' | 'nominalAge' };
}

export function resolveLifetimeBirth(input: LifetimeInput) {
  let birth = input.birth;
  let resolved: ReturnType<typeof resolveBirthClock> | ReturnType<typeof resolveChinaDstCandidateClock> = resolveBirthClock(birth);
  let birthRange: { startTimestamp: number; endTimestamp: number; endExclusive: true; index: number; timestamp: number; totalSamples: number; nextIndex: number | null } | undefined;
  if (input.birthRange) {
    const start = parseWholeSecondIso(input.birthRange.start), end = parseWholeSecondIso(input.birthRange.end), index = input.birthRange.index ?? 0;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end <= start || end - start > 7_200_000) throw inputError('出生范围须为整秒、起点在前且最长两小时的半开区间。', 'birthRange');
    if (resolved.utcTimestamp !== start) throw inputError('出生资料必须对应出生范围的起点。', 'birthRange.start');
    const totalSamples = (end - start) / 1000;
    if (!Number.isSafeInteger(index) || index < 0 || index >= totalSamples) throw inputError('出生范围索引超出可用整秒范围。', 'birthRange.index');
    const timestamp = start + index * 1000;
    const timezone = lifetimeCivilOffsetAt(timestamp, birth);
    const civil = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
    birth = { ...birth, ...civil, calendar: 'solar', leapMonth: undefined, timezone: birth.applyChinaDst ? 8 : timezone };
    // 已由起点和索引唯一确定候选秒。回拨的两个瞬时可同名，不能再按缺少偏移的标签猜选。
    resolved = birth.applyChinaDst ? resolveChinaDstCandidateClock(timestamp) : resolveBirthClock(birth);
    if (resolved.utcTimestamp !== timestamp) throw inputError('出生范围候选时刻与当地时区不一致。', 'birthRange');
    birthRange = { startTimestamp: start, endTimestamp: end, endExclusive: true, index, timestamp, totalSamples, nextIndex: index + 1 < totalSamples ? index + 1 : null };
  }
  return { birth, birthRange, resolved };
}

/** 统一出生历法与当地时区，构建本命盘、个人标记、主题宫和阶段卡。 */
export async function calculateLifetime(input: LifetimeInput) {
  if (input.method && !['zhuanpan', 'feipan'].includes(input.method)) throw inputError('未知奇门排盘方式。', 'method');
  if (input.juMethod && !['chaibu', 'zhirun', 'maoshan'].includes(input.juMethod)) throw inputError('未知奇门定局方式。', 'juMethod');
  if (input.feipanMode && (input.method !== 'feipan' || !['star-only', 'all-fly'].includes(input.feipanMode))) throw inputError('飞盘细分口径仅适用于飞盘法。', 'feipanMode');
  if (input.gender && !['male', 'female'].includes(input.gender)) throw inputError('未知性别取法。', 'gender');
  if (input.topics?.some((topic) => !lifetimeTopics.includes(topic))) throw inputError('未知终身局人生主题。', 'topics');
  const { birth, birthRange, resolved } = resolveLifetimeBirth(input);
  const zone = { timezone: resolved.timezone, ...(birth.timeZoneId ? { timeZoneId: birth.timeZoneId } : {}),
    ...(birth.applyChinaDst ? { applyChinaDst: true } : {}) };
  const civilTimezone = lifetimeCivilOffsetAt(resolved.utcTimestamp, zone);
  const offsetMinutes = birth.timeZoneId
    ? Math.round(resolved.timezone * 3600) / 60 : birthTimezoneMinutes(resolved.timezone);
  const instant = new Date(resolved.utcTimestamp);
  const birthCivilDate = getCivilDateTimeAtFixedOffset(instant, civilTimezone);
  const corrected = await correctBirthClock(birth, resolved);
  const { timestamp: chartTimestamp, correction } = corrected;
  const chartTimeZoneId = civilTimezone === resolved.timezone ? birth.timeZoneId : undefined;
  const baseChart = generateQimen(new Date(chartTimestamp), input.method, 'hour', input.juMethod,
    correction ? instant : undefined, offsetMinutes, chartTimeZoneId, {
      centerPalace: input.centerPalace, feipanMode: input.feipanMode,
      termClock: correction ? qimenBirthSolarTermClock(correction.longitude, resolved.timezone) : undefined,
    });
  if (correction) baseChart.timeContext = { standard: 'true-solar', ...correction, referenceTimestamp: resolved.utcTimestamp };
  const markers = extractPersonalMarkers(baseChart), topics = buildTopicCandidates(baseChart, input.gender, input.topics);
  const policy = input.stagePolicy ?? { model: 'pillarFourLimits' as const };
  let stages, decadalBasis;
  if (policy.model === 'decadalGanzhi') {
    if ('anchorRule' in policy || 'yearsPerStage' in policy) throw inputError('十年干支大运不接受其他阶段锚点或年数。', 'stagePolicy');
    const result = buildDecadalLifetimeStages(baseChart, { birthTimestamp: resolved.utcTimestamp, gender: input.gender!, ...zone, timezone: civilTimezone, ageSystem: policy.ageSystem });
    stages = result.stages; decadalBasis = result.basis;
  } else {
    // 周年锚点取原始民用日期，本命盘已采用校正后的排盘钟表。
    stages = buildLifetimeStages(baseChart, { birthCivilDate, birthTimestamp: resolved.utcTimestamp,
      ...zone, timezone: civilTimezone, gender: input.gender, policy });
  }
  const dynamicFacts = input.periodRange ? scanLifetimeDynamic(baseChart, stages, input.periodRange, zone) : undefined;
  const basis = {
    birthTimestamp: resolved.utcTimestamp, localDateTime: formatCivilDateTime(birthCivilDate), ...zone,
    ...(civilTimezone !== resolved.timezone ? { civilTimezone, standardDateTime: resolved.localDateTime } : {}),
    calendar: input.birth.calendar ?? 'solar', timeStandard: birth.timeStandard ?? 'civil',
    ...(correction ? { longitude: correction.longitude, totalCorrectionMinutes: correction.totalCorrectionMinutes } : {}),
    stagePolicy: policy, ...(decadalBasis ? { decadalLuck: decadalBasis } : {}),
  };
  return { input, ...(birthRange ? { birthRange } : {}), basis, baseChart, personalMarkers: markers, topicCandidates: topics, stages, ...(dynamicFacts ? { dynamicFacts } : {}) };
}
