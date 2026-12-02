import { getUtcDateTimeParts } from './shared/civil-time';
import { getHourSixtyCycle, getSixtyCycleIndex, getSixtyCycleName } from './ganzhi-foundation';

const DAY_MS = 86_400_000;
const DAY_ANCHOR = Date.UTC(1900, 0, 1);
const DAY_ANCHOR_INDEX = getSixtyCycleIndex('甲戌');

/** 用 UTC 字段承载当地视太阳时钟表。经度每度四分钟，东经为正。 */
export function projectTrueSolarClock(utcTimestamp: number, longitude: number, equationOfTimeMinutes: number) {
  const clockTimestamp = Math.floor((utcTimestamp + (longitude * 4 + equationOfTimeMinutes) * 60_000) / 1000) * 1000;
  return { clockTimestamp, ...getUtcDateTimeParts(new Date(clockTimestamp)) };
}

/** 子初的时柱沿用翌日日干，日柱可独立选择在午夜换日。 */
export function getTrueSolarDayHour(clock: ReturnType<typeof projectTrueSolarClock>, ziHourMode: '23:00' | '00:00' = '23:00') {
  const civilDayIndex = DAY_ANCHOR_INDEX + Math.floor((clock.clockTimestamp - DAY_ANCHOR) / DAY_MS);
  const hourDay = getSixtyCycleName(civilDayIndex + Number(clock.hour === 23));
  return {
    day: ziHourMode === '00:00' ? getSixtyCycleName(civilDayIndex) : hourDay,
    hour: getHourSixtyCycle(hourDay, clock.hour),
  };
}
