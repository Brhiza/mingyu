import data from './data/scenarios.json';

export const weekdays: readonly string[] = data.weekdays;

export function isAwakeHour(range: string) {
  // 出生、交年可能把丑、寅、卯切在 02/04/06 时，须按完整的日间区间判断。
  const start = range.slice(0, 5);
  return data.dayPeriods.some(({ range: period }) => start >= period.slice(0, 5) && start < period.slice(-5));
}

export function bestByScore<T>(items: readonly T[], score: (item: T) => number): T | undefined {
  let best: T | undefined;
  let highest = -Infinity;
  for (const item of items) {
    const value = score(item);
    if (best === undefined || value > highest) {
      best = item;
      highest = value;
    }
  }
  return best;
}

export function futureCalendarDays(year: number, month: number, day: number, count: number) {
  const days = [];
  for (let offset = 1; offset <= count; offset++) {
    const date = new Date(Date.UTC(year, month - 1, day + offset));
    const y = date.getUTCFullYear(), m = date.getUTCMonth() + 1, d = date.getUTCDate();
    if (y < 1900 || y > 2100) continue;
    const weekday = weekdays[date.getUTCDay()] ?? '';
    const title = offset === 1 ? '明天' : offset === 2 ? '后天' : weekday;
    const dateKey = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    days.push({ y, m, d, offset, weekday, title, dateKey });
  }
  return days;
}
