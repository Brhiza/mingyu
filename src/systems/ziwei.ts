import catalog from './ziwei/data/independent-ziwei-catalog.json';
import { formatSections } from './shared/declarative';
import copy from './ziwei/data/prompt-copy.json';
import { type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { LunarDay, LunarYear, SolarTerm } from 'tyme4ts';
import { getSolarTermBoundaries, getUtcSolarTermTimestamp } from './calendar';
import { earthlyBranchToPalaceIndex, formatSolarDate as dateString, solarToLunarInfo } from './ziwei/calendar';
import type { BirthClock } from './birth-time';
import { buildZiweiFlyingTrace, formatZiweiFlyingTrace, type ZiweiFlyingTrace } from './ziwei/flying-trace';
import { buildZiweiYearlyIntervals } from './ziwei/chart';
import type { z } from 'zod';
import type { ziweiIndependentInput } from '../schemas/index';
import { sameJsonValue } from '../core/json-value';
import { DomainError } from '../core/domain-error';
import { isChinaHistoricalDstZone, chinaDstAdvisory, resolveChinaDstCandidateClock, resolveBirthClock, correctBirthClock, lunarDateDiscrepancy } from './birth-time';
import { createTimezoneOffsetReader, createUtcTimestamp, getCivilDateTimeAtFixedOffset, getUtcDateParts, listCivilTimeCandidates, resolveCivilDateThreshold } from './shared/civil-time';
import { buildScopePalaceFlying, buildThreeTierMutagenOverlay, buildZiweiStructureHighlights, formatFeixingHighlights, formatNatalFlying, formatScopeFlying, formatScopeFlyingHighlights, formatScopeMutagens, formatThreeTierMutagenOverlay, locateScopeMutagens } from './ziwei-flying';
import { buildMethodSituationDigest } from './situation-digest';
import { detectZiweiPatterns, formatZiweiPatternRelations, formatZiweiPatterns } from './ziwei-patterns';
import { dedupeExcerpts, formatClassicExcerpts, selectZiweiClassics } from './classics/index';
import { evaluateZiweiSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, getSixtyCycleName, getYearSixtyCycle } from './ganzhi-foundation';
import { inferFortuneScope } from '../router-model/fortune-scope';
import { annualYearsForCivilScope } from './bazi/fortune-compact';
import { formatZiweiDailyRangeBlock, resolveDailyRange, type ZiweiDailySample } from './daily-range';
import {
  buildZiweiAstrolabe,
  buildZiweiHoroscope,
  getMutagensByStem,
  getPalaceNames,
  normalizeZiweiRules,
  resolveLeapMonthOffset,
  STAR_BRIGHTNESS_METADATA,
  resolveZiweiEffectiveCalendar,
  type EarthlyBranch,
  type HeavenlyStem,
  type ZiweiEngineRules,
  type ZiweiStar,
} from './ziwei/index';

export function formatZiweiStarLabel(
  star: { name: string; brightness?: string; mutagen?: string },
  opts?: { parenBrightness?: boolean },
): string {
  const rawBright = star.brightness ?? '';
  const bright = rawBright === '不' ? '不得' : rawBright;
  const brightPart = bright ? (opts?.parenBrightness ? `(${bright})` : bright) : '';
  return `${star.name}${brightPart}${star.mutagen ? `·化${star.mutagen}` : ''}`;
}

/** Collect major star names from 命宫/身宫, falling back to all natal palaces if empty. */
export function collectZiweiMajorStars(
  palaces: ReadonlyArray<{ name: string; isBodyPalace?: boolean; majorStars: ReadonlyArray<{ name: string }> }>,
): string[] {
  const focus = palaces
    .filter((p) => p.name === '命宫' || p.isBodyPalace)
    .flatMap((p) => p.majorStars.map((s) => s.name));
  return focus.length ? focus : palaces.flatMap((p) => p.majorStars.map((s) => s.name));
}

const ZIWEI_TOPIC_PALACE_HINTS: Partial<Record<NonNullable<NonNullable<Options>['topic']>, readonly string[]>> = catalog.ZIWEI_TOPIC_PALACE_HINTS as Partial<Record<NonNullable<NonNullable<Options>['topic']>, readonly string[]>>;

export function selectZiweiClassicsForPalaces(
  palaces: ReadonlyArray<{
    name: string;
    isBodyPalace?: boolean;
    majorStars: ReadonlyArray<{ name: string; mutagen?: string }>;
    minorStars?: ReadonlyArray<{ name: string; mutagen?: string }>;
    adjectiveStars?: ReadonlyArray<{ name: string; mutagen?: string }>;
  }>,
  opts?: { topic?: NonNullable<Options>['topic']; schools?: readonly string[]; isUnknownTime?: boolean },
) {
  const topicHints = opts?.topic ? ZIWEI_TOPIC_PALACE_HINTS[opts.topic] ?? [] : [];
  const isFocalPalace = (p: { name: string; isBodyPalace?: boolean }) =>
    p.name === '命宫' || Boolean(p.isBodyPalace) || topicHints.some((hint) => p.name.includes(hint));
  const focalPalaces = palaces.filter(isFocalPalace);
  const targetPalaces = focalPalaces.length ? focalPalaces : palaces;
  const focalStars = targetPalaces.flatMap((p) => p.majorStars.map((s) => s.name));
  const allStarsOf = (p: typeof palaces[number]) => [
    ...p.majorStars,
    ...(p.minorStars ?? []),
    ...(p.adjectiveStars ?? []),
  ];
  const hasZiFuSamePalace = palaces.some((p) => {
    const names = new Set(p.majorStars.map((s) => s.name));
    return names.has('紫微') && names.has('天府');
  });
  const hasHuoTanSamePalace = palaces.some((p) => {
    const names = new Set(allStarsOf(p).map((s) => s.name));
    return names.has('贪狼') && (names.has('火星') || names.has('铃星'));
  });
  const mingIdx = palaces.findIndex((p) => p.name === '命宫');
  const sanFangIndices = mingIdx >= 0 ? [mingIdx, (mingIdx + 4) % 12, (mingIdx + 8) % 12, (mingIdx + 6) % 12] : [];
  const sanFangNames = new Set(
    sanFangIndices.flatMap((idx) => (palaces[idx] ? allStarsOf(palaces[idx]).map((s) => s.name) : [])),
  );
  const hasChangQuOrFuBiFocus =
    (sanFangNames.has('文昌') && sanFangNames.has('文曲'))
    || (sanFangNames.has('左辅') && sanFangNames.has('右弼'));
  const hasYangTuoJiaJi = palaces.some((p, idx) => {
    const cur = allStarsOf(p);
    if (!cur.some((s) => s.mutagen === '忌')) return false;
    const prev = palaces[(idx + 11) % 12];
    const next = palaces[(idx + 1) % 12];
    if (!prev || !next) return false;
    const prevNames = new Set(allStarsOf(prev).map((s) => s.name));
    const nextNames = new Set(allStarsOf(next).map((s) => s.name));
    return (prevNames.has('擎羊') && nextNames.has('陀罗')) || (prevNames.has('陀罗') && nextNames.has('擎羊'));
  });
  const starPool = focalStars.length ? focalStars : collectZiweiMajorStars(palaces);
  return selectZiweiClassics(starPool, 6, {
    hasZiFuSamePalace,
    hasHuoTanSamePalace,
    hasChangQuOrFuBiFocus,
    hasYangTuoJiaJi,
    isUnknownTime: opts?.isUnknownTime,
    schools: opts?.schools,
    topicLabel: opts?.topic ? topicLabels[opts.topic] : undefined,
  });
}

type Input = z.infer<typeof ziweiIndependentInput>;
type Source = Pick<Input, 'birth' | 'gender' | 'referenceTime' | 'includeTimeline' | 'dailyRange' | 'rules' | 'prompt'>;
type Options = Input['prompt'];
const wallTimestamp = (parts: Parameters<typeof dateString>[0] & { hour: number; minute: number; second: number }) => {
  const clock = [parts.hour, parts.minute, parts.second].map((value) => String(value).padStart(2, '0')).join(':');
  return `${dateString(parts)}T${clock}`;
};
const MONTH_BRANCHES = [...EARTHLY_BRANCHES.slice(2), ...EARTHLY_BRANCHES.slice(0, 2)];
const timeIndex = (hour: number) => hour === 23 ? 12 : Math.floor((hour + 1) / 2);
const topicLabels: Record<NonNullable<NonNullable<Options>['topic']>, string> = copy.topicLabels;
const topicFocus: Record<NonNullable<NonNullable<Options>['topic']>, string> = copy.topicFocus;
const scopes = ['decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age'] as const;
const scopeLabels = { decadal: '大限', yearly: '流年', monthly: '流月', daily: '流日', hourly: '流时', age: '小限' } as const;
const schoolTasks = copy.schoolTasks;

const algorithmLabels: Record<ZiweiEngineRules['algorithm'], string> = copy.algorithmLabels;
const mutagenLabels: Record<ZiweiEngineRules['mutagenSchool'], string> = copy.mutagenLabels;
const plateLabels: Record<ZiweiEngineRules['plateType'], string> = copy.plateLabels;
const leapLabels: Record<ZiweiEngineRules['leapMonthMode'], string> = copy.leapLabels;

const yearDivideLabels: Record<ZiweiEngineRules['yearDivide'], string> = copy.yearDivideLabels;
const dayDivideLabels: Record<ZiweiEngineRules['dayDivide'], string> = copy.dayDivideLabels;

function formatZiweiRulesSummary(rules: ZiweiEngineRules): string {
  return [
    `${algorithmLabels[rules.algorithm]}安星`,
    ...(rules.mutagenSchool !== 'default' ? [mutagenLabels[rules.mutagenSchool]] : []),
    ...(rules.plateType !== 'heaven' ? [plateLabels[rules.plateType]] : []),
    ...(rules.tianmaMode !== 'year' ? ['月马'] : []),
    leapLabels[rules.leapMonthMode],
    `年分界=${yearDivideLabels[rules.yearDivide] ?? rules.yearDivide}，运限分界=${yearDivideLabels[rules.horoscopeDivide] ?? rules.horoscopeDivide}，晚子日界=${dayDivideLabels[rules.dayDivide] ?? rules.dayDivide}${rules.ageDivide === 'birthday' ? '，年龄分界=按生辰' : ''}`,
  ].join('；');
}

export type ZiweiCalculationOptions = FortuneTimingOptions;

function createZiweiFlowClock(
  birth: BirthClock,
  timezone: number
) {
  const zone = birth.timeZoneId?.trim();
  const usesChinaDst = birth.applyChinaDst;
  const readCivilOffset = zone ? createTimezoneOffsetReader(zone)
    : usesChinaDst
      ? (timestamp: number) => resolveChinaDstCandidateClock(timestamp).usedChinaDstCorrection ? 9 : 8
      : () => timezone;
  const read = async (utcTimestamp: number, chartClock: boolean) => {
    const civilOffset = readCivilOffset(utcTimestamp);
    const offset = chartClock && (birth.applyChinaDst || (isChinaHistoricalDstZone(zone) && civilOffset === 9))
      ? 8 : civilOffset;
    const corrected = chartClock
      ? await correctBirthClock(birth, { utcTimestamp, timezone: offset })
      : { timestamp: utcTimestamp };
    return { offset, timestamp: corrected.timestamp, wall: getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), offset) };
  };
  const boundary = async (wallTimestamp: number, chartClock: boolean) => {
    if (!zone && !usesChinaDst && (!chartClock || birth.timeStandard !== 'true-solar')) {
      const offset = chartClock && birth.applyChinaDst ? 8 : timezone;
      return (Math.ceil(wallTimestamp / 1000) - Math.round(offset * 3600)) * 1000;
    }
    const center = wallTimestamp / 1000;
    let low = center - 172_800, high = center + 172_800;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      const { offset, timestamp } = await read(mid * 1000, chartClock);
      if (timestamp + offset * 3_600_000 < wallTimestamp) low = mid;
      else high = mid;
    }
    return high * 1000;
  };
  return { read, boundary };
}

