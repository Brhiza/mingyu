import tables from './data/season-tables.json';
import type { SolarTerm } from 'tyme4ts';
import { getSolarTermBoundaries, getUtcSolarTermTimestamp } from '../calendar';
import { EARTHLY_BRANCHES, JIE_TERM_MONTH_INDEX } from '../ganzhi-foundation';

export type BaziCommanderMode = 'standard' | 'yuanhai';

// 当前项目采用的月令司权分日口径（《三命通会/滴天髓》折中表）与《渊海子平·详论节气歌》古法表。
type CommanderTable = Record<string, readonly (readonly [string, number])[]>;
const standardPeriods = tables.standard as unknown as CommanderTable;
const yuanhaiPeriods = { ...standardPeriods, ...(tables.yuanhai as unknown as CommanderTable) };
const DAY = 86_400_000;
export function termTimestamp(term: SolarTerm) {
  return getUtcSolarTermTimestamp(term);
}

/** 月令分日按实际交节瞬时计算，返回所选口径与可复核半开区间。 */
export function getMonthCommanderAt(timestamp: number, mode: BaziCommanderMode = 'standard') {
  if (!Number.isSafeInteger(timestamp) || timestamp % 1000 !== 0) throw new Error('月令时间须为整秒有效瞬时。');
  const boundaries = getSolarTermBoundaries(timestamp, 'jie');
  if (!boundaries.active) throw new Error('无法确定交节和月令司权范围。');
  const { term: jie, utcTimestamp: start } = boundaries.active;
  const next = boundaries.next?.term ?? jie.next(2);
  const end = boundaries.next?.utcTimestamp ?? termTimestamp(next);
  const branchIdx = JIE_TERM_MONTH_INDEX[jie.getName()];
  if (branchIdx === undefined) throw new Error('无法确定交节和月令司权范围。');
  const branch = EARTHLY_BRANCHES[(2 + branchIdx) % 12];
  const table = mode === 'yuanhai' ? yuanhaiPeriods : standardPeriods;
  const entries = table[branch];
  if (!entries || timestamp < start || timestamp >= end) throw new Error('无法确定交节和月令司权范围。');
  let from = start;
  for (let index = 0; index < entries.length; index++) {
    const [stem, days] = entries[index];
    const until = index === entries.length - 1 ? end : Math.min(from + days * DAY, end);
    if (timestamp < until) return { stem, branch, index, startTimestamp: from, endTimestamp: until, endExclusive: true as const,
      previousJie: { name: jie.getName(), timestamp: start }, nextJie: { name: next.getName(), timestamp: end },
      rule: tables.rules[mode === 'yuanhai' ? 'yuanhai' : 'standard'] };
    from = until;
  }
  throw new Error('无法定位月令司权阶段。');
}
