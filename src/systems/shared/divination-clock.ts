import { civilDayGanZhi, dayHourFromCivilDay } from './day-cycle';
import type { CivilDateTimeParts } from './civil-time';
import { projectInstantToTrueSolarClock, trueSolarBeijingTimestamp, trueSolarClockTimestamp } from './resolved-instant';

export { trueSolarClockTimestamp, projectInstantToTrueSolarClock as projectTrueSolarClock };

export interface TrueSolarTimeContext {
  standard: 'true-solar';
  longitude: number;
  referenceTimestamp: number;
  longitudeCorrectionMinutes: number;
  equationOfTimeMinutes: number;
  totalCorrectionMinutes: number;
}

/** 取数历日沿用有效钟表。23 时换日只移动历日，保持原时支与实际交节时刻。 */
export function divinationLunarDayTimestamp(timestamp: number, mode: '23:00' | '00:00') {
  return mode === '23:00' && new Date(timestamp + 8 * 3_600_000).getUTCHours() === 23
    ? timestamp + 3_600_000 : timestamp;
}

export function effectiveDivinationTimestamp(data: { timestamp: number; timeContext?: TrueSolarTimeContext }) {
  return data.timeContext
    ? trueSolarBeijingTimestamp(data.timestamp, data.timeContext.longitude, data.timeContext.equationOfTimeMinutes)
    : data.timestamp;
}

/** 民用或真太阳时钟表下的日、时干支；23 时按本项目口径换日。 */
export function civilDayHour(wall: Pick<CivilDateTimeParts, 'year' | 'month' | 'day' | 'hour'>) {
  return dayHourFromCivilDay(civilDayGanZhi(wall), wall.hour);
}

/** 子初的时柱沿用翌日日干，日柱可独立选择在午夜换日。 */
export function getTrueSolarDayHour(
  clock: ReturnType<typeof projectInstantToTrueSolarClock>,
  ziHourMode: '23:00' | '00:00' = '23:00',
) {
  return dayHourFromCivilDay(civilDayGanZhi(clock), clock.hour, ziHourMode);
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
  now?: string;
}): string {
  const { timestamp, timeContext } = options;
  const clock = new Date(timestamp + 8 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
  if (timeContext) {
    return `【时间】\n真太阳时：${clock}（经度 ${timeContext.longitude}°，按北京时间口径；年月及节气依实际起课时刻，日时依真太阳时）`;
  }
  return `【时间】\n起课：${clock}（北京时间）`;
}
