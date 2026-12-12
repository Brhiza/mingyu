import { inputError } from '../core/domain-error-base';
import { getSolarTermBoundaries, getSolarTermPillarsAt } from './calendar';
import { getSixtyCycleIndex, stepSixtyCycle } from './ganzhi-foundation';
import { createUtcTimestamp, daysInGregorianMonth, getCivilDateTimeAtFixedOffset, type CivilDateTimeParts } from './shared/civil-time';

export function chinaParts(timestamp: number) { return getCivilDateTimeAtFixedOffset(new Date(timestamp), 8); }
export function chinaTimestamp(value: CivilDateTimeParts) { return createUtcTimestamp(value.year, value.month - 1, value.day, value.hour - 8, value.minute, value.second); }

export function shiftCivilYears(value: CivilDateTimeParts, years: number) {
  const year = value.year + years;
  if (!Number.isInteger(years) || year < 1 || year > 9999) throw new RangeError('大运日期超出支持的公历年份。');
  return { ...value, year, day: Math.min(value.day, daysInGregorianMonth(year, value.month)) };
}

/** 按三天折一年、一天折四个月、一时辰折十天、一小时折五天、十二分钟折一天的传统起运算法推算交运时刻。 */
function addChildLimitDuration(
  birth: CivilDateTimeParts,
  addYear: number,
  addMonth: number,
  addDay: number,
  addHour: number,
  addMinute: number,
): CivilDateTimeParts {
  let minute = birth.minute + addMinute;
  let hour = birth.hour + addHour + Math.floor(minute / 60);
  minute %= 60;
  let day = birth.day + addDay + Math.floor(hour / 24);
  hour %= 24;
  const totalMonths = (birth.year + addYear) * 12 + (birth.month - 1) + addMonth;
  let year = Math.floor(totalMonths / 12);
  let month = (totalMonths % 12) + 1;
  let monthDays = daysInGregorianMonth(year, month);
  while (day > monthDays) {
    day -= monthDays;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    monthDays = daysInGregorianMonth(year, month);
  }
  return { year, month, day, hour, minute, second: birth.second };
}

type FortuneRule = 'exact-3days' | 'round-day' | undefined;
type SolarTermMode = 'exact-instant' | 'civil-day' | undefined;
const DAY_SECONDS = 86_400;
const MONTH_SECONDS = 21_600;

function dayPartsAtOffset(timestamp: number, timezoneOffset = 8) {
  const d = new Date(timestamp + timezoneOffset * 3_600_000);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function startOfDayAtOffset(timestamp: number, timezoneOffset = 8) {
  const offsetMs = timezoneOffset * 3_600_000;
  const p = dayPartsAtOffset(timestamp, timezoneOffset);
  return Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0) - offsetMs;
}

function endOfDayAtOffset(timestamp: number, timezoneOffset = 8) {
  const offsetMs = timezoneOffset * 3_600_000;
  const p = dayPartsAtOffset(timestamp, timezoneOffset);
  return Date.UTC(p.year, p.month - 1, p.day, 23, 59, 59) - offsetMs;
}

function getStartAge(birthTimestamp: number, termTimestamp: number, rule: FortuneRule, forward: boolean) {
  const rawSeconds = forward ? (termTimestamp - birthTimestamp) / 1000 : (birthTimestamp - termTimestamp) / 1000;
  let seconds = Math.max(0, rawSeconds);
  if (rule === 'round-day') {
    const days = Math.round(seconds / DAY_SECONDS);
    return { years: Math.floor(days / 3), months: (days % 3) * 4, days: 0, hours: 0, minutes: 0 };
  }
  const years = Math.floor(seconds / (12 * MONTH_SECONDS));
  seconds %= 12 * MONTH_SECONDS;
  const months = Math.floor(seconds / MONTH_SECONDS);
  seconds %= MONTH_SECONDS;
  return { years, months, days: Math.floor(seconds / 720), hours: Math.floor((seconds % 720) / 30), minutes: (seconds % 30) * 2 };
}

