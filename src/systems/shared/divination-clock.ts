import { getProlepticGregorianDaySixtyCycle, getSolarYmdDaySixtyCycle } from '../calendar';
import { getHourSixtyCycle } from '../ganzhi-foundation';
import type { CivilDateTimeParts } from './civil-time';
import { projectInstantToTrueSolarClock, trueSolarClockTimestamp } from './resolved-instant';

export { trueSolarClockTimestamp, projectInstantToTrueSolarClock as projectTrueSolarClock };

export interface TrueSolarTimeContext {
  standard: 'true-solar';
  longitude: number;
  referenceTimestamp: number;
  longitudeCorrectionMinutes: number;
  equationOfTimeMinutes: number;
  totalCorrectionMinutes: number;
}

/** 民用或真太阳时钟表下的日、时干支；23 时按本项目口径换日。 */
export function civilDayHour(wall: Pick<CivilDateTimeParts, 'year' | 'month' | 'day' | 'hour'>) {
  const day = getSolarYmdDaySixtyCycle(wall.year, wall.month, wall.day, wall.hour);
  return { day, hour: getHourSixtyCycle(day, wall.hour) };
}

/** 子初的时柱沿用翌日日干，日柱可独立选择在午夜换日。 */
export function getTrueSolarDayHour(
  clock: ReturnType<typeof projectInstantToTrueSolarClock>,
  ziHourMode: '23:00' | '00:00' = '23:00',
) {
  const civilDay = getProlepticGregorianDaySixtyCycle({ year: clock.year, month: clock.month, day: clock.day, hour: 12 });
  const hourDay = getProlepticGregorianDaySixtyCycle(clock);
  return {
    day: ziHourMode === '00:00' ? civilDay : hourDay,
    hour: getHourSixtyCycle(hourDay, clock.hour),
  };
}

type TrueSolarCorrectionResult = Awaited<ReturnType<typeof import('../astronomy/true-solar').trueSolarTime>>;

export function buildTrueSolarTimeContext(
  correction: TrueSolarCorrectionResult,
  referenceTimestamp: number,
): TrueSolarTimeContext {
  return {
    standard: 'true-solar',
    longitude: correction.longitude,
    referenceTimestamp,
    longitudeCorrectionMinutes: correction.longitudeCorrectionMinutes,
    equationOfTimeMinutes: correction.equationOfTimeMinutes,
    totalCorrectionMinutes: correction.totalCorrectionMinutes,
  };
}

/** 按起课时刻与可选经度解析真太阳时上下文。 */
export async function resolveTrueSolarDivinationClock(
  date: Date,
  settings?: { timeStandard?: 'beijing' | 'civil' | 'true-solar'; longitude?: number },
): Promise<{
  correction: TrueSolarCorrectionResult;
  effectiveDate: Date;
  timeContext: TrueSolarTimeContext;
} | undefined> {
  if (settings?.timeStandard !== 'true-solar' || settings.longitude === undefined) return undefined;
  const { trueSolarTime } = await import('../astronomy/true-solar');
  const correction = trueSolarTime(date, settings.longitude);
  return {
    correction,
    effectiveDate: new Date(correction.effectiveTimestamp),
    timeContext: buildTrueSolarTimeContext(correction, date.getTime()),
  };
}

export function formatDivinationTimeSection(options: {
  timestamp: number;
  timeContext?: TrueSolarTimeContext;
  now: string;
}): string {
  const { timestamp, timeContext, now } = options;
  if (timeContext) {
    return `【时间】\n实际起课：${new Date(timeContext.referenceTimestamp).toISOString()}；真太阳时钟表：${new Date(timestamp + 8 * 3_600_000).toISOString().slice(0, 19)}（北京时间钟表口径）；经度 ${timeContext.longitude}°，经度修正 ${timeContext.longitudeCorrectionMinutes.toFixed(3)} 分钟，均时差 ${timeContext.equationOfTimeMinutes.toFixed(3)} 分钟。节气、年月及月将依据实际起课时刻，日时依据真太阳时；提示词时间：${now}。`;
  }
  return `【时间】\n起课：${new Date(timestamp).toISOString()}；历法时区 UTC+08:00；提示词时间：${now}。`;
}
