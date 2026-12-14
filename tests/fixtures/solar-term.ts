import { SolarTerm } from 'tyme4ts';

// 直接从现代历表的北京时间取交节秒，独立于业务代码的时区换算。
export function referenceTermTimestamp(year: number, index: number) {
  const t = SolarTerm.fromIndex(year, 0).next(index).getJulianDay().getSolarTime();
  return Date.UTC(t.getYear(), t.getMonth() - 1, t.getDay(), t.getHour() - 8, t.getMinute(), t.getSecond());
}