async function readZiweiHoroscope(
  chart: ReturnType<typeof buildZiweiAstrolabe>,
  flowClock: ReturnType<typeof createZiweiFlowClock>,
  timestamp: number,
  birthCivilDate: { year: number; month: number; day: number },
  mutagenTable: ZiweiEngineRules['mutagenSchool'],
) {
  const [{ offset, wall: local }, { wall: referenceWall }] = await Promise.all([
    flowClock.read(timestamp, false),
    flowClock.read(timestamp, true),
  ]);
  if (local.year < 1 || local.year > 2500) throw new Error('运限当地年份须在公元 1 至 2500 年。');
  const index = timeIndex(referenceWall.hour);
  const calculationIndex = chart.rules.dayDivide === 'current' && index === 12 ? 0 : index;
  const horoscope = buildZiweiHoroscope(chart, referenceWall, index, {
    solarTermTimestamp: timestamp, birthCivilDate, referenceCivilDate: local, mutagenTable,
  });
  return { offset, local, index, calculationIndex, horoscope };
}

const recentNatalAstrolabes = new Map<string, ReturnType<typeof buildZiweiAstrolabe>>();

function readNatalAstrolabe(
  solarDate: Parameters<typeof buildZiweiAstrolabe>[0]['solarDate'],
  timeIndex: number, gender: Source['gender'], rules: ZiweiEngineRules, solarTermTimestamp: number,
) {
  const date = typeof solarDate === 'string' ? solarDate : dateString(solarDate);
  const exactTerms = rules.yearDivide === 'exact' || rules.horoscopeDivide === 'exact';
  const key = JSON.stringify([date, timeIndex, gender, rules, exactTerms ? solarTermTimestamp : null]);
  const cached = recentNatalAstrolabes.get(key);
  if (cached) return cached;
  const chart = buildZiweiAstrolabe({
    solarDate, timeIndex, gender, rules, mutagenTable: rules.mutagenSchool, solarTermTimestamp,
  });
  if (recentNatalAstrolabes.size >= 32) recentNatalAstrolabes.delete(recentNatalAstrolabes.keys().next().value!);
  recentNatalAstrolabes.set(key, chart);
  return chart;
}

