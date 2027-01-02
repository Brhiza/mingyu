import frameworkContent from './framework-content.json';
import { compilePattern } from './text-patterns';
import { AUTO_SKIP_FRAMEWORK_METHODS, FENGSHUI_METHODS, NAMING_METHODS, SYNASTRY_METHODS } from '../method-registry';
import { parseQuestionContext } from '../systems/question-context';
import {
  DIVINATION_METHODS,
  ROUTER_METHOD_TRAITS,
  type MethodFamily,
  type MethodId,
} from './feature-methods';
import { NEGATED_CLAUSE_RE, normalizeQuery } from './feature-query';
import { extractSubstantiveQuestion } from './feature-intents';

import { DOMAIN_IDS, TOPIC_TO_DOMAIN, type DomainId } from './topic-domain-map';
import { getMultiTaskPredictor } from './runtime-hook';

const FRAMEWORK_IDS = [
  'decision-ab', 'event-verdict', 'period-roadmap', 'natal-panorama',
  'relationship-diagnosis', 'crisis-remedy', 'space-layout', 'naming-aesthetic',
] as const;

export type FrameworkId = (typeof FRAMEWORK_IDS)[number];

export type { DomainId };

export interface PromptFrameworkDef {
  id: FrameworkId;
  name: string;
  summary: string;
  template: string;
}

export type DomainFocusKey = MethodFamily | MethodId;

export interface DomainDefinition {
  id: DomainId;
  label: string;
  generalFocus: string[];
  byMethodFamily: Partial<Record<DomainFocusKey, string[]>>;
  safetyNote?: string;
}

type FrameworkSection = readonly [heading: string, instruction: string];
type FrameworkContent = readonly [name: string, summary: string, sections: readonly FrameworkSection[]];
const FRAMEWORK_CONTENT = frameworkContent.frameworks as unknown as Record<FrameworkId, FrameworkContent>;

export const PROMPT_FRAMEWORKS = Object.fromEntries(FRAMEWORK_IDS.map((id) => {
  const [name, summary, sections] = FRAMEWORK_CONTENT[id];
  const template = [
    '按以下 ## 板块标题与短要点输出（每段 ≤3 句、重点加粗，先讲大白话结论再括号附信号）：',
    ...sections.map(([heading, instruction]) => `## ${heading}\n- ${instruction}`),
  ].join('\n');
  return [id, { id, name, summary, template }];
})) as Record<FrameworkId, PromptFrameworkDef>;

type DomainRule = readonly [weight: number, pattern: readonly string[]];
type DomainRow = readonly [
  label: string, rule: DomainRule | null, generalFocus: string[], byFamily?: Partial<Record<DomainFocusKey, string[]>>,
  safetyNote?: string,
];
const DOMAINS = frameworkContent.domains as unknown as Record<DomainId, DomainRow>;

const domainPatterns = DOMAIN_IDS.map((id) => {
  const rule = DOMAINS[id][1];
  return rule && compilePattern(rule[1]);
});

export const DOMAIN_DEFINITIONS = Object.fromEntries(DOMAIN_IDS.map((id) => {
  const [label, , generalFocus, byMethodFamily = {}, safetyNote] = DOMAINS[id];
  return [id, { id, label, generalFocus, byMethodFamily, ...(safetyNote && { safetyNote }) }];
})) as Record<DomainId, DomainDefinition>;

export interface DetectedDomainResult {
  id: DomainId;
  label: string;
  focusPoints: string[];
}

export interface RecommendedFrameworkResult {
  id: FrameworkId;
  name: string;
  reason: string;
  template: string;
  composedPromptGuidance: string;
}

const EXACT_METHOD_ONLY_FAMILIES = new Set<MethodFamily>(['meihua', 'liuyao', 'almanac', 'liuren', 'cards', 'naming', 'macro']);
const NEGATION_CUE_RE = /(?:不问|别提|别看|不要问|不是问|不用看|不看|别算|不算|非问)/;
const NEUTRAL_UTILITY_METHODS = new Set<MethodId>(['calendar', 'zhouyi', 'character-query', 'almanac', 'bazi-reverse', 'number-energy']);

