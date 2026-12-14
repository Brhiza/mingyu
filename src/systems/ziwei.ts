import { natalPromptFacts } from './shared/natal-age';
import { resolveZiweiRules } from './defaults';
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
  ziweiDailyHoroscopes,
  ziweiMonthlyHoroscopes,
  type ZiweiFortuneWindow,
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
  monthlyWindows?: readonly ZiweiFortuneWindow[],
  rules = resolveZiweiRules(source.rules),
  candidateTimestamp?: number,
  savedCurrentTime?: string,
  confirmedAt?: number,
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
  // 盘面用候选首秒，所有运限样本须等到该候选（合参时取交集）末秒才成立。
  const validFrom = Math.max(resolved.utcTimestamp, confirmedAt ?? resolved.utcTimestamp);
  const horoscopeAt = createZiweiHoroscopeSampler({
    chart,
    flowClock,
    birthUtcTimestamp: validFrom,
    birthCivilDate,
  });
  const reference = source.referenceTime
    ? await buildZiweiReferenceHoroscope({
        referenceTime: source.referenceTime,
        includeTimeline: source.includeTimeline,
        birthUtcTimestamp: validFrom,
        birthCivilDate,
        rules,
        chart,
        palaces,
        flowClock,
        horoscopeAt,
      })
    : null;
  const monthlySegments = monthlyWindows
    && await ziweiMonthlyHoroscopes(monthlyWindows, validFrom, palaces, horoscopeAt, rules, flowClock);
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
  const dailySegments = dailyRange
    && await ziweiDailyHoroscopes(dailyRange.dates, rules, validFrom, palaces, flowClock, horoscopeAt);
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
    ...(monthlySegments ? { monthlySegments } : {}),
    ...(dailyRange ? { dailyRange, dailySegments } : {}),
    limitations: [
      reference?.monthsClippedAtBirth ? '运限时间线仅列出生后有交集的年份与月份，出生月只论出生后。'
        : source.includeTimeline ? copy.limitations.timeline : copy.limitations.reference,
      copy.limitations.placements,
      rules.ageDivide === 'birthday' ? copy.limitations.birthday : copy.limitations.lunarAge,
      rules.yearDivide !== rules.horoscopeDivide
        ? rules.yearDivide === 'exact'
          ? '年柱在立春瞬时换年，月柱与运限年月依农历，命身宫依农历生月。'
          : '年柱依农历换年，月柱与运限年月按立春和交节瞬时划分，命身宫依农历生月。'
        : rules.yearDivide === 'exact' ? copy.limitations.solarTerms : copy.limitations.lunarPillars,
      ...new Set([lunarDateDiscrepancy(effectiveDate), reference?.lunarDateWarning, chinaDstWarning].filter((item): item is string => !!item)),
    ],
  };
}

export type ZiweiExactData = Awaited<ReturnType<typeof calculateExactData>>;
export type ZiweiMonthlySegment = NonNullable<ZiweiExactData['monthlySegments']>[number];
type ExactData = ZiweiExactData;
export type ZiweiBirthSegments = Awaited<ReturnType<typeof import('./ziwei-birth-range').ziweiBirthSegments>>;
type PreparedZiweiRange = ZiweiBirthSegments & {
  /** 仅合参已锁定更窄的交集时使用，不改变紫微原始候选编号和区间。 */
  intersection?: { ziweiIndex: number; startTimestamp: number; endTimestamp: number };
};

/** A selected birth segment uses the same chart sample and DST resolution as the full candidate list. */
export function calculateZiweiCandidateData(
  source: Source,
  segment: ZiweiBirthSegments['segments'][number],
  rules = resolveZiweiRules(source.rules),
  savedCurrentTime?: string,
  endTimestamp = segment.endTimestamp,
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
  return calculateExactData({ ...source, birth, prompt: undefined }, undefined, rules, segment.startTimestamp, savedCurrentTime, endTimestamp - 1000);
}

