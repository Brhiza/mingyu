import { computeExactAge } from '../minor-guard';
import type { FortuneScope } from '../../router-model/fortune-scope';
import { natalCivilDay } from '../shared/natal-age';
import { LunarYear } from 'tyme4ts';
import { lunarDateDiscrepancy } from '../birth-time';
import { getSolarTermPillarsAt, getSolarTermBoundary, getSolarTermBoundaries } from '../calendar';
import type { ZiweiDailySegment } from '../daily-range';
import { splitTimeWindow } from '../shared/flow-window';
import { formatZiweiWindow } from './window';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, getYearSixtyCycle, getMonthStemIndex } from '../ganzhi-foundation';
import { civilBirthdayInYear, createUtcTimestamp, getCivilDateTimeAtFixedOffset, parseIsoTimestamp } from '../shared/civil-time';
import { buildScopePalaceFlying, locateScopeMutagens } from '../ziwei-flying';
import { earthlyBranchToPalaceIndex, parseSolarDate, resolveFlowYearDoujunIndex, solarToLunarInfo } from './calendar';
import { buildZiweiYearlyIntervals } from './chart';
import { flowSpans, lunarYearWallStart } from './flow-spans';
import { getLunarMonthStarts } from './flow-months';
import { buildNatalPalaceRecords, buildZiweiAstrolabe, buildZiweiHoroscopeOverlays, collectScopeHoroscopeStarEntries, getHoroscopeStars, getMutagensByStem, getPalaceNames, resolveLeapMonthOffset, resolveZiweiEffectiveCalendar, serializeZiweiStar, type EarthlyBranch, type HeavenlyStem, type ZiweiEngineRules } from './index';
import { createZiweiFlowClock, createZiweiHoroscopeSampler, readZiweiHoroscope, restoreZiweiFlowChart, restoreZiweiFlowClock, timeIndex, wallTimestamp } from './horoscope-sampler';

export { formatRequestedFlowMonths } from './flow-months';

type ZiweiNatalPalaces = ReturnType<typeof buildNatalPalaceRecords>;

export { BEIJING_OFFSET_MS, createZiweiFlowClock, createZiweiHoroscopeSampler, readNatalAstrolabe, readZiweiHoroscope, timeIndex, wallTimestamp } from './horoscope-sampler';

export const MONTH_BRANCHES = [...EARTHLY_BRANCHES.slice(2), ...EARTHLY_BRANCHES.slice(0, 2)];
export const scopes = ['decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age'] as const;

async function flowLunarAt(clock: ReturnType<typeof createZiweiFlowClock>, timestamp: number, rules: ZiweiEngineRules) {
  const { wall } = await clock.read(timestamp, true);
  return solarToLunarInfo(resolveZiweiEffectiveCalendar(wall, timeIndex(wall.hour), rules.dayDivide).effectiveDate);
}

function ziweiYearBoundaries(params: {
  birthCivilDate: { year: number; month: number; day: number };
  rules: ZiweiEngineRules;
  flowClock: ReturnType<typeof createZiweiFlowClock>;
}) {
  const { rules, flowClock, birthCivilDate } = params;
  const lunarYearStart = (year: number) => {
    if (year < 1) return Promise.resolve([-Infinity]);
    return flowClock.thresholds(lunarYearWallStart(year, rules.dayDivide), true);
  };
  const birthdayThreshold = (year: number) => {
    const { month, day } = civilBirthdayInYear(birthCivilDate, year);
    return flowClock.thresholds(createUtcTimestamp(year, month - 1, day), false);
  };
  const ageStart = rules.ageDivide === 'birthday' ? birthdayThreshold : lunarYearStart;
  const flowYearStart = rules.horoscopeDivide === 'exact'
    ? async (year: number) => (year < 1 ? -Infinity : getSolarTermBoundary(year, 3).utcTimestamp)
    : lunarYearStart;
  return { ageStart, birthdayThreshold, flowYearStart };
}

