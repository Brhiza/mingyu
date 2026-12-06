import { inputError } from '../../core/domain-error-base';

/** 对合盘双人候选组合去重汇总共同事实与分歧事实，支持分页。 */
export function aggregateCandidateFacts<
  A extends { index: number | null },
  B extends { index: number | null },
  Fact,
>(options: {
  first: readonly A[];
  second: readonly B[];
  maxTotal: number;
  zeroOrLimitError: string;
  extractFacts: (a: A, b: B) => readonly Fact[];
  page?: { offset?: number; limit?: number };
  limitation: string;
}) {
  const { first, second, maxTotal, zeroOrLimitError, extractFacts, page, limitation } = options;
  const total = first.length * second.length;
  if (!total || total > maxTotal) throw inputError(zeroOrLimitError);
  const facts = new Map<string, { fact: Fact; count: number; example: { person1Index: number | null; person2Index: number | null } }>();
  for (const a of first) {
    for (const b of second) {
      const seen = new Set<string>();
      for (const fact of extractFacts(a, b)) {
        const key = JSON.stringify(fact);
        if (seen.has(key)) continue;
        seen.add(key);
        const existing = facts.get(key);
        if (existing) existing.count++;
        else facts.set(key, { fact, count: 1, example: { person1Index: a.index, person2Index: b.index } });
      }
    }
  }
  const all = [...facts.values()];
  const variable = all.filter((item) => item.count < total);
  const offset = page?.offset ?? 0;
  const limit = page?.limit ?? 100;
  if (offset > 0 && offset >= variable.length) throw inputError('候选变化事实分页偏移超出范围。');
  return {
    person1Candidates: first.length,
    person2Candidates: second.length,
    total,
    common: all.filter((item) => item.count === total),
    variable: variable.slice(offset, offset + limit),
    variableTotal: variable.length,
    page: { offset, limit, nextOffset: offset + limit < variable.length ? offset + limit : null },
    limitation,
  };
}

/** 多年流年同步取样时刻：默认当年 6 月 15 日 04:00Z，不在重叠区间内时按策略取边界或中点。 */
export function resolveSyncYearSampleTimestamp(
  year: number,
  startTimestamp: number,
  endTimestamp: number,
  fallback: 'clamp' | 'midpoint' = 'clamp',
): number {
  const preferred = Date.UTC(year, 5, 15, 4, 0, 0);
  if (preferred >= startTimestamp && preferred < endTimestamp) return preferred;
  return fallback === 'midpoint'
    ? Math.floor((startTimestamp + endTimestamp) / 2)
    : Math.min(Math.max(preferred, startTimestamp), endTimestamp - 1000);
}
