import { inputError } from '../core/domain-error-base';
import { getSolarTermBoundaries, getSolarTermPillarsAt } from './calendar';
import { getSixtyCycleIndex, stepSixtyCycle } from './ganzhi-foundation';
import { BEIJING_TIMEZONE_HOURS, addCivilMonths, createUtcTimestamp, daysInGregorianMonth, getCivilDateTimeAtFixedOffset, type CivilDateTimeParts } from './shared/civil-time';

export function chinaParts(timestamp: number) { return getCivilDateTimeAtFixedOffset(new Date(timestamp), 8); }
export function chinaTimestamp(value: CivilDateTimeParts) { return createUtcTimestamp(value.year, value.month - 1, value.day, value.hour - 8, value.minute, value.second); }

export function shiftCivilYears(value: CivilDateTimeParts, years: number) {
  const year = value.year + years;
  if (!Number.isInteger(years) || year < 1 || year > 9999) throw new RangeError('大运日期超出支持的公历年份。');
  return { ...value, ...addCivilMonths(value, years * 12) };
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
type Jie = { name: string; timestamp: number };
type DecadalBasis = {
  yearStem: string;
  monthPillar: string;
  fortuneRule?: FortuneRule;
  monthCommander: { previousJie: Jie; nextJie: Jie };
};
const DAY_SECONDS = 86_400;
const MONTH_SECONDS = 21_600;
const BEIJING_SECONDS = BEIJING_TIMEZONE_HOURS * 3600;
const chinaDay = (second: number) => Math.floor((second + BEIJING_SECONDS) / DAY_SECONDS);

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
  return { ...birth, ...addCivilMonths(birth, years * 12 + months) };
}

/** 逐段取起运映射断点两侧的整秒，供各步大运分别比较交运极值。 */
function* decadalBoundaryTimelines(
  startTimestamp: number,
  endTimestamp: number,
  gender: 'male' | 'female',
  basis: DecadalBasis,
) {
  const { yearStem, monthPillar, fortuneRule: rule, monthCommander } = basis;
  getSixtyCycleIndex(monthPillar);
  const forward = isForward(gender, yearStem);
  // 分段已按当地日界和交节规则选定前后节。日历进位则与 buildDecadalTimeline 同用北京时间。
  const termInfo = forward ? monthCommander.nextJie : monthCommander.previousJie;
  if (startTimestamp < endTimestamp) {
    const termSecond = termInfo.timestamp / 1000;
    const startSecond = startTimestamp / 1000, endSecond = endTimestamp / 1000;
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
    const nextMidnight = (chinaDay(startSecond) + 1) * DAY_SECONDS - BEIJING_SECONDS;
    for (let cut = nextMidnight; cut < endSecond; cut += DAY_SECONDS) cuts.add(cut);

    const ordered = [...cuts].sort((a, b) => a - b);
    for (let index = 1; index < ordered.length; index++) {
      const first = ordered[index - 1]!, last = ordered[index]! - 1;
      const firstTimeline = buildDecadalTimeline(first * 1000, chinaParts(first * 1000), forward, monthPillar, termInfo, rule);
      yield firstTimeline;
      if (first !== last) yield buildDecadalTimeline(last * 1000, chinaParts(last * 1000), forward, monthPillar, termInfo, rule);
      // 按交节日换月时，实际节刻可能落在选定方向的反侧。此段折算为零，
      // 起运即出生，已经按北京时间午夜切开，只需取两端。
      if (first === last || rule === 'round-day' || (forward ? first >= termSecond : first < termSecond)) continue;
      const atStart = firstTimeline.firstTimestamp / 1000;
      const slope = forward ? -119 : 121;
      const atEnd = atStart + (last - first) * slope;
      // Only entry into February 29 can reverse the ordering after adding years:
      // a non-leap destination year clamps that date back to February 28.
      const min = Math.min(atStart, atEnd), max = Math.max(atStart, atEnd);
      for (let midnight = (chinaDay(min) + 1) * DAY_SECONDS - BEIJING_SECONDS; midnight <= max; midnight += DAY_SECONDS) {
        const { month, day } = chinaParts(midnight * 1000);
        if (month !== 2 || day !== 29) continue;
        const offset = (midnight - atStart) / slope;
        const boundary = first + (slope > 0 ? Math.ceil(offset) : Math.floor(offset) + 1);
        for (const second of [boundary - 1, boundary]) {
          if (second < first || second > last) continue;
          yield buildDecadalTimeline(second * 1000, chinaParts(second * 1000), forward, monthPillar, termInfo, rule);
        }
      }
    }
  }
}

