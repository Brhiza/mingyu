import type { DigestRecord } from './types';

export function digestFortune(rec: DigestRecord): string[] {
  const overview = rec.overview as { overallScore?: number; overallTier?: string; totalScore?: number; headline?: string; summary?: string } | undefined;
  if (!overview?.headline && !overview?.summary) return [];
  const score = typeof overview.overallScore === 'number' ? overview.overallScore : overview.totalScore;
  const label = rec.scope === 'yearly' ? '年运' : rec.scope === 'monthly' ? '月运' : '日运';
  const rating = typeof score === 'number' ? `（${overview.overallTier ? overview.overallTier + ' · ' : ''}综合分 ${score}）` : '';
  return [`${label}总览${rating}：${overview.headline ?? overview.summary ?? ''}`,
    ...(overview.summary && overview.summary !== overview.headline ? [overview.summary] : [])];
}
