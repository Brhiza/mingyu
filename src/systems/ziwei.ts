import { repromptFallbackOptions } from './shared/declarative';
import copy from './ziwei/data/prompt-copy.json';
import { type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { formatSolarDate as dateString } from './ziwei/calendar';
import type { ZiweiFlyingTrace } from './ziwei/flying-trace';
import type { z } from 'zod';
import type { ziweiIndependentInput } from '../schemas/index';
import { sameJsonValue } from '../core/json-value';
import { DomainError, inputError } from '../core/domain-error-base';
import type { PromptMeta } from '../prompt/prompt-meta';
import { chinaDstAdvisory, resolveChinaDstCandidateClock, resolveBirthClock, correctBirthClock, lunarDateDiscrepancy } from './birth-time';
import { getCivilDateTimeAtFixedOffset, parseIsoTimestamp } from './shared/civil-time';
import { detectZiweiPatterns } from './ziwei-patterns';
import { resolveDailyRange } from './daily-range';
import { cloneJsonValue } from './shared/clone';
import {
  buildNatalPalaceRecords,
  collectScopeHoroscopeStarEntries,
  getHoroscopeStars,
  getMutagensByStem,
  getPalaceNames,
  normalizeZiweiRules,
  STAR_BRIGHTNESS_METADATA,
  resolveZiweiEffectiveCalendar,
  type EarthlyBranch,
  type HeavenlyStem,
} from './ziwei/index';
import {
  buildZiweiReferenceHoroscope,
  createZiweiFlowClock,
  createZiweiHoroscopeSampler,
  formatRequestedFlowMonths,
  readNatalAstrolabe,
  resolveCompactZiweiReference,
  sampleZiweiDailyHoroscopes,
  sampleZiweiMonthlyHoroscopes,
  timeIndex,
  wallTimestamp,
} from './ziwei/horoscope-range';
import {
  collectZiweiMajorStars,
  formatZiweiStarLabel,
  renderZiweiPrompt,
  selectZiweiClassicsForPalaces,
  traceForZiweiChart,
  validateCandidateReferenceTime,
  type ZiweiPromptFlowRuntime,
} from './ziwei/prompt';

export { collectZiweiMajorStars, formatZiweiStarLabel, selectZiweiClassicsForPalaces };

type Input = z.infer<typeof ziweiIndependentInput>;
type Source = Pick<Input, 'birth' | 'gender' | 'referenceTime' | 'includeTimeline' | 'dailyRange' | 'rules' | 'prompt'>;
type Options = Input['prompt'];

export type ZiweiCalculationOptions = FortuneTimingOptions;

function buildZiweiNatalFacts(chart: ReturnType<typeof readNatalAstrolabe>, mutagenTable: Parameters<typeof buildNatalPalaceRecords>[1]) {
  const palaces = buildNatalPalaceRecords(chart.palaces, mutagenTable);
  const birthYearHeavenlyStem = chart.chineseDate?.match(/^[甲乙丙丁戊己庚辛壬癸]/)?.[0];
  const patterns = detectZiweiPatterns(palaces, birthYearHeavenlyStem);
  return {
    solarDate: chart.solarDate,
    lunarDate: chart.lunarDate,
    chineseDate: chart.chineseDate,
    time: chart.time,
    timeRange: chart.timeRange,
    sign: chart.sign,
    zodiac: chart.zodiac,
    soulBranch: chart.earthlyBranchOfSoulPalace,
    bodyBranch: chart.earthlyBranchOfBodyPalace,
    soul: chart.soul,
    body: chart.body,
    fiveElementsClass: chart.fiveElementsClass,
    palaces,
    patterns,
  };
}

const ziweiNatalFacts = new WeakMap<ReturnType<typeof readNatalAstrolabe>, ReturnType<typeof buildZiweiNatalFacts>>();

async function calculateExactData(
  source: Source,
  monthlySampleTimestamps?: readonly number[],
  rules = normalizeZiweiRules(source.rules),
  candidateTimestamp?: number,
  savedCurrentTime?: string,
) {
  const { birth } = source;
  if (birth.clock.kind !== 'exact') throw inputError('独立紫微预览需要精确出生时分秒。', 'birth.clock');
  const clock = {
    year: birth.year,
    month: birth.month,
    day: birth.day,
    ...birth.clock,
    calendar: birth.calendar,
    leapMonth: birth.leapMonth,
    timezone: birth.timezone,
    timeZoneId: birth.timeZoneId,
    applyChinaDst: birth.applyChinaDst,
    timeStandard: birth.timeStandard,
    longitude: birth.longitude,
  };
  // 候选分段已核定真实瞬时，回拨重复时段也可直接取样。
  const resolved = candidateTimestamp !== undefined && clock.applyChinaDst
    ? resolveChinaDstCandidateClock(candidateTimestamp)
    : resolveBirthClock(clock);
  const corrected = await correctBirthClock(clock, resolved);
  const chinaDstWarning = chinaDstAdvisory(clock);
  const wall = getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), resolved.timezone);
  const { effectiveDate, effectiveTimeIndex: effectiveIndex, rawTimeIndex: originalIndex } =
    resolveZiweiEffectiveCalendar(wall, timeIndex(wall.hour), rules.dayDivide);
  if (effectiveDate.year < 1 || effectiveDate.year > 2500) throw inputError('独立紫微排盘日期须在公元 1 至 2500 年。', 'birth');
  const mutagenTable = rules.mutagenSchool;
  const chart = readNatalAstrolabe(wall, originalIndex, source.gender, rules, resolved.utcTimestamp);
  let facts = ziweiNatalFacts.get(chart);
  if (!facts) {
    facts = buildZiweiNatalFacts(chart, mutagenTable);
    ziweiNatalFacts.set(chart, facts);
  }
  const natal = cloneJsonValue(facts);
  const { palaces } = natal;
  const birthCivilDate = 'usedChinaDstCorrection' in resolved && resolved.usedChinaDstCorrection
    ? getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), 9)
    : resolved.localTime;
  const flowClock = createZiweiFlowClock(clock, resolved.timezone);
  const horoscopeAt = createZiweiHoroscopeSampler({
    chart,
    flowClock,
    birthUtcTimestamp: resolved.utcTimestamp,
    birthCivilDate,
  });
  const reference = source.referenceTime
    ? await buildZiweiReferenceHoroscope({
        referenceTime: source.referenceTime,
        includeTimeline: source.includeTimeline,
        birth,
        birthUtcTimestamp: resolved.utcTimestamp,
        birthTimezone: resolved.timezone,
        birthCivilDate,
        rules,
        chart,
        palaces,
        flowClock,
        horoscopeAt,
      })
    : null;
  const monthlySamples = monthlySampleTimestamps
    && await sampleZiweiMonthlyHoroscopes(monthlySampleTimestamps, resolved.utcTimestamp, palaces, horoscopeAt);
  const decadalTimeline = source.includeTimeline && chart.gender !== '中性' && palaces.every((p) => p.decadal.range[0] > 0)
    ? [...palaces]
        .sort((a, b) => a.decadal.range[0] - b.decadal.range[0])
        .map((palace) => {
          const stem = palace.heavenlyStem as HeavenlyStem;
          const branch = palace.earthlyBranch as EarthlyBranch;
          const rawDecadalStars = getHoroscopeStars(stem, branch, 'decadal', rules.kuiYueMode);
          return {
            index: palace.index,
            startAge: palace.decadal.range[0],
            endAge: palace.decadal.range[1],
            heavenlyStem: palace.heavenlyStem,
            earthlyBranch: palace.earthlyBranch,
            palaceName: palace.name,
            mutagens: getMutagensByStem(stem, mutagenTable),
            decadalStars: collectScopeHoroscopeStarEntries(
              palaces,
              { earthlyBranch: branch, palaceNames: getPalaceNames(palace.index), stars: rawDecadalStars },
              'decadal',
            ),
          };
        })
    : undefined;
  const dailyAnchorStr = source.referenceTime ?? savedCurrentTime;
  const dailyAnchorTs = dailyAnchorStr ? parseIsoTimestamp(dailyAnchorStr) : undefined;
  const dailyRange = source.dailyRange
    ? resolveDailyRange(source.dailyRange, dailyAnchorTs, (timestamp) =>
        getCivilDateTimeAtFixedOffset(new Date(timestamp), flowClock.readCivilOffset(timestamp)))
    : undefined;
  const dailySamples = dailyRange
    && await sampleZiweiDailyHoroscopes(dailyRange.dates, birth, resolved.utcTimestamp, palaces, flowClock, horoscopeAt);
  return {
    input: {
      birth,
      gender: source.gender,
      ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}),
      ...(source.includeTimeline !== undefined ? { includeTimeline: source.includeTimeline } : {}),
      ...(source.dailyRange ? { dailyRange: source.dailyRange } : {}),
      ...(source.rules ? { rules: source.rules } : {}),
      ...(source.prompt ? { prompt: source.prompt } : {}),
    },
    basis: {
      utcDateTime: resolved.utcDateTime,
      localDateTime: resolved.localDateTime,
      timezone: resolved.timezone,
      ...('usedChinaDstCorrection' in resolved && resolved.usedChinaDstCorrection ? { usedChinaDstCorrection: true } : {}),
      ...(chinaDstWarning ? { chinaDstWarning } : {}),
      correctedLocalDateTime: wallTimestamp(wall),
      timeIndex: originalIndex,
      effectiveDate: dateString(effectiveDate),
      effectiveTimeIndex: effectiveIndex,
      trueSolarCorrection: corrected.correction ?? null,
      rules,
    },
    natal,
    reference,
    ...(decadalTimeline ? { decadalTimeline } : {}),
    ...(monthlySamples ? { monthlySamples } : {}),
    ...(dailyRange ? { dailyRange, dailySamples } : {}),
    limitations: [
      source.includeTimeline ? copy.limitations.timeline : copy.limitations.reference,
      copy.limitations.placements,
      rules.ageDivide === 'birthday' ? copy.limitations.birthday : copy.limitations.lunarAge,
      rules.yearDivide === 'exact' || rules.horoscopeDivide === 'exact' ? copy.limitations.solarTerms : copy.limitations.lunarPillars,
      ...new Set([lunarDateDiscrepancy(effectiveDate), reference?.lunarDateWarning, chinaDstWarning].filter((item): item is string => !!item)),
    ],
  };
}

