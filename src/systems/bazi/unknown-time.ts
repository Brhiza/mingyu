import { inputError } from '../../core/domain-error-base';
import { pillarPositions as keys } from './pillar-labels';
import type { StaticDatasetLoader } from '../../data/loaders/static-data';
import { applyBirthSolarCorrection, birthTimezoneMinutes, civilShichenHours, isBaziBirthRangeDuration, lunarToCivilDate, normalizeChinaHistoricalDstOffset, resolveBirthCivilDay } from '../birth-time';
import { getSolarTermBoundaries, getSolarTermPillarsAt } from '../calendar';
import { createTimezoneOffsetReader, formatCivilDate, getCivilDateTimeAtFixedOffset, type CivilDateTimeParts } from '../shared/civil-time';
import { scanDiscreteTimeSegments } from '../shared/time-segments';
import { buildPillarFact, resolveBaziDayHour, resolveBaziTermTimestamp, resolveBaziYearGanZhi, type BaziPillar, type BaziRules, type PillarName, type PillarNames } from './pillars';
import { getMonthCommanderAt } from './season';
import { buildNatalFacts } from './natal-facts';
import { ensureClimateRulesLoaded } from './climate';
import { buildNatalDirections, buildNatalPatterns } from './natal-analysis';
import { determineUsefulGod } from './useful-god';
import { buildPatternEvidence } from './pattern-evidence';
import { calculateBaziShensha } from './shensha';
import { resolveBaziRules } from '../defaults';
import { sampleDecadalTimelines } from '../luck';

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
const dateKey = (p: Pick<CivilDateTimeParts, 'year' | 'month' | 'day'>) => formatCivilDate(p);

