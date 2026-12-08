import featureRules from './feature-rules.json';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS } from '../systems/shared/ganzhi-constants';
import { METHOD_FAMILY, methodIds, methodLabels, type Method, type MethodFamily as RegistryFamily } from '../method-meta';
import { compilePattern, compilePatterns, PHONE_NUMBER, PLATE_RE, PLATE_SRC } from './text-patterns';

export const CLASSIFIER_METHODS = [
  'instant', 'random-divination', 'calendar', 'zhouyi', 'number-energy', 'character-query',
  'chinese-name', 'chinese-naming', 'bazi-reverse', 'tarot', 'lenormand', 'xiaoliuren', 'ssgw',
  'sanshan-shengbei', 'zhuge', 'runes', 'ziwei-cards', 'yapai', 'horary', 'wuyun-liuqi',
  'huangji-jingshi', 'jinkoujue', 'liuren', 'meihua', 'liuyao', 'taiyi', 'qimen',
  'qimen-lifetime', 'bazi', 'bazi-synastry', 'bazhai', 'xuankong', 'residential', 'almanac',
  'qizheng', 'qizheng-range', 'ziwei', 'ziwei-synastry', 'bazi-ziwei', 'astrolabe',
  'astrolabe-synastry', 'astrolabe-range', 'vedic', 'suyao', 'human-design', 'maya', 'minglu',
  'fortune',
] as const satisfies readonly Method[];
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

export type MethodId = Method;
export type BirthTimeStatus = 'exact' | 'range' | 'unknown' | 'not_provided';
export type TraditionPref = 'any' | 'eastern' | 'western_cards' | 'folk_signs';
export type DepthPref = 'quick' | 'standard' | 'deep';
export type WildInputKind =
  | 'pure_two_birthdates' | 'pure_birthdate' | 'pure_four_pillars' | 'pure_phone_or_plate'
  | 'pure_single_chars' | 'pure_numbers_2' | 'pure_numbers_3' | null;

export interface RouterInput {
  query: string;
  birthTimeStatus?: BirthTimeStatus;
  traditionPref?: TraditionPref;
  depthPref?: DepthPref;
  hasManualCast?: boolean;
  hasHouseFacing?: boolean;
  preferredChart?: MethodId | null;
  preferredDivination?: MethodId | null;
  disabledMethods?: readonly MethodId[];
}

export const METHOD_LABELS = methodLabels;

export const ROUTER_CATEGORY_LABELS = {
  natal: '命盘与合盘',
  'eastern-divination': '东方占卜',
  'cards-lots': '牌阵与灵签',
  'western-divination': '西方占卜',
  'fengshui-almanac': '风水与历法',
  'name-tools': '姓名与文字',
  'cycle-fortune': '运势与宏观周期',
} as const;
export type RouterMethodCategoryId = keyof typeof ROUTER_CATEGORY_LABELS;
export type MethodFamily =
  | 'bazi' | 'ziwei' | 'astrolabe' | 'qizheng' | 'vedic' | 'suyao' | 'horary' | 'human-design' | 'maya'
  | 'qimen' | 'liuyao' | 'liuren' | 'meihua' | 'cards' | 'runes' | 'fengshui' | 'almanac' | 'naming'
  | 'macro';

interface RouterMethodTraits {
  category: RouterMethodCategoryId | null;
  family: MethodFamily;
  linkedTo?: Method;
  natalPreferenceOrder?: number;
  preferredDivination?: true;
  defaultDisabled?: true;
}

