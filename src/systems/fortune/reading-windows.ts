import data from './data/scenarios.json';

export const weekdays: readonly string[] = data.weekdays;

export function isAwakeHour(range: string) {
  // Check the actual prefixes so partially specified hours keep their original behavior.
  return !data.sleepHours.some((hour) => range.startsWith(hour + ':'));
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