async function calculateExactData(source: Source, monthlySampleTimestamps?: readonly number[], rules = normalizeZiweiRules(source.rules), candidateTimestamp?: number, savedCurrentTime?: string) {
  const { birth } = source;
  if (birth.clock.kind !== 'exact') throw new Error('独立紫微预览需要精确出生时分秒。');
  const clock = { year: birth.year, month: birth.month, day: birth.day, ...birth.clock, calendar: birth.calendar, leapMonth: birth.leapMonth,
    timezone: birth.timezone, timeZoneId: birth.timeZoneId, applyChinaDst: birth.applyChinaDst, timeStandard: birth.timeStandard, longitude: birth.longitude };
  // 候选分段已核定真实瞬时，回拨重复时段也可直接取样。
  const resolved = candidateTimestamp !== undefined && clock.applyChinaDst
    ? resolveChinaDstCandidateClock(candidateTimestamp)
    : resolveBirthClock(clock);
  const corrected = await correctBirthClock(clock, resolved);
  const chinaDstWarning = chinaDstAdvisory(clock);
  const wall = getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), resolved.timezone);
  const originalIndex = timeIndex(wall.hour);
  const { effectiveDate, effectiveTimeIndex: effectiveIndex } = resolveZiweiEffectiveCalendar(
    { year: wall.year, month: wall.month, day: wall.day },
    originalIndex,
    rules.dayDivide,
  );
  if (effectiveDate.year < 1 || effectiveDate.year > 2500) throw new Error('独立紫微排盘日期须在公元 1 至 2500 年。');
  const mutagenTable = rules.mutagenSchool;
  const chart = readNatalAstrolabe(effectiveDate, effectiveIndex, source.gender, rules, resolved.utcTimestamp);
  const star = (value: ZiweiStar) => ({ name: value.name, type: value.type, scope: value.scope, ...(value.brightness ? { brightness: value.brightness } : {}), ...(value.mutagen ? { mutagen: value.mutagen } : {}) });
  const targetsByStar = new Map<string, (typeof chart.palaces)[number] | null>();
  for (const palace of chart.palaces) {
    for (const { name } of [...palace.majorStars, ...palace.minorStars]) {
      const previous = targetsByStar.get(name);
      if (previous !== palace) targetsByStar.set(name, previous === undefined ? palace : null);
    }
  }
  const palaces = chart.palaces.map((palace) => {
    const stars = getMutagensByStem(palace.heavenlyStem, mutagenTable);
    if (stars.length !== 4) throw new Error(`紫微${palace.name}宫干四化数据不完整。`);
    const flyingTransformations = (['禄', '权', '科', '忌'] as const).map((mutagen, index) => {
      const target = targetsByStar.get(stars[index]);
      if (!target) {
        throw new Error(`紫微${palace.name}化${mutagen}落宫无法确认。`);
      }
      return { mutagen, star: stars[index], targetIndex: target.index, targetName: target.name, targetBranch: target.earthlyBranch,
        relation: target.index === palace.index ? 'self' as const : (target.index + 6) % 12 === palace.index ? 'opposite' as const : 'other' as const };
    });
    return { index: palace.index, name: palace.name, isBodyPalace: palace.isBodyPalace, isOriginalPalace: palace.isOriginalPalace,
    heavenlyStem: palace.heavenlyStem, earthlyBranch: palace.earthlyBranch, majorStars: palace.majorStars.map(star), minorStars: palace.minorStars.map(star), adjectiveStars: palace.adjectiveStars.map(star),
    changsheng12: palace.changsheng12, boshi12: palace.boshi12, jiangqian12: palace.jiangqian12, suiqian12: palace.suiqian12, decadal: { ...palace.decadal, range: [...palace.decadal.range] as [number, number] }, ages: [...palace.ages], flyingTransformations };
  });
  const birthYearHeavenlyStem = chart.chineseDate?.match(/^[甲乙丙丁戊己庚辛壬癸]/)?.[0];
  const patterns = detectZiweiPatterns(palaces, birthYearHeavenlyStem);
  const natal = { solarDate: chart.solarDate, lunarDate: chart.lunarDate, chineseDate: chart.chineseDate, time: chart.time, timeRange: chart.timeRange,
    sign: chart.sign, zodiac: chart.zodiac, soulBranch: chart.earthlyBranchOfSoulPalace, bodyBranch: chart.earthlyBranchOfBodyPalace,
    soul: chart.soul, body: chart.body, fiveElementsClass: chart.fiveElementsClass, palaces, patterns };
  const birthCivilDate = 'usedChinaDstCorrection' in resolved && resolved.usedChinaDstCorrection
    ? getCivilDateTimeAtFixedOffset(new Date(resolved.utcTimestamp), 9)
    : resolved.localTime;
  const flowClock = createZiweiFlowClock(clock, resolved.timezone);
  const lunarYearStarts = new Map<number, Promise<number>>();
  const lunarYearStart = (year: number) => {
    let start = lunarYearStarts.get(year);
    if (!start) {
      const first = LunarDay.fromYmd(year, 1, 1).getSolarDay();
      const wall = createUtcTimestamp(first.getYear(), first.getMonth() - 1, first.getDay());
      start = flowClock.boundary(wall - (rules.dayDivide === 'forward' ? 3_600_000 : 0), true);
      lunarYearStarts.set(year, start);
    }
    return start;
  };
  const lunarYearSpans = async (year: number) => [
    { startTimestamp: await lunarYearStart(year), endTimestamp: await lunarYearStart(year + 1) },
  ];
  const birthdayZone = birth.timeZoneId ? { timeZoneId: birth.timeZoneId } : { timezone: resolved.timezone };
  const birthdayThresholds = new Map<number, ReturnType<typeof resolveCivilDateThreshold>>();
  const birthdayThreshold = (year: number) => {
    let entry = birthdayThresholds.get(year);
    if (!entry) {
      const normalized = getUtcDateParts(new Date(createUtcTimestamp(year, birthCivilDate.month - 1, birthCivilDate.day)));
      entry = resolveCivilDateThreshold({ ...normalized, ...birthdayZone });
      birthdayThresholds.set(year, entry);
    }
    return entry;
  };
  const birthdaySpans = async (year: number) => {
    if (birth.applyChinaDst) {
      const wall = (y: number) => createUtcTimestamp(y, birthCivilDate.month - 1, birthCivilDate.day);
      return [{ startTimestamp: await flowClock.boundary(wall(year), false), endTimestamp: await flowClock.boundary(wall(year + 1), false) }];
    }
    const current = birthdayThreshold(year);
    const next = birthdayThreshold(year + 1);
    return [
      ...current.earlyIntervals.map(({ startUtcMs, endUtcMs }) => ({ startTimestamp: startUtcMs, endTimestamp: endUtcMs })),
      { startTimestamp: current.mainStartUtcMs, endTimestamp: next.firstStartUtcMs },
      ...next.rollbackGaps.map(({ startUtcMs, endUtcMs }) => ({ startTimestamp: startUtcMs, endTimestamp: endUtcMs })),
    ].filter((span) => span.startTimestamp < span.endTimestamp);
  };
  const flowYearStart = rules.horoscopeDivide === 'exact'
    ? async (year: number) => year < 1 ? -Infinity : getUtcSolarTermTimestamp(SolarTerm.fromIndex(year, 3))
    : lunarYearStart;
  const horoscopeAt = async (timestamp: number) => {
    if (timestamp < resolved.utcTimestamp) throw new Error('运限参考时刻不得早于出生瞬时。');
    return readZiweiHoroscope(chart, flowClock, timestamp, birthCivilDate, mutagenTable);
  };
  const reference = source.referenceTime ? await (async () => {
    const timestamp = Date.parse(source.referenceTime!);
    const { offset, local, index, calculationIndex, horoscope } = await horoscopeAt(timestamp);
    const includePalaceFlying = !!source.includeTimeline;
    const layers = Object.fromEntries(scopes.map((scope) => {
      const item = horoscope[scope];
      return [scope, { index: item.index, name: item.name, heavenlyStem: item.heavenlyStem, earthlyBranch: item.earthlyBranch, palaceNames: item.palaceNames,
        mutagen: item.mutagen, mutagenPlacements: locateScopeMutagens(palaces, item), ...(includePalaceFlying ? { palaceFlying: buildScopePalaceFlying(palaces, item.palaceNames) } : {}), ...('nominalAge' in item ? { nominalAge: item.nominalAge } : {}), ...('stars' in item && item.stars ? { stars: item.stars.map((group) => group.map(star)) } : {}) }];
    })) as Record<typeof scopes[number], { index: number; name: string; heavenlyStem: string; earthlyBranch: string; palaceNames: string[]; mutagen: string[]; mutagenPlacements: ReturnType<typeof locateScopeMutagens>; palaceFlying?: ReturnType<typeof buildScopePalaceFlying>; nominalAge?: number; stars?: Array<Array<ReturnType<typeof star>>> }>;
    const yearStemIdx = Math.max(0, HEAVENLY_STEMS.indexOf(layers.yearly.heavenlyStem as (typeof HEAVENLY_STEMS)[number]));
    const janStemIdx = ((yearStemIdx % 5) * 2 + 2) % 10;
    const birthMonth = chart.rawDates.lunarDate.lunarMonth + resolveLeapMonthOffset(chart.rawDates.lunarDate, 0, rules.leapMonthMode);
    const birthHourZhi = chart.rawDates.chineseDate.hourly[1];
    const birthHourZhiIdx = EARTHLY_BRANCHES.indexOf(birthHourZhi as (typeof EARTHLY_BRANCHES)[number]);
    const janPalaceIdx = birthHourZhiIdx >= 0
      ? (layers.yearly.index - birthMonth + birthHourZhiIdx + 1 + 24) % 12
      : (layers.monthly.index - Math.max(0, MONTH_BRANCHES.indexOf(layers.monthly.earthlyBranch as EarthlyBranch)) + 12) % 12;
    const monthlyLayers = source.includeTimeline
      ? rules.horoscopeDivide === 'exact'
        ? MONTH_BRANCHES.map((branch, m) => ({ month: m + 1, isLeap: false, offset: 0, label: `节气${branch}月` }))
        : LunarYear.fromYear(horoscope.lunarYear).getMonths().flatMap((lunar) => {
            const month = lunar.getMonth();
            const label = `农历${lunar.isLeap() ? '闰' : ''}${month}月`;
            if (!lunar.isLeap()) return [{ month, isLeap: false, offset: 0, label }];
            if (rules.leapMonthMode === 'split-15') return [
              { month, isLeap: true, offset: 0, label: `${label}（初一至十五）` },
              { month, isLeap: true, offset: 1, label: `${label}（十六至月末）` },
            ];
            return [{ month, isLeap: true, offset: Number(rules.leapMonthMode === 'next'), label }];
          })
      : undefined;
    const monthlyTimeline = monthlyLayers?.map(({ month, isLeap, offset, label }) => {
      const m = month - 1 + offset;
      const palaceIndex = (janPalaceIdx + m) % 12;
      const stem = HEAVENLY_STEMS[(janStemIdx + m) % 10] as HeavenlyStem;
      const branch = MONTH_BRANCHES[m % 12];
      const mutagen = getMutagensByStem(stem, mutagenTable);
      const palaceNames = getPalaceNames(palaceIndex);
      return {
        ...(rules.horoscopeDivide === 'exact' ? { solarTermMonth: month } : { lunarMonth: month, isLeapMonth: isLeap }),
        monthLabel: label,
        index: palaceIndex,
        heavenlyStem: stem,
        earthlyBranch: branch,
        natalPalaceName: palaces[palaceIndex].name,
        mutagen,
        mutagenPlacements: locateScopeMutagens(palaces, { name: label, heavenlyStem: stem, mutagen, palaceNames }),
      };
    });
    const decadalRange = horoscope.decadal.range;
    const byBirthday = rules.ageDivide === 'birthday';
    const yearlyTimeline = source.includeTimeline
      ? (await buildZiweiYearlyIntervals(
          decadalRange,
          byBirthday ? birthCivilDate.year : chart.rawDates.lunarDate.lunarYear,
          resolved.utcTimestamp,
          byBirthday ? birthdaySpans : lunarYearSpans,
          flowYearStart,
        )).map((interval) => {
          const ganZhi = getYearSixtyCycle(interval.solarYear);
          const heavenlyStem = ganZhi[0] as HeavenlyStem;
          const earthlyBranch = ganZhi[1] as EarthlyBranch;
          const index = earthlyBranchToPalaceIndex(earthlyBranch);
          return {
            ...interval,
            endExclusive: true as const,
            isReferenceAge: interval.age === horoscope.age.nominalAge,
            isReferenceInterval: interval.startTimestamp <= timestamp && timestamp < interval.endTimestamp,
            index,
            heavenlyStem,
            earthlyBranch,
            ganZhi,
            natalPalaceName: palaces[index]?.name ?? '',
            mutagen: getMutagensByStem(heavenlyStem, mutagenTable),
          };
        })
      : undefined;
    return { utcTimestamp: timestamp, localDateTime: wallTimestamp(local), timezone: offset, timeIndex: index, calculationIndex, lunarDate: horoscope.lunarDate, layers, decadalPeriod: { kind: horoscope.decadal.kind, range: decadalRange }, monthLabel: horoscope.monthly.monthLabel,
      ...(monthlyTimeline ? { monthlyTimeline } : {}),
      ...(yearlyTimeline ? { yearlyTimeline } : {}),
      ...(lunarDateDiscrepancy(local) ? { lunarDateWarning: lunarDateDiscrepancy(local) } : {}) };
  })() : null;
  const monthlySamples = monthlySampleTimestamps && await Promise.all(monthlySampleTimestamps
    .filter((sampleTimestamp) => sampleTimestamp >= resolved.utcTimestamp)
    .map(async (sampleTimestamp) => {
      const { horoscope: { monthly, lunarDate } } = await horoscopeAt(sampleTimestamp);
      return {
        sampleTimestamp,
        lunarDate,
        natalPalaceName: palaces[monthly.index].name,
        mutagenPlacements: locateScopeMutagens(palaces, monthly),
      };
    }));
  const decadalTimeline = source.includeTimeline ? [...palaces]
    .sort((a, b) => a.decadal.range[0] - b.decadal.range[0])
    .map((palace) => ({
      index: palace.index,
      startAge: palace.decadal.range[0],
      endAge: palace.decadal.range[1],
      heavenlyStem: palace.heavenlyStem,
      earthlyBranch: palace.earthlyBranch,
      palaceName: palace.name,
      mutagens: getMutagensByStem(palace.heavenlyStem as HeavenlyStem, mutagenTable),
    })) : undefined;
  const dailyAnchorStr = source.referenceTime ?? savedCurrentTime;
  const dailyAnchorTs = (dailyAnchorStr ? Date.parse(dailyAnchorStr) : NaN);
  const dailyRange = source.dailyRange
    ? resolveDailyRange(source.dailyRange, Number.isFinite(dailyAnchorTs) ? dailyAnchorTs : undefined)
    : undefined;
  const dailySamples = dailyRange && await Promise.all(dailyRange.dates.map(async (date): Promise<ZiweiDailySample | null> => {
    const localNoon = { ...date, hour: 12, minute: 0, second: 0 };
    const timestamp = birth.timeZoneId
      ? listCivilTimeCandidates({ ...localNoon, timeZoneId: birth.timeZoneId })[0]?.utcTimestamp
      : await flowClock.boundary(createUtcTimestamp(date.year, date.month - 1, date.day, 12), false);
    if (timestamp === undefined || timestamp < resolved.utcTimestamp) return null;
    const { horoscope: { daily } } = await horoscopeAt(timestamp);
    return { timestamp, index: daily.index, ganZhi: daily.heavenlyStem + daily.earthlyBranch,
      natalPalaceName: palaces[daily.index].name, jiStar: daily.mutagen[3] };
  }));
  return { input: { birth, gender: source.gender, ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}), ...(source.includeTimeline !== undefined ? { includeTimeline: source.includeTimeline } : {}), ...(source.dailyRange ? { dailyRange: source.dailyRange } : {}), ...(source.rules ? { rules: source.rules } : {}), ...(source.prompt ? { prompt: source.prompt } : {}) },
    basis: { utcDateTime: resolved.utcDateTime, localDateTime: resolved.localDateTime, timezone: resolved.timezone, ...('usedChinaDstCorrection' in resolved && resolved.usedChinaDstCorrection ? { usedChinaDstCorrection: true } : {}), ...(chinaDstWarning ? { chinaDstWarning } : {}), correctedLocalDateTime: wallTimestamp(wall), timeIndex: originalIndex, effectiveDate: dateString(effectiveDate), effectiveTimeIndex: effectiveIndex, trueSolarCorrection: corrected.correction ?? null, rules }, natal, reference,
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
export function calculateZiweiCandidateData(source: Source, segment: ZiweiBirthSegments['segments'][number], rules = normalizeZiweiRules(source.rules), savedCurrentTime?: string) {
  const { clock: _clock, calendar: _calendar, leapMonth: _leapMonth, ...base } = source.birth;
  const local = segment.localStart;
  const birth = { ...base, year: local.year, month: local.month, day: local.day, calendar: 'solar' as const, timezone: base.applyChinaDst ? 8 : segment.timezone,
    clock: { kind: 'exact' as const, hour: local.hour, minute: local.minute, second: local.second } };
  return calculateExactData({ ...source, birth, prompt: undefined }, undefined, rules, segment.startTimestamp, savedCurrentTime);
}
export async function calculateZiweiIndependentData(source: Source, monthlySampleTimestamps?: readonly number[], prepared?: ZiweiBirthSegments, savedCurrentTime?: string) {
  const rules = normalizeZiweiRules(source.rules);
  if (source.birth.clock.kind === 'exact') return calculateExactData(source, monthlySampleTimestamps, rules, undefined, savedCurrentTime);
  const range = prepared ?? await (await import('./ziwei-birth-range')).ziweiBirthSegments(source.birth, rules);
  if (source.referenceTime && Date.parse(source.referenceTime) < range.segments.at(-1)!.endTimestamp - 1000) throw new Error('运限参考时刻不得早于任一出生候选瞬时。');
  const candidates = [];
  for (const segment of range.segments) {
    const chart = await calculateZiweiCandidateData(source, segment, rules, savedCurrentTime);
    candidates.push({ ...segment, chart });
  }
  const possible = {
    soulBranch: [...new Set(candidates.map((item) => item.chart.natal.soulBranch))],
    bodyBranch: [...new Set(candidates.map((item) => item.chart.natal.bodyBranch))],
    fiveElementsClass: [...new Set(candidates.map((item) => item.chart.natal.fiveElementsClass))],
  };
  return { input: { birth: source.birth, gender: source.gender, ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}), ...(source.includeTimeline !== undefined ? { includeTimeline: source.includeTimeline } : {}), ...(source.dailyRange ? { dailyRange: source.dailyRange } : {}), ...(source.rules ? { rules: source.rules } : {}), ...(source.prompt ? { prompt: source.prompt } : {}) },
    unknown: { source: range.source, possible, candidates, limitation: '每段首秒为计算样本，不能视为确定出生瞬时；全部候选应结合出生记录核定。' } };
}
const BEIJING_OFFSET_MS = 8 * 3_600_000;
const BASE_DAY_UTC = Date.UTC(2000, 0, 1); // 2000-01-01 = 戊午 (index 54)

