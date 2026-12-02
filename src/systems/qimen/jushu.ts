import { SIXTY_CYCLE } from '../ganzhi-foundation';
import type { SolarDay, SolarTerm } from 'tyme4ts';
import {
  beijingSolarTimeToUtcTimestamp, getHistoricalBeijingDateTimeParts,
  getSolarTermBoundaries, getSolarTermTime, getUtcSolarTermTimestamp,
  historicalBeijingLabelToUtcTimestamp, solarTimeFromCivilParts,
} from '../calendar';
import { getQimenDayGanZhi } from './calendar-cache';
import { applyBirthSolarCorrection } from '../birth-time';
import { trueSolarTime } from '../astronomy/true-solar';
import {
  BEIJING_TIMEZONE_HOURS, civilDateTimeToUtcTimestamp, getHistoricalTimezoneOffsetAt, shiftUtcTimestampByTimezone,
} from '../shared/civil-time';

export type QimenJuMethod = 'chaibu' | 'zhirun' | 'maoshan';
export type QimenChaoShenState = '正授' | '超神' | '接气';
export interface QimenJuShuResult {
  isYangDun: boolean;
  juShu: number;
  yuan: string;
  jieQi: string;
  actualJieQi?: string;
  juMethod: QimenJuMethod;
  fuTou?: string;
  fuTouDate?: string;
  chaoShenOrJieQi?: QimenChaoShenState;
  isZhiRun?: boolean;
  juMethodNote?: string;
}

// 每节上、中、下元局数；冬至至芒种为阳遁，夏至至大雪为阴遁。
const yangRules: Record<string, [number, number, number]> = {
  冬至: [1, 7, 4], 小寒: [2, 8, 5], 大寒: [3, 9, 6], 立春: [8, 5, 2], 雨水: [9, 6, 3], 惊蛰: [1, 7, 4],
  春分: [3, 9, 6], 清明: [4, 1, 7], 谷雨: [5, 2, 8], 立夏: [4, 1, 7], 小满: [5, 2, 8], 芒种: [6, 3, 9],
};
const yinRules: Record<string, [number, number, number]> = {
  夏至: [9, 3, 6], 小暑: [8, 2, 5], 大暑: [7, 1, 4], 立秋: [2, 5, 8], 处暑: [1, 4, 7], 白露: [9, 3, 6],
  秋分: [7, 1, 4], 寒露: [6, 9, 3], 霜降: [5, 8, 2], 立冬: [6, 9, 3], 小雪: [5, 8, 2], 大雪: [4, 7, 1],
};
function rule(term: string) {
  if (yangRules[term]) return { isYangDun: true, ju: yangRules[term] };
  if (yinRules[term]) return { isYangDun: false, ju: yinRules[term] };
  throw new Error(`找不到节气 "${term}" 对应的局数规则。`);
}

const upperFuTou = new Set(['甲子', '己卯', '甲午', '己酉']);
const yuanNames = ['上元', '中元', '下元'];
const dayDiff = (from: SolarDay, to: SolarDay) => Math.round(Number(to.getJulianDay()) - Number(from.getJulianDay()));
type TermClock = (timestamp: number) => Parameters<typeof solarTimeFromCivilParts>[0];
let activeTermClock: TermClock | undefined;
let useLegacyIntercalation = false;

export function qimenBirthSolarTermClock(longitude: number, timezone: number, legacyProjection = false): TermClock {
  return (timestamp) => {
    const solar = trueSolarTime(new Date(timestamp), longitude);
    if (legacyProjection) return getHistoricalBeijingDateTimeParts(solar.effectiveTimestamp);
    const corrected = applyBirthSolarCorrection(solar, timezone);
    return getHistoricalBeijingDateTimeParts(shiftUtcTimestampByTimezone(corrected.timestamp, timezone - BEIJING_TIMEZONE_HOURS));
  };
}