/** 逐段定位四柱边界，供只需年日支与需要完整盘面的调用方共用。 */
export async function resolveUnknownBaziSegments(birth: UnknownBaziBirth, rules = resolveBaziRules()) {
  if (!Number.isInteger(birth.year) || birth.year < 1900 || birth.year > 2100) throw inputError('出生年份须在 1900 至 2100 之间。');
  if (birth.shichenIndex !== undefined && (!Number.isInteger(birth.shichenIndex) || birth.shichenIndex < 0 || birth.shichenIndex > 12)) throw inputError('出生时辰索引须在 0 至 12 之间。');
  if (!['solar', 'lunar'].includes(birth.calendar ?? 'solar')) throw inputError('出生历法须为公历或农历。');
  if (birth.calendar !== 'lunar' && birth.leapMonth !== undefined) throw inputError('只有农历可指定闰月。');
  if (!['civil', 'true-solar'].includes(birth.timeStandard ?? 'civil')) throw inputError('未知出生时间标准。');
  if (birth.timeStandard === 'true-solar' ? birth.longitude === undefined : birth.longitude !== undefined) throw inputError('真太阳时必须提供经度；民用时间不接受经度。');
  if (birth.longitude !== undefined && (!Number.isFinite(birth.longitude) || birth.longitude < -180 || birth.longitude > 180)) throw inputError('经度须在 -180 至 180 度之间。');
  if (birth.range && (birth.shichenIndex !== undefined || birth.calendar === 'lunar' || birth.leapMonth !== undefined || (birth.timeZoneId !== undefined && birth.timezone !== undefined))) throw inputError('出生范围不能同时指定农历、时辰或固定偏移与 IANA 时区。');
  if (birth.range && (!Number.isSafeInteger(birth.range.startTimestamp) || !Number.isSafeInteger(birth.range.endTimestamp) || birth.range.startTimestamp % 1000 !== 0 || birth.range.endTimestamp % 1000 !== 0 || birth.range.endTimestamp <= birth.range.startTimestamp || !isBaziBirthRangeDuration(birth.range.endTimestamp - birth.range.startTimestamp, birth.timeStandard))) throw inputError('出生范围须为整秒、起点在前且不超过两小时的半开区间。');
  let date = { year: birth.year, month: birth.month, day: birth.day };
  if (birth.calendar === 'lunar') {
    if (!Number.isInteger(birth.month) || birth.month < 1 || birth.month > 12) throw inputError('农历月份须在 1 至 12 之间。');
    date = lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth);
  }
  const zone = birth.timeZoneId?.trim();
  if (birth.timeZoneId !== undefined && !zone) throw inputError('IANA 时区名不能为空。');
  const timezone = birthTimezoneMinutes(birth.timezone ?? 8) / 60;
  const window = birth.range ? undefined : resolveBirthCivilDay(date, birth);
  const start = birth.range?.startTimestamp ?? window!.startUtcMs;
  const end = birth.range?.endTimestamp ?? window!.endUtcMs;
  if (end <= start || end - start > 49 * HOUR) throw inputError('无法确定当地出生日期的完整时间范围。');
  const readOffset = zone ? createTimezoneOffsetReader(zone) : () => timezone;
  const offsetAt = window?.offsetAt ?? ((timestamp: number) => normalizeChinaHistoricalDstOffset(zone, readOffset(timestamp), timestamp));
  const civilOffsetAt = window?.civilOffsetAt ?? readOffset;
  const solarTime = birth.timeStandard === 'true-solar' ? (await import('../astronomy/true-solar')).trueSolarTime : undefined;
  if (birth.range && solarTime && end - start > 7_200_000
    && solarTime(new Date(end), birth.longitude!).effectiveTimestamp - solarTime(new Date(start), birth.longitude!).effectiveTimestamp > 7_200_000) {
    throw inputError('出生范围换算为真太阳时后不得超过两小时。');
  }
  let cachedCommander: ReturnType<typeof getMonthCommanderAt> | undefined;
  const commanderAt = (timestamp: number) => {
    if (!cachedCommander || timestamp < cachedCommander.startTimestamp || timestamp >= cachedCommander.endTimestamp) cachedCommander = getMonthCommanderAt(timestamp, rules.commanderMode);
    return cachedCommander;
  };
  let cachedTerm: { name: string; start: number; end: number } | undefined;
  const termAt = (timestamp: number) => {
    if (!cachedTerm || timestamp < cachedTerm.start || timestamp >= cachedTerm.end) {
      const { active, next } = getSolarTermBoundaries(timestamp);
      if (!active) throw new Error('历表无法定位占时之前已交的节气。');
      cachedTerm = { name: active.term.getName(), start: active.utcTimestamp, end: next?.utcTimestamp ?? Infinity };
    }
    return cachedTerm.name;
  };
  // 年月只在交节时变化，日时只在当地时辰分界或午夜变化；避免重复计算历表。
  const termPillars = new Map<string, Pick<PillarNames, 'year' | 'month'>>();
  const hourPillars = new Map<string, Pick<PillarNames, 'day' | 'hour'>>();
  const target = dateKey(date);
  const { startHour: windowStart, endHour: windowEnd } = civilShichenHours(birth.shichenIndex);
  const at = (timestamp: number) => {
    const offset = offsetAt(timestamp);
    const civilOffset = civilOffsetAt(timestamp);
    const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), civilOffset);
    if (birth.range && (local.year < 1900 || local.year > 2100)) throw inputError('出生范围的当地年份须在 1900 至 2100 之间。');
    if (!birth.range && (local.year !== date.year || local.month !== date.month || local.day !== date.day
      || local.hour < windowStart || local.hour >= windowEnd || (zone && birth.timezone !== undefined && civilOffset !== timezone))) return { key: 'excluded', local };
    const termTimestamp = resolveBaziTermTimestamp(timestamp, rules.solarTermMode, civilOffset, zone);
    const monthCommander = commanderAt(termTimestamp);
    const currentJieqi = termAt(termTimestamp);
    const lunarYearKey = rules.yearBoundary === 'lunar-new-year'
      ? dateKey(getCivilDateTimeAtFixedOffset(new Date(termTimestamp), civilOffset))
      : '';
    const termKey = `${monthCommander.previousJie.timestamp}:${currentJieqi}:${lunarYearKey}`;
    let actual = termPillars.get(termKey);
    if (!actual) {
      const ganzhi = getSolarTermPillarsAt(termTimestamp);
      actual = { year: resolveBaziYearGanZhi(termTimestamp, ganzhi.year, rules.yearBoundary, civilOffset), month: ganzhi.month };
      termPillars.set(termKey, actual);
    }
    const corrected = solarTime ? applyBirthSolarCorrection(solarTime(new Date(timestamp), birth.longitude!), offset).timestamp : timestamp;
    const wall = corrected === timestamp && offset === civilOffset
      ? local
      : getCivilDateTimeAtFixedOffset(new Date(corrected), offset);
    const shichenIndex = Math.floor((wall.hour + 1) / 2);
    const hourKey = `${wall.year}:${wall.month}:${wall.day}:${shichenIndex}`;
    let apparent = hourPillars.get(hourKey);
    if (!apparent) {
      apparent = resolveBaziDayHour(wall, rules);
      hourPillars.set(hourKey, apparent);
    }
    const names: PillarNames = { ...apparent, ...actual };
    return { key: `${civilOffset}:${keys.map((key) => names[key]).join(':')}:${monthCommander.startTimestamp}:${currentJieqi}`, timezone: civilOffset, termTimezone: offset, local, names, monthCommander, currentJieqi };
  };
  function* fixedClockSegments() {
    let segmentStart = start;
    let state = at(start);
    const offsetMs = timezone * HOUR;
    for (let cursor = start; ;) {
      // Clock cuts are at odd hours and midnight. Calendar rules add Beijing cuts.
      const hour = Math.floor((cursor + offsetMs) / HOUR);
      const nextShichen = (hour + (hour % 2 === 0 ? 1 : 2)) * HOUR - offsetMs;
      const nextMidnight = (Math.floor(hour / 24) + 1) * 24 * HOUR - offsetMs;
      const termOffsetMs = (state.termTimezone ?? timezone) * HOUR;
      const nextTermDay = (Math.floor((cursor + termOffsetMs) / (24 * HOUR)) + 1) * 24 * HOUR - termOffsetMs;
      const nextCalendar = !state.names ? Infinity : rules.solarTermMode === 'civil-day' ? nextTermDay
        : Math.min(cachedTerm?.end ?? Infinity, state.monthCommander.endTimestamp,
          rules.yearBoundary === 'lunar-new-year' ? nextTermDay : Infinity);
      cursor = Math.min(nextShichen, nextMidnight, nextCalendar, end);
      if (cursor === end) {
        yield { startTimestamp: segmentStart, endTimestamp: end, state };
        return;
      }
      const next = at(cursor);
      if (next.key !== state.key) {
        yield { startTimestamp: segmentStart, endTimestamp: cursor, state };
        segmentStart = cursor;
        state = next;
      }
    }
  }
  const states: Array<{ startTimestamp: number; endTimestamp: number; endExclusive: true; timezone: number; termTimezone: number; localStart: CivilDateTimeParts; names: PillarNames; monthCommander: ReturnType<typeof getMonthCommanderAt>; currentJieqi: string }> = [];
  let excludedSeconds = 0;
  const samples = !zone && !birth.applyChinaDst && !solarTime ? fixedClockSegments() : scanDiscreteTimeSegments(start, end, at);
  for (const { startTimestamp, endTimestamp, state } of samples) {
    if (state.names && state.monthCommander) {
      states.push({ startTimestamp, endTimestamp, endExclusive: true, timezone: state.timezone, termTimezone: state.termTimezone!,
        localStart: state.local, names: state.names, monthCommander: state.monthCommander, currentJieqi: state.currentJieqi! });
    } else excludedSeconds += (endTimestamp - startTimestamp) / 1000;
  }
  if (!states.length) throw inputError('指定当地日、时辰或时区偏移没有有效候选时刻。');
  const source = { solarDate: target, startTimestamp: start, endTimestamp: end, endExclusive: true, ...(birth.shichenIndex !== undefined ? { shichen: { index: birth.shichenIndex, startHour: windowStart, endHour: windowEnd, clock: 'civil' as const } } : {}), ...(zone ? { timeZoneId: zone } : { timezone }), ...(zone && birth.timezone !== undefined ? { requiredTimezone: timezone } : {}), excludedSeconds,
    timeStandard: birth.timeStandard ?? 'civil', ...(birth.timeStandard === 'true-solar' ? { longitude: birth.longitude } : {}) };
  return { source, states };
}

