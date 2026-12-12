import { LunarDay, LunarYear, SolarTerm } from 'tyme4ts';
import { lunarDateDiscrepancy } from '../birth-time';
import { getUtcSolarTermTimestamp } from '../calendar';
import type { ZiweiDailySample } from '../daily-range';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, getYearSixtyCycle } from '../ganzhi-foundation';
import { createUtcTimestamp, getCivilDateTimeAtFixedOffset, getUtcDateParts, listCivilTimeCandidates, parseIsoTimestamp, resolveCivilDateThreshold } from '../shared/civil-time';
import { buildScopePalaceFlying, locateScopeMutagens } from '../ziwei-flying';
import { earthlyBranchToPalaceIndex, resolveFlowYearDoujunIndex } from './calendar';
import { buildZiweiYearlyIntervals } from './chart';
import { buildNatalPalaceRecords, buildZiweiAstrolabe, buildZiweiHoroscopeOverlays, collectScopeHoroscopeStarEntries, getHoroscopeStars, getMutagensByStem, getPalaceNames, resolveLeapMonthOffset, resolveZiweiEffectiveCalendar, serializeZiweiStar, type EarthlyBranch, type HeavenlyStem, type ZiweiEngineRules } from './index';
import { BEIJING_OFFSET_MS, createZiweiFlowClock, createZiweiHoroscopeSampler, readNatalAstrolabe, readZiweiHoroscope, wallTimestamp } from './horoscope-sampler';

export { formatRequestedFlowMonths } from './flow-months';

type ZiweiNatalPalaces = ReturnType<typeof buildNatalPalaceRecords>;

export { BEIJING_OFFSET_MS, createZiweiFlowClock, createZiweiHoroscopeSampler, readNatalAstrolabe, readZiweiHoroscope, timeIndex, wallTimestamp } from './horoscope-sampler';

export const MONTH_BRANCHES = [...EARTHLY_BRANCHES.slice(2), ...EARTHLY_BRANCHES.slice(0, 2)];
export const scopes = ['decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age'] as const;