export async function calculateZiweiIndependentData(
  source: Source,
  monthlyWindows?: readonly ZiweiFortuneWindow[],
  prepared?: PreparedZiweiRange,
  savedCurrentTime?: string,
) {
  const rules = resolveZiweiRules(source.rules);
  if (source.birth.clock.kind === 'exact') return calculateExactData(source, monthlyWindows, rules, undefined, savedCurrentTime);
  const range = prepared ?? await (await import('./ziwei-birth-range')).ziweiBirthSegments(source.birth, rules);
  const intersection = prepared?.intersection;
  const selected = intersection?.ziweiIndex ?? source.prompt?.candidateIndex;
  const latest = selected === undefined ? range.segments.at(-1)! : range.segments[selected];
  if (!latest) throw inputError('紫微出生候选索引超出范围。', 'prompt.candidateIndex');
  if (intersection && (intersection.startTimestamp < latest.startTimestamp || intersection.endTimestamp > latest.endTimestamp
    || intersection.startTimestamp >= intersection.endTimestamp)) throw inputError('合参交集超出紫微原始候选。', 'prompt.candidateIndex');
  const referenceTimestamp = source.referenceTime ? parseIsoTimestamp(source.referenceTime) : Infinity;
  validateCandidateReferenceTime(referenceTimestamp, intersection?.endTimestamp ?? latest.endTimestamp, selected !== undefined);
  const candidates = [];
  for (const segment of range.segments) {
    // 尚未完整经过出生区间的候选只保留本命，流日预设仍用原参考日期锚定。
    const end = segment === latest && intersection ? intersection.endTimestamp : segment.endTimestamp;
    const candidateSource = referenceTimestamp < end - 1000 ? { ...source, referenceTime: undefined } : source;
    const chart = await calculateZiweiCandidateData(candidateSource, segment, rules, source.referenceTime ?? savedCurrentTime, end);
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

export function buildZiweiPromptMeta(data: ZiweiIndependentData, calcOptions?: ZiweiCalculationOptions, currentTime?: string, options = data.input?.prompt): PromptMeta {
  const candidates = 'unknown' in data ? data.unknown?.candidates : undefined;
  const singleLocked = Array.isArray(candidates) && candidates.length === 1;
  const selected = candidates?.[options?.candidateIndex ?? (singleLocked ? 0 : -1)];
  const effectiveChart = !('unknown' in data) ? data : selected?.chart;
  const validFrom = selected ? selected.endTimestamp - 1000 : candidates?.length
    ? candidates.at(-1)!.endTimestamp - 1000 : parseIsoTimestamp(effectiveChart?.basis.utcDateTime ?? '');
  const reference = parseIsoTimestamp(data.input?.referenceTime ?? currentTime ?? '');
  return {
    ...natalPromptFacts(data.input?.referenceTime ?? currentTime, data.input?.birth, effectiveChart?.basis?.utcDateTime),
    uncertainTime: 'unknown' in data && Boolean(data.unknown) && !singleLocked,
    hasExactCrossBalance: false,
    isPaginated: false,
    hasTiming: calcOptions?.timingMode !== 'natal' && Boolean(
      effectiveChart?.dailySegments?.some(day => day.length > 0)
      || (!selected && candidates?.some(({ chart }) => chart.dailySegments?.some(day => day.length > 0)))
      || (effectiveChart && (
        ('horoscope' in effectiveChart && effectiveChart.horoscope)
        || ('reference' in effectiveChart && effectiveChart.reference)
        || ('natal' in effectiveChart && effectiveChart.natal && 'timeline' in effectiveChart.natal && effectiveChart.natal.timeline)
        || ('decadalTimeline' in effectiveChart && effectiveChart.decadalTimeline)
        || ('yearlyTimeline' in effectiveChart && effectiveChart.yearlyTimeline)
      ))
      || reference >= validFrom,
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
  const result = await prepareZiweiCalculation(input, savedCurrentTime, calcOptions);
  return { ...result, prompt: { text: result.prompt.text } };
}

/** 合参内部保留运限年龄，独立接口只交付渲染文本。 */
export async function prepareZiweiCalculation(input: Input, savedCurrentTime?: string, calcOptions?: ZiweiCalculationOptions) {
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
    promptMeta: buildZiweiPromptMeta(data, calcOptions, input.currentTime ?? savedCurrentTime),
  };
}

function isZiweiRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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
  const mismatch = () => new DomainError('REPROMPT_SNAPSHOT_TAMPERED', '紫微盘面与出生资料或运限时刻不一致，请核对出生边界并按原资料重新排盘。', { path: 'result.data' });
  const savedRange = isZiweiRecord(data) && isZiweiRecord(data.unknown) ? data.unknown : undefined;
  const savedCandidates = savedRange?.candidates;
  if (savedRange && (!Array.isArray(savedCandidates) || !savedCandidates.length || !savedCandidates.every(isSavedZiweiCandidate))) {
    throw mismatch();
  }
  const savedCharts: unknown[] = Array.isArray(savedCandidates) ? savedCandidates.map((candidate) => candidate.chart) : [data];
  if (!savedCharts.every(hasSavedZiweiPalaces)) throw mismatch();
  const expected = await calculateZiweiIndependentData(source, undefined, undefined, savedCurrentTime);
  const fallback = repromptFallbackOptions(source.prompt);
  if (!sameJsonValue(data, expected)) throw mismatch();
  return {
    text: (await renderZiweiIndependentData(expected, question, options ?? fallback, undefined, { timingMode }, referenceTime)).text,
    promptMeta: buildZiweiPromptMeta(expected, { timingMode }, referenceTime, options ?? fallback),
  };
}
