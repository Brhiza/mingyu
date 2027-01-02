import type { DigestRecord } from './types';

export type DigestRangeBranch = { startTimestamp: number; endTimestamp: number; chart?: DigestRecord; data?: DigestRecord };

export function digestRangeBranches(
  records: DigestRangeBranch[],
  digestBranch: (chart: DigestRecord) => string[],
): string[] {
  const branches: Array<{ originalIndex: number; interval: string; facts: string[] }> = [];
  let skipped = 0;
  for (const [i, branch] of records.entries()) {
    if (!branch || typeof branch !== 'object') {
      skipped += 1;
      continue;
    }
    const { startTimestamp, endTimestamp } = branch;
    const chart = branch.data ?? branch.chart;
    const start = new Date(startTimestamp), end = new Date(endTimestamp);
    if (!chart || chart.kind === 'range' || !Number.isFinite(+start) || !Number.isFinite(+end) || start >= end) {
      skipped += 1;
      continue;
    }
    branches.push({
      originalIndex: i + 1,
      interval: `${start.toISOString()} 至 ${end.toISOString()}（起点含、终点不含）`,
      facts: digestBranch(chart),
    });
  }
  if (!branches.length) {
    return skipped ? [`各分支异常未计入（共 ${skipped} 段）。`] : [];
  }
  const sets = branches.slice(1).map(({ facts }) => new Set(facts));
  const common = sets.length ? branches[0]!.facts.filter((value) => sets.every((set) => set.has(value))) : [];
  const commonFacts = new Set(common);
  const splitPrefix = (fact: string) => {
    const idx = fact.indexOf('：');
    return idx > 0 && idx <= 12 ? fact.slice(0, idx) : undefined;
  };
  const sharedPrefixes = new Set<string>();
  const divergentPrefixes = new Set<string>();
  if (branches.length >= 2) {
    const prefixMaps = branches.map(({ facts }) => {
      const map = new Map<string, string>();
      for (const fact of facts) {
        if (commonFacts.has(fact)) continue;
        const prefix = splitPrefix(fact);
        if (prefix) map.set(prefix, fact);
      }
      return map;
    });
    const allPrefixes = new Set(prefixMaps.flatMap((m) => [...m.keys()]));
    for (const prefix of allPrefixes) {
      const vals = prefixMaps.map((m) => m.get(prefix)).filter((v): v is string => Boolean(v));
      if (vals.length === branches.length) divergentPrefixes.add(prefix);
    }
    for (const fact of common) {
      const prefix = splitPrefix(fact);
      if (prefix) sharedPrefixes.add(prefix);
    }
  }
  return [
    ...(skipped ? [`说明：另有 ${skipped} 个异常分支未计入对照。`] : []),
    ...(common.length ? [`各分支共同要点：${common.join(' ')}`] : []),
    ...(divergentPrefixes.size ? [`跨分支差异字段：${[...divergentPrefixes].join('、')}`] : []),
    ...branches.map(({ originalIndex, interval, facts }) => {
      const details = facts.filter((fact) => !commonFacts.has(fact)).join(' ');
      return `分支 ${originalIndex}｜${interval}${details ? `：${details}` : ''}`;
    }),
  ];
}
