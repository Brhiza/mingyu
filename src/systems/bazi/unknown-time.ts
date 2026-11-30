import { SolarTime } from 'tyme4ts';
import type { StaticDatasetLoader } from '../../static-data';
import { birthTimezoneMinutes, civilShichenHours, isBaziBirthRangeDuration, lunarToCivilDate, resolveBirthCivilDay } from '../birth-time';
import { getDivinationTime } from '../calendar';
import { createTimezoneOffsetReader, getCivilDateTimeAtFixedOffset, type CivilDateTimeParts } from '../huangji/civil-time';
import { buildPillarFact, buildPillarFacts, resolveBaziDayHour, resolveBaziTermTimestamp, resolveBaziYearGanZhi, type BaziRules, type PillarNames } from './pillars';
import { getMonthCommanderAt, termTimestamp } from './season';
import { buildNatalFacts } from './natal-facts';
import { buildDayMasterStrength } from './strength';
import { detectBaziSpecialPatterns } from './special-patterns';
import { buildOrdinaryPattern, summarizePattern } from './pattern';
import { buildTransformation } from './transformation';
import { buildQuzhi } from './quzhi';
import { buildCongEr } from './conger';
import { buildExtremePattern } from './extreme';
import { buildUsefulBaseline } from './useful-baseline';
import { buildClimateCandidates, ensureClimateRulesLoaded } from './climate';
import { resolveClimate } from './climate-decision';
import { buildUsefulStrategy } from './useful-strategy';
import { determineUsefulGod } from './useful-god';
import { buildPatternEvidence } from './pattern-evidence';
import { calculateBaziShensha } from './shensha';
import { resolveBaziRules } from '../defaults';
import { calculateDecadalTimeline, chinaTimestamp, shiftCivilYears } from '../luck';

