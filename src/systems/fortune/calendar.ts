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
import { getSolarYmdHmsPillars } from '../calendar';
import { getNayin } from '../ganzhi-foundation';
import { calculateWuyunLiuqi, findLiuqiStepAt, formatWuyunLiuqiFacts } from '../wuyun/index';
import { remember } from './cache';
import type { FortuneCalendarContext } from './types';

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

const HIGH_WEIGHT_GOOD_GODS = new Set([
  '天德',
  '天德合',
  '月德',
  '月德合',
  '天恩',
  '三合',
  '六合',
  '玉堂',
  '金匮',
  '普护',
  '解神',
  '天喜',
  '福德',
  '圣心',
  '福生',
]);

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
  if (firstBoundary !== undefined && anchorTs < firstBoundary && year > 1900) {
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
