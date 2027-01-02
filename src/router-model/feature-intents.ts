import { instantChartTypes } from '../systems/shared/instant-schools';
import featureRules from './feature-rules.json';
import { methodIds, methodLabels } from '../method-meta';
import { compilePattern, compilePatterns, compileRules, type PatternRule } from './text-patterns';
import { DIVINATION_METHODS, ROUTER_METHOD_TRAITS, type MethodId } from './feature-methods';
import { normalizeQuery } from './feature-query';

export const RULE_METHOD_KEYWORDS: Record<string, RegExp> = compilePatterns(featureRules.ruleMethodKeywords);

const RULE_METHOD_PATTERNS = Object.entries(RULE_METHOD_KEYWORDS).map(([id, pattern]) => [
  id as MethodId, new RegExp(`(?<![a-z-])${id}(?![a-z-])`, 'gi'), pattern,
] as const);
const NEGATION_CORE_SRC = String.raw`(?:不想|不要(?!紧|太)|不用(?!担心|太|紧|怕|急|客气)|不(?:要|用|想)?合(?:婚|盘)|别再?|不拿|别拿|不看|别看|不排|别排|不抽|别抽|不算|别算|不测|别测|不查|别查|不起|别起|不问|别问|不是|并非|而非|而不是|拒绝|非(?!常)|\b(?:not|no|without|skip|avoid|don't|do\s+not)\b)`;
const EXPLICIT_NEGATION_RE = new RegExp(String.raw`${NEGATION_CORE_SRC}[^，,。！!？?；;]{0,12}$`, 'i');
const FEI_BUKE_PREFIX_RE = /非(?!常)[^，,。！!？?；;]{0,8}$/;
const FEI_BUKE_SUFFIX_RE = /^[^，,。！!？?；;]{0,6}不可/;
const NEGATED_METHOD_CLAUSE_RE = new RegExp(
  String.raw`${NEGATION_CORE_SRC}(?:(?!(?:只看|只算|只问|但看|但是|改看|改问|主要看|重点看|顺便看|[，,。！!？?；;\n])).){0,14}`,
  'gi',
);

export function stripNegatedMethodClauses(text: string): string {
  if (!text) return text;
  return text.replace(NEGATED_METHOD_CLAUSE_RE, (clause, offset: number) => {
    // 保留“非看八字不可”这类双重否定表达，避免误删用户唯一指定的术数。
    if (/^非(?!常)/.test(clause) && !/^(?:并非|而非|而不是)/.test(clause) &&
        (/不可/.test(clause) || FEI_BUKE_SUFFIX_RE.test(text.slice(offset + clause.length, offset + clause.length + 6)))) {
      return clause;
    }
    return ' ';
  });
}

const isNegatedAt = (query: string, start: number, end: number): boolean => {
  const prefix = query.slice(Math.max(0, start - 20), start);
  const negMatch = EXPLICIT_NEGATION_RE.exec(prefix);
  if (!negMatch) return false;
  if (FEI_BUKE_PREFIX_RE.test(negMatch[0]) && !/^(?:并非|而非|而不是|不|别|拒绝)/.test(negMatch[0]) &&
      FEI_BUKE_SUFFIX_RE.test(query.slice(end, end + 8))) {
    return false;
  }
  return true;
};

const matchesUnnegated = (query: string, pattern: RegExp): boolean => {
  const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  for (const hit of query.matchAll(global)) {
    if (!isNegatedAt(query, hit.index, hit.index + hit[0].length)) return true;
    if (!hit[0].length) break;
  }
  return false;
};
const COMMON_ENGLISH_METHOD_IDS = new Set<string>(['fortune', 'maya', 'calendar', 'instant', 'residential', 'almanac', 'runes']);
const NON_DIVINATION_OBJECT_IDS = new Set<string>(['maya', 'calendar']);
const NON_DIVINATION_SUFFIX_RE = /^\s*(?:(?:3d|做|学|搞|建)\s*)?(?:建模|动画|渲染|教程|软件|工程|日程|会议|提醒|邀请|同步|app\b)/i;
const EXPLICIT_ENGLISH_INVOCATION_RE = /(?:使用|用|走|跑|看|查|排|起|测|算|按|调用|试试|切换|换|改为?)\s*$/i;
const matchesEnglishMethodId = (text: string, methodId: string, start: number, end: number): boolean => {
  if (isNegatedAt(text, start, end)) return false;
  if (COMMON_ENGLISH_METHOD_IDS.has(methodId)) {
    const prefix = text.slice(Math.max(0, start - 12), start);
    if (!EXPLICIT_ENGLISH_INVOCATION_RE.test(prefix)) return false;
  }
  if (NON_DIVINATION_OBJECT_IDS.has(methodId) && NON_DIVINATION_SUFFIX_RE.test(text.slice(end, end + 16))) {
    return false;
  }
  return true;
};
const matchesRuleMethod = (text: string, effectiveText: string, [methodId, id, pattern]: (typeof RULE_METHOD_PATTERNS)[number]) => {
  if (matchesUnnegated(text, pattern)) return true;
  for (const hit of effectiveText.matchAll(id)) {
    if (matchesEnglishMethodId(effectiveText, methodId, hit.index, hit.index + hit[0].length)) return true;
  }
  return false;
};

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
  const lowerRaw = rawQuery.toLowerCase();
  const trimmedLower = lowerRaw.trim();
  if (METHOD_IDS.has(trimmedLower)) return trimmedLower as MethodId;
  for (const match of lowerRaw.matchAll(/[a-z]+(?:-[a-z]+)*/g)) {
    const id = match[0];
    if (!METHOD_IDS.has(id)) continue;
    if (!matchesEnglishMethodId(lowerRaw, id, match.index, match.index + id.length)) continue;
    return id as MethodId;
  }
  const exactLabel = EXACT_METHOD_LABELS.get(rawQuery.trim());
  if (exactLabel) return exactLabel;
  const effectiveQuery = stripNegatedMethodClauses(query);
  const ruleMethod = RULE_METHOD_PATTERNS.find((rule) => matchesRuleMethod(query, effectiveQuery, rule))?.[0];
  if (ruleMethod) return ruleMethod;
  const matchesNamed = (rule: PatternRule<MethodId>) =>
    !rule[2]?.test(effectiveQuery) && matchesUnnegated(query, rule[1]) && (rule[0] !== 'fortune' || !matchDivinationIntent(effectiveQuery));
  const named = EXPLICIT_METHOD_PATTERNS.find(matchesNamed);
  if (named?.[0] === 'instant') {
    // “按现在起一个奇门盘”指定了独立术数，不应退回默认即时八字。
    const other = EXPLICIT_METHOD_PATTERNS.find(rule =>
      !instantChartTypes.some(type => type === rule[0]) && rule[0] !== 'instant' && matchesNamed(rule));
    if (other) return other[0];
  }
  return named?.[0] ?? EXPLICIT_METHOD_LABELS.find(([label]) => effectiveQuery.includes(label))?.[1] ?? null;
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
  const effective = stripNegatedMethodClauses(query);
  const secondary = new Set<MethodId>();
  for (const rule of RULE_METHOD_PATTERNS) {
    if (matchesRuleMethod(effective, effective, rule)) secondary.add(rule[0]);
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
