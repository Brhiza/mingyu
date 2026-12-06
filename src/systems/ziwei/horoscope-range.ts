import { LunarDay, LunarYear, SolarTerm } from 'tyme4ts';
import type { inferFortuneScope } from '../../router-model/fortune-scope';
import { inputError } from '../../core/domain-error-base';
import {
  correctBirthClock,
  isChinaHistoricalDstZone,
  lunarDateDiscrepancy,
  resolveChinaDstCandidateClock,
  type BirthClock,
} from '../birth-time';
import { getSolarTermBoundaries, getUtcSolarTermTimestamp } from '../calendar';
import type { ZiweiDailySample } from '../daily-range';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, getYearSixtyCycle } from '../ganzhi-foundation';
import {
  createTimezoneOffsetReader,
  createUtcTimestamp,
  getCivilDateTimeAtFixedOffset,
  getUtcDateParts,
  listCivilTimeCandidates,
  parseIsoTimestamp,
  resolveCivilDateThreshold,
} from '../shared/civil-time';
import type { ZiweiExactData } from '../ziwei';
import { buildScopePalaceFlying, formatScopeMutagens, locateScopeMutagens } from '../ziwei-flying';
import { earthlyBranchToPalaceIndex, formatSolarDate as dateString, solarToLunarInfo } from './calendar';
import { buildZiweiYearlyIntervals } from './chart';
import {
  buildNatalPalaceRecords,
  buildZiweiAstrolabe,
  buildZiweiHoroscope,
  getMutagensByStem,
  getPalaceNames,
  resolveLeapMonthOffset,
  resolveZiweiEffectiveCalendar,
  serializeZiweiStar,
  type EarthlyBranch,
  type HeavenlyStem,
  type ZiweiEngineRules,
} from './index';

type ZiweiNatalPalaces = ReturnType<typeof buildNatalPalaceRecords>;

export const BEIJING_OFFSET_MS = 8 * 3_600_000;
export const MONTH_BRANCHES = [...EARTHLY_BRANCHES.slice(2), ...EARTHLY_BRANCHES.slice(0, 2)];
export const timeIndex = (hour: number) => (hour === 23 ? 12 : Math.floor((hour + 1) / 2));
export const scopes = ['decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age'] as const;

export const wallTimestamp = (parts: Parameters<typeof dateString>[0] & { hour: number; minute: number; second: number }) => {
  const clock = [parts.hour, parts.minute, parts.second].map((value) => String(value).padStart(2, '0')).join(':');
  return `${dateString(parts)}T${clock}`;
};

export function createZiweiFlowClock(birth: BirthClock, timezone: number) {
  const zone = birth.timeZoneId?.trim();
  const usesChinaDst = birth.applyChinaDst;
  const readCivilOffset = zone
    ? createTimezoneOffsetReader(zone)
    : usesChinaDst
      ? (timestamp: number) => (resolveChinaDstCandidateClock(timestamp).usedChinaDstCorrection ? 9 : 8)
      : () => timezone;
  const read = async (utcTimestamp: number, chartClock: boolean) => {
    const civilOffset = readCivilOffset(utcTimestamp);
    const offset = chartClock && (birth.applyChinaDst || (isChinaHistoricalDstZone(zone) && civilOffset === 9))
      ? 8
      : civilOffset;
    const corrected = chartClock
      ? await correctBirthClock(birth, { utcTimestamp, timezone: offset })
      : { timestamp: utcTimestamp };
    return { offset, timestamp: corrected.timestamp, wall: getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), offset) };
  };
  const boundary = async (wallMs: number, chartClock: boolean) => {
    if (!zone && !usesChinaDst && (!chartClock || birth.timeStandard !== 'true-solar')) {
      const offset = chartClock && birth.applyChinaDst ? 8 : timezone;
      return (Math.ceil(wallMs / 1000) - Math.round(offset * 3600)) * 1000;
    }
    const center = wallMs / 1000;
    let low = center - 172_800;
    let high = center + 172_800;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      const { offset, timestamp } = await read(mid * 1000, chartClock);
      if (timestamp + offset * 3_600_000 < wallMs) low = mid;
      else high = mid;
    }
    return high * 1000;
  };
  return { read, boundary, readCivilOffset };
}

