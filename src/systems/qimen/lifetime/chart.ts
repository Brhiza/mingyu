import { inputError } from '../../../core/domain-error-base';
import { parseWholeSecondIso } from '../../../core/whole-second-iso';
import { getCivilDateTimeAtFixedOffset, getHistoricalTimezoneOffsetAt, type CivilDateTimeParts } from '../../shared/civil-time';
import { birthTimezoneMinutes, correctBirthClock, resolveBirthClock } from '../../birth-time';
import { qimenBirthSolarTermClock } from '../jushu';
import { generateQimen } from '../chart';
import { buildTopicCandidates, extractPersonalMarkers, lifetimeTopics, type LifetimeTopic } from './markers';
import { buildLifetimeStages, type StagePolicy } from './stages';
import { buildDecadalLifetimeStages } from './decadal';
import { scanLifetimeDynamic, type DynamicRange } from './dynamic';

export interface LifetimeBirth extends CivilDateTimeParts {
  calendar?: 'solar' | 'lunar';
  leapMonth?: boolean;
  timezone?: number;
  timeZoneId?: string;
  timeStandard?: 'civil' | 'true-solar';
  longitude?: number;
}
export interface LifetimeInput {
  birth: LifetimeBirth;
  birthRange?: { start: string; end: string; index?: number };
  name?: string;
  gender?: 'male' | 'female';
  method?: 'zhuanpan' | 'feipan';
  juMethod?: 'chaibu' | 'zhirun';
  topics?: readonly LifetimeTopic[];
  periodRange?: DynamicRange;
  stagePolicy?: StagePolicy | { model: 'decadalGanzhi'; ageSystem?: 'fullYears' | 'nominalAge' };
}

export function resolveLifetimeBirth(input: LifetimeInput) {
  let birth = input.birth;
  let resolved = resolveBirthClock(birth);
  let birthRange: { startTimestamp: number; endTimestamp: number; endExclusive: true; index: number; timestamp: number; totalSamples: number; nextIndex: number | null } | undefined;
  if (input.birthRange) {
    const start = parseWholeSecondIso(input.birthRange.start), end = parseWholeSecondIso(input.birthRange.end), index = input.birthRange.index ?? 0;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end <= start || end - start > 7_200_000) throw inputError('出生范围须为整秒、起点在前且最长两小时的半开区间。', 'birthRange');
    if (resolved.utcTimestamp !== start) throw inputError('出生资料必须对应出生范围的起点。', 'birthRange.start');
    const totalSamples = (end - start) / 1000;
    if (!Number.isSafeInteger(index) || index < 0 || index >= totalSamples) throw inputError('出生范围索引超出可用整秒范围。', 'birthRange.index');
    const timestamp = start + index * 1000;
    const timezone = birth.timeZoneId ? getHistoricalTimezoneOffsetAt(new Date(timestamp), birth.timeZoneId) : resolved.timezone;
    const civil = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
    birth = { ...birth, ...civil, calendar: 'solar', leapMonth: undefined, timezone };
    resolved = resolveBirthClock(birth);
    if (resolved.utcTimestamp !== timestamp) throw inputError('出生范围候选时刻与当地时区不一致。', 'birthRange');
    birthRange = { startTimestamp: start, endTimestamp: end, endExclusive: true, index, timestamp, totalSamples, nextIndex: index + 1 < totalSamples ? index + 1 : null };
  }
  return { birth, birthRange, resolved };
}

/** 统一出生历法与当地时区，构建本命盘、个人标记、主题宫和阶段卡。 */
export async function calculateLifetime(input: LifetimeInput) {
  if (input.method && !['zhuanpan', 'feipan'].includes(input.method)) throw inputError('未知奇门排盘方式。', 'method');
  if (input.juMethod && !['chaibu', 'zhirun'].includes(input.juMethod)) throw inputError('未知奇门定局方式。', 'juMethod');
  if (input.gender && !['male', 'female'].includes(input.gender)) throw inputError('未知性别取法。', 'gender');
  if (input.topics?.some((topic) => !lifetimeTopics.includes(topic))) throw inputError('未知终身局人生主题。', 'topics');
  const { birth, birthRange, resolved } = resolveLifetimeBirth(input);
  const civilTimezone = 'civilTimezone' in resolved && typeof resolved.civilTimezone === 'number'
    ? resolved.civilTimezone
    : resolved.timezone;
  const offsetMinutes = birth.timeZoneId
    ? Math.round(resolved.timezone * 3600) / 60 : birthTimezoneMinutes(resolved.timezone);
  const instant = new Date(resolved.utcTimestamp);
  const corrected = await correctBirthClock(birth, resolved);
  const { timestamp: chartTimestamp, correction } = corrected;
  const chartTimeZoneId = civilTimezone === resolved.timezone ? birth.timeZoneId : undefined;
  const baseChart = generateQimen(new Date(chartTimestamp), input.method, 'hour', input.juMethod,
    correction ? instant : undefined, offsetMinutes, chartTimeZoneId, {
      termClock: correction ? qimenBirthSolarTermClock(correction.longitude, resolved.timezone) : undefined,
    });
  if (correction) baseChart.timeContext = { standard: 'true-solar', ...correction, referenceTimestamp: resolved.utcTimestamp };
  const markers = extractPersonalMarkers(baseChart), topics = buildTopicCandidates(baseChart, input.gender, input.topics);
  const policy = input.stagePolicy ?? { model: 'pillarFourLimits' as const };
  let stages, decadalBasis;
  if (policy.model === 'decadalGanzhi') {
    if ('anchorRule' in policy || 'yearsPerStage' in policy) throw inputError('十年干支大运不接受其他阶段锚点或年数。', 'stagePolicy');
    const result = buildDecadalLifetimeStages(baseChart, { birthTimestamp: resolved.utcTimestamp, gender: input.gender!, timezone: civilTimezone, timeZoneId: birth.timeZoneId, ageSystem: policy.ageSystem });
    stages = result.stages; decadalBasis = result.basis;
  } else {
    // 周年锚点取原始民用日期，本命盘已采用校正后的排盘钟表。
    const birthCivilDate = getCivilDateTimeAtFixedOffset(instant, civilTimezone);
    stages = buildLifetimeStages(baseChart, { birthCivilDate, clockStandard: 'civil',
      timezone: civilTimezone, timeZoneId: birth.timeZoneId, gender: input.gender, policy });
  }
  const dynamicFacts = input.periodRange ? scanLifetimeDynamic(baseChart, stages, input.periodRange, { timezone: civilTimezone, timeZoneId: birth.timeZoneId }) : undefined;
  return { input, ...(birthRange ? { birthRange } : {}), basis: { birthTimestamp: resolved.utcTimestamp, localDateTime: resolved.localDateTime, timezone: resolved.timezone, ...(birth.timeZoneId ? { timeZoneId: birth.timeZoneId } : {}), calendar: input.birth.calendar ?? 'solar', timeStandard: birth.timeStandard ?? 'civil', ...(correction ? { longitude: correction.longitude, totalCorrectionMinutes: correction.totalCorrectionMinutes } : {}), stagePolicy: policy, ...(decadalBasis ? { decadalLuck: decadalBasis } : {}) }, baseChart, personalMarkers: markers, topicCandidates: topics, stages, ...(dynamicFacts ? { dynamicFacts } : {}) };
}
