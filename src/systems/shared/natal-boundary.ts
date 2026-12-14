import { trueSolarTime } from '../astronomy/true-solar';
import { checkChinaDst } from '../birth-time';
import { getCivilDateTimeAtFixedOffset, HOUR_MS, parseIsoTimestamp } from './civil-time';

/** 仅用于比较未启用中国历史夏令时校正的备选时辰。缺口与回拨不能直接减一小时。 */
export function alternateDstClock(localDateTime: string) {
  const local = parseIsoTimestamp(`${localDateTime}Z`);
  const wall = getCivilDateTimeAtFixedOffset(new Date(local), 0);
  const dst = checkChinaDst(wall.year, wall.month, wall.day, wall.hour, wall.minute);
  if (!dst.inDst || dst.nonexistent || dst.ambiguous) return undefined;
  const shifted = getCivilDateTimeAtFixedOffset(new Date(local - HOUR_MS), 0);
  const crosses = shifted.hour % 2 === 0;
  if (!crosses && shifted.minute > 20) return undefined;
  // 若退一小时后刚好在时辰起点附近，再列经度校正可能退入的前一时辰。
  const adjacent = getCivilDateTimeAtFixedOffset(new Date(local - (crosses ? 1 : 2) * HOUR_MS), 0);
  return { shifted, crosses, adjacent, timestamp: local - 9 * HOUR_MS };
}

export function previousShichenLongitude(timestamp: number, offset: number, minutesPastBoundary: number) {
  const eot = trueSolarTime(new Date(timestamp), 120).equationOfTimeMinutes;
  const degrees = offset * 15 - (minutesPastBoundary + eot) / 4;
  // 国际日期变更线两侧还须结合当地日期口径，不给出越界或反向的经度。
  if (Math.abs(degrees) > 180 || offset > 11 || offset <= -9) return null;
  return { label: `${degrees < 0 ? '西经' : '东经'}${Math.abs(degrees).toFixed(1)}°`, eot };
}

/** 地支时辰整点分界依次为 01、03、…、23 点，午夜位于子时中央。 */
export function shichenBoundaryMinutes(hour: number, minute: number) {
  const distToPrevOdd = ((hour + 1) % 2) * 60 + minute;
  return { distToPrevOdd, minDist: Math.min(distToPrevOdd, 120 - distToPrevOdd) };
}