/** 生日按出生地民用日，农历虚岁按原盘排盘钟；两者均保留回拨后的二次跨界。 */
export async function ziweiAgeWindows(data: ZiweiExactData, validFrom: number, ages: readonly number[],
  fullYears: boolean, nominalBirthYear: number, duration = 1, preparedClock?: ReturnType<typeof createZiweiFlowClock>) {
  const flowClock = preparedClock ?? restoreZiweiFlowClock(data);
  if (!flowClock) return [];
  const birthCivilDate = natalCivilDay(data.basis.utcDateTime, data.input.birth);
  const { ageStart, birthdayThreshold } = ziweiYearBoundaries({ birthCivilDate, rules: data.basis.rules, flowClock });
  const threshold = fullYears ? birthdayThreshold : ageStart;
  const spans: Array<{ year: number; age: number; startTimestamp: number; endTimestamp: number }> = [];
  for (const age of ages) {
    const year = fullYears ? birthCivilDate.year + age : nominalBirthYear + age - 1;
    if (year < 1 || year > 2500) continue;
    const starts = await threshold(year);
    const ends = year + duration > 2500 ? await flowClock.thresholds(createUtcTimestamp(2501, 0), false) : await threshold(year + duration);
    for (const span of flowSpans(starts, ends)) {
      const startTimestamp = Math.max(validFrom, span.startTimestamp);
      if (startTimestamp < span.endTimestamp) spans.push({ ...span, startTimestamp, year, age });
    }
  }
  return spans;
}

/** 公历年按出生地民用时求覆盖，再以原盘时钟独立计算生日、春节或立春切点。 */
export function ziweiSyncYearResolver(data: ZiweiExactData) {
  const flowClock = restoreZiweiFlowClock(data);
  if (!flowClock) return;
  const birthCivilDate = natalCivilDay(data.basis.utcDateTime, data.input.birth);
  const { ageStart, flowYearStart } = ziweiYearBoundaries({ flowClock, birthCivilDate, rules: data.basis.rules });
  const civilStart = (year: number) => flowClock.thresholds(createUtcTimestamp(year, 0), false);
  return async (year: number) => ({
    spans: flowSpans(await civilStart(year), await civilStart(year + 1)),
    cuts: (await Promise.all([ageStart(year), flowYearStart(year)])).flat(),
  });
}

