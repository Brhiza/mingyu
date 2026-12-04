import { formatSections } from '../shared/declarative';
import type { SchoolAlgorithmEvaluation } from './shared';

export function formatSchoolAlgorithmSection(items: readonly SchoolAlgorithmEvaluation[], consensusSummary?: string): string {
  if (!items.length) return '';
  const lines = items.map(({ label, ruleFocus, findings, structuredVerdict: verdict }) => {
    const base = `${label}：口径重心＝${ruleFocus}；本盘核验：${findings.join('；')}。`;
    if (!verdict) return base;
    const { stance, primaryFocus, score, keyConclusion } = verdict;
    const scoreTag = typeof score === 'number' ? `[量化分=${score}/100]` : '';
    return `${base}｜结构化裁定：[立场=${stance}][焦点=${primaryFocus}]${scoreTag} ${keyConclusion}`;
  });
  return formatSections([{ title: '流派算法口径核验', lines: [...lines, consensusSummary?.trim()] }]);
}
