import reference from './data/calendar-reference.json';
import { SolarDay, SolarTime } from 'tyme4ts';
import { classifyAlmanacGodSource, collectFolkTabooGods, getAlmanacSolarDayGods } from '../almanac/gods';
import {
  getDailyDirections,
  getDayBranchRelations,
  getDayDuty,
  getDayTaboos,
  getDayTwelveStar,
  getDayTwentyEightStar,
  getSolarDayNineStar,
} from '../almanac/rules';
import { lunarToCivilDate, resolveBirthClock } from '../birth-time';
import { getSolarYmdHmsPillars } from '../calendar';
import { getNayin } from '../ganzhi-foundation';
import { chinaParts } from '../luck';
import { pad2, parseIsoTimestamp } from '../shared/fixed-offset-time';
import { calculateWuyunLiuqi, findLiuqiStepAt, formatWuyunLiuqiFacts } from '../wuyun/index';
import type { FortuneSource } from '../fortune';
import { remember } from './cache';
import type { FortuneCalendarContext } from './types';

const WEEKDAYS = reference.WEEKDAYS;

const HIGH_WEIGHT_GOOD_GODS = new Set(reference.HIGH_WEIGHT_GOOD_GODS);

function buildCalendarContext(year: number, month: number, day: number): FortuneCalendarContext {
  const solarDay = SolarDay.fromYmd(year, month, day);
  const lunar = solarDay.getLunarDay();
  const noon = SolarTime.fromYmdHms(year, month, day, 12, 0, 0);
  const noonPillars = getSolarYmdHmsPillars(year, month, day, 12, 0, 0);
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

  const yearGz = noonPillars.year;
  const monthGz = noonPillars.month;
  const dayGz = noonPillars.day;
  const monthBranch = monthGz[1];
  const dayStem = dayGz[0];
  const dayBranch = dayGz[1];
  const { recommends, avoids } = getDayTaboos(monthBranch, dayGz);
  const branchRel = getDayBranchRelations(dayBranch);
  const star28 = getDayTwentyEightStar(utcDay, dayBranch);
  const gods = [
    ...getAlmanacSolarDayGods(solarDay, noon),
    ...collectFolkTabooGods(lunar.getMonth(), lunar.getDay(), dayGz),
  ].map((g) => ({
    name: g.name,
    luck: g.luck,
    source: g.source ?? classifyAlmanacGodSource(g.name),
  }));
  const goodGods = [...new Set(gods.filter((g) => g.luck === '吉' && HIGH_WEIGHT_GOOD_GODS.has(g.name)).map((g) => g.name))];

  return {
    targetDate: `${year}-${pad2(month)}-${pad2(day)}`,
    year,
    month,
    day,
    weekday: WEEKDAYS[utcDay],
    lunarDate: lunar.toString(),
    solarTerm: solarDay.getTerm().getName(),
    ganzhi: { year: yearGz, month: monthGz, day: dayGz },
    nayin: { year: getNayin(yearGz), month: getNayin(monthGz), day: getNayin(dayGz) },
    dayOfficer: getDayDuty(monthBranch, dayBranch),
    twelveStar: getDayTwelveStar(monthBranch, dayBranch),
    twentyEightStar: star28.name,
    twentyEightStarLuck: star28.luck === '吉' ? '吉' : '凶',
    nineStar: getSolarDayNineStar(solarDay).fullName,
    clash: `冲${branchRel.oppositeBranch}，煞${branchRel.ominous}`,
    recommends,
    avoids,
    goodGods,
    dailyDirections: getDailyDirections(dayStem),
    gods,
  };
}

const calendars = new Map<number, FortuneCalendarContext>();

export function getFortuneCalendar(year: number, month: number, day: number): FortuneCalendarContext {
  const key = year * 512 + month * 32 + day;
  const calendar = remember(calendars, key, 96, () => buildCalendarContext(year, month, day));
  // The public result contains these collections, so keep the cached copy private.
  return {
    ...calendar,
    ganzhi: { ...calendar.ganzhi },
    nayin: { ...calendar.nayin },
    recommends: [...calendar.recommends],
    avoids: [...calendar.avoids],
    goodGods: [...calendar.goodGods!],
    dailyDirections: { ...calendar.dailyDirections },
    gods: calendar.gods.map((god) => ({ ...god })),
  };
}

const wuyunByYear = new Map<number, ReturnType<typeof calculateWuyunLiuqi>>();

function getWuyunYear(year: number) {
  return remember(wuyunByYear, year, 32, () => calculateWuyunLiuqi({ year }));
}

export function getMonthlyWuyunStep(year: number, anchorTs: number) {
  let { qiSteps } = getWuyunYear(year);
  const firstBoundary = qiSteps[0]?.boundaryTime?.startTimestamp;
  if (firstBoundary !== undefined && anchorTs < firstBoundary) {
    ({ qiSteps } = getWuyunYear(year - 1));
  }
  return findLiuqiStepAt(qiSteps, anchorTs)?.hostGuestRelation.kind ?? null;
}

function buildYearlyWuyun(year: number) {
  const result = getWuyunYear(year);
  return {
    relation: result.annualRelation.kind ?? null,
    summary: `${result.input.yearGanZhi}年岁运「${result.annualMovement.element}${result.annualMovement.strength}」，司天「${result.sitian.name}」，在泉「${result.zaiquan.name}」`,
    facts: formatWuyunLiuqiFacts(result),
    qiSteps: [...result.qiSteps, ...getWuyunYear(year + 1).qiSteps],
  };
}

const yearlyWuyun = new Map<number, ReturnType<typeof buildYearlyWuyun>>();

export function getYearlyWuyun(year: number) {
  return remember(yearlyWuyun, year, 16, () => buildYearlyWuyun(year));
}

export function resolveFortuneSubjectAge(
  source: Pick<FortuneSource, 'birth' | 'birthRange'>,
  anchor: { year: number; month: number; day: number },
  resolvedBirth?: ReturnType<typeof resolveBirthClock>,
): { subjectAge: number | null; isMinor: boolean } {
  const birthYmd = (() => {
    const resolved = resolvedBirth ?? (source.birth?.clock.kind === 'exact'
      ? resolveBirthClock({ ...source.birth, ...source.birth.clock })
      : undefined);
    if (resolved) return resolved.localTime;
    if (source.birth) {
      return source.birth.calendar === 'lunar'
        ? lunarToCivilDate(source.birth.year, source.birth.month, source.birth.day, source.birth.leapMonth)
        : { year: source.birth.year, month: source.birth.month, day: source.birth.day };
    }
    if (source.birthRange) {
      const startTs = parseIsoTimestamp(source.birthRange.start);
      if (Number.isFinite(startTs)) return chinaParts(startTs);
    }
    return undefined;
  })();
  const subjectAge = birthYmd && anchor.year >= birthYmd.year
    ? Math.max(0, anchor.year - birthYmd.year - (anchor.month < birthYmd.month || (anchor.month === birthYmd.month && anchor.day < birthYmd.day) ? 1 : 0))
    : null;
  return { subjectAge, isMinor: subjectAge !== null && subjectAge < 16 };
}
