import { formatSections } from '../shared/declarative';
import type { SchoolAlgorithmEvaluation } from './shared';

export function formatSchoolAlgorithmSection(items: readonly SchoolAlgorithmEvaluation[], consensusSummary?: string): string {
  if (!items.length) return '';
  const lines = items.flatMap(({ label, ruleFocus, findings, structuredVerdict: verdict }) => {
    const out: string[] = [];
    const prefix = `${label}：口径重心＝${ruleFocus}`;
    if (!findings.length) {
      out.push(`${prefix}。`);
    } else {
      let line = `${prefix}；本盘核验：${findings[0]}`;
      let first = true;
      for (const finding of findings.slice(1)) {
        if (line.length + 1 + finding.length <= 240) {
          line += `；${finding}`;
          continue;
        }
        out.push(first ? `${line}；` : line);
        line = `  · ${finding}`;
        first = false;
      }
      out.push(first ? `${line}。` : line);
    }
    if (verdict) {
      const { stance, primaryFocus, score, keyConclusion } = verdict;
      const scorePart = typeof score === 'number' ? `｜量化参考：${score}/100` : '';
      out.push(`- 结构化裁定：立场：${stance}｜焦点：${primaryFocus}${scorePart}；${keyConclusion}`);
    }
    return out;
  });
  return formatSections([{ title: '流派算法口径核验', lines: [...lines, consensusSummary?.trim()] }]);
}