export type ZiweiExactData = Awaited<ReturnType<typeof calculateExactData>>;
export type ZiweiMonthlySample = NonNullable<ZiweiExactData['monthlySamples']>[number];
type ExactData = ZiweiExactData;
export type ZiweiBirthSegments = Awaited<ReturnType<typeof import('./ziwei-birth-range').ziweiBirthSegments>>;

/** A selected birth segment uses the same chart sample and DST resolution as the full candidate list. */
export function calculateZiweiCandidateData(
  source: Source,
  segment: ZiweiBirthSegments['segments'][number],
  rules = normalizeZiweiRules(source.rules),
  savedCurrentTime?: string,
) {
  const { clock: _clock, calendar: _calendar, leapMonth: _leapMonth, ...base } = source.birth;
  const local = segment.localStart;
  const birth = {
    ...base,
    year: local.year,
    month: local.month,
    day: local.day,
    calendar: 'solar' as const,
    timezone: base.applyChinaDst ? 8 : segment.timezone,
    clock: { kind: 'exact' as const, hour: local.hour, minute: local.minute, second: local.second },
  };
  return calculateExactData({ ...source, birth, prompt: undefined }, undefined, rules, segment.startTimestamp, savedCurrentTime);
}

export async function calculateZiweiIndependentData(
  source: Source,
  monthlySampleTimestamps?: readonly number[],
  prepared?: ZiweiBirthSegments,
  savedCurrentTime?: string,
) {
  const rules = normalizeZiweiRules(source.rules);
  if (source.birth.clock.kind === 'exact') return calculateExactData(source, monthlySampleTimestamps, rules, undefined, savedCurrentTime);
  const range = prepared ?? await (await import('./ziwei-birth-range')).ziweiBirthSegments(source.birth, rules);
  const selected = source.prompt?.candidateIndex;
  const latest = selected === undefined ? range.segments.at(-1)! : range.segments[selected];
  if (!latest) throw inputError('紫微出生候选索引超出范围。', 'prompt.candidateIndex');
  const referenceTimestamp = source.referenceTime ? parseIsoTimestamp(source.referenceTime) : Infinity;
  validateCandidateReferenceTime(referenceTimestamp, latest.endTimestamp, selected !== undefined);
  const candidates = [];
  for (const segment of range.segments) {
    // 尚未完整经过出生区间的候选只保留本命，流日预设仍用原参考日期锚定。
    const candidateSource = referenceTimestamp < segment.endTimestamp - 1000 ? { ...source, referenceTime: undefined } : source;
    const chart = await calculateZiweiCandidateData(candidateSource, segment, rules, source.referenceTime ?? savedCurrentTime);
    candidates.push({ ...segment, chart });
  }
  const possible = {
    soulBranch: [...new Set(candidates.map((item) => item.chart.natal.soulBranch))],
    bodyBranch: [...new Set(candidates.map((item) => item.chart.natal.bodyBranch))],
    fiveElementsClass: [...new Set(candidates.map((item) => item.chart.natal.fiveElementsClass))],
  };
  return {
    input: {
      birth: source.birth,
      gender: source.gender,
      ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}),
      ...(source.includeTimeline !== undefined ? { includeTimeline: source.includeTimeline } : {}),
      ...(source.dailyRange ? { dailyRange: source.dailyRange } : {}),
      ...(source.rules ? { rules: source.rules } : {}),
      ...(source.prompt ? { prompt: source.prompt } : {}),
    },
    unknown: {
      source: range.source,
      possible,
      candidates,
      limitation: '每段首秒为计算样本，不能视为确定出生瞬时；全部候选应结合出生记录核定。',
    },
  };
}