export async function buildZiweiReferenceHoroscope(params: {
  referenceTime: string;
  includeTimeline?: boolean;
  birth: { timeZoneId?: string; applyChinaDst?: boolean };
  birthUtcTimestamp: number;
  birthTimezone: number;
  birthCivilDate: { year: number; month: number; day: number };
  rules: ZiweiEngineRules;
  chart: ReturnType<typeof buildZiweiAstrolabe>;
  palaces: ZiweiNatalPalaces;
  flowClock: ReturnType<typeof createZiweiFlowClock>;
  horoscopeAt: ReturnType<typeof createZiweiHoroscopeSampler>;
}) {
  const { birth, rules, chart, palaces, flowClock, horoscopeAt, birthUtcTimestamp, birthTimezone, birthCivilDate } = params;
  const mutagenTable = rules.mutagenSchool;
  const lunarYearStarts = new Map<number, Promise<number>>();
  const lunarYearStart = (year: number) => {
    if (year < 1) return Promise.resolve(-Infinity);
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
  const birthdayZone = birth.timeZoneId ? { timeZoneId: birth.timeZoneId } : { timezone: birthTimezone };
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
    ? async (year: number) => (year < 1 ? -Infinity : getUtcSolarTermTimestamp(SolarTerm.fromIndex(year, 3)))
    : lunarYearStart;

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
    palaceNames: string[];
    mutagen: string[];
    mutagenPlacements: ReturnType<typeof locateScopeMutagens>;
    palaceFlying?: ReturnType<typeof buildScopePalaceFlying>;
    nominalAge?: number;
    stars?: Array<Array<ReturnType<typeof serializeZiweiStar>>>;
  }>;
  const yearStemIdx = Math.max(0, HEAVENLY_STEMS.indexOf(layers.yearly.heavenlyStem as (typeof HEAVENLY_STEMS)[number]));
  const janStemIdx = ((yearStemIdx % 5) * 2 + 2) % 10;
  const birthMonth = chart.rawDates.lunarDate.lunarMonth + resolveLeapMonthOffset(chart.rawDates.lunarDate, 0, rules.leapMonthMode);
  const birthHourZhi = chart.rawDates.chineseDate.hourly[1];
  const birthHourZhiIdx = EARTHLY_BRANCHES.indexOf(birthHourZhi as (typeof EARTHLY_BRANCHES)[number]);
  const janPalaceIdx = birthHourZhiIdx >= 0
    ? resolveFlowYearDoujunIndex(layers.yearly.index, birthMonth, birthHourZhiIdx)
    : (layers.monthly.index - Math.max(0, MONTH_BRANCHES.indexOf(layers.monthly.earthlyBranch as EarthlyBranch)) + 12) % 12;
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
  const monthlyTimeline = monthlyLayers?.map(({ month, isLeap, offset: monthOffset, label }) => {
    const m = month - 1 + monthOffset;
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
  const yearlyTimeline = params.includeTimeline
    ? (await buildZiweiYearlyIntervals(
        decadalRange,
        byBirthday ? birthCivilDate.year : chart.rawDates.lunarDate.lunarYear,
        birthUtcTimestamp,
        byBirthday ? birthdaySpans : lunarYearSpans,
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
    ...(yearlyTimeline ? { yearlyTimeline } : {}),
    ...(lunarDateWarning ? { lunarDateWarning } : {}),
  };
}

export function sampleZiweiMonthlyHoroscopes(
  monthlySampleTimestamps: readonly number[],
  birthUtcTimestamp: number,
  palaces: ZiweiNatalPalaces,
  horoscopeAt: ReturnType<typeof createZiweiHoroscopeSampler>,
) {
  return Promise.all(
    monthlySampleTimestamps
      .filter((sampleTimestamp) => sampleTimestamp >= birthUtcTimestamp)
      .map(async (sampleTimestamp) => {
        const { horoscope: { monthly, lunarDate } } = await horoscopeAt(sampleTimestamp);
        return {
          sampleTimestamp,
          lunarDate,
          natalPalaceName: palaces[monthly.index].name,
          mutagenPlacements: locateScopeMutagens(palaces, monthly),
        };
      }),
  );
}

export function sampleZiweiDailyHoroscopes(
  dates: ReadonlyArray<{ year: number; month: number; day: number }>,
  birth: { timeZoneId?: string },
  birthUtcTimestamp: number,
  palaces: ZiweiNatalPalaces,
  flowClock: ReturnType<typeof createZiweiFlowClock>,
  horoscopeAt: ReturnType<typeof createZiweiHoroscopeSampler>,
) {
  return Promise.all(
    dates.map(async (date): Promise<ZiweiDailySample | null> => {
      const localNoon = { ...date, hour: 12, minute: 0, second: 0 };
      const timestamp = birth.timeZoneId
        ? listCivilTimeCandidates({ ...localNoon, timeZoneId: birth.timeZoneId })[0]?.utcTimestamp
        : await flowClock.boundary(createUtcTimestamp(date.year, date.month - 1, date.day, 12), false);
      if (timestamp === undefined || timestamp < birthUtcTimestamp) return null;
      const { horoscope: { daily } } = await horoscopeAt(timestamp);
      return {
        timestamp,
        index: daily.index,
        ganZhi: daily.heavenlyStem + daily.earthlyBranch,
        natalPalaceName: palaces[daily.index].name,
        jiStar: daily.mutagen[3],
      };
    }),
  );
}

export async function resolveCompactZiweiReference(data: import('../ziwei').ZiweiExactData, refTs: number) {
  const { birth, gender } = data.input;
  if (birth.clock.kind !== 'exact') {
    return { civilWall: refTs + BEIJING_OFFSET_MS };
  }
  const { rules, timezone, utcDateTime, usedChinaDstCorrection, effectiveDate, effectiveTimeIndex } = data.basis;
  const birthTimestamp = parseIsoTimestamp(utcDateTime);
  const clock = createZiweiFlowClock({ ...birth, ...birth.clock }, timezone);
  const { wall } = await clock.read(refTs, false);
  const civilWall = createUtcTimestamp(wall.year, wall.month - 1, wall.day);
  if (refTs >= birthTimestamp && wall.year >= 1 && wall.year <= 2500) {
    const birthCivilDate = getCivilDateTimeAtFixedOffset(new Date(birthTimestamp), usedChinaDstCorrection ? 9 : timezone);
    const chart = readNatalAstrolabe(effectiveDate, effectiveTimeIndex, gender, rules, birthTimestamp);
    const { horoscope } = await readZiweiHoroscope(chart, clock, refTs, birthCivilDate);
    return { civilWall, yearly: horoscope.yearly, currentNominalAge: horoscope.age.nominalAge };
  }
  return { civilWall };
}