function getGregorianDayGanZhi(year: number, month: number, day: number): string {
  const diffDays = Math.round((Date.UTC(year, month - 1, day) - BASE_DAY_UTC) / 86_400_000);
  return getSixtyCycleName(54 + diffDays);
}

const lunarMonthStarts = new Map<string, readonly number[]>();

function getLunarMonthStarts(civilStart: number, civilEnd: number, splitLeapMonth: boolean) {
  const key = `${civilStart}:${splitLeapMonth}`;
  const cached = lunarMonthStarts.get(key);
  if (cached) return cached;
  const dayMs = 86_400_000;
  const starts: number[] = [];
  // A local boundary can fall outside its civil day after offset or clock correction.
  for (let day = civilStart - 2 * dayMs; day <= civilEnd + 2 * dayMs; day += dayMs) {
    const date = getUtcDateParts(new Date(day));
    if (date.year < 1 || date.year > 2500) continue;
    const lunar = solarToLunarInfo(date);
    if (lunar.lunarDay === 1 || (splitLeapMonth && lunar.isLeap && lunar.lunarDay === 16)) starts.push(day);
  }
  if (lunarMonthStarts.size >= 64) lunarMonthStarts.delete(lunarMonthStarts.keys().next().value!);
  lunarMonthStarts.set(key, starts);
  return starts;
}

