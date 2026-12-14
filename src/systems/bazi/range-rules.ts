import type { BaziFlowRules } from './flow-boundaries';
import type { BaziRules } from './pillars';

/** 反推出生时段携带的四柱边界优先，其余取法沿用当前命盘。 */
export function baziRulesForBirth(rules?: BaziRules, range?: { rules?: BaziFlowRules }) {
  return range?.rules ? { ...rules, ...range.rules } : rules;
}
