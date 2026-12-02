import type { SchoolAlgorithmEvaluation } from './shared';

export function formatSchoolAlgorithmSection(
  items: readonly SchoolAlgorithmEvaluation[],
  consensusSummary?: string,
): string {
  if (!items.length) return '';
  const body = items
    .map((item) => {
      const base = `${item.label}：口径重心＝${item.ruleFocus}；本盘核验：${item.findings.join('；')}。`;
      if (!item.structuredVerdict) return base;
      const v = item.structuredVerdict;
      const scoreTag = typeof v.score === 'number' ? `[量化分=${v.score}/100]` : '';
      return `${base}｜结构化裁定：[立场=${v.stance}][焦点=${v.primaryFocus}]${scoreTag} ${v.keyConclusion}`;
    })
    .join('\n');
  const consensusBlock = consensusSummary?.trim() ? `\n${consensusSummary.trim()}` : '';
  return `【流派算法口径核验】\n${body}${consensusBlock}`;
}
