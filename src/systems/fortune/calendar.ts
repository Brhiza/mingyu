import reference from './data/calendar-reference.json';
import { almanacDayFacts } from '../almanac/day-facts';
import {
  getDailyDirections,
  getDayBranchRelations,
  getDayTaboos,
  getSolarDayNineStar,
} from '../almanac/rules';
import { lunarDateDiscrepancy, lunarToCivilDate, resolveBirthClock } from '../birth-time';
import { getSolarTermName } from '../calendar';
import { getNayin } from '../ganzhi-foundation';
import { computeExactAge } from '../minor-guard';
import { natalCivilDay } from '../shared/natal-age';
import { createTimezoneOffsetReader } from '../shared/iana-zone';
import { beijingNoonForDate, formatCivilDate, pad2, parseIsoTimestamp } from '../shared/fixed-offset-time';
import { calculateWuyunLiuqi, findLiuqiStepAt, formatWuyunLiuqiFacts } from '../wuyun/index';
import type { FortuneSource } from '../fortune';
import { remember } from './cache';
import type { FortuneCalendarContext } from './types';

const WEEKDAYS = reference.WEEKDAYS;

const HIGH_WEIGHT_GOOD_GODS = new Set(reference.HIGH_WEIGHT_GOOD_GODS);

function buildCalendarContext(year: number, month: number, day: number): FortuneCalendarContext {
  const { solarDay, lunarDate, noonTimestamp, weekdayIndex, pillars, gods: dayGods, dayOfficer, twelveStar, twentyEightStar: star28 }
    = almanacDayFacts(year, month, day);
  const lunarDateWarning = lunarDateDiscrepancy({ year, month, day });
  const { year: yearGz, month: monthGz, day: dayGz } = pillars;
  const monthBranch = monthGz[1];
  const dayStem = dayGz[0];
  const dayBranch = dayGz[1];
  const { recommends, avoids } = getDayTaboos(monthBranch, dayGz);
  const branchRel = getDayBranchRelations(dayBranch);
  const gods = dayGods.map(({ name, luck, source }) => ({ name, luck, source }));
  const goodGods = [...new Set(gods.filter((g) => g.luck === '吉' && HIGH_WEIGHT_GOOD_GODS.has(g.name)).map((g) => g.name))];

  return {
    targetDate: `${year}-${pad2(month)}-${pad2(day)}`,
    year,
    month,
    day,
    weekday: WEEKDAYS[weekdayIndex],
    lunarDate,
    ...(lunarDateWarning ? { lunarDateWarning } : {}),
    solarTerm: getSolarTermName(noonTimestamp),
    ganzhi: { year: yearGz, month: monthGz, day: dayGz },
    nayin: { year: getNayin(yearGz), month: getNayin(monthGz), day: getNayin(dayGz) },
    dayOfficer,
    twelveStar,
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

// 出生范围右端不含。两小时内至多一次时区跳变；回拨跨日期时首尾可能同日，需同时取跳变两侧。
function rangeBirthDays(range: NonNullable<FortuneSource['birthRange']>) {
  const start = parseIsoTimestamp(range.start);
  const last = parseIsoTimestamp(range.end) - 1000;
  const instants = new Set([start, last]);
  if (range.timeZoneId) {
    const readOffset = createTimezoneOffsetReader(range.timeZoneId);
    const initial = readOffset(start);
    if (readOffset(last) !== initial) {
      let lo = start / 1000, hi = last / 1000;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (readOffset(mid * 1000) === initial) lo = mid;
        else hi = mid;
      }
      instants.add(lo * 1000).add(hi * 1000);
    }
  }
  return [...instants].map(t => natalCivilDay(t, range));
}

export function resolveFortuneSubjectAge(
  source: Pick<FortuneSource, 'birth' | 'birthRange'>,
  anchor: { year: number; month: number; day: number },
  resolvedBirth?: ReturnType<typeof resolveBirthClock>,
) {
  const zone = source.birth ?? source.birthRange;
  const birthDays = (() => {
    const birth = source.birth;
    if (birth) {
      if (birth.clock.kind === 'exact') {
        const resolved = resolvedBirth ?? resolveBirthClock({ ...birth, ...birth.clock });
        return [natalCivilDay(resolved.utcTimestamp, birth)];
      }
      return [birth.calendar === 'lunar'
        ? lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth)
        : { year: birth.year, month: birth.month, day: birth.day }];
    }
    return source.birthRange ? rangeBirthDays(source.birthRange) : [];
  })();
  // 日月年运均在各自基准日的北京正午采样；计算周岁时将同一瞬时投影回出生地。
  const reference = zone ? natalCivilDay(beijingNoonForDate(anchor), zone) : anchor;
  const ages = [...new Set(birthDays.map(b => computeExactAge(b, reference)).filter(age => age >= 0))].sort((a, b) => a - b);
  const subjectAge = ages[0] ?? null;
  return { subjectAge, ages, referenceDate: formatCivilDate(reference), isMinor: subjectAge !== null && subjectAge < 16 };
}
