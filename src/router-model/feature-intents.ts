import { instantChartTypes } from '../systems/shared/instant-schools';
import featureRules from './feature-rules.json';
import { methodIds, methodLabels } from '../method-meta';
import { compilePattern, compilePatterns, compileRules, type PatternRule } from './text-patterns';
import { DIVINATION_METHODS, ROUTER_METHOD_TRAITS, type MethodId } from './feature-methods';
import { normalizeQuery, NEGATED_CLAUSE_RE } from './feature-query';

export const RULE_METHOD_KEYWORDS: Record<string, RegExp> = compilePatterns(featureRules.ruleMethodKeywords);

const RULE_METHOD_PATTERNS = Object.entries(RULE_METHOD_KEYWORDS).map(([id, pattern]) => [
  id as MethodId, new RegExp(`(?<![a-z-])${id}(?![a-z-])`), pattern,
] as const);
const EXPLICIT_NEGATION_RE = /(?:不想|不要|不用|别再?|不拿|别拿|不看|别看|不排|别排|不抽|别抽|不算|别算|拒绝|非)[^，,。！!？?；;]{0,8}$/;
const matchesUnnegated = (query: string, pattern: RegExp): boolean => {
  const hit = pattern.exec(query);
  if (!hit) return false;
  const prefix = query.slice(Math.max(0, hit.index - 12), hit.index);
  return !EXPLICIT_NEGATION_RE.test(prefix);
};
const matchesRuleMethod = (text: string, [, id, pattern]: (typeof RULE_METHOD_PATTERNS)[number]) =>
  matchesUnnegated(text, pattern) || matchesUnnegated(text, id);

export type ExplicitDivinationIntent = 'hexagram' | 'lesson' | 'lots' | 'cards' | 'general';

const matches = <T>(query: string, [, pattern, exclude]: PatternRule<T>) => pattern.test(query) && !exclude?.test(query);
const DIVINATION_PATTERNS: readonly PatternRule<ExplicitDivinationIntent>[] = compileRules(featureRules.DIVINATION_PATTERNS);

export function matchDivinationIntent(query: string): ExplicitDivinationIntent | null {
  return DIVINATION_PATTERNS.find((rule) => matches(query, rule))?.[0] ?? null;
}

export const detectExplicitDivinationIntent = (rawQuery: string) => matchDivinationIntent(normalizeQuery(rawQuery));

export const CHART_INTENT_PATTERN = compilePattern(featureRules.CHART_INTENT_PATTERN);

const EXPLICIT_METHOD_LABELS = methodIds
  .map((method) => [normalizeQuery(methodLabels[method]), method] as const)
  .sort(([a], [b]) => b.length - a.length);

// All 48 methods now have neural weight columns; explicit keyword patterns retain priority for named routing.
const EXPLICIT_METHOD_PATTERNS: readonly PatternRule<MethodId>[] = compileRules(featureRules.EXPLICIT_METHOD_PATTERNS);
const METHOD_IDS = new Set<string>(methodIds);
const EXACT_METHOD_LABELS = new Map<string, MethodId>(methodIds.slice().reverse().map((id) => [methodLabels[id], id]));

export function matchExplicitMethod(rawQuery: string, query: string): MethodId | null {
  const explicitId = rawQuery.toLowerCase().match(/[a-z]+(?:-[a-z]+)*/g)?.find((id) => METHOD_IDS.has(id));
  if (explicitId) return explicitId as MethodId;
  const exactLabel = EXACT_METHOD_LABELS.get(rawQuery.trim());
  if (exactLabel) return exactLabel;
  const ruleMethod = RULE_METHOD_PATTERNS.find((rule) => matchesRuleMethod(query, rule))?.[0];
  if (ruleMethod) return ruleMethod;
  const matchesNamed = (rule: PatternRule<MethodId>) =>
    !rule[2]?.test(query) && matchesUnnegated(query, rule[1]) && (rule[0] !== 'fortune' || !matchDivinationIntent(query));
  const named = EXPLICIT_METHOD_PATTERNS.find(matchesNamed);
  if (named?.[0] === 'instant') {
    // “按现在起一个奇门盘”指定了独立术数，不应退回默认即时八字。
    const other = EXPLICIT_METHOD_PATTERNS.find(rule =>
      !instantChartTypes.some(type => type === rule[0]) && rule[0] !== 'instant' && matchesNamed(rule));
    if (other) return other[0];
  }
  return named?.[0] ?? EXPLICIT_METHOD_LABELS.find(([label]) => query.includes(label))?.[1] ?? null;
}

export const detectExplicitMethod = (rawQuery: string) => matchExplicitMethod(rawQuery, normalizeQuery(rawQuery));

const PURE_INVOCATION_CHUNK_RE = compilePattern(featureRules.PURE_INVOCATION_CHUNK_RE);

export function extractSubstantiveQuestion(rawQuery: string): string {
  const trimmed = rawQuery.trim();
  if (!trimmed || PURE_INVOCATION_CHUNK_RE.test(trimmed)) return '';

  const segments = trimmed.match(/[^，,。！!？?；;：:\n]+[，,。！!？?；;：:\n]*|^[，,。！!？?；;：:\n]+/g)
    ?.map((segment) => segment.trim()).filter(Boolean) ?? [];

  return segments.length <= 1 ? trimmed : segments.filter((segment) => !PURE_INVOCATION_CHUNK_RE.test(segment))
    .join('').replace(/^[，,。！!？?、；;：:\s]+/, '').trim();
}

const SECONDARY_PATTERNS = featureRules.secondaryPatterns.map(([id, pattern, excluded]) =>
  [id as MethodId, compilePattern(pattern as string[]), excluded as MethodId[] | undefined] as const);
const NATAL_SECONDARY_PATTERN = compilePattern(featureRules.NATAL_SECONDARY_PATTERN);
const EVENT_SECONDARY_PATTERN = compilePattern(featureRules.EVENT_SECONDARY_PATTERN);

export function matchSecondaryMethods(query: string, primaryMethod: MethodId): MethodId[] {
  const effective = query.replace(NEGATED_CLAUSE_RE, ' ');
  const secondary = new Set<MethodId>();
  for (const rule of RULE_METHOD_PATTERNS) {
    if (matchesRuleMethod(effective, rule)) secondary.add(rule[0]);
  }
  for (const [method, pattern, excluded] of SECONDARY_PATTERNS) {
    if (!excluded?.includes(primaryMethod) && pattern.test(effective)) secondary.add(method);
  }
  if (ROUTER_METHOD_TRAITS[primaryMethod].category !== 'natal' && NATAL_SECONDARY_PATTERN.test(effective)) {
    secondary.add(effective.includes('紫微') ? 'ziwei' : 'bazi');
  }
  if (!DIVINATION_METHODS.has(primaryMethod) && primaryMethod !== 'almanac' && EVENT_SECONDARY_PATTERN.test(effective)) {
    secondary.add(/二选一|选a还是选b|谈判|策略/.test(effective) ? 'qimen' : 'liuyao');
  }
  secondary.delete(primaryMethod);
  return [...secondary];
}
