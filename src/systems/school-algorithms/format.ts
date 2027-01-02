import { formatSections } from '../shared/declarative';
import { formatCappedList } from '../shared/list-format';
import type { SchoolAlgorithmEvaluation, SchoolStructuredVerdict } from './shared';
import { selectedSchoolGuides } from '../../prompt/schools';
import type { Method } from '../../method-meta';

function normalizeSignalKey(text: string): string {
  return text.trim().replace(/[。；，\s]+$/gu, '').replace(/\s+/g, '');
}

/** 跨流派事实对照：仅汇总支持/制约交集、独有立场与分数区间，不跨流派加权、排序或合分。 */
export function buildCrossSchoolConsensus(items: readonly SchoolAlgorithmEvaluation[]): string {
  const withVerdict = items.filter(
    (item): item is SchoolAlgorithmEvaluation & { structuredVerdict: SchoolStructuredVerdict } => Boolean(item.structuredVerdict),
  );
  if (withVerdict.length < 2) return '';

  const collectShared = (pick: (v: SchoolStructuredVerdict) => readonly string[]): string[] => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const item of withVerdict) {
      const seen = new Set<string>();
      for (const raw of pick(item.structuredVerdict)) {
        const label = raw.trim();
        const key = normalizeSignalKey(label);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const existing = counts.get(key);
        if (existing) existing.count += 1;
        else counts.set(key, { label, count: 1 });
      }
    }
    return [...counts.values()].filter((entry) => entry.count >= 2).map((entry) => entry.label);
  };

  const sharedFav = collectShared((v) => v.favorableSignals);
  const sharedRisk = collectShared((v) => v.riskSignals);
  const stanceEntries = withVerdict
    .map((item) => ({
      name: item.label.replace(/口径$/u, ''),
      stance: item.structuredVerdict.stance.trim(),
    }))
    .filter((entry) => entry.stance.length > 0);
  const uniqueStances = [...new Set(stanceEntries.map((s) => s.stance))];
  const stancePart = !stanceEntries.length
    ? ''
    : uniqueStances.length === 1
      ? `各派立场一致（${uniqueStances[0]}）`
      : `各派立场侧重：${stanceEntries.map((s) => `${s.name}＝${s.stance}`).join('／')}`;

  const scores = withVerdict
    .map((item) => item.structuredVerdict.score)
    .filter((score): score is number => typeof score === 'number' && Number.isFinite(score));
  const scorePart = scores.length >= 2
    ? `参考分分布 ${Math.min(...scores)}–${Math.max(...scores)}（极差 ${Math.max(...scores) - Math.min(...scores)}，不作均分或排序）`
    : '';

  const parts = [
    stancePart,
    sharedFav.length ? `共现支持：${formatCappedList(sharedFav, 4)}` : '',
    sharedRisk.length ? `共现制约：${formatCappedList(sharedRisk, 4)}` : '',
    scorePart,
  ].filter(Boolean);
  return parts.length ? `【跨流派事实对照】${parts.join('；')}。` : '';
}

const EXISTING_CONSENSUS_RE = /【跨流派共识与分歧研判】|【跨流派事实对照】/u;
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 只读取所选方法对应的盘面事实，给不产生评分或裁定的取证法使用。 */
export function readingEvidence<Id extends string>(
  method: Method, options: { schools?: readonly Id[] } | undefined, findings: Record<Id, () => string>,
) {
  if (!options?.schools?.length) return '';
  const lines = selectedSchoolGuides(method, options).map(({ id, label }) => `${label}：${findings[id as Id]()}`);
  return formatSections([{ title: '流派算法口径核验', lines }]);
}

export function formatSchoolAlgorithmSection(
  items: readonly SchoolAlgorithmEvaluation[],
  consensusSummary?: string,
  options?: { skipAutoConsensus?: boolean },
): string {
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
      const scorePart = typeof score === 'number' && Number.isFinite(score) ? `｜量化参考：${score}/100` : '';
      out.push(`- 结构化裁定：立场：${stance}｜焦点：${primaryFocus}${scorePart}；${keyConclusion}`);
      const visible = out.join('\n');
      for (const [heading, evidence] of [['支持条件', verdict.favorableSignals], ['制约条件', verdict.riskSignals]] as const) {
        const missing = [...new Set(evidence)].filter((item) => {
          if (!item) return false;
          const pattern = new RegExp(`(?<!非|不|无|未|勿)${escapeRegExp(item)}`, 'u');
          return !pattern.test(visible);
        });
        if (missing.length) out.push(`  · ${heading}：${missing.join('；')}`);
      }
    }
    return out;
  });
  if (items.some(item => item.structuredVerdict?.score !== undefined)) {
    lines.push('分值仅表示项目规则下的相对倾向，不代表现实概率，不跨流派加权、排序或合分。');
  }
  const trimmedConsensus = consensusSummary?.trim();
  const autoConsensus = !options?.skipAutoConsensus && !(trimmedConsensus && EXISTING_CONSENSUS_RE.test(trimmedConsensus))
    ? buildCrossSchoolConsensus(items)
    : '';
  return formatSections([{ title: '流派算法口径核验', lines: [...lines, trimmedConsensus, autoConsensus] }]);
}