type DecadalWindow = { startTimestamp: number; endTimestamp: number; monthCommander: DecadalBasis['monthCommander'] };

function ageScore(age: ReturnType<typeof getStartAge>) {
  return (((age.years * 12 + age.months) * 30 + age.days) * 24 + age.hours) * 60 + age.minutes;
}

/** 同一年干、月柱的有序候选。相邻时柱可合并，排除的时段以及不同节月不能填平。 */
export function calculateDecadalRange(
  segments: readonly DecadalWindow[],
  gender: 'male' | 'female',
  basis: Omit<DecadalBasis, 'monthCommander'>,
) {
  const windows: DecadalWindow[] = [];
  for (const { startTimestamp, endTimestamp, monthCommander } of segments) {
    const prev = windows.at(-1);
    if (prev?.endTimestamp === startTimestamp && prev.monthCommander.previousJie.timestamp === monthCommander.previousJie.timestamp) {
      prev.endTimestamp = endTimestamp;
    } else windows.push({ startTimestamp, endTimestamp, monthCommander });
  }
  const samples = windows.flatMap(({ startTimestamp, endTimestamp, monthCommander }) =>
    [...decadalBoundaryTimelines(startTimestamp, endTimestamp, gender, { ...basis, monthCommander })]);
  const first = samples[0];
  if (!first) throw inputError('起运计算需要有效出生时段。');
  let minStartAge = first.startAge;
  let maxStartAge = first.startAge;
  for (const { startAge } of samples) {
    if (ageScore(startAge) < ageScore(minStartAge)) minStartAge = startAge;
    if (ageScore(startAge) > ageScore(maxStartAge)) maxStartAge = startAge;
  }
  return {
    direction: first.direction, minStartAge, maxStartAge,
    cycles: first.cycles.map(({ index, ganZhi }) => {
      const starts = samples.map((sample) => sample.cycles[index]!.startTimestamp);
      const ends = samples.map((sample) => sample.cycles[index]!.endTimestamp);
      return {
        index, ganZhi, startTimestamp: Math.min(...starts), latestStartTimestamp: Math.max(...starts),
        earliestEndTimestamp: Math.min(...ends), endTimestamp: Math.max(...ends),
      };
    }),
  };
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
  basis?: DecadalBasis,
) {
  if (!Number.isSafeInteger(birthTimestamp) || birthTimestamp % 1000 !== 0 || !Number.isFinite(new Date(birthTimestamp).getTime())) throw inputError('十年大运须提供整秒的有效出生瞬时。');
  if (gender !== 'male' && gender !== 'female') throw inputError('十年干支大运需要提供性别，以确定顺逆行。');
  const birth = chinaParts(birthTimestamp);
  const pillars = basis ? undefined : getSolarTermPillarsAt(birthTimestamp);
  const yearStem = basis?.yearStem ?? pillars!.year[0];
  const monthPillar = basis?.monthPillar ?? pillars!.month;
  getSixtyCycleIndex(monthPillar);
  const forward = isForward(gender, yearStem);
  if (basis) {
    const term = forward ? basis.monthCommander.nextJie : basis.monthCommander.previousJie;
    return buildDecadalTimeline(birthTimestamp, birth, forward, monthPillar, term, basis.fortuneRule);
  }
  const { active, next } = getSolarTermBoundaries(birthTimestamp, 'jie');
  const term = (forward ? next : active)!;
  return buildDecadalTimeline(birthTimestamp, birth, forward, monthPillar, { name: term.term.getName(), timestamp: term.utcTimestamp }, undefined);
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