export function scoreDomain(query: string, method?: MethodId): DetectedDomainResult {
  const effectiveQuery = query.replace(NEGATED_CLAUSE_RE, ' ');
  const scores = DOMAIN_IDS.map((id, index) => {
    const rule = DOMAINS[id][1];
    const pattern = domainPatterns[index];
    const count = pattern ? effectiveQuery.match(pattern)?.length ?? 0 : 0;
    return count && rule ? rule[0] + (count - 1) * 0.9 : id === 'general' ? 0.5 : 0;
  });
  if (method === 'wuyun-liuqi') scores[DOMAIN_IDS.indexOf('health')] += 2.2;
  if (method && FENGSHUI_METHODS.has(method) && scores[DOMAIN_IDS.indexOf('wealth')] < 2 &&
    scores[DOMAIN_IDS.indexOf('career')] < 2) scores[DOMAIN_IDS.indexOf('family')] += 1.2;
  const maxRuleScore = Math.max(...scores);
  let id = DOMAIN_IDS[scores.indexOf(maxRuleScore)];

  const predictor = getMultiTaskPredictor();
  if (predictor && query.trim()) {
    const pred = predictor(query);
    const neuralDomain = TOPIC_TO_DOMAIN[pred.topic.top];
    const hasNegation = NEGATION_CUE_RE.test(query);
    if (
      neuralDomain !== 'general' &&
      ((maxRuleScore <= 0.5 && pred.topic.confidence >= 0.55) ||
        (hasNegation && pred.topic.confidence >= 0.75 && method !== 'wuyun-liuqi') ||
        (maxRuleScore < 2.6 && pred.topic.confidence >= 0.78 && method !== 'wuyun-liuqi'))
    ) {
      id = neuralDomain;
    }
  }

  const { label, byMethodFamily, generalFocus, safetyNote } = DOMAIN_DEFINITIONS[id];
  const family = method ? ROUTER_METHOD_TRAITS[method].family : undefined;
  const specific = method
    ? (byMethodFamily[method] ?? (family && !EXACT_METHOD_ONLY_FAMILIES.has(family) ? byMethodFamily[family] : undefined) ?? [])
    : [];
  return { id, label, focusPoints: [...specific, ...generalFocus, ...(safetyNote ? [safetyNote] : [])] };
}

export function resolveAutoFrameworkForPrompt(
  method: MethodId,
  query: string,
  recommendedId: FrameworkId,
): FrameworkId | null {
  if (AUTO_SKIP_FRAMEWORK_METHODS.has(method)) return null;
  if (recommendedId === 'natal-panorama' &&
      !/综合|全盘|全景|整体|一生|性格|天赋|大运|路线图|命格|格局|总览|命录/.test(normalizeQuery(query)) &&
      parseQuestionContext(query).inferredTopic !== 'general') return null;
  return recommendedId;
}

