import { NATAL_FOCUS_KEYS } from '../shared/natal-rule-keys';
import tables from './data/bazi-tables.json';
import { resolveBaziRules } from '../defaults';
import type { BaziExtraPalaces, BaziRules } from './pillars';

type RuleLabel = { label: string; options: Record<string, string> };
const coreRuleLabels = Object.entries(tables.ruleLabels) as [keyof typeof tables.ruleLabels, RuleLabel][];
const optionalRuleLabels = Object.entries(tables.optionalRules) as [keyof typeof tables.optionalRules,
  { label: string; options: keyof typeof tables.optionalLabels }][];
const optionalLabels: Record<string, Record<string, string>> = tables.optionalLabels;
export const mingGongLabels = tables.ruleLabels.mingGongMethod.options;

/** 所用命身宫直接取自排盘。对照值仅在明列多口径时展示。 */
export function selectedMingShen(extra?: BaziExtraPalaces) {
  return extra ? `命宫${extra.mingGong.ganZhi}、身宫${extra.shenGong.ganZhi}` : '';
}

export function formatBaziRuleSummary(rules?: BaziRules, scope: 'full' | 'natal' | 'fortune' = 'full') {
  const resolved = resolveBaziRules(rules);
  const full = scope === 'full';
  return [
    ...coreRuleLabels.filter(([key]) => {
      if (key === 'mingGongMethod' && !resolved.includeExtraPalaces) return false;
      return full || key in NATAL_FOCUS_KEYS || (scope === 'fortune' && key === 'fortuneRule');
    }).map(([key, { label, options }]) => {
      const value = key === 'nightZiStemMode' && resolved.ziHourMode === '23:00' ? 'next-day' : String(resolved[key]);
      return `${label}=${options[value] ?? value}`;
    }),
    ...optionalRuleLabels.flatMap(([key, { label, options }]) => {
      if (!full && !(key in NATAL_FOCUS_KEYS)) return [];
      const value = rules?.[key];
      return value ? [`${label}=${optionalLabels[options][value] ?? value}`] : [];
    }),
  ].join('，');
}