export type ZiweiIndependentData = Awaited<ReturnType<typeof calculateZiweiIndependentData>>;

const ziweiPromptRuntime: ZiweiPromptFlowRuntime = {
  resolveCompactReference: resolveCompactZiweiReference,
  formatRequestedFlowMonths,
};

export async function renderZiweiIndependentData(
  data: ZiweiIndependentData,
  question: string,
  options?: Options,
  trace?: ZiweiFlyingTrace,
  calcOptions?: ZiweiCalculationOptions,
  referenceTime?: string,
) {
  return renderZiweiPrompt(data, question, ziweiPromptRuntime, options, trace, calcOptions, referenceTime);
}

export function buildZiweiPromptMeta(data: ZiweiIndependentData, calcOptions?: ZiweiCalculationOptions): PromptMeta {
  const candidates = 'unknown' in data ? data.unknown?.candidates : undefined;
  const singleLocked = Array.isArray(candidates) && candidates.length === 1;
  const effectiveChart = !('unknown' in data) ? data : singleLocked ? candidates[0]?.chart : undefined;
  return {
    uncertainTime: 'unknown' in data && Boolean(data.unknown) && !singleLocked,
    hasExactCrossBalance: false,
    isPaginated: false,
    hasTiming: Boolean(
      (effectiveChart && (
        ('horoscope' in effectiveChart && effectiveChart.horoscope)
        || ('reference' in effectiveChart && effectiveChart.reference)
        || ('natal' in effectiveChart && effectiveChart.natal && 'timeline' in effectiveChart.natal && effectiveChart.natal.timeline)
        || ('decadalTimeline' in effectiveChart && effectiveChart.decadalTimeline)
        || ('yearlyTimeline' in effectiveChart && effectiveChart.yearlyTimeline)
      ))
      || (singleLocked && calcOptions?.timingMode !== 'natal'),
    ),
  };
}