function ageScore(age: { years: number; months: number; days: number; hours: number; minutes: number }) {
  return (((age.years * 12 + age.months) * 30 + age.days) * 24 + age.hours) * 60 + age.minutes;
}

export function computeApproximateFortune(
  segments: ReadonlyArray<{ startTimestamp: number; endTimestamp: number; pillars: Record<PillarName, BaziPillar>; timezone?: number }>,
  gender: 'male' | 'female' | undefined,
  rules: Pick<BaziRules, 'fortuneRule' | 'earthRule' | 'solarTermMode'>,
  timezoneOffset?: number,
) {
  if (!gender || !segments.length) return undefined;
  const firstPillar = segments[0]!.pillars;
  const resolvedTimezone = timezoneOffset ?? segments[0]!.timezone ?? 8;
  const sameYearAndMonth = segments.every(
    (seg) => seg.pillars.year.ganZhi === firstPillar.year.ganZhi && seg.pillars.month.ganZhi === firstPillar.month.ganZhi,
  );
  if (!sameYearAndMonth) return undefined;
  const windows: Array<{ startTimestamp: number; endTimestamp: number }> = [];
  for (const { startTimestamp, endTimestamp } of segments) {
    const previous = windows.at(-1);
    if (previous?.endTimestamp === startTimestamp) previous.endTimestamp = endTimestamp;
    else windows.push({ startTimestamp, endTimestamp });
  }
  // Hour-pillar boundaries do not affect the fortune mapping. Keep its own
  // discontinuities and leave excluded gaps between candidate windows intact.
  const timelines = windows.flatMap(({ startTimestamp, endTimestamp }) => [
    ...sampleDecadalTimelines(startTimestamp, endTimestamp, gender, {
      yearStem: firstPillar.year.gan, monthPillar: firstPillar.month.ganZhi,
      fortuneRule: rules.fortuneRule, solarTermMode: rules.solarTermMode, timezoneOffset: resolvedTimezone,
    }),
  ]);
  const startTimeline = timelines[0]!;
  let minStartAge = startTimeline.startAge;
  let maxStartAge = startTimeline.startAge;
  for (const timeline of timelines.slice(1)) {
    if (ageScore(timeline.startAge) < ageScore(minStartAge)) minStartAge = timeline.startAge;
    if (ageScore(timeline.startAge) > ageScore(maxStartAge)) maxStartAge = timeline.startAge;
  }
  const commonDayGan = segments.every((seg) => seg.pillars.day.gan === firstPillar.day.gan)
    ? firstPillar.day.gan
    : undefined;
  return {
    direction: startTimeline.direction,
    minStartAge,
    maxStartAge,
    commonDayGan: commonDayGan ?? null,
    cycles: startTimeline.cycles.map((cycle, index) => {
      const starts = timelines.map((timeline) => timeline.cycles[index]!.startTimestamp);
      const ends = timelines.map((timeline) => timeline.cycles[index]!.endTimestamp);
      return {
        index: cycle.index,
        ganZhi: cycle.ganZhi,
        startTimestamp: Math.min(...starts),
        latestStartTimestamp: Math.max(...starts),
        earliestEndTimestamp: Math.min(...ends),
        endTimestamp: Math.max(...ends),
        ...(commonDayGan ? { pillar: buildPillarFact(cycle.ganZhi, commonDayGan, false, rules.earthRule) } : {}),
      };
    }),
    limitation: '按有效候选时段及折算、公历进位边界计算起运岁数区间，未定精确交运时刻；十二步大运干支仅依赖年干与月柱。',
  };
}