const CATEGORY_BY_REGISTRY_FAMILY: Partial<Record<RegistryFamily, RouterMethodCategoryId | null>> = {
  instant: null, 'random-divination': null,
  calendar: 'fengshui-almanac', fengshui: 'fengshui-almanac', almanac: 'fengshui-almanac',
  zhouyi: 'name-tools', 'number-energy': 'name-tools', 'character-query': 'name-tools', naming: 'name-tools', 'bazi-reverse': 'name-tools',
  'card-sign': 'cards-lots', 'sanshan-shengbei': 'cards-lots', 'chinese-cards': 'cards-lots',
  runes: 'western-divination', horary: 'western-divination',
  xiaoliuren: 'eastern-divination', jinkoujue: 'eastern-divination', liuren: 'eastern-divination',
  meihua: 'eastern-divination', liuyao: 'eastern-divination', taiyi: 'eastern-divination', qimen: 'eastern-divination',
  'wuyun-liuqi': 'cycle-fortune', 'huangji-jingshi': 'cycle-fortune',
};
const FRAMEWORK_FAMILY: Partial<Record<RegistryFamily, MethodFamily>> = {
  instant: 'meihua', 'random-divination': 'meihua', 'sanshan-shengbei': 'meihua',
  calendar: 'almanac', zhouyi: 'liuyao', 'number-energy': 'naming', 'character-query': 'naming',
  'bazi-reverse': 'bazi', 'multi-natal': 'bazi',
  'card-sign': 'cards', 'chinese-cards': 'cards', xiaoliuren: 'liuren', jinkoujue: 'liuren',
  'wuyun-liuqi': 'macro', 'huangji-jingshi': 'macro', taiyi: 'macro',
  'qimen-lifetime': 'qimen', 'qizheng-range': 'qizheng', 'western-astro': 'astrolabe', 'western-astro-range': 'astrolabe',
};
export const NATAL_METHODS: MethodId[] = [
  'bazi', 'ziwei', 'bazi-ziwei', 'astrolabe', 'qizheng', 'minglu', 'qimen-lifetime',
  'vedic', 'suyao', 'human-design', 'maya',
];
const PREFERRED_DIVINATIONS = new Set<MethodId>([
  'tarot', 'lenormand', 'xiaoliuren', 'ssgw', 'sanshan-shengbei', 'zhuge', 'wuyun-liuqi', 'huangji-jingshi',
  'jinkoujue', 'liuren', 'meihua', 'liuyao', 'taiyi', 'qimen', 'runes', 'ziwei-cards', 'yapai', 'horary',
]);
const DEFAULT_DISABLED = new Set<MethodId>(['zhuge', 'wuyun-liuqi', 'huangji-jingshi', 'taiyi', 'fortune']);
const PARENT_METHOD: Partial<Record<MethodId, MethodId>> = { 'qizheng-range': 'qizheng', 'astrolabe-range': 'astrolabe' };
export const ROUTER_METHOD_TRAITS: Readonly<Record<MethodId, RouterMethodTraits>> = Object.fromEntries(methodIds.map((id) => {
  const registered = METHOD_FAMILY[id];
  const category = id === 'fortune' ? 'cycle-fortune' : CATEGORY_BY_REGISTRY_FAMILY[registered];
  const family = id === 'fortune' ? 'macro' : id === 'ssgw' || id === 'zhuge' ? 'meihua' : FRAMEWORK_FAMILY[registered] ?? registered;
  const natalIndex = NATAL_METHODS.indexOf(id);
  return [id, {
    category: category === undefined ? 'natal' : category, family,
    ...(PARENT_METHOD[id] && { linkedTo: PARENT_METHOD[id] }),
    ...(natalIndex >= 0 && { natalPreferenceOrder: natalIndex + 1 }),
    ...(PREFERRED_DIVINATIONS.has(id) && { preferredDivination: true }),
    ...(DEFAULT_DISABLED.has(id) && { defaultDisabled: true }),
  }];
})) as Record<MethodId, RouterMethodTraits>;
export const DIVINATION_METHODS: ReadonlySet<MethodId> = new Set(methodIds.filter((id) => {
  const { category, family } = ROUTER_METHOD_TRAITS[id];
  return category === null || category === 'cards-lots' || category === 'western-divination' ||
    (category === 'eastern-divination' && family !== 'macro');
}));

export const CALIBRATION_NATAL_METHODS = new Set<MethodId>([
  'bazi', 'ziwei', 'bazi-ziwei', 'astrolabe-range', 'qizheng-range', 'bazi-synastry', 'ziwei-synastry',
  'bazi-reverse', 'qimen-lifetime',
]);
export const WESTERN_CARDS_METHODS = new Set<MethodId>([
  'tarot', 'lenormand', 'astrolabe', 'astrolabe-synastry', 'astrolabe-range',
]);
export const FOLK_SIGNS_METHODS = new Set<MethodId>(['ssgw', 'zhuge']);
export const QUICK_METHODS = new Set<MethodId>([
  'xiaoliuren', 'meihua', 'jinkoujue', 'lenormand', 'fortune', 'ssgw', 'random-divination',
  'character-query', 'number-energy', 'calendar',
]);
export const DEEP_METHODS = new Set<MethodId>([
  'bazi-ziwei', 'minglu', 'qimen', 'liuren', 'residential', 'qimen-lifetime', 'taiyi', 'huangji-jingshi',
  'qizheng', 'astrolabe',
]);

