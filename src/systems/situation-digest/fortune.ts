import type { DigestRecord } from './types';

export function digestFortune(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const overview = rec.overview as { overallScore?: number; overallTier?: string; totalScore?: number; headline?: string; summary?: string } | undefined;
  const scope = typeof rec.scope === 'string' ? rec.scope : '';
  const score = typeof overview?.overallScore === 'number' ? overview.overallScore : overview?.totalScore;
  if (overview?.headline || overview?.summary) {
    lines.push(
      `${scope === 'yearly' ? '年运' : scope === 'monthly' ? '月运' : '日运'}总览${typeof score === 'number' ? `（${overview.overallTier ? `${overview.overallTier} · ` : ''}综合分 ${score}）` : ''}：${overview.headline ?? overview.summary ?? ''}`,
    );
  }
  if (overview?.summary && overview.summary !== overview.headline) {
    lines.push(overview.summary);
  }
  return lines;
}
