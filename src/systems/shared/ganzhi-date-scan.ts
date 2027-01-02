import { inputError } from '../../core/domain-error-base';
import { getNoonGregorianDaySixtyCycle } from '../calendar';
import { SIXTY_CYCLE } from '../ganzhi-tables';
import { createTimezoneOffsetReader, resolveCivilDateThreshold } from './civil-time';

/** 返回给定日干支距离下一旬首日的天数（1..10）；非法干支抛输入校验错误。 */
export function nextXunStartOffset(dayGanZhi: string): number {
  const index = SIXTY_CYCLE.indexOf(dayGanZhi as (typeof SIXTY_CYCLE)[number]);
  if (index < 0) {
    throw inputError(`无效的六十甲子日干支：${dayGanZhi || '（空）'}。`, 'dayGanZhi');
  }
  return 10 - (index % 10);
}

export type GanzhiDateMatch = {
  date: string;
  monthDay: string;
  ganZhi: string;
  offsetDays: number;
};

/** 占时换算到盘面钟表后，以日历日午夜为界。真太阳时传校正时标，地方时传实占偏移。 */
export function chartCivilDayIndex(timestamp: number, timezoneOffsetMinutes = 480) {
  return Math.floor((timestamp + Math.round(timezoneOffsetMinutes * 60_000)) / 86_400_000);
}

export type FindNearestGanzhiOptions = {
  branches?: ReadonlySet<string> | readonly string[];
  stems?: ReadonlySet<string> | readonly string[];
  maxDays?: number;
  limit?: number;
  startOffsetDays?: number;
  timezoneOffsetMinutes?: number;
  timeZoneId?: string;
  requireNextXun?: boolean;
  dayGanZhi?: string;
  /** 晚子换日口径：传 '23:00' 且当地钟表小时为 23 时，起扫基准日顺延次日。 */
  ziHourMode?: '23:00' | '00:00';
};

/** 按公历日中午取干支，日柱子初换日不改变次日公历日期。 */
export function findNearestGanzhiDates(
  startUtcMs: number,
  options: FindNearestGanzhiOptions,
): GanzhiDateMatch[] {
  if (!Number.isFinite(startUtcMs)) return [];
  const branchSet = options.branches ? new Set(options.branches) : null;
  const stemSet = options.stems ? new Set(options.stems) : null;
  const maxDays = options.maxDays ?? 60;
  const limit = options.limit ?? 2;
  let startOffset = options.startOffsetDays ?? 1;
  const results: GanzhiDateMatch[] = [];

  const read = options.timeZoneId ? createTimezoneOffsetReader(options.timeZoneId) : undefined;
  const effectiveOffsetMinutes = options.timezoneOffsetMinutes ?? (read ? read(startUtcMs) * 60 : undefined);
  let firstDay = chartCivilDayIndex(startUtcMs, effectiveOffsetMinutes);
  if (options.ziHourMode === '23:00') {
    const localMs = startUtcMs + Math.round((effectiveOffsetMinutes ?? 480) * 60_000);
    if (new Date(localMs).getUTCHours() === 23) firstDay += 1;
  }
  if (options.requireNextXun) {
    const baseGanZhi = options.dayGanZhi ?? (() => {
      const baseDate = new Date(firstDay * 86_400_000);
      return getNoonGregorianDaySixtyCycle(baseDate.getUTCFullYear(), baseDate.getUTCMonth() + 1, baseDate.getUTCDate());
    })();
    startOffset = Math.max(startOffset, nextXunStartOffset(baseGanZhi));
  }
  for (let offset = startOffset; offset <= maxDays; offset++) {
    const d = new Date((firstDay + offset) * 86_400_000);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const gz = getNoonGregorianDaySixtyCycle(y, m, day);
    const stem = gz[0] ?? '';
    const branch = gz[1] ?? '';
    const hit = (!branchSet && !stemSet) || branchSet?.has(branch) || stemSet?.has(stem);
    if (!hit) continue;
    if (options.timeZoneId && read) {
      const noon = d.getTime() + 43_200_000;
      const instant = noon - Math.round(read(noon) * 3_600_000);
      if (chartCivilDayIndex(instant, read(instant) * 60) !== firstDay + offset) {
        const { firstStartUtcMs } = resolveCivilDateThreshold({ year: y, month: m, day, timeZoneId: options.timeZoneId });
        if (chartCivilDayIndex(firstStartUtcMs, read(firstStartUtcMs) * 60) !== firstDay + offset) continue;
      }
    }
    results.push({
      date: `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      monthDay: `${m}/${day}`,
      ganZhi: gz,
      offsetDays: offset,
    });
    if (results.length >= limit) break;
  }
  return results;
}

/** 格式化最近干支候选日为精简短签（如「12/18 甲午、12/30 丙午」）。 */
export function formatNearestGanzhiMatches(matches: readonly GanzhiDateMatch[]): string {
  return matches.map((m) => `${m.monthDay} ${m.ganZhi}`).join('、');
}