// Each cell is a traditional character followed by its simplified form.

const CHARACTERS = new Map(featureRules.characterPairs.map(([traditional, simplified]) => [traditional, simplified]));
const TRADITIONAL_PATTERN = new RegExp(`[${[...CHARACTERS.keys()].join('')}]`, 'g');
const simplify = (text: string) => text.replace(TRADITIONAL_PATTERN, (character) => CHARACTERS.get(character)!);

const NORMALIZE_REPLACEMENTS = featureRules.normalizeReplacements.map(([pattern, text]) =>
  [compilePattern(pattern as string[]), text as string] as const);

function replaceQueryAliases(text: string): string {
  let normalized = text.replace(/\s+/g, ' ').trim();
  for (const [pattern, replacement] of NORMALIZE_REPLACEMENTS) normalized = normalized.replace(pattern, replacement);
  return normalized;
}

const foldQuery = (text: string) => simplify((text || '').normalize('NFKC').toLowerCase());
export const normalizeQuery = (raw: string) => replaceQueryAliases(foldQuery(raw));

const NON_CHAR_QUERY_SHORT_WORDS = new Set(featureRules.shortWords);

export const PILLAR_RE = new RegExp(`[${HEAVENLY_STEMS.join('')}][${EARTHLY_BRANCHES.join('')}]`, 'g');
const ISO_DATE_RE = /(?:19|20)\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}[日号]?|(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])/g;
const PHONE_GLOBAL = new RegExp(PHONE_NUMBER, 'g');
const PLATE_GLOBAL = new RegExp(PLATE_SRC, 'gi');
const PHONE_OR_PLATE = new RegExp(`${PHONE_NUMBER}|${PLATE_SRC}`, 'i');
const STRUCTURED_PUNCTUATION = /[\s,，、.;；:：\-/()（）【】\[\]?？!！]+/g;
const PILLAR_FILLER = /(乾造|坤造|四柱|干支|八字|男|女|反推|公历|出生|日期|查一下)/g;
const NUMBER_FILLER = /(手机号|手机|号码|尾号|车牌号|车牌|门牌号|门牌|看看|测一下|测测|好不好|怎么样|数字|能量|磁场|和|与|对比|哪个好)/g;
const DATE_FILLER = /(公历|阳历|农历|阴历|早上|上午|中午|下午|晚上|凌晨|半夜|左右|男|女|生|出生|和|与|合|配|北京|上海|广州|深圳|成都|杭州|南京|武汉|西安|重庆|长沙|青岛|苏州|天津|郑州)/g;
const DATE_CLOCK = /\d{1,2}[:点时]\d{0,2}分?半?/g;