export function computeEpochApproximateFortunes(
  segments: ReadonlyArray<{ startTimestamp: number; endTimestamp: number; timezone?: number; pillars: Record<PillarName, BaziPillar> }>,
  gender: 'male' | 'female' | undefined,
  rules: Pick<BaziRules, 'fortuneRule' | 'earthRule' | 'solarTermMode'>,
  timezoneOffset?: number,
) {
  if (!gender || !segments.length) return undefined;
  const groups = new Map<string, { yearGanZhi: string; monthGanZhi: string; segments: Array<(typeof segments)[number]> }>();
  for (const seg of segments) {
    const yearGanZhi = seg.pillars.year.ganZhi;
    const monthGanZhi = seg.pillars.month.ganZhi;
    const key = `${yearGanZhi}|${monthGanZhi}`;
    const existing = groups.get(key);
    if (existing) existing.segments.push(seg);
    else groups.set(key, { yearGanZhi, monthGanZhi, segments: [seg] });
  }
  if (groups.size <= 1 || groups.size > 3) return undefined;
  const result = [];
  for (const { yearGanZhi, monthGanZhi, segments: groupSegs } of groups.values()) {
    const fortune = computeApproximateFortune(groupSegs, gender, rules, timezoneOffset);
    if (!fortune) return undefined;
    result.push({ yearGanZhi, monthGanZhi, fortune });
  }
  return result;
}