function firstDecadalDate(birth: CivilDateTimeParts, age: ReturnType<typeof getStartAge>, rule: FortuneRule) {
  const { years, months, days, hours, minutes } = age;
  if (rule !== 'round-day') return addChildLimitDuration(birth, years, months, days, hours, minutes);
  const totalMonths = (birth.year + years) * 12 + birth.month - 1 + months;
  const year = Math.floor(totalMonths / 12), month = totalMonths % 12 + 1;
  return { ...birth, year, month, day: Math.min(birth.day, daysInGregorianMonth(year, month)) };
}

/** 逐段取起运映射断点两侧的整秒，供各步大运分别比较交运极值。 */
export function* sampleDecadalTimelines(
  startTimestamp: number,
  endTimestamp: number,
  gender: 'male' | 'female',
  overrides: { yearStem: string; monthPillar: string; fortuneRule?: FortuneRule; solarTermMode?: SolarTermMode; timezoneOffset?: number },
) {
  const { yearStem, monthPillar, fortuneRule: rule, solarTermMode, timezoneOffset = 8 } = overrides;
  getSixtyCycleIndex(monthPillar);
  const forward = isForward(gender, yearStem);
  for (let cursor = startTimestamp; cursor < endTimestamp;) {
    const lookupTs = solarTermMode === 'civil-day' ? endOfDayAtOffset(cursor, timezoneOffset) : cursor;
    const { active, next } = getSolarTermBoundaries(lookupTs, 'jie');
    const termEnd = next ? (solarTermMode === 'civil-day' ? startOfDayAtOffset(next.utcTimestamp, timezoneOffset) : next.utcTimestamp) : Infinity;
    const end = Math.min(termEnd, endTimestamp);
    const term = (forward ? next : active)!;
    const termInfo = { name: term.term.getName(), timestamp: term.utcTimestamp };
    const termSecond = termInfo.timestamp / 1000;
    const startSecond = cursor / 1000, endSecond = end / 1000;
    const cuts = new Set([startSecond, endSecond]);
    if (termSecond > startSecond && termSecond < endSecond) cuts.add(termSecond);
    if (termSecond + 1 > startSecond && termSecond + 1 < endSecond) cuts.add(termSecond + 1);
    // 折算月含折算整年边界。整时、整日进位仍是同一条线性映射。
    const step = rule === 'round-day' ? DAY_SECONDS : MONTH_SECONDS;
    const phase = termSecond + (rule === 'round-day' ? DAY_SECONDS / 2 : 0);
    const cutStart = !forward && startSecond < termSecond ? termSecond : startSecond;
    for (let cut = phase + Math.floor((cutStart - phase) / step) * step; cut < endSecond; cut += step) {
      // 逆向跨过恰好等于阈值的一秒时，下一秒才进入较小的折算值。
      const boundary = cut + Number(cut < termSecond);
      if (boundary > cutStart && boundary < endSecond) cuts.add(boundary);
    }
    const wallOffsetSeconds = timezoneOffset * 3600;
    const wallDay = (second: number) => Math.floor((second + wallOffsetSeconds) / DAY_SECONDS);
    const nextMidnight = (wallDay(startSecond) + 1) * DAY_SECONDS - wallOffsetSeconds;
    for (let cut = nextMidnight; cut < endSecond; cut += DAY_SECONDS) cuts.add(cut);

    const ordered = [...cuts].sort((a, b) => a - b);
    for (let index = 1; index < ordered.length; index++) {
      const first = ordered[index - 1]!, last = ordered[index]! - 1;
      const firstTimeline = buildDecadalTimeline(first * 1000, chinaParts(first * 1000), forward, monthPillar, termInfo, rule);
      yield firstTimeline;
      if (first !== last) yield buildDecadalTimeline(last * 1000, chinaParts(last * 1000), forward, monthPillar, termInfo, rule);
      if (first === last || rule === 'round-day' || (!forward && first < termSecond)) continue;
      const atStart = firstTimeline.firstTimestamp / 1000;
      const slope = first < termSecond ? -119 : 121;
      const atEnd = atStart + (last - first) * slope;
      // Only entry into February 29 can reverse the ordering after adding years:
      // a non-leap destination year clamps that date back to February 28.
      const min = Math.min(atStart, atEnd), max = Math.max(atStart, atEnd);
      const chinaDay = (second: number) => Math.floor((second + 28_800) / DAY_SECONDS);
      for (let midnight = (chinaDay(min) + 1) * DAY_SECONDS - 28_800; midnight <= max; midnight += DAY_SECONDS) {
        const { month, day } = chinaParts(midnight * 1000);
        if (month !== 2 || day !== 29) continue;
        const offset = (midnight - atStart) / slope;
        const boundary = first + (slope > 0 ? Math.ceil(offset) : Math.floor(offset) + 1);
        for (const second of [boundary - 1, boundary]) {
          yield buildDecadalTimeline(second * 1000, chinaParts(second * 1000), forward, monthPillar, termInfo, rule);
        }
      }
    }
    cursor = end;
  }
}