function matchStructuredInput(text: string): WildInputKind {
  if (!text) return null;
  if (text.match(PILLAR_RE)?.length === 4 && !/(?:19|20)\d{2}/.test(text) &&
    text.replace(PILLAR_RE, '').replace(PILLAR_FILLER, '').replace(/[\s,，、.;；:：\-/()（）【】\[\]]+/g, '').length <= 6) {
    return 'pure_four_pillars';
  }
  if (PHONE_OR_PLATE.test(text) &&
    text.replace(PHONE_GLOBAL, '').replace(PLATE_GLOBAL, '').replace(NUMBER_FILLER, '')
      .replace(STRUCTURED_PUNCTUATION, '').length <= 6) return 'pure_phone_or_plate';

  const dates = text.match(ISO_DATE_RE)?.length ?? 0;
  if (dates) {
    const rest = text.replace(ISO_DATE_RE, '').replace(DATE_CLOCK, '').replace(DATE_FILLER, '')
      .replace(STRUCTURED_PUNCTUATION, '');
    if (rest.length <= (dates > 1 ? 8 : 6) && !/(?:运势|复盘|日运|月运|年运|流年|黄历|择日|吉日|宜忌)/.test(rest)) {
      return dates > 1 ? 'pure_two_birthdates' : 'pure_birthdate';
    }
  }
  const numbers = /^\d{1,3}\s*[,，、\s/\-]+\s*\d{1,3}(?:\s*[,，、\s/\-]+\s*(\d{1,3}))?$/.exec(text);
  if (numbers) return numbers[1] ? 'pure_numbers_3' : 'pure_numbers_2';
  const han = text.replace(/[\s,，、.;；:："'“”‘’「」『』()（）【】\[\]?？!！]+/g, '');
  return /^[\u4e00-\u9fff]{1,2}$/.test(han) && !NON_CHAR_QUERY_SHORT_WORDS.has(han) ? 'pure_single_chars' : null;
}

const LONG_TERM_PATTERN = compilePattern(featureRules.LONG_TERM_PATTERN);
const detectLongTermNatalIntent = (query: string): boolean => LONG_TERM_PATTERN.test(query);

const SHORT_TERM_PATTERN = compilePattern(featureRules.SHORT_TERM_PATTERN);
const detectShortTermEventIntent = (query: string): boolean => SHORT_TERM_PATTERN.test(query);

const TWO_PERSON_PATTERN = compilePattern(featureRules.TWO_PERSON_PATTERN);
const detectTwoPersonIntent = (query: string): boolean => TWO_PERSON_PATTERN.test(query);

export type ExplicitDivinationIntent = 'hexagram' | 'lesson' | 'lots' | 'cards' | 'general';

type PatternRule<T> = readonly [result: T, pattern: RegExp, qualifier?: RegExp];
function compileRules<T extends string>(rows: readonly (string | string[])[][]): PatternRule<T>[] {
  return rows.map(([result, pattern, qualifier]) => [
    result as T, compilePattern(pattern as string[]),
    Array.isArray(qualifier) ? compilePattern(qualifier) : undefined,
  ]);
}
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
  const named = EXPLICIT_METHOD_PATTERNS.find((rule) =>
    !rule[2]?.test(query) && matchesUnnegated(query, rule[1]) && (rule[0] !== 'fortune' || !matchDivinationIntent(query)));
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

export const NEGATED_CLAUSE_RE =
  /(?:不问|不是问|不是关于|不是给我|别提|别看|别算|别拿|别扯|别跟我(?:扯|提|谈|说)|(?<!要)不要|(?<!用)不用|不想看|不想排|并非|无关|根本不想)[^，。；！？,\n]{0,14}/g;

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

function emitNgrams(tokens: string[], text: string, prefix = '') {
  const cleaned = text.replace(PHONE_GLOBAL, 'P').replace(/\d{4}年/g, 'Y年').replace(/\d+/g, 'N')
    .replace(/[，。！？、；：“”‘’（）()【】\[\]《》<>—…·.,!?;:'"~`@#$%^&*+=\/\\|-]/g, ' ');

  for (const seg of cleaned.split(/\s+/)) {
    const chars = Array.from(seg);
    for (let i = 0; i < chars.length; i++) {
      tokens.push(`${prefix}1:${chars[i]}`);
      if (i + 1 < chars.length) tokens.push(`${prefix}2:${chars[i]}${chars[i + 1]}`);
      if (i + 2 < chars.length) tokens.push(`${prefix}3:${chars[i]}${chars[i + 1]}${chars[i + 2]}`);
      if (i + 3 < chars.length) tokens.push(`${prefix}4:${chars[i]}${chars[i + 1]}${chars[i + 2]}${chars[i + 3]}`);
    }
  }
}

function pushNgrams(tokens: string[], text: string) {
  let cursor = 0;
  NEGATED_CLAUSE_RE.lastIndex = 0;
  for (const match of text.matchAll(NEGATED_CLAUSE_RE)) {
    const start = match.index ?? 0;
    if (start > cursor) emitNgrams(tokens, text.slice(cursor, start), '');
    emitNgrams(tokens, match[0], 'NEG:');
    cursor = start + match[0].length;
  }
  if (cursor < text.length) emitNgrams(tokens, text.slice(cursor), '');
}

const SEMANTIC_PATTERNS: readonly SignalPattern[] = compileRules(featureRules.SEMANTIC_PATTERNS);

type SignalPattern = readonly [name: string, pattern: RegExp, required?: RegExp];
function pushPatternTokens(
  tokens: string[],
  text: string,
  patterns: readonly SignalPattern[],
  positiveText = text,
) {
  for (const [signal, pattern, required] of patterns) {
    const source = signal === 'negation_cue' ? text : positiveText;
    if (pattern.test(source) && (!required || required.test(source))) tokens.push(`SEM:${signal}`);
  }
}

export function prepareQuery(original: string) {
  const simplified = foldQuery(original).trim();
  const text = replaceQueryAliases(simplified);
  const positiveText = text.replace(NEGATED_CLAUSE_RE, ' ');
  return {
    text, positiveText, wideLength: Array.from(original.replace(/\s+/g, '')).length,
    wild: matchStructuredInput(simplified),
    longTerm: detectLongTermNatalIntent(positiveText),
    shortTerm: detectShortTermEventIntent(positiveText),
    twoPerson: detectTwoPersonIntent(positiveText),
  };
}

const STRUCTURED_FEATURES: readonly [string, RegExp][] = [
  ['phone_num', new RegExp(String.raw`${PHONE_NUMBER}|尾号\s*\d{3,4}`)],
  ['car_plate', PLATE_RE],
  ['compass_angle', /\d{1,3}\s*度/],
  ['has_year', /(?:19|20)\d{2}(?:年|[-/.]\d{1,2}[-/.]\d{1,2})|(?<!\d)(?:[5-9]\d|0\d|1[0-4])年(?:\s*(?:农历|阴历|公历|阳历)?\s*(?:\d{1,2}|[正冬腊一二三四五六七八九十]{1,2})月|冬天|夏天|春天|秋天|生)/],
  ['has_clock_time', /\d{1,2}\s*[点时:]\s*\d{0,2}/],
];

const TWO_BIRTHDATES_RE =
  /(?:19\d{2}|20(?:0\d|1\d)|(?<!\d)(?:[5-9]\d|0\d|1[0-4]))[-/.年]\s*(?:农历|阴历|公历|阳历)?\s*(?:\d{1,2}|[正冬腊一二三四五六七八九十]{1,2})[-/.月]/g;

export function collectFeatureTokens(input: RouterInput, query: ReturnType<typeof prepareQuery>): string[] {
  const { text: raw, positiveText, wild, wideLength, longTerm, shortTerm, twoPerson } = query;
  const bt = input.birthTimeStatus ?? 'not_provided';
  const trad = input.traditionPref ?? 'any';
  const depth = input.depthPref ?? 'standard';
  const tokens: string[] = [];
  if (wild) tokens.push(`SEM:wild_${wild}`, `SEM:wild_${wild}`);
  if (wideLength <= 6) tokens.push('SEM:short_fragment');
  else if (wideLength >= 75) tokens.push('SEM:long_story');
  pushPatternTokens(tokens, raw, STRUCTURED_FEATURES);
  pushNgrams(tokens, raw);

  if (wideLength >= 75) {
    const tail = Array.from(raw).slice(-45).join('');
    const tailPositive = tail.replace(NEGATED_CLAUSE_RE, ' ');
    pushNgrams(tokens, tail);
    pushPatternTokens(tokens, tail, SEMANTIC_PATTERNS, tailPositive);
  }

  tokens.push(`OPT:bt=${bt}`, `OPT:trad=${trad}`, `OPT:depth=${depth}`);
  if (input.hasManualCast) tokens.push('OPT:manual=1');
  if (input.hasHouseFacing) tokens.push('OPT:facing=1');
  if (longTerm) tokens.push('SEM:long_term');
  if (shortTerm) tokens.push('SEM:short_term');
  if (twoPerson) tokens.push('SEM:two_person');
  if ((positiveText.match(TWO_BIRTHDATES_RE)?.length ?? 0) >= 2) tokens.push('SEM:two_birthdates');
  pushPatternTokens(tokens, raw, SEMANTIC_PATTERNS, positiveText);

  if (bt === 'unknown' && shortTerm && !longTerm) tokens.push('INT:unknown_short');
  if (bt === 'unknown' && longTerm) tokens.push('INT:unknown_long');
  if (bt === 'range' && /(星盘|上升|西洋|占星)/.test(raw)) tokens.push('INT:range_astrolabe');
  if (bt === 'range' && /(七政|果老|宿度|命度)/.test(raw)) tokens.push('INT:range_qizheng');
  if (trad === 'western_cards' && twoPerson) tokens.push('INT:western_synastry');
  if (trad === 'western_cards' && shortTerm) tokens.push('INT:western_short');
  if (trad === 'folk_signs' && shortTerm) tokens.push('INT:folk_short');
  if (depth === 'quick' && shortTerm) tokens.push('INT:quick_short');
  if (depth === 'deep' && longTerm) tokens.push('INT:deep_long');
  if (input.hasHouseFacing) {
    const residential = /命卦|八宅|我和|全家|老婆|老公|孩子|阳宅/.test(raw);
    if (residential || raw.includes('全屋')) tokens.push('INT:facing_residential');
    if (!residential) tokens.push('INT:facing_xuankong');
  }

  return tokens;
}