export async function buildZiweiReferenceHoroscope(params: {
  referenceTime: string;
  includeTimeline?: boolean;
  birthUtcTimestamp: number;
  birthCivilDate: { year: number; month: number; day: number };
  rules: ZiweiEngineRules;
  chart: ReturnType<typeof buildZiweiAstrolabe>;
  palaces: ZiweiNatalPalaces;
  flowClock: ReturnType<typeof createZiweiFlowClock>;
  horoscopeAt: ReturnType<typeof createZiweiHoroscopeSampler>;
}) {
  const { rules, chart, palaces, flowClock, horoscopeAt, birthUtcTimestamp, birthCivilDate } = params;
  const mutagenTable = rules.mutagenSchool;
  const { ageStart, flowYearStart } = ziweiYearBoundaries(params);

  const timestamp = parseIsoTimestamp(params.referenceTime);
  const { offset, local, referenceWall, index, horoscope } = await horoscopeAt(timestamp);
  const { effectiveDate: referenceEffectiveDate, effectiveTimeIndex: calculationIndex } =
    resolveZiweiEffectiveCalendar(referenceWall, index, rules.dayDivide);
  const lunarDateWarning = lunarDateDiscrepancy(referenceEffectiveDate);
  const includePalaceFlying = !!params.includeTimeline;
  const layers = Object.fromEntries(scopes.map((scope) => {
    const item = horoscope[scope];
    return [scope, {
      index: item.index,
      name: item.name,
      heavenlyStem: item.heavenlyStem,
      earthlyBranch: item.earthlyBranch,
      ...('calendarGanZhi' in item && item.calendarGanZhi ? { calendarGanZhi: item.calendarGanZhi } : {}),
      palaceNames: item.palaceNames,
      mutagen: item.mutagen,
      mutagenPlacements: locateScopeMutagens(palaces, item),
      ...(includePalaceFlying ? { palaceFlying: buildScopePalaceFlying(palaces, item.palaceNames) } : {}),
      ...('nominalAge' in item ? { nominalAge: item.nominalAge } : {}),
      ...('stars' in item && item.stars ? { stars: item.stars.map((group) => group.map(serializeZiweiStar)) } : {}),
    }];
  })) as Record<typeof scopes[number], {
    index: number;
    name: string;
    heavenlyStem: string;
    earthlyBranch: string;
    calendarGanZhi?: string;
    palaceNames: string[];
    mutagen: string[];
    mutagenPlacements: ReturnType<typeof locateScopeMutagens>;
    palaceFlying?: ReturnType<typeof buildScopePalaceFlying>;
    nominalAge?: number;
    stars?: Array<Array<ReturnType<typeof serializeZiweiStar>>>;
  }>;
  const yearStemIdx = Math.max(0, HEAVENLY_STEMS.indexOf(layers.yearly.heavenlyStem as (typeof HEAVENLY_STEMS)[number]));
  const birthMonth = chart.rawDates.lunarDate.lunarMonth + resolveLeapMonthOffset(chart.rawDates.lunarDate, 0, rules.leapMonthMode);
  const birthHourZhi = chart.rawDates.chineseDate.hourly[1];
  const birthHourZhiIdx = EARTHLY_BRANCHES.indexOf(birthHourZhi as (typeof EARTHLY_BRANCHES)[number]);
  const janPalaceIdx = birthHourZhiIdx >= 0
    ? resolveFlowYearDoujunIndex(layers.yearly.index, birthMonth, birthHourZhiIdx)
    : (layers.monthly.index - Math.max(0, MONTH_BRANCHES.indexOf((layers.monthly.calendarGanZhi?.[1] ?? layers.monthly.earthlyBranch) as EarthlyBranch)) + 12) % 12;
  const monthlyLayers = params.includeTimeline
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
  // 只保留与出生后相交的流月。闰月须区分同名的平月及十五日分段。
  const birthTerm = monthlyLayers && rules.horoscopeDivide === 'exact' ? getSolarTermPillarsAt(birthUtcTimestamp) : undefined;
  const sameTermYear = birthTerm && getSolarTermPillarsAt(timestamp).solarTermYear === birthTerm.solarTermYear;
  // 本命斗君依原盘，截断流月则依已确认出生的瞬时，二者在候选盘可能不同。
  const birthLunar = monthlyLayers && !birthTerm ? await flowLunarAt(flowClock, birthUtcTimestamp, rules) : undefined;
  const monthlyTimeline = monthlyLayers?.filter(({ month, isLeap, offset }) => {
    if (birthTerm) {
      if (!sameTermYear) return true;
      return month > MONTH_BRANCHES.indexOf(birthTerm.month[1] as EarthlyBranch);
    }
    if (!birthLunar || horoscope.lunarYear !== birthLunar.lunarYear) return true;
    if (month !== birthLunar.lunarMonth) return month > birthLunar.lunarMonth;
    if (isLeap !== birthLunar.isLeap) return isLeap;
    return offset >= resolveLeapMonthOffset(birthLunar, 0, rules.leapMonthMode);
  }).map(({ month, isLeap, offset: monthOffset, label }) => {
    const m = month - 1 + monthOffset;
    const palaceIndex = (janPalaceIdx + m) % 12;
    const stem = HEAVENLY_STEMS[getMonthStemIndex(yearStemIdx, m)] as HeavenlyStem;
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
  const yearlyTimeline = params.includeTimeline
    ? (await buildZiweiYearlyIntervals(
        decadalRange,
        byBirthday ? birthCivilDate.year : chart.rawDates.lunarDate.lunarYear,
        birthUtcTimestamp,
        async year => flowSpans(await ageStart(year), await ageStart(year + 1)),
        flowYearStart,
      )).map((interval) => {
        const ganZhi = getYearSixtyCycle(interval.solarYear);
        const heavenlyStem = ganZhi[0] as HeavenlyStem;
        const earthlyBranch = ganZhi[1] as EarthlyBranch;
        const palaceIdx = earthlyBranchToPalaceIndex(earthlyBranch);
        const rawYearlyStars = getHoroscopeStars(heavenlyStem, earthlyBranch, 'yearly', rules.kuiYueMode);
        const yearlyStars = collectScopeHoroscopeStarEntries(
          palaces,
          { earthlyBranch, palaceNames: getPalaceNames(palaceIdx), stars: rawYearlyStars },
          'yearly',
        );
        return {
          ...interval,
          endExclusive: true as const,
          isReferenceAge: interval.age === horoscope.age.nominalAge,
          isReferenceInterval: interval.startTimestamp <= timestamp && timestamp < interval.endTimestamp,
          index: palaceIdx,
          heavenlyStem,
          earthlyBranch,
          ganZhi,
          natalPalaceName: palaces[palaceIdx]?.name ?? '',
          mutagen: getMutagensByStem(heavenlyStem, mutagenTable),
          yearlyStars,
        };
      })
    : undefined;
  const decadalLabel = horoscope.decadal.kind === 'childhood' ? '童限' : '大限';
  const horoscopeStars = {
    decadal: collectScopeHoroscopeStarEntries(palaces, layers.decadal, 'decadal'),
    yearly: collectScopeHoroscopeStarEntries(palaces, layers.yearly, 'yearly'),
  };
  const horoscopeOverlays = buildZiweiHoroscopeOverlays({
    palaces,
    decadal: layers.decadal,
    yearly: layers.yearly,
    decadalLabel,
  });
  return {
    utcTimestamp: timestamp,
    localDateTime: wallTimestamp(local),
    timezone: offset,
    timeIndex: index,
    calculationIndex,
    lunarDate: horoscope.lunarDate,
    layers,
    horoscopeStars,
    horoscopeOverlays,
    decadalPeriod: { kind: horoscope.decadal.kind, range: decadalRange },
    monthLabel: horoscope.monthly.monthLabel,
    ...(monthlyTimeline ? { monthlyTimeline } : {}),
    ...(monthlyLayers && monthlyTimeline?.length !== monthlyLayers.length ? { monthsClippedAtBirth: true } : {}),
    ...(yearlyTimeline ? { yearlyTimeline } : {}),
    ...(lunarDateWarning ? { lunarDateWarning } : {}),
  };
}

export type ZiweiFortuneWindow = { startTs: number; endTs: number };

/** 年运传入完整的十二节气月。按节换月的盘直接沿用交节秒，农历盘另叠加当地月首和闰月十六。 */
export async function ziweiMonthlyHoroscopes(
  windows: readonly ZiweiFortuneWindow[],
  birthUtcTimestamp: number,
  palaces: ZiweiNatalPalaces,
  horoscopeAt: ReturnType<typeof createZiweiHoroscopeSampler>,
  rules: ZiweiEngineRules,
  clock: ReturnType<typeof createZiweiFlowClock>,
) {
  if (!windows.length) return [];
  const startWall = getCivilDateTimeAtFixedOffset(new Date(windows[0]!.startTs), 8);
  const endWall = getCivilDateTimeAtFixedOffset(new Date(windows.at(-1)!.endTs), 8);
  const monthStarts = rules.horoscopeDivide === 'exact' ? [] : getLunarMonthStarts(
    createUtcTimestamp(startWall.year, startWall.month - 1, startWall.day),
    createUtcTimestamp(endWall.year, endWall.month - 1, endWall.day),
    rules.leapMonthMode === 'split-15',
  );
  const cuts = (await Promise.all(monthStarts.map(day =>
    clock.thresholds(day - (rules.dayDivide === 'forward' ? 3_600_000 : 0), true)))).flat();
  return Promise.all(
    windows.flatMap(({ startTs, endTs }) => splitTimeWindow({
      startTimestamp: Math.max(startTs, birthUtcTimestamp), endTimestamp: endTs,
    }, cuts))
      .map(async part => {
        const { horoscope: { monthly, lunarDate } } = await horoscopeAt(part.startTimestamp);
        return {
          ...part,
          lunarDateAtStart: lunarDate,
          natalPalaceName: palaces[monthly.index].name,
          mutagenPlacements: locateScopeMutagens(palaces, monthly),
        };
      }),
  );
}

export function ziweiDailyHoroscopes(
  dates: ReadonlyArray<{ year: number; month: number; day: number }>,
  rules: ZiweiEngineRules,
  birthUtcTimestamp: number,
  palaces: ZiweiNatalPalaces,
  flowClock: ReturnType<typeof createZiweiFlowClock>,
  horoscopeAt: ReturnType<typeof createZiweiHoroscopeSampler>,
  festival?: FortuneScope['springFestival'],
  onFlowYear?: (year: number) => void,
) {
  return Promise.all(
    dates.map(async (date): Promise<ZiweiDailySegment[]> => {
      const dayMs = 86_400_000;
      const wall = createUtcTimestamp(date.year, date.month - 1, date.day);
      const intervals = flowSpans(await flowClock.thresholds(wall, false), await flowClock.thresholds(wall + dayMs, false));
      if (!intervals.some(i => i.endTimestamp > birthUtcTimestamp)) return [];
      // 排盘钟可因经差或夏令时落在相邻日期。取整段内所有换日秒，并叠加按节换月的真实交节秒。
      const dayStart = wall - (rules.dayDivide === 'forward' ? 3_600_000 : 0);
      const cuts = (await Promise.all([-2, -1, 0, 1, 2, 3].map(n =>
        flowClock.thresholds(dayStart + n * dayMs, true)))).flat();
      const rows: ZiweiDailySegment[] = [];
      for (const { startTimestamp, endTimestamp } of intervals) {
        const first = Math.max(startTimestamp, birthUtcTimestamp);
        if (first >= endTimestamp) continue;
        if (rules.horoscopeDivide === 'exact') {
          const jie = getSolarTermBoundaries(first, 'jie').next?.utcTimestamp;
          if (jie !== undefined && jie < endTimestamp) cuts.push(jie);
        }
        for (const part of splitTimeWindow({ startTimestamp: first, endTimestamp }, cuts)) {
          const { horoscope: { daily, lunarYear, yearly } } = await horoscopeAt(part.startTimestamp);
          if (festival && (festival.side === 'before' ? lunarYear >= festival.year
            : festival.side === 'after' && lunarYear < festival.year)) continue;
          onFlowYear?.(flowYear(date.year, yearly));
          rows.push({
            ...part,
            span: intervals.length === 1 && part.startTimestamp === startTimestamp && part.endTimestamp === endTimestamp ? ''
              : formatZiweiWindow(part.startTimestamp, part.endTimestamp, flowClock.readCivilOffset),
            index: daily.index,
            ganZhi: daily.calendarGanZhi ?? (daily.heavenlyStem + daily.earthlyBranch),
            natalPalaceName: palaces[daily.index].name,
            jiStar: daily.mutagen[3],
          });
        }
      }
      return rows;
    }),
  );
}

type ZiweiExactData = import('../ziwei').ZiweiExactData;

/** 自然语言指定日期与手动流日共用出生地日期、排盘钟及出生下界。 */
export async function requestedZiweiDays(
  data: ZiweiExactData,
  dates: ReadonlyArray<{ year: number; month: number; day: number }>,
  confirmedAt?: number,
  festival?: FortuneScope['springFestival'],
  onFlowYear?: (year: number) => void,
  prepared?: ReturnType<typeof restoreZiweiFlowChart>,
) {
  if (!dates.length) return [];
  const restored = prepared ?? restoreZiweiFlowChart(data);
  if (!restored) return [];
  const { chart, clock: flowClock, birthTimestamp } = restored;
  const validFrom = Math.max(birthTimestamp, confirmedAt ?? birthTimestamp);
  const horoscopeAt = createZiweiHoroscopeSampler({
    chart,
    birthUtcTimestamp: validFrom,
    birthCivilDate: (await flowClock.read(birthTimestamp, false)).wall,
    flowClock,
  });
  return ziweiDailyHoroscopes(dates, data.basis.rules, validFrom, data.natal.palaces, flowClock, horoscopeAt, festival, onFlowYear);
}

type FlowLayer = Pick<NonNullable<ZiweiExactData['reference']>['layers']['decadal'],
  'index' | 'name' | 'heavenlyStem' | 'earthlyBranch' | 'palaceNames' | 'mutagenPlacements' | 'stars'>;

function flowYear(civilYear: number, layer: Pick<FlowLayer, 'heavenlyStem' | 'earthlyBranch'>) {
  return [civilYear, civilYear - 1, civilYear + 1].find((year) => getYearSixtyCycle(year) === layer.heavenlyStem + layer.earthlyBranch) ?? civilYear;
}

async function ziweiFlowYearAtStart(data: ZiweiExactData, validFrom: number, birthTimestamp: number) {
  const { rules, effectiveDate } = data.basis;
  if (rules.horoscopeDivide === 'exact') return getSolarTermPillarsAt(validFrom).solarTermYear;
  const clock = birthTimestamp === validFrom ? undefined : restoreZiweiFlowClock(data);
  if (!clock) return solarToLunarInfo(parseSolarDate(effectiveDate)).lunarYear;
  // 双盘取较晚的出生瞬时，另一人的当地流年可能已跨春节或晚子时。
  return (await flowLunarAt(clock, validFrom, rules)).lunarYear;
}

export interface ZiweiPromptFlow {
  validFrom: number;
  firstFlowYear: number;
  exactAge: number;
  year: number;
  range: readonly number[];
  nominalAge: number;
  kind: 'childhood' | 'decadal';
  decadal: FlowLayer;
  yearly: FlowLayer;
}

/** 参考时刻只采样一次。标题、专题、四化叠宫和压平运限读取同一组年龄与宫位。 */
export async function resolveCompactZiweiReference(data: ZiweiExactData, refTs: number, confirmedAt?: number): Promise<ZiweiPromptFlow | undefined> {
  const birth = data.input.birth;
  const timestamp = data.reference?.utcTimestamp ?? refTs;
  const birthTimestamp = parseIsoTimestamp(data.basis.utcDateTime);
  const validFrom = Math.max(birthTimestamp, confirmedAt ?? birthTimestamp);
  if (!Number.isFinite(timestamp) || !Number.isFinite(validFrom) || timestamp < validFrom) return undefined;
  // 流年所用年界独立于换岁和本命年柱。时段取最后一个可能的出生秒。
  const firstFlowYear = await ziweiFlowYearAtStart(data, validFrom, birthTimestamp);
  const birthDay = natalCivilDay(data.basis.utcDateTime, birth);
  const refDay = natalCivilDay(timestamp, birth);
  const exactAge = computeExactAge(birthDay, refDay);
  if (data.reference) {
    const { layers, decadalPeriod } = data.reference;
    const nominalAge = layers.age.nominalAge;
    if (nominalAge === undefined) return undefined;
    return { validFrom, firstFlowYear, exactAge, range: decadalPeriod.range, year: flowYear(refDay.year, layers.yearly),
      nominalAge, kind: decadalPeriod.kind, decadal: layers.decadal, yearly: layers.yearly };
  }
  const { gender } = data.input;
  if (birth.clock.kind !== 'exact' || (gender !== 'female' && gender !== 'male') || !Number.isFinite(refTs)) return undefined;
  const year = refDay.year;
  if (year < 1 || year > 2500) return undefined;
  const restored = restoreZiweiFlowChart(data);
  if (!restored) return undefined;
  const { clock, chart } = restored;
  const { horoscope } = await readZiweiHoroscope(chart, clock, refTs, birthDay);
  const layer = (item: typeof horoscope.decadal | typeof horoscope.yearly): FlowLayer => ({
    index: item.index, name: item.name, heavenlyStem: item.heavenlyStem, earthlyBranch: item.earthlyBranch,
    stars: item.stars,
    palaceNames: item.palaceNames, mutagenPlacements: locateScopeMutagens(data.natal.palaces, item),
  });
  return { validFrom, firstFlowYear, exactAge, range: horoscope.decadal.range, year: flowYear(year, horoscope.yearly), nominalAge: horoscope.age.nominalAge, kind: horoscope.decadal.kind,
    decadal: layer(horoscope.decadal), yearly: layer(horoscope.yearly) };
}

/** 同一流年可能跨两次换岁（如春节从一月移至次年二月，生日在二月初）。
 * 仅按真实分界切段，运限宫仍从原盘取，避免跨年套用参考时刻的大限。 */
export async function ziweiAnnualPeriods(
  data: ZiweiExactData,
  validFrom: number,
  years: readonly number[],
  prepared?: ReturnType<typeof restoreZiweiFlowChart>,
) {
  const periods: Array<{
    year: number; startTimestamp: number; endTimestamp: number;
    kind: ZiweiPromptFlow['kind']; index: number;
  }> = [];
  if (!years.length) return periods;
  const restored = prepared ?? restoreZiweiFlowChart(data);
  if (!restored) return periods;
  const { clock, chart } = restored;
  const birthCivilDate = natalCivilDay(data.basis.utcDateTime, data.input.birth);
  const { ageStart, flowYearStart } = ziweiYearBoundaries({ flowClock: clock, birthCivilDate, rules: data.basis.rules });
  for (const year of years) {
    if (year < 1 || year > 2500) continue;
    const starts = await flowYearStart(year);
    const ends = year === 2500 ? await clock.thresholds(createUtcTimestamp(2501, 0), false) : await flowYearStart(year + 1);
    const cuts = [...await ageStart(year), ...(year < 2500 ? await ageStart(year + 1) : [])];
    for (const span of flowSpans(starts, ends)) {
      const window = { ...span, startTimestamp: Math.max(span.startTimestamp, validFrom) };
      for (const part of splitTimeWindow(window, cuts)) {
        const { horoscope } = await readZiweiHoroscope(chart, clock, part.startTimestamp, birthCivilDate);
        const { kind, index } = horoscope.decadal;
        const previous = periods.at(-1);
        if (previous && previous.year === year && previous.kind === kind && previous.index === index && previous.endTimestamp === part.startTimestamp) {
          previous.endTimestamp = part.endTimestamp;
        } else periods.push({ ...part, year, kind, index });
      }
    }
  }
  return periods;
}
