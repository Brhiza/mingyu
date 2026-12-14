import { getSolarTermBoundaries, getSolarTermPillarsAt } from '../../calendar';

type Interval = { startTimestamp: number; endTimestamp: number };

/** 对同一组当地日期对应的 UTC 区间再按十二节切分。只合并相邻、年月干支均同的区间。 */
export function splitLifetimeFlowMonths(intervals: readonly Interval[]) {
  const rows: (Interval & { year: string; month: string })[] = [];
  for (const interval of intervals) {
    let startTimestamp = interval.startTimestamp;
    while (startTimestamp < interval.endTimestamp) {
      const { next } = getSolarTermBoundaries(startTimestamp, 'jie');
      const endTimestamp = Math.min(next?.utcTimestamp ?? Infinity, interval.endTimestamp);
      if (endTimestamp <= startTimestamp) throw new Error('奇门终身局流月交节次序无效。');
      const { year, month } = getSolarTermPillarsAt(startTimestamp);
      const last = rows.at(-1);
      if (last && last.endTimestamp === startTimestamp && last.year === year && last.month === month) {
        last.endTimestamp = endTimestamp;
      } else {
        rows.push({ year, month, startTimestamp, endTimestamp });
      }
      startTimestamp = endTimestamp;
    }
  }
  return rows;
}