export interface UnknownBaziBirth {
  year: number; month: number; day: number;
  calendar?: 'solar' | 'lunar'; leapMonth?: boolean;
  timezone?: number; timeZoneId?: string; applyChinaDst?: boolean;
  timeStandard?: 'civil' | 'true-solar'; longitude?: number;
  shichenIndex?: number;
  /** 内部使用的整秒半开窗口；有窗口时不限制在同一当地日。 */
  range?: { startTimestamp: number; endTimestamp: number };
}
const HOUR = 3_600_000;
const keys = ['year', 'month', 'day', 'hour'] as const;
const dateKey = (p: Pick<CivilDateTimeParts, 'year' | 'month' | 'day'>) => `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;

/** 逐段定位四柱边界，供只需年日支与需要完整盘面的调用方共用。 */
export async function resolveUnknownBaziSegments(birth: UnknownBaziBirth, rules = resolveBaziRules()) {
  if (!Number.isInteger(birth.year) || birth.year < 1900 || birth.year > 2100) throw new Error('出生年份须在 1900 至 2100 之间。');
  if (birth.shichenIndex !== undefined && (!Number.isInteger(birth.shichenIndex) || birth.shichenIndex < 0 || birth.shichenIndex > 12)) throw new Error('出生时辰索引须在 0 至 12 之间。');
  if (!['solar', 'lunar'].includes(birth.calendar ?? 'solar')) throw new Error('出生历法须为公历或农历。');
  if (birth.calendar !== 'lunar' && birth.leapMonth !== undefined) throw new Error('只有农历可指定闰月。');
  if (!['civil', 'true-solar'].includes(birth.timeStandard ?? 'civil')) throw new Error('未知出生时间标准。');
  if (birth.timeStandard === 'true-solar' ? birth.longitude === undefined : birth.longitude !== undefined) throw new Error('真太阳时必须提供经度；民用时间不接受经度。');
  if (birth.longitude !== undefined && (!Number.isFinite(birth.longitude) || birth.longitude < -180 || birth.longitude > 180)) throw new Error('经度须在 -180 至 180 度之间。');
  if (birth.range && (birth.shichenIndex !== undefined || birth.calendar === 'lunar' || birth.leapMonth !== undefined || (birth.timeZoneId !== undefined && birth.timezone !== undefined))) throw new Error('出生范围不能同时指定农历、时辰或固定偏移与 IANA 时区。');
  if (birth.range && (!Number.isSafeInteger(birth.range.startTimestamp) || !Number.isSafeInteger(birth.range.endTimestamp) || birth.range.startTimestamp % 1000 !== 0 || birth.range.endTimestamp % 1000 !== 0 || birth.range.endTimestamp <= birth.range.startTimestamp || !isBaziBirthRangeDuration(birth.range.endTimestamp - birth.range.startTimestamp, birth.timeStandard))) throw new Error('出生范围须为整秒、起点在前且不超过两小时的半开区间。');
  let date = { year: birth.year, month: birth.month, day: birth.day };
  if (birth.calendar === 'lunar') {
    if (!Number.isInteger(birth.month) || birth.month < 1 || birth.month > 12) throw new Error('农历月份须在 1 至 12 之间。');
    date = lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth);
  }
  const zone = birth.timeZoneId?.trim();
  if (birth.timeZoneId !== undefined && !zone) throw new Error('IANA 时区名不能为空。');
  const timezone = birthTimezoneMinutes(birth.timezone ?? 8) / 60;
  const window = birth.range ? undefined : resolveBirthCivilDay(date, birth);
  const start = birth.range?.startTimestamp ?? window!.startUtcMs;
  const end = birth.range?.endTimestamp ?? window!.endUtcMs;
  if (end <= start || end - start > 49 * HOUR) throw new Error('无法确定当地出生日期的完整时间范围。');
  const readOffset = zone ? createTimezoneOffsetReader(zone) : () => timezone;
  const offsetAt = window?.offsetAt ?? ((timestamp: number) => birthTimezoneMinutes(readOffset(timestamp)) / 60);
  const civilOffsetAt = window?.civilOffsetAt ?? offsetAt;
  const solarTime = birth.timeStandard === 'true-solar' ? (await import('../astronomy/true-solar')).trueSolarTime : undefined;
  if (birth.range && solarTime && end - start > 7_200_000
    && solarTime(new Date(end), birth.longitude!).effectiveTimestamp - solarTime(new Date(start), birth.longitude!).effectiveTimestamp > 7_200_000) {
    throw new Error('出生范围换算为真太阳时后不得超过两小时。');
  }
  let cachedCommander: ReturnType<typeof getMonthCommanderAt> | undefined;
  const commanderAt = (timestamp: number) => {
    if (!cachedCommander || timestamp < cachedCommander.startTimestamp || timestamp >= cachedCommander.endTimestamp) cachedCommander = getMonthCommanderAt(timestamp, rules.commanderMode);
    return cachedCommander;
  };
  let cachedTerm: { name: string; start: number; end: number } | undefined;
  const termAt = (timestamp: number) => {
    if (!cachedTerm || timestamp < cachedTerm.start || timestamp >= cachedTerm.end) {
      const p = getCivilDateTimeAtFixedOffset(new Date(timestamp), 8);
      const term = SolarTime.fromYmdHms(p.year, p.month, p.day, p.hour, p.minute, p.second).getTerm();
      cachedTerm = { name: term.getName(), start: termTimestamp(term), end: termTimestamp(term.next(1)) };
    }
    return cachedTerm.name;
  };
  // 年月只在交节时变化，日时只在当地钟表整点变化；避免每分钟重复计算历表。
  const termPillars = new Map<string, Pick<PillarNames, 'year' | 'month'>>();
  const hourPillars = new Map<string, Pick<PillarNames, 'day' | 'hour'>>();
  const target = dateKey(date);
  const { startHour: windowStart, endHour: windowEnd } = civilShichenHours(birth.shichenIndex);
  const at = (timestamp: number) => {
    const offset = offsetAt(timestamp);
    const civilOffset = civilOffsetAt(timestamp);
    const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), civilOffset);
    if (birth.range && (local.year < 1900 || local.year > 2100)) throw new Error('出生范围的当地年份须在 1900 至 2100 之间。');
    if (!birth.range && (dateKey(local) !== target || local.hour < windowStart || local.hour >= windowEnd || (zone && birth.timezone !== undefined && offset !== timezone))) return { key: 'excluded', local };
    const termTimestamp = resolveBaziTermTimestamp(timestamp, rules.solarTermMode);
    const monthCommander = commanderAt(termTimestamp);
    const currentJieqi = termAt(termTimestamp);
    const lunarYearKey = rules.yearBoundary === 'lunar-new-year'
      ? dateKey(getCivilDateTimeAtFixedOffset(new Date(termTimestamp), 8))
      : '';
    const termKey = `${monthCommander.previousJie.timestamp}:${currentJieqi}:${lunarYearKey}`;
    let actual = termPillars.get(termKey);
    if (!actual) {
      const ganzhi = getDivinationTime(new Date(termTimestamp)).ganzhi;
      actual = { year: resolveBaziYearGanZhi(termTimestamp, ganzhi.year, rules.yearBoundary), month: ganzhi.month };
      termPillars.set(termKey, actual);
    }
    const corrected = solarTime ? solarTime(new Date(timestamp), birth.longitude!).effectiveTimestamp + (480 - birthTimezoneMinutes(offset)) * 60_000 : timestamp;
    const wall = getCivilDateTimeAtFixedOffset(new Date(corrected), offset);
    const hourKey = `${wall.year}:${wall.month}:${wall.day}:${wall.hour}`;
    let apparent = hourPillars.get(hourKey);
    if (!apparent) {
      apparent = resolveBaziDayHour(wall, rules);
      hourPillars.set(hourKey, apparent);
    }
    const names: PillarNames = { ...apparent, ...actual };
    return { key: `${civilOffset}:${keys.map((key) => names[key]).join(':')}:${monthCommander.startTimestamp}:${currentJieqi}`, timezone: civilOffset, local, names, monthCommander, currentJieqi };
  };
  const states: Array<{ startTimestamp: number; endTimestamp: number; endExclusive: true; timezone: number; localStart: CivilDateTimeParts; names: PillarNames; monthCommander: ReturnType<typeof getMonthCommanderAt>; currentJieqi: string }> = [];
  let excludedSeconds = 0, segmentStart = start, state = at(start);
  const close = (boundary: number) => {
    if (state.names && state.monthCommander) {
      states.push({ startTimestamp: segmentStart, endTimestamp: boundary, endExclusive: true, timezone: state.timezone,
        localStart: state.local, names: state.names, monthCommander: state.monthCommander, currentJieqi: state.currentJieqi! });
    } else excludedSeconds += (boundary - segmentStart) / 1000;
  };
  // 四柱和时区分界最多按分钟发现，再以二分法精确到首个变化秒。
  for (let probe = Math.min(start + 60_000, end - 1000); ; probe = Math.min(probe + 60_000, end - 1000)) {
    let next = at(probe);
    while (next.key !== state.key) {
      let left = segmentStart / 1000, right = probe / 1000;
      while (right - left > 1) {
        const middle = Math.floor((left + right) / 2);
        if (at(middle * 1000).key === state.key) left = middle; else right = middle;
      }
      const boundary = right * 1000;
      close(boundary); segmentStart = boundary; state = at(boundary); next = at(probe);
    }
    if (probe === end - 1000) break;
  }
  close(end);
  if (!states.length) throw new Error('指定当地日、时辰或时区偏移没有有效候选时刻。');
  const source = { solarDate: dateKey(date), startTimestamp: start, endTimestamp: end, endExclusive: true, ...(birth.shichenIndex !== undefined ? { shichen: { index: birth.shichenIndex, startHour: windowStart, endHour: windowEnd, clock: 'civil' as const } } : {}), ...(zone ? { timeZoneId: zone } : { timezone }), ...(zone && birth.timezone !== undefined ? { requiredTimezone: timezone } : {}), excludedSeconds };
  return { source, states };
}

function resolveEndpointDecadal(
  timestamp: number,
  gender: 'male' | 'female',
  yearStem: string,
  monthPillar: string,
  fortuneRule: BaziRules['fortuneRule'],
) {
  const base = calculateDecadalTimeline(timestamp, gender, { yearStem, monthPillar });
  if (fortuneRule !== 'round-day') return base;
  const roundedDays = Math.round(Math.abs(base.term.timestamp - timestamp) / 86_400_000);
  const years = Math.floor(roundedDays / 3);
  const months = (roundedDays % 3) * 4;
  const totalMonths = base.birth.month - 1 + years * 12 + months;
  const firstYear = base.birth.year + Math.floor(totalMonths / 12);
  const firstMonth = (totalMonths % 12) + 1;
  const leap = firstYear % 4 === 0 && (firstYear % 100 !== 0 || firstYear % 400 === 0);
  const lastDay = firstMonth === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(firstMonth) ? 30 : 31;
  const first = { ...base.birth, year: firstYear, month: firstMonth, day: Math.min(base.birth.day, lastDay) };
  const firstTimestamp = chinaTimestamp(first);
  return {
    ...base,
    startAge: { years, months, days: 0, hours: 0, minutes: 0 },
    firstTimestamp,
    cycles: base.cycles.map((cycle, index) => ({
      ...cycle,
      startTimestamp: chinaTimestamp(shiftCivilYears(first, index * 10)),
      endTimestamp: chinaTimestamp(shiftCivilYears(first, (index + 1) * 10)),
    })),
  };
}

function ageScore(age: { years: number; months: number; days: number; hours: number; minutes: number }) {
  return (((age.years * 12 + age.months) * 30 + age.days) * 24 + age.hours) * 60 + age.minutes;
}

export function computeApproximateFortune(
  segments: ReadonlyArray<{ startTimestamp: number; endTimestamp: number; pillars: ReturnType<typeof buildPillarFacts> }>,
  gender: 'male' | 'female' | undefined,
  rules: Pick<BaziRules, 'fortuneRule' | 'earthRule'>,
) {
  if (!gender || !segments.length) return undefined;
  const firstPillar = segments[0]!.pillars;
  const sameYearAndMonth = segments.every(
    (seg) => seg.pillars.year.ganZhi === firstPillar.year.ganZhi && seg.pillars.month.ganZhi === firstPillar.month.ganZhi,
  );
  if (!sameYearAndMonth) return undefined;
  const firstTs = segments[0]!.startTimestamp;
  const lastTs = Math.max(firstTs, segments[segments.length - 1]!.endTimestamp - 1000);
  const startTimeline = resolveEndpointDecadal(firstTs, gender, firstPillar.year.gan, firstPillar.month.ganZhi, rules.fortuneRule);
  const endTimeline = lastTs === firstTs
    ? startTimeline
    : resolveEndpointDecadal(lastTs, gender, firstPillar.year.gan, firstPillar.month.ganZhi, rules.fortuneRule);
  const minStartAge = ageScore(startTimeline.startAge) <= ageScore(endTimeline.startAge)
    ? startTimeline.startAge
    : endTimeline.startAge;
  const maxStartAge = ageScore(startTimeline.startAge) >= ageScore(endTimeline.startAge)
    ? startTimeline.startAge
    : endTimeline.startAge;
  const commonDayGan = segments.every((seg) => seg.pillars.day.gan === firstPillar.day.gan)
    ? firstPillar.day.gan
    : undefined;
  return {
    direction: startTimeline.direction,
    minStartAge,
    maxStartAge,
    commonDayGan: commonDayGan ?? null,
    cycles: startTimeline.cycles.map((cycle, index) => ({
      index: cycle.index,
      ganZhi: cycle.ganZhi,
      startTimestamp: Math.min(cycle.startTimestamp, endTimeline.cycles[index]!.startTimestamp),
      endTimestamp: Math.max(cycle.endTimestamp, endTimeline.cycles[index]!.endTimestamp),
      ...(commonDayGan ? { pillar: buildPillarFact(cycle.ganZhi, commonDayGan, false, rules.earthRule) } : {}),
    })),
    limitation: '按候选时段首尾估算起运岁数区间，未定精确交运时刻；十二步大运干支仅依赖年干与月柱。',
  };
}

export async function calculateUnknownBaziTime(birth: UnknownBaziBirth, gender?: 'male' | 'female', staticDataset?: StaticDatasetLoader, rules = resolveBaziRules(), prepared?: Awaited<ReturnType<typeof resolveUnknownBaziSegments>>) {
  const { source, states } = prepared ?? await resolveUnknownBaziSegments(birth, rules);
  const climateRules = await ensureClimateRulesLoaded(staticDataset);
  const segments = states.map((state) => {
    const pillars = buildPillarFacts(state.names, rules.earthRule);
    const strength = buildDayMasterStrength(pillars, state.monthCommander.stem);
    const ordinaryPattern = buildOrdinaryPattern(pillars, state.monthCommander.stem);
    const transformation = buildTransformation(pillars, strength), quzhi = buildQuzhi(pillars);
    const conger = buildCongEr(pillars, strength, state.monthCommander.stem);
    const extreme = buildExtremePattern(pillars, strength, state.monthCommander.stem, quzhi, conger);
    const patternOverview = summarizePattern(ordinaryPattern, transformation, quzhi, conger, extreme, rules.patternMode,
      rules.patternMode === 'special-first' ? detectBaziSpecialPatterns(pillars, strength) : undefined);
    const patternEvidence = buildPatternEvidence(pillars, patternOverview, state.monthCommander.stem, strength.status);
    const usefulBaseline = buildUsefulBaseline(pillars, strength, patternOverview, transformation);
    const climate = buildClimateCandidates(pillars, strength, patternOverview, state.currentJieqi, climateRules);
    const climateDecision = resolveClimate(climate.candidates, usefulBaseline);
    const usefulStrategy = buildUsefulStrategy(pillars, strength, patternOverview, state.monthCommander.stem, climateDecision);
    const usefulGod = determineUsefulGod({ pillars, strength, patternOverview, transformation, patternEvidence, climate, climateDecision, monthCommander: state.monthCommander });
    return { startTimestamp: state.startTimestamp, endTimestamp: state.endTimestamp, endExclusive: state.endExclusive, timezone: state.timezone, localStart: state.localStart, pillars, natalFacts: buildNatalFacts(pillars, state.monthCommander.stem), shensha: calculateBaziShensha(pillars, gender, undefined, rules), strength, ordinaryPattern, transformation, quzhi, conger, extreme, patternOverview, patternEvidence, usefulBaseline, climate, climateDecision, usefulStrategy, usefulGod, monthCommander: state.monthCommander };
  });
  const possible = Object.fromEntries(keys.map((key) => [key, [...new Set(segments.map((segment) => segment.pillars[key].ganZhi))]])) as Record<typeof keys[number], string[]>;
  const common = Object.fromEntries(keys.map((key) => [key, possible[key].length === 1 ? possible[key][0] : null])) as Record<typeof keys[number], string | null>;
  const possibleMonthCommanders = [...new Set(segments.map((segment) => segment.monthCommander.stem))];
  const possibleStrengths = [...new Set(segments.map((segment) => segment.strength.status))];
  const possibleOrdinaryPatterns = [...new Set(segments.map((segment) => segment.ordinaryPattern.candidate))];
  const approximateFortune = computeApproximateFortune(segments, gender, rules);
  return { input: birth, possibleStrengths, commonStrength: possibleStrengths.length === 1 ? possibleStrengths[0] : null, possibleOrdinaryPatterns, commonOrdinaryPattern: possibleOrdinaryPatterns.length === 1 ? possibleOrdinaryPatterns[0] : null, source, common, possible, possibleMonthCommanders, commonMonthCommander: possibleMonthCommanders.length === 1 ? possibleMonthCommanders[0] : null, segments,
    ...(approximateFortune ? { approximateFortune } : {}),
    limitation: '只比较所列实际时段的四柱与基础事实；起运时刻及依赖具体出生秒的分析仍须明确候选时刻。' };
}

/** 出生整秒范围复用未知时辰分段规则，允许跨当地日与夏令时。 */
export async function calculateBaziTimeRange(input: { startTimestamp: number; endTimestamp: number; timezone?: number; timeZoneId?: string; timeStandard?: 'civil' | 'true-solar'; longitude?: number }, gender?: 'male' | 'female', staticDataset?: StaticDatasetLoader, rules = resolveBaziRules()) {
  if (!Number.isSafeInteger(input.startTimestamp) || !Number.isSafeInteger(input.endTimestamp) || input.startTimestamp % 1000 !== 0 || input.endTimestamp % 1000 !== 0 || input.endTimestamp <= input.startTimestamp || !isBaziBirthRangeDuration(input.endTimestamp - input.startTimestamp, input.timeStandard)) throw new Error('出生范围须为整秒、起点在前且不超过两小时的半开区间。');
  if (input.timeZoneId !== undefined && input.timezone !== undefined) throw new Error('出生范围只能选择固定偏移或 IANA 时区。');
  const offsetAt = input.timeZoneId ? createTimezoneOffsetReader(input.timeZoneId) : () => input.timezone ?? 8;
  const offset = offsetAt(input.startTimestamp);
  const local = getCivilDateTimeAtFixedOffset(new Date(input.startTimestamp), offset);
  const lastLocal = getCivilDateTimeAtFixedOffset(new Date(input.endTimestamp - 1000), offsetAt(input.endTimestamp - 1000));
  if (local.year < 1900 || local.year > 2100 || lastLocal.year < 1900 || lastLocal.year > 2100) throw new Error('出生范围当地年份须在 1900 至 2100 之间。');
  return calculateUnknownBaziTime({ year: local.year, month: local.month, day: local.day,
    ...(input.timeZoneId !== undefined ? { timeZoneId: input.timeZoneId } : input.timezone !== undefined ? { timezone: input.timezone } : {}),
    ...(input.timeStandard !== undefined ? { timeStandard: input.timeStandard } : {}), ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
    range: { startTimestamp: input.startTimestamp, endTimestamp: input.endTimestamp } }, gender, staticDataset, rules);
}