/** Scope the clock to a synchronous chart generation (the shared chart entry point supplies only civil zone arguments). */
export function withQimenTermClock<T>(clock: TermClock, calculate: () => T): T {
  const previous = activeTermClock;
  activeTermClock = clock;
  try {
    return calculate();
  } finally {
    activeTermClock = previous;
  }
}

/** Replay the published next-segment rule during a synchronous chart calculation. */
export function withLegacyQimenIntercalation<T>(calculate: () => T): T {
  const previous = useLegacyIntercalation;
  useLegacyIntercalation = true;
  try {
    return calculate();
  } finally {
    useLegacyIntercalation = previous;
  }
}

const qimenDay = (time: ReturnType<typeof solarTimeFromCivilParts>) =>
  time.getHour() >= 23 ? time.getSolarDay().next(1) : time.getSolarDay();

const termDay = (term: SolarTerm, offsetMinutes = 480, timeZoneId?: string, clock?: TermClock) => {
  if (clock) return qimenDay(solarTimeFromCivilParts(clock(getUtcSolarTermTimestamp(term))));
  if (offsetMinutes === 480 && !timeZoneId) {
    const localTime = getSolarTermTime(term);
    return qimenDay(localTime);
  }
  const instant = getUtcSolarTermTimestamp(term);
  const offset = timeZoneId ? getHistoricalTimezoneOffsetAt(new Date(instant), timeZoneId) : offsetMinutes / 60;
  const localTime = solarTimeFromCivilParts(
    getHistoricalBeijingDateTimeParts(shiftUtcTimestampByTimezone(instant, offset - BEIJING_TIMEZONE_HOURS)),
  );
  return qimenDay(localTime);
};
const formatDay = (day: SolarDay) => `${day.getYear()}-${String(day.getMonth()).padStart(2, '0')}-${String(day.getDay()).padStart(2, '0')}`;

