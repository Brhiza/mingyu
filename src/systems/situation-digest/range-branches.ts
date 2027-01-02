import type { DigestRecord } from './types';

export type DigestRangeBranch = { startTimestamp: number; endTimestamp: number; chart?: DigestRecord; data?: DigestRecord };

export function digestRangeBranches(
  records: DigestRangeBranch[],
  digestBranch: (chart: DigestRecord) => string[],
): string[] {
  const branches: Array<{ interval: string; facts: string[] }> = [];
  for (const branch of records) {
    if (!branch || typeof branch !== 'object') return [];
    const { startTimestamp, endTimestamp } = branch;
    const chart = branch.data ?? branch.chart;
    const start = new Date(startTimestamp), end = new Date(endTimestamp);
    if (!chart || chart.kind === 'range' || !Number.isFinite(+start) || !Number.isFinite(+end) || start >= end) return [];
    branches.push({
      interval: `${start.toISOString()} 至 ${end.toISOString()}（起点含、终点不含）`,
      facts: digestBranch(chart),
    });
  }
  const sets = branches.slice(1).map(({ facts }) => new Set(facts));
  const common = sets.length ? branches[0].facts.filter((value) => sets.every((set) => set.has(value))) : [];
  const commonFacts = new Set(common);
  return [
    ...(common.length ? [`各分支共同要点：${common.join(' ')}`] : []),
    ...branches.map(({ interval, facts }, index) => {
      const details = facts.filter((fact) => !commonFacts.has(fact)).join(' ');
      return `分支 ${index + 1}｜${interval}${details ? `：${details}` : ''}`;
    }),
  ];
}