function isForward(gender: 'male' | 'female', yearStem: string) {
  if (gender !== 'male' && gender !== 'female') throw inputError('十年干支大运需要提供性别，以确定顺逆行。');
  const yang = ['甲', '丙', '戊', '庚', '壬'].includes(yearStem);
  return gender === 'male' ? yang : !yang;
}

/** 以真实出生瞬时的东八区历表，按三日折一年确定起运和十二步大运。 */
export function calculateDecadalTimeline(
  birthTimestamp: number,
  gender: 'male' | 'female',
  overrides?: { yearStem?: string; monthPillar?: string; fortuneRule?: 'exact-3days' | 'round-day'; solarTermMode?: 'exact-instant' | 'civil-day'; timezoneOffset?: number },
) {
  if (!Number.isSafeInteger(birthTimestamp) || birthTimestamp % 1000 !== 0 || !Number.isFinite(new Date(birthTimestamp).getTime())) throw inputError('十年大运须提供整秒的有效出生瞬时。');
  if (gender !== 'male' && gender !== 'female') throw inputError('十年干支大运需要提供性别，以确定顺逆行。');
  const birth = chinaParts(birthTimestamp);
  const lookupTs = overrides?.solarTermMode === 'civil-day' ? endOfDayAtOffset(birthTimestamp, overrides.timezoneOffset ?? 8) : birthTimestamp;
  const pillars = overrides?.yearStem === undefined || overrides.monthPillar === undefined
    ? getSolarTermPillarsAt(lookupTs)
    : undefined;
  const yearStem = overrides?.yearStem ?? pillars!.year[0];
  const monthPillar = overrides?.monthPillar ?? pillars!.month;
  getSixtyCycleIndex(monthPillar);
  const forward = isForward(gender, yearStem);
  const { active, next } = getSolarTermBoundaries(lookupTs, 'jie');
  const term = (forward ? next : active)!;
  return buildDecadalTimeline(birthTimestamp, birth, forward, monthPillar, { name: term.term.getName(), timestamp: term.utcTimestamp }, overrides?.fortuneRule);
}

function buildDecadalTimeline(
  birthTimestamp: number,
  birth: CivilDateTimeParts,
  forward: boolean,
  monthPillar: string,
  term: { name: string; timestamp: number },
  rule: FortuneRule,
) {
  const startAge = getStartAge(birthTimestamp, term.timestamp, rule, forward);
  const first = firstDecadalDate(birth, startAge, rule);
  const cycles = Array.from({ length: 12 }, (_, index) => ({
    index,
    ganZhi: stepSixtyCycle(monthPillar, forward ? index + 1 : -index - 1),
    startTimestamp: chinaTimestamp(shiftCivilYears(first, index * 10)),
    endTimestamp: chinaTimestamp(shiftCivilYears(first, (index + 1) * 10)),
    endExclusive: true as const,
  }));
  return {
    birth,
    direction: forward ? 'forward' as const : 'backward' as const,
    monthPillar,
    startAge,
    term,
    firstTimestamp: chinaTimestamp(first),
    cycles,
  };
}