const PERIOD_METHODS = new Set<MethodId>(['fortune', 'wuyun-liuqi', 'taiyi', 'huangji-jingshi', 'calendar']);
const FRAMEWORK_RULES: readonly [
  FrameworkId, (query: string, method: MethodId) => boolean, string,
][] = [
  ['naming-aesthetic', (_, method) =>
    NAMING_METHODS.has(method) || method === 'character-query',
    '提问涉及姓名评测、起新名或单字甄选，最适合采用音形义与谐音避讳并重的审美框架。'],
  ['space-layout', (q, method) =>
    method === 'almanac' ||
    (FENGSHUI_METHODS.has(method) &&
      !/(?:诸事不顺|走背运|老生病|住院|失眠|破财|化解|熬不住|扛不住|五黄|病符|煞气|失业|噩梦|被裁)/.test(q)),
    '提问属于阳宅风水布局或黄历择吉场景，直接按吉凶定性、功能区实操与避忌步骤输出最实用。'],
  ['decision-ab', (q) =>
    /(选a.*还是.*选b|二选一|哪一家|选哪家|选哪边|去哪边|选哪一个|选哪个|哪一个更好|哪张.*更|哪个更|哪个.*更稳|两个.*哪个|留.*还是.*去|还是.*拼一把|去不去|该不该.*还是|拿不定主意|犹豫不决|犹豫死|要不要(?:辞|离职|投|盘|买|去|留)|该不该(?:辞|离职|投|盘|买|去|留)|拦还是放手|硬刚还是|扩张.*还是.*收缩|私下.*还是.*法庭|顺着.*还是|该硬刚还是|平安脱身还是|(?:两家|两个|俩).*offer|对比.*选哪|两个.*纠结|俩.*纠结|两个.*铺位|两套.*户型|之间纠结|之间选)/.test(q),
    '你正在多个具体选项之间权衡取舍，二选一决策框架能直观对照双路径利弊、底线与明确倾向。'],
  ['relationship-diagnosis', (q, method) =>
    SYNASTRY_METHODS.has(method) ||
    (/(原谅他|怎么想我|合不合|合盘|吵架|磨合|沟通不来|关系.*修复|搭档顺不顺|合不合财|婆媳|相处|冷战|闹僵|分歧|翻脸|拉黑)/.test(q) &&
      !/(能不能过|成不成|会不会分|会不会回复)/.test(q)),
    '提问聚焦双人互动、磨合摩擦或关系心理诊断，关系诊断框架能系统拆解双方底色与相处建议。'],
  ['crisis-remedy', (q, method) =>
    !(method === 'maya' && /(?:卓尔金|波符|今日能量|星系印记)/.test(q)) &&
    !(method === 'fortune' && /(?:整体踩不踩坑|随便看看)/.test(q)) &&
    /(诸事不顺|喝凉水都塞牙|干啥.*不成|干啥都卡壳|走背运|运势低迷|失眠|体虚|睡不好|财运下滑|心神不宁|内耗|焦虑|迷茫|低谷|好累|崩溃|情绪差|职场危机|投资亏损|隐情|瞒着|使绊子|谣言|骗局|小人|踩坑|隐患|化解|避坑|怎么破局|破冰|存不住钱|老做噩梦|噩梦|住院|老生病|熬不住|扛不住|失业|被裁)/.test(q) &&
    !/(二选一|选a还是选b)/.test(q),
    '提问带有明显的不顺困扰、健康/隐情隐患或避坑诉求，破局化解框架可直指病药并给出落地止损动作。'],
  ['period-roadmap', (q, method) =>
    (PERIOD_METHODS.has(method) && !(method === 'calendar' && /(?:对应公历|公历几号|阳历几号|交节时间)/.test(q))) ||
    (/(今年(?!\d{1,2}岁|初[一二三]|高[一二三]|大[一二三四]|研[一二三])|明年|未来[两三四五]年|未来几年|这几年|往后[两三四五]年|20\d{2}年|本月|这个月|下半年|接下来.{0,4}个月|这周|今日|今天.*运势|流年|年运|月运|日运|太阳返照|行运|流曜)/.test(q) &&
      !DIVINATION_METHODS.has(method)),
    '提问关注特定年度、月份或时代周期的节奏规划，流年周期框架能清晰标出上升窗口与防守红线。'],
  ['natal-panorama', (_, method) =>
    ROUTER_METHOD_TRAITS[method].category === 'natal' || method === 'bazi-reverse',
    '提问指向本命格局、先天禀赋或长期大运路线，本命全景框架能系统梳理根基、天赋与阶段走势。'],
  ['event-verdict', () =>
    true,
    '提问属于具体单事占验或短期结果预测，直断框架会首句定性成败并明确阻滞点与应期时间窗。'],
];

const NEURAL_FRAMEWORK_REASONS: Record<FrameworkId, string> = {
  'decision-ab': '端侧语义识别到你在多个选项之间权衡取舍，二选一决策框架可直观对照利弊与底线。',
  'relationship-diagnosis': '端侧语义识别到提问聚焦双人互动与磨合课题，关系诊断框架能拆解双方底色与相处建议。',
  'crisis-remedy': '端侧语义识别到当前存在明显压力、隐患或破局诉求，破局化解框架可直指病药与止损动作。',
  'period-roadmap': '端侧语义识别到你更关心阶段趋势与时间节点，流年周期框架能清晰标出上升窗口与防守红线。',
  'natal-panorama': '提问指向本命格局、先天禀赋或长期大运路线，本命全景框架能系统梳理根基、天赋与阶段走势。',
  'event-verdict': '提问属于具体单事占验或短期结果预测，直断框架会首句定性成败并明确阻滞点与应期时间窗。',
  'space-layout': '提问属于阳宅风水布局或黄历择吉场景，直接按吉凶定性、功能区实操与避忌步骤输出最实用。',
  'naming-aesthetic': '提问涉及姓名评测、起新名或单字甄选，最适合采用音形义与谐音避讳并重的审美框架。',
};

