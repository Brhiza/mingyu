import type { FortuneScope, TargetDate } from '../../router-model/fortune-scope';
import { createTimezoneOffsetReader, formatCivilDate, HOUR_MS, parseIsoTimestamp, resolveWallClockWithDstPolicy, type CivilTimeZoneInput } from '../shared/civil-time';
import { lunarBirthToCivilDate } from '../lunar-birth-date';
import { getUtcDateParts } from '../shared/fixed-offset-time';
import { skyCivilIntervals } from './civil-windows';

/** 出生地墙上钟年月日时分秒。西占小限、七政洞微均按平年二月末过闰日生日。 */
export function anniversaryAt(natalWall: number, year: number) {
  const birthday = new Date(natalWall);
  const month = birthday.getUTCMonth();
  birthday.setUTCFullYear(year);
  if (birthday.getUTCMonth() !== month) birthday.setUTCDate(0);
  return birthday.getTime();
}

export function astroCivilClock(zone: CivilTimeZoneInput = {}) {
  const offsetAt = zone.timeZoneId ? createTimezoneOffsetReader(zone.timeZoneId) : () => zone.timezone ?? 0;
  const toWall = (instant: number) => instant + offsetAt(instant) * HOUR_MS;
  const fromWall = (wall: number) => {
    if (!zone.timeZoneId) return wall - offsetAt(wall) * HOUR_MS;
    return resolveWallClockWithDstPolicy(wall, offsetAt);
  };
  const dates = (start: number, end: number) => skyCivilIntervals(
    getUtcDateParts(new Date(start)), getUtcDateParts(new Date(end)),
    { timeZoneId: zone.timeZoneId, timezone: zone.timezone ?? 0 });
  return { toWall, fromWall, dates };
}

/** 先还原真正指定的日/月，不把相邻背景月当目标。undefined 为未指定，空数组为无有效交集。 */
export function skyTargetWindows(
  scope: FortuneScope, timingText: string, natalTs: number, civil: ReturnType<typeof astroCivilClock>,
) {
  const windows: { from: number; until: number; label: string; age?: number }[] = [];
  const midnight = ({ year, month, day }: TargetDate) => Date.UTC(year, month - 1, day);
  const festival = scope.springFestival;
  if (festival && (festival.year < 1900 || festival.year > 2199)) return windows;
  const cut = festival && midnight(lunarBirthToCivilDate(festival.year, 1, 1));
  const append = (start: number, end: number, label: string, age?: number) => {
    if (cut !== undefined && festival?.side === 'before' && end > cut) {
      end = cut;
      label += `（截至春节前一日${new Date(cut - 1).toISOString().slice(0, 10)}）`;
    } else if (cut !== undefined && festival?.side === 'after' && start < cut) {
      start = cut;
      label += `（自春节${new Date(cut).toISOString().slice(0, 10)}起）`;
    }
    if (start >= end) return;
    const intervals = civil.dates(start, end);
    for (const [i, { startUtcMs: from, endUtcMs: until }] of intervals.entries()) {
      if (until <= Math.max(from, natalTs)) continue;
      const part = intervals.length > 1 ? `（跨日回拨第${i + 1}段）` : '';
      const same = windows.find(w => w.from === Math.max(from, natalTs) && w.until === until);
      if (same) same.label = `${label}${part}（${same.label}）`;
      else windows.push({ from: Math.max(from, natalTs), until, ...(age !== undefined && { age }),
        label: label + part + (from < natalTs ? '（自出生时起）' : '') });
    }
  };
  const appendDates = (first: TargetDate, last: TargetDate) => {
    const start = formatCivilDate(first), end = formatCivilDate(last);
    append(midnight(first), midnight({ ...last, day: last.day + 1 }), start === end ? start : `${start}至${end}`);
  };
  if (scope.calendarPeriods) {
    for (const { start, end } of scope.calendarPeriods.ranges) appendDates(start, end);
  } else if (scope.explicitMonths?.length || scope.focus === 'month-term') {
    for (const { year, month } of scope.explicitMonths ?? scope.months) {
      append(Date.UTC(year, month - 1, 1), Date.UTC(year, month, 1), `${year}年${month}月`);
    }
  } else if (scope.granularity === 'day') {
    const days = scope.anchorDate ? [scope.anchorDate] : scope.dates;
    const instants = scope.focus !== 'explicit-dates' ? [] : Array.from(
      timingText.matchAll(/\b(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})\b/gi),
      ([raw, date]) => ({ raw, date, ts: parseIsoTimestamp(raw) }),
    ).filter(({ ts }) => Number.isFinite(ts));
    for (let i = 0; i < days.length; i++) {
      const day = days[i];
      const exact = instants.filter(({ date }) => date === formatCivilDate(day));
      if (exact.length) {
        for (const { raw, ts } of exact) {
          if (ts >= natalTs && !windows.some(w => w.from === ts && w.until === ts + 1)) {
            windows.push({ from: ts, until: ts + 1, label: `${raw}（当地${new Date(civil.toWall(ts)).toISOString().slice(0, 23)}）` });
          }
        }
        continue;
      }
      while (scope.focus !== 'explicit-dates' && !instants.length && i + 1 < days.length && midnight(days[i + 1]) === midnight({ ...days[i], day: days[i].day + 1 })) i++;
      appendDates(day, days[i]);
    }
  } else if (scope.explicitAgeSpans?.length || scope.explicitAges?.length || scope.explicitYears.length) {
    const natalWall = civil.toWall(natalTs);
    const birthYear = new Date(natalWall).getUTCFullYear();
    const stamp = (time: number) => new Date(civil.toWall(time)).toISOString().slice(0, 19).replace('T', ' ');
    const ageTargets = scope.explicitAgeSpans?.length
      ? scope.explicitAgeSpans.map(({ age, system }) => ({ age, nominal: system === 'nominalAge' }))
      : (scope.explicitAges ?? []).map((age) => ({ age, nominal: scope.explicitAgeSystem === 'nominalAge' }));
    for (const { age, nominal } of ageTargets) {
      const year = birthYear + age - Number(nominal);
      if (nominal) {
        append(Date.UTC(year, 0, 1), Date.UTC(year + 1, 0, 1), `${age}虚岁（民用年差加一，当地${year}年）`, age);
        continue;
      }
      const startOf = (y: number) => y === birthYear ? natalTs
        : civil.fromWall(anniversaryAt(natalWall, y));
      const from = startOf(year), until = startOf(year + 1);
      if (from < natalTs || until <= from) continue;
      windows.push({ from, until, age, label: `${age}周岁（生日钟点换岁），当地[${stamp(from)}, ${stamp(until)})` });
    }
    for (const year of scope.explicitYears) {
      const start = Date.UTC(year, 0, 1), end = Date.UTC(year + 1, 0, 1);
      append(start, end, `${year}年`);
    }
  } else return undefined;
  return windows;
}

export function skyTargetYears(windows: NonNullable<ReturnType<typeof skyTargetWindows>>, civil: ReturnType<typeof astroCivilClock>) {
  const years = new Set<number>();
  for (const { from, until } of windows) {
    const last = new Date(civil.toWall(until - 1)).getUTCFullYear();
    for (let y = new Date(civil.toWall(from)).getUTCFullYear(); y <= last; y++) years.add(y);
  }
  return [...years].sort((a, b) => a - b);
}