export async function readZiweiHoroscope(
  chart: ReturnType<typeof buildZiweiAstrolabe>,
  flowClock: ReturnType<typeof createZiweiFlowClock>,
  timestamp: number,
  birthCivilDate: { year: number; month: number; day: number },
) {
  const [{ offset, wall: local }, { wall: referenceWall }] = await Promise.all([
    flowClock.read(timestamp, false),
    flowClock.read(timestamp, true),
  ]);
  if (local.year < 1 || local.year > 2500) throw inputError('运限当地年份须在公元 1 至 2500 年。', 'referenceTime');
  const index = timeIndex(referenceWall.hour);
  const horoscope = buildZiweiHoroscope(chart, referenceWall, index, {
    solarTermTimestamp: timestamp,
    birthCivilDate,
    referenceCivilDate: local,
  });
  return { offset, local, referenceWall, index, horoscope };
}

const recentNatalAstrolabes = new Map<string, ReturnType<typeof buildZiweiAstrolabe>>();

export function readNatalAstrolabe(
  solarDate: Parameters<typeof buildZiweiAstrolabe>[0]['solarDate'],
  hourTimeIndex: number,
  gender: Parameters<typeof buildZiweiAstrolabe>[0]['gender'],
  rules: ZiweiEngineRules,
  solarTermTimestamp: number,
) {
  const date = typeof solarDate === 'string' ? solarDate : dateString(solarDate);
  const exactTerms = rules.yearDivide === 'exact' || rules.horoscopeDivide === 'exact';
  const key = JSON.stringify([date, hourTimeIndex, gender, rules, exactTerms ? solarTermTimestamp : null]);
  const cached = recentNatalAstrolabes.get(key);
  if (cached) return cached;
  const chart = buildZiweiAstrolabe({
    solarDate: date,
    timeIndex: hourTimeIndex,
    gender,
    rules,
    solarTermTimestamp,
  });
  if (recentNatalAstrolabes.size >= 32) recentNatalAstrolabes.delete(recentNatalAstrolabes.keys().next().value!);
  recentNatalAstrolabes.set(key, chart);
  return chart;
}

export function createZiweiHoroscopeSampler(params: {
  chart: ReturnType<typeof buildZiweiAstrolabe>;
  flowClock: ReturnType<typeof createZiweiFlowClock>;
  birthUtcTimestamp: number;
  birthCivilDate: { year: number; month: number; day: number };
}) {
  return async (timestamp: number) => {
    if (timestamp < params.birthUtcTimestamp) throw inputError('运限参考时刻不得早于出生瞬时。', 'referenceTime');
    return readZiweiHoroscope(params.chart, params.flowClock, timestamp, params.birthCivilDate);
  };
}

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
    ? (layers.yearly.index - birthMonth + birthHourZhiIdx + 1 + 24) % 12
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
        };
      })
    : undefined;
  return {
    utcTimestamp: timestamp,
    localDateTime: wallTimestamp(local),
    timezone: offset,
    timeIndex: index,
    calculationIndex,
    lunarDate: horoscope.lunarDate,
    layers,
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

export async function formatRequestedFlowMonths(
  data: ZiweiExactData,
  months: ReturnType<typeof inferFortuneScope>['months'],
) {
  if (!months.length) return '';
  const { birth, gender } = data.input;
  const { rules, effectiveDate, effectiveTimeIndex, timezone, utcDateTime } = data.basis;
  const birthTimestamp = parseIsoTimestamp(utcDateTime);
  // At this point a candidate, if any, has already been pinned to its exact sample.
  if (birth.clock.kind !== 'exact') return '';
  const clock = createZiweiFlowClock({ ...birth, ...birth.clock }, timezone);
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
        solarTermTimestamp: timestamp,
        birthCivilDate,
        referenceCivilDate,
      });
      const utcLabel = (value: number) => new Date(value).toISOString().replace('T', ' ').replace('.000Z', 'Z');
      const span = `${utcLabel(timestamp)} 至 ${utcLabel(cuts[i + 1]!)}`;
      return `公历${year}/${month}月〔${span}，终点不含〕${monthly.monthLabel}${monthly.heavenlyStem}${monthly.earthlyBranch}，流月命宫叠本命${data.natal.palaces[monthly.index].name}；${formatScopeMutagens(locateScopeMutagens(data.natal.palaces, monthly))}`;
    }));
  }));
  return rows.flat().join('\n');
}

export async function resolveCompactZiweiReference(data: ZiweiExactData, refTs: number) {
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
