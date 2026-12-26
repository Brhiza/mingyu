import { getNoonGregorianDaySixtyCycle } from '../calendar';
import { createTimezoneOffsetReader, resolveCivilDateThreshold } from './civil-time';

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

/** 按公历日中午取干支，日柱子初换日不改变次日公历日期。 */
export function findNearestGanzhiDates(
  startUtcMs: number,
  options: {
    branches?: ReadonlySet<string> | readonly string[];
    stems?: ReadonlySet<string> | readonly string[];
    maxDays?: number;
    limit?: number;
    startOffsetDays?: number;
    timezoneOffsetMinutes?: number;
    timeZoneId?: string;
  },
): GanzhiDateMatch[] {
  if (!Number.isFinite(startUtcMs)) return [];
  const branchSet = options.branches ? new Set(options.branches) : null;
  const stemSet = options.stems ? new Set(options.stems) : null;
  const maxDays = options.maxDays ?? 60;
  const limit = options.limit ?? 2;
  const startOffset = options.startOffsetDays ?? 1;
  const results: GanzhiDateMatch[] = [];

  const firstDay = chartCivilDayIndex(startUtcMs, options.timezoneOffsetMinutes);
  const read = options.timeZoneId ? createTimezoneOffsetReader(options.timeZoneId) : undefined;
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
