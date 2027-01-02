import { inputError } from '../../core/domain-error-base';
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

export interface ShichenLongitudeBound {
  degrees: number;
  normalizedDegrees: number;
  hemisphere: '东经' | '西经';
  label: string;
  crossesDateLine: boolean;
}

export interface ShichenLongitudeWindow {
  eot: number;
  minutesPastBoundary: number;
  minutesToNextBoundary: number;
  west: ShichenLongitudeBound;
  east: ShichenLongitudeBound;
  crossesDateLine: boolean;
  dateLineNote?: string;
}

function wrapLongitude(degrees: number): number {
  let wrapped = degrees;
  while (wrapped > 180) wrapped -= 360;
  while (wrapped < -180) wrapped += 360;
  return wrapped;
}

function buildLongitudeBound(rawDegrees: number): ShichenLongitudeBound {
  const normalizedDegrees = wrapLongitude(rawDegrees);
  const hemisphere = normalizedDegrees < 0 ? '西经' : '东经';
  return {
    degrees: rawDegrees,
    normalizedDegrees,
    hemisphere,
    label: `${hemisphere}${Math.abs(normalizedDegrees).toFixed(1)}°`,
    crossesDateLine: Math.abs(rawDegrees) > 180,
  };
}

/** 计算当前时辰西侧（上一时辰）与东侧（下一时辰）的真太阳时换时经度阈值，归一化到 [-180, 180] 覆盖全球时区。 */
export function shichenLongitudeWindow(
  timestamp: number,
  offset: number,
  hour: number,
  minute: number,
  second = 0,
): ShichenLongitudeWindow {
  if (![timestamp, offset, hour, minute, second].every(Number.isFinite)) {
    throw inputError('换时经度计算的时间参数须为有限数值。');
  }
  if (hour < 0 || hour >= 24 || minute < 0 || minute >= 60 || second < 0 || second >= 60) {
    throw inputError('当地钟表时分秒须在有效 24 小时制范围内（时 0–23，分/秒 0–59）。');
  }
  const eot = trueSolarTime(new Date(timestamp), 120).equationOfTimeMinutes;
  const minutesPastBoundary = ((hour + 1) % 2) * 60 + minute + second / 60;
  const minutesToNextBoundary = 120 - minutesPastBoundary;
  const west = buildLongitudeBound(offset * 15 - (minutesPastBoundary + eot) / 4);
  const east = buildLongitudeBound(offset * 15 + (minutesToNextBoundary - eot) / 4);
  const crossesDateLine = west.crossesDateLine || east.crossesDateLine;
  return {
    eot,
    minutesPastBoundary,
    minutesToNextBoundary,
    west,
    east,
    crossesDateLine,
    ...(crossesDateLine ? { dateLineNote: '换时经度跨国际日期变更线（±180°），须另核当地日界口径。' } : {}),
  };
}

/** 地支时辰整点分界依次为 01、03、…、23 点，午夜位于子时中央。 */
export function shichenBoundaryMinutes(hour: number, minute: number) {
  const distToPrevOdd = ((hour + 1) % 2) * 60 + minute;
  return { distToPrevOdd, minDist: Math.min(distToPrevOdd, 120 - distToPrevOdd) };
}