async function formatRequestedFlowMonths(data: ExactData, months: ReturnType<typeof inferFortuneScope>['months']) {
  if (!months.length) return '';
  const { birth, gender } = data.input;
  const { rules, effectiveDate, effectiveTimeIndex, timezone, utcDateTime } = data.basis;
  const birthTimestamp = Date.parse(utcDateTime);
  // At this point a candidate, if any, has already been pinned to its exact sample.
  if (birth.clock.kind !== 'exact') return '';
  const clock = createZiweiFlowClock({ ...birth, ...birth.clock }, timezone);
  const mutagenTable = rules.mutagenSchool;
  const chart = readNatalAstrolabe(effectiveDate, effectiveTimeIndex, gender, rules, birthTimestamp);
  const birthCivilDate = (await clock.read(birthTimestamp, false)).wall;
  const rows = await Promise.all(months.map(async ({ year, month }) => {
    const civilStart = createUtcTimestamp(year, month - 1, 1);
    const civilEnd = createUtcTimestamp(year, month, 1);
    const start = Math.max(birthTimestamp, await clock.boundary(civilStart, false));
    const end = await clock.boundary(civilEnd, false);
    if (start >= end) return [];
    const cuts = [start];
    if (rules.horoscopeDivide === 'exact') {
      for (let next = getSolarTermBoundaries(start, 'jie').next?.utcTimestamp; next !== undefined && next < end;
        next = getSolarTermBoundaries(next, 'jie').next?.utcTimestamp) cuts.push(next);
    } else {
      for (const day of getLunarMonthStarts(civilStart, civilEnd, rules.leapMonthMode === 'split-15')) {
        const boundary = await clock.boundary(day - (rules.dayDivide === 'forward' ? 3_600_000 : 0), true);
        if (start < boundary && boundary < end) cuts.push(boundary);
      }
    }
    cuts.sort((left, right) => left - right);
    cuts.push(end);
    return Promise.all(cuts.slice(0, -1).map(async (timestamp, i) => {
      const [{ wall }, { wall: referenceCivilDate }] = await Promise.all([clock.read(timestamp, true), clock.read(timestamp, false)]);
      const { monthly } = buildZiweiHoroscope(chart, wall, timeIndex(wall.hour), {
        solarTermTimestamp: timestamp, birthCivilDate, referenceCivilDate, mutagenTable,
      });
      const utcLabel = (value: number) => new Date(value).toISOString().replace('T', ' ').replace('.000Z', 'Z');
      const span = `${utcLabel(timestamp)} 至 ${utcLabel(cuts[i + 1]!)}`;
      return `公历${year}/${month}月〔${span}，终点不含〕${monthly.monthLabel}${monthly.heavenlyStem}${monthly.earthlyBranch}，流月命宫叠本命${data.natal.palaces[monthly.index].name}；${formatScopeMutagens(locateScopeMutagens(data.natal.palaces, monthly))}`;
    }));
  }));
  return rows.flat().join('\n');
}