export async function calculateUnknownBaziTime(birth: UnknownBaziBirth, gender?: 'male' | 'female', staticDataset?: StaticDatasetLoader, rules = resolveBaziRules(), prepared?: Awaited<ReturnType<typeof resolveUnknownBaziSegments>>) {
  const { source, states } = prepared ?? await resolveUnknownBaziSegments(birth, rules);
  const climateRules = await ensureClimateRulesLoaded(staticDataset);
  const pillarFacts = new Map<string, BaziPillar>();
  const pillarAt = (ganZhi: string, dayGan: string, isDayMaster = false) => {
    const key = isDayMaster ? `日主:${ganZhi}` : `${dayGan}:${ganZhi}`;
    let fact = pillarFacts.get(key);
    if (!fact) {
      fact = buildPillarFact(ganZhi, dayGan, isDayMaster, rules.earthRule);
      pillarFacts.set(key, fact);
    }
    // Segments own their facts, including the mutable nested collections.
    return { ...fact, hiddenStems: fact.hiddenStems.map((stem) => ({ ...stem })), voidBranches: [...fact.voidBranches] };
  };
  const segments = states.map((state) => {
    const { year, month, day, hour } = state.names;
    const dayGan = day[0];
    const dayPillar = pillarAt(day, dayGan, true);
    const pillars = {
      year: pillarAt(year, dayGan),
      month: pillarAt(month, dayGan),
      day: dayPillar,
      hour: buildPillarFact(hour, dayGan, false, rules.earthRule),
    };
    const { monthCommander, currentJieqi, names: _names, termTimezone: _tt, ...interval } = state;
    const commander = monthCommander.stem;
    const { usefulBaseline, ...patterns } = buildNatalPatterns(pillars, commander, rules.patternMode);
    const patternEvidence = buildPatternEvidence(pillars, patterns.patternOverview, commander, patterns.strength.status);
    const directions = buildNatalDirections(pillars, { ...patterns, usefulBaseline }, commander, currentJieqi, climateRules);
    const usefulGod = determineUsefulGod({ pillars, ...patterns, ...directions, patternEvidence, monthCommander });
    return {
      ...interval, pillars, natalFacts: buildNatalFacts(pillars, commander),
      shensha: calculateBaziShensha(pillars, gender, undefined, rules),
      ...patterns, patternEvidence, usefulBaseline, ...directions, usefulGod, monthCommander,
    };
  });
  const possible = Object.fromEntries(keys.map((key) => [key, [...new Set(segments.map((segment) => segment.pillars[key].ganZhi))]])) as Record<typeof keys[number], string[]>;
  const common = Object.fromEntries(keys.map((key) => [key, possible[key].length === 1 ? possible[key][0] : null])) as Record<typeof keys[number], string | null>;
  const possibleMonthCommanders = [...new Set(segments.map((segment) => segment.monthCommander.stem))];
  const possibleStrengths = [...new Set(segments.map((segment) => segment.strength.status))];
  const possibleOrdinaryPatterns = [...new Set(segments.map((segment) => segment.ordinaryPattern.candidate))];
  const approximateFortune = computeApproximateFortune(segments, gender, rules, states[0]?.termTimezone);
  return { input: birth, possibleStrengths, commonStrength: possibleStrengths.length === 1 ? possibleStrengths[0] : null, possibleOrdinaryPatterns, commonOrdinaryPattern: possibleOrdinaryPatterns.length === 1 ? possibleOrdinaryPatterns[0] : null, source, common, possible, possibleMonthCommanders, commonMonthCommander: possibleMonthCommanders.length === 1 ? possibleMonthCommanders[0] : null, segments,
    ...(approximateFortune ? { approximateFortune } : {}),
    limitation: '只比较所列实际时段的四柱与基础事实；起运时刻及依赖具体出生秒的分析仍须明确候选时刻。' };
}