export function scoreFramework(
  query: string, method: MethodId, detectedDomain: DetectedDomainResult,
): RecommendedFrameworkResult {
  const effectiveQuery = query.replace(NEGATED_CLAUSE_RE, ' ');
  let [id, , reason] = FRAMEWORK_RULES.find(([, matches]) => matches(effectiveQuery, method))!;
  const predictor = getMultiTaskPredictor();
  let toneNote = '';

  if (predictor && query.trim()) {
    const pred = predictor(query);
    const isFallbackRule = id === 'natal-panorama' || id === 'event-verdict';
    const isLockedRule =
      id === 'naming-aesthetic' ||
      (id === 'decision-ab' &&
        !(pred.framework.top === 'crisis-remedy' && pred.framework.confidence >= 0.82) &&
        !(PERIOD_METHODS.has(method) && pred.framework.top === 'period-roadmap' && pred.framework.confidence >= 0.82)) ||
      (id === 'space-layout' && method === 'almanac') ||
      (id === 'relationship-diagnosis' && SYNASTRY_METHODS.has(method));
    const neuralFw = pred.framework.top as FrameworkId;
    const isNamingMethod = NAMING_METHODS.has(method) || method === 'character-query';
    const isSpaceMethod = FENGSHUI_METHODS.has(method) || method === 'almanac';
    const hasSubstantiveQuestion = extractSubstantiveQuestion(query).length > 0;
    const isNatalMethod = ROUTER_METHOD_TRAITS[method].category === 'natal';
    const concreteNatalEventAsk =
      /(?:面试|复试|终面|进面|上岸|考上|录用|通过|逆风翻盘|被优化|会裁|能成吗|能赢|签约|中标)/.test(effectiveQuery) &&
      !/(?:一辈子|一生|终身|大运|性格|天赋|格局)/.test(effectiveQuery);
    const allowedNeuralFw =
      hasSubstantiveQuestion &&
      (neuralFw !== 'naming-aesthetic' || isNamingMethod) &&
      (neuralFw !== 'space-layout' || (isSpaceMethod && id !== 'crisis-remedy')) &&
      (neuralFw !== 'natal-panorama' || !DIVINATION_METHODS.has(method)) &&
      (neuralFw !== 'event-verdict' || !isNatalMethod || (concreteNatalEventAsk && pred.framework.confidence >= 0.72)) &&
      !(neuralFw === 'crisis-remedy' && (method === 'human-design' || method === 'maya') && pred.framework.confidence < 0.82);

    if (
      allowedNeuralFw &&
      neuralFw !== id &&
      ((isFallbackRule && pred.framework.confidence >= 0.52) ||
        (!isLockedRule && pred.framework.confidence >= 0.78) ||
        (isNatalMethod &&
          id === 'period-roadmap' &&
          neuralFw === 'natal-panorama' &&
          pred.framework.confidence >= 0.8 &&
          !/(?:年运|月运|日运|流年|20\d{2}年|太阳返照|行运)/.test(effectiveQuery)))
    ) {
      id = neuralFw;
      reason = NEURAL_FRAMEWORK_REASONS[id];
    }

    const distressedProb = (pred.emotionalTone.probs.anxious ?? 0) + (pred.emotionalTone.probs.urgent_crisis ?? 0);
    if (
      !NEUTRAL_UTILITY_METHODS.has(method) &&
      (pred.emotionalTone.top === 'anxious' || pred.emotionalTone.top === 'urgent_crisis') &&
      distressedProb >= 0.72
    ) {
      toneNote = '\n\n【语气与情绪托底指引】\n- 提问者当前情绪偏紧绷或面临急事，请避免宿命论恐吓，先给确定性锚点与情绪稳态安抚，再给出 2–3 条低成本可立即执行的现实止损动作。';
    }
  }

  const { name, template } = PROMPT_FRAMEWORKS[id];
  const focus = detectedDomain.focusPoints.map((point, index) => `  ${index + 1}. ${point}`).join('\n');
  const composedPromptGuidance = `【推荐解读框架：${name}】\n${template}\n\n【已锁定主题领域：${detectedDomain.label} · 专属看盘侧重点】\n${focus}${toneNote}`;
  return { id, name, reason, template, composedPromptGuidance };
}
