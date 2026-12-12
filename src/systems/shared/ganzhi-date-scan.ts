import { getNoonGregorianDaySixtyCycle } from '../calendar';
import { BEIJING_TIMEZONE_HOURS, HOUR_MS } from './civil-time';

export type GanzhiDateMatch = {
  date: string;
  monthDay: string;
  ganZhi: string;
  offsetDays: number;
};

/** 从基准 UTC 时刻起向后扫描指定天数，找出命中目标地支或天干的最近公历日（按北京时间日柱）。 */
export function findNearestGanzhiDates(
  startUtcMs: number,
  options: {
    branches?: ReadonlySet<string> | readonly string[];
    stems?: ReadonlySet<string> | readonly string[];
    maxDays?: number;
    limit?: number;
    startOffsetDays?: number;
  },
): GanzhiDateMatch[] {
  if (!Number.isFinite(startUtcMs)) return [];
  const branchSet = options.branches ? new Set(options.branches) : null;
  const stemSet = options.stems ? new Set(options.stems) : null;
  const maxDays = options.maxDays ?? 60;
  const limit = options.limit ?? 2;
  const startOffset = options.startOffsetDays ?? 1;
  const results: GanzhiDateMatch[] = [];

  for (let offset = startOffset; offset <= maxDays; offset++) {
    const beijingMs = startUtcMs + BEIJING_TIMEZONE_HOURS * HOUR_MS + offset * 86_400_000;
    const d = new Date(beijingMs);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const gz = getNoonGregorianDaySixtyCycle(y, m, day);
    const stem = gz[0] ?? '';
    const branch = gz[1] ?? '';
    const hit = (branchSet ? branchSet.has(branch) : false) || (stemSet ? stemSet.has(stem) : false);
    if (!hit) continue;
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