async function buildCompactZiweiFortuneBlock(data: ExactData, question: string, includeDecadal: boolean, calcOptions?: ZiweiCalculationOptions, referenceTime?: string): Promise<string> {
  const palaces = data.natal.palaces;
  if (!palaces.length || !palaces.every((p) => Array.isArray(p.decadal?.range) && p.decadal.range.length === 2)) {
    return '';
  }
  const fallbackTs = Date.parse(referenceTime ?? '');
  const refTs = data.reference?.utcTimestamp ?? (Number.isFinite(fallbackTs) ? fallbackTs : Date.now());
  const { birth, gender } = data.input;
  const { rules, timezone, utcDateTime, usedChinaDstCorrection, effectiveDate, effectiveTimeIndex } = data.basis;
  const birthTimestamp = Date.parse(utcDateTime);
  let civilWall = data.reference ? Date.parse(`${data.reference.localDateTime}Z`) : refTs + BEIJING_OFFSET_MS;
  let yearly: { heavenlyStem: string; earthlyBranch: string } | undefined = data.reference?.layers.yearly;
  let currentNominalAge = data.reference?.layers.age.nominalAge;
  if (!data.reference && birth.clock.kind === 'exact') {
    const clock = createZiweiFlowClock({ ...birth, ...birth.clock }, timezone);
    const { wall } = await clock.read(refTs, false);
    civilWall = createUtcTimestamp(wall.year, wall.month - 1, wall.day);
    if (refTs >= birthTimestamp && wall.year >= 1 && wall.year <= 2500) {
      const birthCivilDate = getCivilDateTimeAtFixedOffset(new Date(birthTimestamp), usedChinaDstCorrection ? 9 : timezone);
      const mutagenTable = rules.mutagenSchool;
      const chart = readNatalAstrolabe(effectiveDate, effectiveTimeIndex, gender, rules, birthTimestamp);
      const { horoscope } = await readZiweiHoroscope(chart, clock, refTs, birthCivilDate, mutagenTable);
      yearly = horoscope.yearly;
      currentNominalAge = horoscope.age.nominalAge;
    }
  }
  const rawRefYear = new Date(civilWall).getUTCFullYear();
  const refYearlyGz = yearly && yearly.heavenlyStem + yearly.earthlyBranch;
  const refYear = [rawRefYear, rawRefYear - 1, rawRefYear + 1].find((year) => getYearSixtyCycle(year) === refYearlyGz) ?? rawRefYear;
  const birthYear = Number(effectiveDate.slice(0, 4));

  const lines: string[] = [];
  if (includeDecadal) {
    const decadalLine = [...palaces]
      .sort((a, b) => a.decadal.range[0] - b.decadal.range[0])
      .slice(0, 8)
      .map((p) => {
        const [start, end] = p.decadal.range;
        const isCurrent = currentNominalAge !== undefined && currentNominalAge >= start && currentNominalAge <= end;
        return `${p.name}${p.heavenlyStem}${p.earthlyBranch}(${start}-${end}${isCurrent ? '·当前' : ''})`;
      })
      .join('｜');
    lines.push(`大限：${decadalLine}`);
  }

  const scopeBirthYear = Number.isFinite(birthYear) ? birthYear : undefined;
  const yearRange = { minYear: 1900, maxYear: 2500 };
  // The shared scope parser expects a UTC+8 timestamp, so pass the local civil date in that clock.
  const civilAnchor = civilWall - BEIJING_OFFSET_MS;
  const civilScope = inferFortuneScope(question, rawRefYear, civilAnchor, scopeBirthYear, calcOptions?.timingMode, yearRange);
  if (civilScope.granularity === 'natal') return '';
  const palacesByBranch = new Map(palaces.map((palace) => [palace.earthlyBranch, palace]));
  const yearlyLine = annualYearsForCivilScope(civilScope, refYear, yearRange.maxYear).map((year) => {
    const ganZhi = getYearSixtyCycle(year);
    const stem = ganZhi[0] as HeavenlyStem;
    const branch = ganZhi[1];
    const targetPalace = palacesByBranch.get(branch as EarthlyBranch);
    const mutagens = getMutagensByStem(stem, data.basis.rules.mutagenSchool);
    const lu = mutagens[0] ?? '';
    const ji = mutagens[3] ?? '';
    const sihua = lu && ji ? `·禄${lu}/忌${ji}` : '';
    const palacePart = targetPalace ? `落${targetPalace.name}${branch}` : `落${branch}宫`;
    return `${year}${ganZhi}(${palacePart}${sihua})`;
  }).join('｜');
  lines.push(`流年：${yearlyLine}`);

  const subParts: string[] = [];
  const flowMonths = await formatRequestedFlowMonths(data, civilScope.months);
  if (flowMonths) lines.push(`参考流月：\n${flowMonths}`);
  if (civilScope.dates.length > 0) {
    const dayTokens = civilScope.dates.map((d) => `${d.month}/${d.day}${getGregorianDayGanZhi(d.year, d.month, d.day)}`);
    if (dayTokens.length > 8) {
      if (subParts.length > 0) {
        lines.push(subParts.join('；'));
        subParts.length = 0;
      }
      const rows: string[] = [];
      for (let i = 0; i < dayTokens.length; i += 8) {
        rows.push(dayTokens.slice(i, i + 8).join('｜'));
      }
      lines.push(`参考流日（共${dayTokens.length}天）：\n${rows.join('\n')}`);
    } else {
      subParts.push(`参考流日：${dayTokens.join('｜')}`);
    }
  }
  if (subParts.length > 0) {
    lines.push(subParts.join('；'));
  }

  return `【运限动态与流年四化（压平精要）】\n${lines.join('\n')}`;
}

type Data = Awaited<ReturnType<typeof calculateZiweiIndependentData>>;
function wantsFlyingTrace(rules: ZiweiEngineRules, options?: Options) {
  return options?.schools?.length ? options.schools.includes('feixing') : rules.mutagenSchool === 'default';
}

function traceForChart(data: ExactData, options?: Options) {
  const rules = data.basis.rules;
  return wantsFlyingTrace(rules, options) ? buildZiweiFlyingTrace(data.natal.palaces, rules.mutagenSchool) : undefined;
}

