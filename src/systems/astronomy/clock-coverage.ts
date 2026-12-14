import coverage from './time-coverage.json';
import { DAY_MS } from '../shared/julian-day';

// 只引用与逐日表一起生成的资料分界，显示端无需加载星历。日期均以 UTC 零时为界。
export const mjdDate = (mjd: number) => new Date((mjd - 40587) * DAY_MS).toISOString().slice(0,10);
export const forecastClockNote = '星历以UTC近似UT1，ΔT按UTC零时分界：USNO历史半年值，' +
  mjdDate(coverage.startMjd) + '起IERS观测至' + mjdDate(coverage.lastObservedMjd) +
  '、IERS预报至' + mjdDate(coverage.dailyEndMjd) + '、USNO预报至' +
  mjdDate(coverage.forecastEndMjd) + '，其后外推，未来闰秒未定。';