/** 按已重建候选的首尾两秒复核旧版起运区间。 */
export async function calculateBaziTimeRange(input: { startTimestamp: number; endTimestamp: number; timezone?: number; timeZoneId?: string; timeStandard?: 'civil' | 'true-solar'; longitude?: number }, gender?: 'male' | 'female', staticDataset?: StaticDatasetLoader, rules = resolveBaziRules()) {
  if (!Number.isSafeInteger(input.startTimestamp) || !Number.isSafeInteger(input.endTimestamp) || input.startTimestamp % 1000 !== 0 || input.endTimestamp % 1000 !== 0 || input.endTimestamp <= input.startTimestamp || !isBaziBirthRangeDuration(input.endTimestamp - input.startTimestamp, input.timeStandard)) throw inputError('出生范围须为整秒、起点在前且不超过两小时的半开区间。');
  if (input.timeZoneId !== undefined && input.timezone !== undefined) throw inputError('出生范围只能选择固定偏移或 IANA 时区。');
  const offsetAt = input.timeZoneId ? createTimezoneOffsetReader(input.timeZoneId) : () => input.timezone ?? 8;
  const offset = offsetAt(input.startTimestamp);
  const local = getCivilDateTimeAtFixedOffset(new Date(input.startTimestamp), offset);
  const lastLocal = getCivilDateTimeAtFixedOffset(new Date(input.endTimestamp - 1000), offsetAt(input.endTimestamp - 1000));
  if (local.year < 1900 || local.year > 2100 || lastLocal.year < 1900 || lastLocal.year > 2100) throw inputError('出生范围当地年份须在 1900 至 2100 之间。');
  return calculateUnknownBaziTime({ year: local.year, month: local.month, day: local.day,
    ...(input.timeZoneId !== undefined ? { timeZoneId: input.timeZoneId } : input.timezone !== undefined ? { timezone: input.timezone } : {}),
    ...(input.timeStandard !== undefined ? { timeStandard: input.timeStandard } : {}), ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
    range: { startTimestamp: input.startTimestamp, endTimestamp: input.endTimestamp } }, gender, staticDataset, rules, undefined);
}