async function renderExact(data: ExactData, question: string, options?: Options, precomputedTrace?: ZiweiFlyingTrace, calcOptions?: ZiweiCalculationOptions, referenceTime?: string) {
  const scope = options?.scope ?? (data.reference ? 'full' : 'origin');
  if (scope !== 'origin' && !data.reference) throw new Error('选择运限层级必须提供参考时刻。');
  const selected = scope === 'origin' ? [] : scope === 'full' ? scopes : [scope];
  const palaces = data.natal.palaces;
  const palaceText = palaces.map((p) => {
    const opposite = palaces[(p.index + 6) % 12];
    const majorStr = p.majorStars.length
      ? p.majorStars.map((s) => formatZiweiStarLabel(s)).join('、')
      : `无（空宫，借对宫${opposite.name}${opposite.earthlyBranch}：${opposite.majorStars.map((s) => formatZiweiStarLabel(s)).join('、') || '无主星'}）`;
    const rings = [p.changsheng12 ? `长生${p.changsheng12}` : '', p.boshi12 ? `博士${p.boshi12}` : '', p.suiqian12 ? `岁前${p.suiqian12}` : '', p.jiangqian12 ? `将前${p.jiangqian12}` : ''].filter(Boolean).join('、');
    return `${p.name}（${p.heavenlyStem}${p.earthlyBranch}${p.isBodyPalace ? '，身宫' : ''}）：主星${majorStr}；辅星${p.minorStars.map((s) => `${s.name}${s.mutagen ? `·化${s.mutagen}` : ''}`).join('、') || '无'}；杂曜${p.adjectiveStars.map((s) => s.name).join('、') || '无'}${rings ? `；四圈［${rings}］` : ''}；大限${p.decadal.range.join('–')}岁`;
  }).join('\n');
  const mingPalace = palaces.find((p) => p.name === '命宫')!;
  const sanFangIndices = [mingPalace.index, (mingPalace.index + 4) % 12, (mingPalace.index + 8) % 12, (mingPalace.index + 6) % 12];
  const sanFangSummary = sanFangIndices.map((idx) => {
    const p = palaces[idx];
    const opp = palaces[(idx + 6) % 12];
    const majors = p.majorStars.length ? p.majorStars : opp.majorStars;
    const tag = p.majorStars.length ? '' : '（借对宫）';
    return `${p.name}${p.earthlyBranch}${tag}［${majors.map((s) => formatZiweiStarLabel(s)).join('、') || '无'}］`;
  }).join(' + ');
  const flyingText = formatNatalFlying(data.natal.palaces);
  const trace = precomputedTrace ?? traceForChart(data, options);
  const feixingHighlights = options?.schools?.includes('feixing') ? formatFeixingHighlights(data.natal.palaces) : '';
  const isDetailedFlow = Boolean(data.input.includeTimeline || options?.schools?.includes('zhongzhou'));
  const flowText = selected.map((key) => {
    const layer = data.reference!.layers[key];
    const label = key === 'decadal' ? layer.name : scopeLabels[key];
    const core = `${label}：${key === 'monthly' ? `${data.reference!.monthLabel}，` : ''}${layer.heavenlyStem}${layer.earthlyBranch}，宫位索引${layer.index}${layer.nominalAge === undefined ? '' : `，虚岁${layer.nominalAge}`}；四化禄权科忌依序为${layer.mutagen.join('、')}；${formatScopeMutagens(layer.mutagenPlacements)}`;
    if (!isDetailedFlow) return `${core}。`;
    return `${core}；十二宫序${layer.palaceNames.join('、')}；流曜${layer.stars?.map((stars, index) => stars.length ? `${data.natal.palaces[index].earthlyBranch}宫${stars.map((s) => s.name).join('、')}` : '').filter(Boolean).join('；') || '未列'}。`;
  }).join('\n');
  const threeTierOverlayText = data.reference?.layers
    ? formatThreeTierMutagenOverlay(
        buildThreeTierMutagenOverlay(
          data.natal.palaces,
          selected.includes('decadal') ? data.reference.layers.decadal.mutagenPlacements : undefined,
          selected.includes('yearly') ? data.reference.layers.yearly.mutagenPlacements : undefined,
        ),
      )
    : '';
  const flyingByScope = options?.schools?.includes('feixing') ? selected.map((key) => {
    const layer = data.reference!.layers[key];
    const keyCollisions = formatScopeFlyingHighlights(data.natal.palaces, scopeLabels[key], layer.palaceNames);
    return `【${scopeLabels[key]}宫名对应的本命宫干飞化】\n${scopeLabels[key]}重点引动（三方命财官迁→本命重点宫禄忌）：${keyCollisions}\n${formatScopeFlying(data.natal.palaces, layer.palaceNames)}`;
  }).join('\n\n') : '';
  const timelineText = [
    data.decadalTimeline
      ? `【十二大限】\n${data.decadalTimeline.map((step) => `${step.startAge}–${step.endAge}岁：${step.palaceName}（${step.heavenlyStem}${step.earthlyBranch}，宫位索引${step.index}），四化禄权科忌依序为${step.mutagens.join('、')}`).join('\n')}`
      : '',
    data.reference?.yearlyTimeline
      ? `【当前${data.reference.decadalPeriod.kind === 'childhood' ? '童限' : '大限十年'}流年时间线】\n${data.reference.yearlyTimeline.map((y) => `${y.solarYear}年（虚岁${y.age}${y.isReferenceInterval ? '，当前' : ''}）${y.ganZhi}〔${new Date(y.startTimestamp).toISOString()} 至 ${new Date(y.endTimestamp).toISOString()}，终点不含〕：流年命宫叠本命${y.natalPalaceName}（索引${y.index}），四化${y.mutagen.join('、')}`).join('\n')}`
      : '',
    data.reference?.monthlyTimeline
      ? `【${data.reference.monthlyTimeline.length === 12 ? '流年十二流月' : '流年含闰月的流月'}时间线】\n${data.reference.monthlyTimeline.map((m) => `${m.monthLabel}（${m.heavenlyStem}${m.earthlyBranch}）：流月命宫叠本命${m.natalPalaceName}（索引${m.index}）；${formatScopeMutagens(m.mutagenPlacements)}`).join('\n')}`
      : '',
  ].filter(Boolean).join('\n\n');
  const topic = options?.topic ?? 'life';
  const genderLabel = data.input.gender === 'male' ? '男' : data.input.gender === 'female' ? '女' : '';
  const digestLines = buildMethodSituationDigest('ziwei', data, question);
  const structureHighlights = buildZiweiStructureHighlights(data.natal.palaces);
  const sections = [`【紫微斗数】\n${genderLabel ? `性别：${genderLabel}；` : ''}出生瞬时 ${data.basis.utcDateTime}，出生地钟表 ${data.basis.localDateTime}，排盘钟表 ${data.basis.correctedLocalDateTime}；安星日 ${data.basis.effectiveDate}、时辰索引 ${data.basis.effectiveTimeIndex}。\n命宫${data.natal.soulBranch}，身宫${data.natal.bodyBranch}，命主${data.natal.soul}，身主${data.natal.body}，${data.natal.fiveElementsClass}；${data.natal.chineseDate}。\n命宫三方四正（命/财/官/迁）：${sanFangSummary}。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【计算口径】\n${formatZiweiRulesSummary(data.basis.rules)}。`,
    `【本命十二宫】\n${palaceText}`, `【本命宫干四化】\n${flyingText}`,
    structureHighlights ? `【空宫借星、夹宫与核心自化核验】\n${structureHighlights}` : '',
    feixingHighlights ? `【飞星关键脉络（离心自化/对宫/集禄集忌）】\n${feixingHighlights}` : '',
    `【本命格局】\n${formatZiweiPatterns(data.natal.patterns)}`,
    `【格局叠合与成败制衡关系】\n${formatZiweiPatternRelations(data.natal.palaces, data.natal.patterns)}`,
    await buildCompactZiweiFortuneBlock(data, question, scope === 'origin' || scope === 'full' || scope === 'decadal', calcOptions, referenceTime),
    data.dailyRange && data.dailySamples ? formatZiweiDailyRangeBlock(data.dailyRange, data.dailySamples) : '',
    timelineText, flowText ? `【运限】\n参考当地 ${data.reference!.localDateTime}（UTC${data.reference!.timezone >= 0 ? '+' : ''}${data.reference!.timezone}）；${flowText}` : '',
    threeTierOverlayText ? `【三代四化叠宫引动（本命×大限×流年）】\n${threeTierOverlayText}` : '',
    flyingByScope ? `【运限宫名映射说明】\n${copy.guidance.flyingByScope}\n\n${flyingByScope}` : '',
    `【主题】\n${topicLabels[topic]}；优先核对${topicFocus[topic]}。${copy.guidance.exactTopic}`,
    formatSchoolAlgorithmSection(evaluateZiweiSchoolAlgorithms(data, options?.schools)),
    options?.schools?.length ? `【解读口径】\n${options.schools.map((school) => schoolTasks[school]).join('\n')}` : '',
    options?.includeClassics
      ? formatClassicExcerpts(
          selectZiweiClassicsForPalaces(data.natal.palaces, { topic, schools: options?.schools }),
          '典籍片段',
          { showEmptyNote: true },
        )
      : '',
    // 命录 extracts a chart excerpt by omitting the limitations block.
    `【限制】\n${data.limitations.join('\n')}${trace ? `\n【本命飞星四化闭环】\n${formatZiweiFlyingTrace(trace)}` : ''}`, `【问题】\n${question}`];
  const text = formatSections(sections.map((body) => ({ lines: [body] })));
  return { text };
}
export async function renderZiweiIndependentData(data: Data, question: string, options?: Options, trace?: ZiweiFlyingTrace, calcOptions?: ZiweiCalculationOptions, referenceTime?: string) {
  if (!('unknown' in data)) {
    if (options?.candidateIndex !== undefined) throw new Error('精确出生不接受候选索引。');
    return renderExact(data, question, options, trace, calcOptions, referenceTime);
  }
  const { unknown } = data, selected = options?.candidateIndex;
  if (selected !== undefined) {
    const candidate = unknown.candidates[selected];
    if (!candidate) throw new Error('紫微出生候选索引超出范围。');
    const details = await renderExact(candidate.chart, question, options, trace, calcOptions, referenceTime);
    const text = `【出生候选 ${selected}】\n范围 UTC ${new Date(candidate.startTimestamp).toISOString()} 至 ${new Date(candidate.endTimestamp).toISOString()}（终点不含）。以下出生时刻是该候选首秒的计算样本，不是已核实的出生瞬时。\n\n${details.text}`;
    return { text };
  }
  const scope = options?.scope ?? (data.input.referenceTime ? 'full' : 'origin');
  if (scope !== 'origin' && !data.input.referenceTime) throw new Error('选择运限层级必须提供参考时刻。');
  const levels = scope === 'origin' ? [] : scope === 'full' ? scopes : [scope];
  const rows = unknown.candidates.map((candidate, index) => {
    const chart = candidate.chart, natal = chart.natal;
    const palaces = natal.palaces.map((p) => `${p.name}${p.earthlyBranch}：${p.majorStars.map((star) => `${star.name}${star.mutagen ? `化${star.mutagen}` : ''}`).join('、') || '无主星'}`).join('；');
    const flows = levels.map((level) => { const item = chart.reference!.layers[level]; return `${scopeLabels[level]}${item.heavenlyStem}${item.earthlyBranch}，${natal.palaces[item.index]?.name ?? `第${item.index + 1}宫`}，${formatScopeMutagens(item.mutagenPlacements)}`; }).join('；');
    return `候选 ${index}：UTC ${new Date(candidate.startTimestamp).toISOString()} 至 ${new Date(candidate.endTimestamp).toISOString()}（不含终点），当地 UTC${candidate.timezone >= 0 ? '+' : ''}${candidate.timezone}；命宫${natal.soulBranch}、身宫${natal.bodyBranch}、${natal.fiveElementsClass}。\n${palaces}${flows ? `\n运限：${flows}` : ''}`;
  });
  const topic = options?.topic ?? 'life', schoolText = options?.schools?.map((school) => schoolTasks[school]).join('\n');
  const rules = unknown.candidates[0].chart.basis.rules;
  const genderLabel = data.input.gender === 'male' ? '男' : data.input.gender === 'female' ? '女' : '';
  const sections = [`【紫微出生时段候选】\n${genderLabel ? `性别：${genderLabel}；` : ''}当地日 ${unknown.source.solarDate}；${unknown.source.shichen ? `指定民用时辰索引 ${unknown.source.shichen.index}（${unknown.source.shichen.startHour}:00 至 ${unknown.source.shichen.endHour}:00，不含终点）` : '出生时辰未知'}；${'timeZoneId' in unknown.source ? `时区 ${unknown.source.timeZoneId}` : `时区 UTC${unknown.source.timezone}`}；${'requiredTimezone' in unknown.source ? `只保留 UTC${unknown.source.requiredTimezone}；` : ''}排除 ${unknown.source.excludedSeconds} 秒；共 ${unknown.candidates.length} 个连续候选。${unknown.limitation}`,
    `【计算口径】\n${formatZiweiRulesSummary(rules)}；${data.input.birth.timeStandard === 'true-solar' ? `按经度 ${data.input.birth.longitude}° 校正真太阳时` : '采用当地民用时间'}。`,
    `【候选取值】\n命宫：${unknown.possible.soulBranch.join('、')}；身宫：${unknown.possible.bodyBranch.join('、')}；五行局：${unknown.possible.fiveElementsClass.join('、')}。`,
    `【候选盘】\n${rows.join('\n\n')}\n${copy.guidance.rangeData}`,
    `【主题】\n${topicLabels[topic]}；优先核对${topicFocus[topic]}。${copy.guidance.rangeTopic}`,
    schoolText ? `【解读口径】\n${schoolText}${options?.schools?.includes('feixing') && levels.length ? `\n${copy.guidance.rangeFlying}` : ''}` : '',
    options?.includeClassics
      ? formatClassicExcerpts(
          dedupeExcerpts(
            unknown.candidates.flatMap((candidate) =>
              selectZiweiClassicsForPalaces(candidate.chart.natal.palaces, {
                topic,
                schools: options?.schools,
                isUnknownTime: true,
              }),
            ),
          ).slice(0, 8),
          '典籍片段',
          { showEmptyNote: true, emptyNote: copy.guidance.rangeClassicsEmpty },
        )
      : '',
    `【限制】\n${[...new Set(unknown.candidates.flatMap((candidate) => candidate.chart.limitations))].join('\n')}`, `【问题】\n${question}`];
  const text = formatSections(sections.map((body) => ({ lines: [body] })));
  return { text };
}
function getZiweiPreviewFields(data: Data, options?: Options) {
  const chart = 'unknown' in data
    ? (options?.candidateIndex === undefined ? undefined : data.unknown.candidates[options.candidateIndex]?.chart)
    : data;
  const flyingTrace = chart ? traceForChart(chart, options) : undefined;
  return { brightnessMetadata: structuredClone(STAR_BRIGHTNESS_METADATA), ...(flyingTrace ? { flyingTrace } : {}) };
}

