import { formatSections } from '../shared/declarative';
import type { SchoolAlgorithmEvaluation } from './shared';
import { selectedSchoolGuides } from '../../prompt/schools';
import type { Method } from '../../method-meta';

/** 只读取所选方法对应的盘面事实，给不产生评分或裁定的取证法使用。 */
export function readingEvidence<Id extends string>(
  method: Method, options: { schools?: readonly Id[] } | undefined, findings: Record<Id, () => string>,
) {
  if (!options?.schools?.length) return '';
  const lines = selectedSchoolGuides(method, options).map(({ id, label }) => `${label}：${findings[id as Id]()}`);
  return formatSections([{ title: '流派算法口径核验', lines }]);
}

export function formatSchoolAlgorithmSection(items: readonly SchoolAlgorithmEvaluation[], consensusSummary?: string): string {
  if (!items.length) return '';
  const lines = items.flatMap(({ label, ruleFocus, findings, structuredVerdict: verdict }) => {
    const out: string[] = [];
    const prefix = ruleFocus ? `${label}：口径重心＝${ruleFocus}` : label;
    if (!findings.length) {
      out.push(`${prefix}。`);
    } else {
      let line = `${prefix}${ruleFocus ? '；' : '·'}本盘核验：${findings[0]}`;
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
      const visible = out.join('\n');
      for (const [heading, evidence] of [['支持条件', verdict.favorableSignals], ['制约条件', verdict.riskSignals]] as const) {
        const missing = [...new Set(evidence)].filter(item => item && !visible.includes(item));
        if (missing.length) out.push(`  · ${heading}：${missing.join('；')}`);
      }
    }
    return out;
  });
  if (items.some(item => item.structuredVerdict?.score !== undefined)) {
    lines.push('分值仅表示项目规则下的相对倾向，不代表现实概率，不跨流派加权、排序或合分。');
  }
  return formatSections([{ title: '流派算法口径核验', lines: [...lines, consensusSummary?.trim()] }]);
}