function getZiweiPreviewFields(data: ZiweiIndependentData, options?: Options) {
  const chart = 'unknown' in data
    ? (options?.candidateIndex === undefined ? undefined : data.unknown.candidates[options.candidateIndex]?.chart)
    : data;
  const flyingTrace = chart ? traceForZiweiChart(chart, options) : undefined;
  return { brightnessMetadata: STAR_BRIGHTNESS_METADATA, ...(flyingTrace ? { flyingTrace } : {}) };
}

export async function ziweiIndependent(input: Input, savedCurrentTime?: string, calcOptions?: ZiweiCalculationOptions) {
  const data = await calculateZiweiIndependentData(input, undefined, undefined, input.currentTime ?? savedCurrentTime);
  const lines = 'unknown' in data
    ? [`候选时段：${data.unknown.candidates.length}`, `命宫候选：${data.unknown.possible.soulBranch.join('、')}`]
    : [`命宫：${data.natal.soulBranch}`, `身宫：${data.natal.bodyBranch}`, data.natal.fiveElementsClass];
  const fields = getZiweiPreviewFields(data, input.prompt);
  // 命录嵌入 data 本体，独立预览元数据留在外层。
  return {
    data,
    ...fields,
    summary: { title: '紫微斗数', lines },
    prompt: await renderZiweiIndependentData(data, input.question, input.prompt, fields.flyingTrace, calcOptions, input.currentTime ?? savedCurrentTime),
    promptMeta: buildZiweiPromptMeta(data, calcOptions),
  };
}

function isZiweiRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 补全旧候选快照未记录的时间标准，仍核对已保存的字段及全部盘面。 */
export function restoreZiweiCandidateClockMetadata(saved: unknown, expected: ZiweiBirthSegments['source']) {
  if (!isZiweiRecord(saved) || !isZiweiRecord(saved.unknown) || !isZiweiRecord(saved.unknown.source)) return saved;
  const { unknown } = saved;
  const source = saved.unknown.source;
  if (Object.hasOwn(source, 'timeStandard') || Object.hasOwn(source, 'longitude')) return saved;
  const { timeStandard, longitude } = expected;
  return { ...saved, unknown: { ...unknown, source: { ...source, timeStandard, ...(longitude !== undefined ? { longitude } : {}) } } };
}

function isSavedZiweiCandidate(candidate: unknown): candidate is { chart: Partial<ExactData> } {
  return isZiweiRecord(candidate) && typeof candidate.startTimestamp === 'number'
    && typeof candidate.endTimestamp === 'number' && typeof candidate.timezone === 'number'
    && candidate.endExclusive === true && isZiweiRecord(candidate.localStart)
    && isZiweiRecord(candidate.correctedStart) && isZiweiRecord(candidate.chart);
}

function hasSavedZiweiPalaces(chart: unknown): chart is Partial<ExactData> & Pick<ExactData, 'natal'> {
  return isZiweiRecord(chart) && isZiweiRecord(chart.natal)
    && Array.isArray(chart.natal.palaces) && chart.natal.palaces.length === 12
    && chart.natal.palaces.every((palace: unknown) => isZiweiRecord(palace) && typeof palace.name === 'string'
      && [palace.majorStars, palace.minorStars, palace.adjectiveStars].every((stars) =>
        Array.isArray(stars) && stars.every((star: unknown) => isZiweiRecord(star) && typeof star.name === 'string')));
}

export async function promptForSavedZiweiIndependent(
  data: unknown,
  source: Source,
  question: string,
  options?: Options,
  savedCurrentTime?: string,
  referenceTime = savedCurrentTime,
  timingMode?: FortuneTimingMode,
) {
  const mismatch = () => new DomainError('REPROMPT_SNAPSHOT_TAMPERED', '紫微盘面与出生资料或运限时刻不一致。', { path: 'result.data' });
  const savedRange = isZiweiRecord(data) && isZiweiRecord(data.unknown) ? data.unknown : undefined;
  const savedCandidates = savedRange?.candidates;
  if (savedRange && (!Array.isArray(savedCandidates) || !savedCandidates.length || !savedCandidates.every(isSavedZiweiCandidate))) {
    throw mismatch();
  }
  const savedCharts: unknown[] = Array.isArray(savedCandidates) ? savedCandidates.map((candidate) => candidate.chart) : [data];
  if (!savedCharts.every(hasSavedZiweiPalaces)) throw mismatch();
  const expected = await calculateZiweiIndependentData(source, undefined, undefined, savedCurrentTime);
  const fallback = repromptFallbackOptions(source.prompt);
  const saved = 'unknown' in expected ? restoreZiweiCandidateClockMetadata(data, expected.unknown.source) : data;
  if (!sameJsonValue(saved, expected)) throw mismatch();
  return {
    ...(await renderZiweiIndependentData(expected, question, options ?? fallback, undefined, { timingMode }, referenceTime)),
    promptMeta: buildZiweiPromptMeta(expected),
  };
}