export async function ziweiIndependent(input: Input, savedCurrentTime?: string, calcOptions?: ZiweiCalculationOptions) {
  const data = await calculateZiweiIndependentData(input, undefined, undefined, savedCurrentTime);
  const lines = 'unknown' in data ? [`候选时段：${data.unknown.candidates.length}`, `命宫候选：${data.unknown.possible.soulBranch.join('、')}`] : [`命宫：${data.natal.soulBranch}`, `身宫：${data.natal.bodyBranch}`, data.natal.fiveElementsClass];
  const fields = getZiweiPreviewFields(data, input.prompt);
  // 命录嵌入 data 本体，独立预览元数据留在外层。
  return { data, ...fields, summary: { title: '紫微斗数', lines }, prompt: await renderZiweiIndependentData(data, input.question, input.prompt, fields.flyingTrace, calcOptions, input.currentTime ?? savedCurrentTime) };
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

export async function promptForSavedZiweiIndependent(data: unknown, source: Source, question: string, options?: Options, savedCurrentTime?: string, referenceTime = savedCurrentTime, timingMode?: FortuneTimingMode) {
  const mismatch = () => new DomainError('REPROMPT_SNAPSHOT_TAMPERED', '紫微盘面与出生资料或运限时刻不一致。', { path: 'result.data' });
  const savedRange = isZiweiRecord(data) && isZiweiRecord(data.unknown) ? data.unknown : undefined;
  const savedCandidates = savedRange?.candidates;
  if (savedRange && (!Array.isArray(savedCandidates) || !savedCandidates.length || !savedCandidates.every(isSavedZiweiCandidate))) {
    throw mismatch();
  }
  const savedCharts: unknown[] = Array.isArray(savedCandidates) ? savedCandidates.map((candidate) => candidate.chart) : [data];
  if (!savedCharts.every(hasSavedZiweiPalaces)) throw mismatch();
  const expected = await calculateZiweiIndependentData(source, undefined, undefined, savedCurrentTime);
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  if (!sameJsonValue(data, expected)) throw mismatch();
  return renderZiweiIndependentData(expected, question, options ?? fallback, undefined, { timingMode }, referenceTime);
}