/** 北京时间定局：交节按精确时刻，日干支在晚子时换日。 */
export function getQimenJuShu(
  solar: { year: number; month: number; day: number; hour: number; minute: number; second: number },
  juMethod: QimenJuMethod,
  reference?: { year: number; month: number; day: number; hour: number; minute: number; second: number },
  offsetMinutes = 480,
  timeZoneId?: string,
): QimenJuShuResult {
  if (juMethod !== 'chaibu' && juMethod !== 'zhirun' && juMethod !== 'maoshan') throw new Error(`未知的奇门定局方法：${String(juMethod)}。`);
  const time = solarTimeFromCivilParts(solar);
  const today = qimenDay(time);
  const clock = activeTermClock;
  const dayOfTerm = (term: SolarTerm) => termDay(term, offsetMinutes, timeZoneId, clock);
  const timestamp = reference
    ? beijingSolarTimeToUtcTimestamp(solarTimeFromCivilParts(reference))
    : offsetMinutes === 480 && !timeZoneId
      ? beijingSolarTimeToUtcTimestamp(time)
      : historicalBeijingLabelToUtcTimestamp(civilDateTimeToUtcTimestamp(solar, offsetMinutes / 60));
  const { active } = getSolarTermBoundaries(timestamp);
  if (!active) throw new Error('历表无法定位占时之前已交的节气。');
  const actualTerm = active.term;
  const actualJieQi = actualTerm.getName();
  if (juMethod === 'maoshan') {
    const yuanIndex = Math.min(2, Math.floor((timestamp - active.utcTimestamp) / (5 * 86_400_000)));
    const activeRule = rule(actualJieQi);
    return {
      isYangDun: activeRule.isYangDun, juShu: activeRule.ju[yuanIndex], yuan: yuanNames[yuanIndex],
      jieQi: actualJieQi, actualJieQi, juMethod, isZhiRun: false,
      juMethodNote: `茅山道人法定局：按${actualJieQi}交节瞬时起算，每五日一换元定${yuanNames[yuanIndex]}，不寻符头、不置闰`,
    };
  }

  if (juMethod === 'chaibu') {
    const index = SIXTY_CYCLE.indexOf(getQimenDayGanZhi(today));
    if (index < 0) throw new Error('无法识别定局日干支。');
    const yuanIndex = Math.floor(index / 5) % 3;
    const fuTou = SIXTY_CYCLE[index - index % 5];
    const fuTouDay = today.next(-(index % 5));
    const leadDays = dayDiff(fuTouDay, dayOfTerm(actualTerm));
    const activeRule = rule(actualJieQi);
    return {
      isYangDun: activeRule.isYangDun, juShu: activeRule.ju[yuanIndex], yuan: yuanNames[yuanIndex],
      jieQi: actualJieQi, actualJieQi, juMethod, fuTou, fuTouDate: formatDay(fuTouDay),
      chaoShenOrJieQi: leadDays === 0 ? '正授' : leadDays > 0 ? '超神' : '接气', isZhiRun: false,
      juMethodNote: `拆补法定局：${fuTou}为甲己符头，按日干支五日一元定${yuanNames[yuanIndex]}，不置闰`,
    };
  }

  // 从天然正授点逐个十五日段向前推算，累计超神达到门槛时在芒种或大雪后置闰。
  let anchor = actualTerm;
  let start: SolarDay | undefined;
  for (let i = 0; i < 240; i++, anchor = anchor.next(-1)) {
    const candidate = dayOfTerm(anchor);
    if (!candidate.isAfter(today) && upperFuTou.has(getQimenDayGanZhi(candidate))) { start = candidate; break; }
  }
  if (!start) throw new Error('置闰法无法在前十年内定位天然正授符头。');
  const segments = Math.floor(dayDiff(start, today) / 15);
  let activeTerm = anchor, intercalary = false;
  for (let i = 0; i < segments; i++) {
    const nextStart: SolarDay = start.next(15);
    const nextTerm = activeTerm.next(1);
    const nextIntercalary: boolean = !intercalary && ['芒种', '大雪'].includes(activeTerm.getName())
      && (useLegacyIntercalation ? dayDiff(nextStart, dayOfTerm(nextTerm)) : dayDiff(start, dayOfTerm(activeTerm))) >= 9;
    start = nextStart;
    if (!nextIntercalary) activeTerm = nextTerm;
    intercalary = nextIntercalary;
  }
  const yuanIndex = Math.floor(dayDiff(start, today) / 5);
  const fuTouDay = start.next(yuanIndex * 5);
  const jieQi = activeTerm.getName(), leadDays = dayDiff(start, dayOfTerm(activeTerm));
  const activeRule = rule(jieQi);
  const state: QimenChaoShenState = intercalary ? '超神' : leadDays === 0 ? '正授' : leadDays > 0 ? '超神' : '接气';
  const note = intercalary
    ? `置闰法定局：${jieQi}累计超神达到置闰门槛，重复本节三元；当前为闰奇${yuanNames[yuanIndex]}`
    : state === '正授' ? `置闰法定局：${jieQi}交节日恰逢上元符头，为正授${yuanNames[yuanIndex]}`
    : state === '超神' ? `置闰法定局：上元符头先于${jieQi}交节${leadDays}个整日，为超神${yuanNames[yuanIndex]}`
    : `置闰法定局：${jieQi}交节先于上元符头${Math.abs(leadDays)}个整日，为接气${yuanNames[yuanIndex]}`;
  return {
    isYangDun: activeRule.isYangDun, juShu: activeRule.ju[yuanIndex], yuan: yuanNames[yuanIndex],
    jieQi, actualJieQi, juMethod, fuTou: getQimenDayGanZhi(fuTouDay), fuTouDate: formatDay(fuTouDay),
    chaoShenOrJieQi: state, isZhiRun: intercalary, juMethodNote: note,
  };
}
