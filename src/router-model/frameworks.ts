import frameworkContent from './framework-content.json';
import { compilePattern } from './text-patterns';
import { AUTO_SKIP_FRAMEWORK_METHODS, FENGSHUI_METHODS, NAMING_METHODS, SYNASTRY_METHODS } from '../method-registry';
import { parseQuestionContext } from '../systems/question-context';
import {
  DIVINATION_METHODS,
  ROUTER_METHOD_TRAITS,
  normalizeQuery,
  type MethodFamily,
  type MethodId,
  type RouterInput,
} from './features';

export const FRAMEWORK_IDS = [
  'decision-ab', 'event-verdict', 'period-roadmap', 'natal-panorama',
  'relationship-diagnosis', 'crisis-remedy', 'space-layout', 'naming-aesthetic',
] as const;

export type FrameworkId = (typeof FRAMEWORK_IDS)[number];

export const DOMAIN_IDS = [
  'career', 'wealth', 'love', 'family', 'study', 'health', 'travel', 'dispute', 'lost_and_misc', 'general',
] as const;

export type DomainId = (typeof DOMAIN_IDS)[number];

export interface PromptFrameworkDef {
  id: FrameworkId;
  name: string;
  summary: string;
  template: string;
}

export interface DomainDefinition {
  id: DomainId;
  label: string;
  generalFocus: string[];
  byMethodFamily: Partial<Record<MethodFamily, string[]>>;
  safetyNote?: string;
}

type FrameworkSection = readonly [heading: string, instruction: string];
type FrameworkContent = readonly [name: string, summary: string, sections: readonly FrameworkSection[]];
const FRAMEWORK_CONTENT = frameworkContent.frameworks as unknown as Record<FrameworkId, FrameworkContent>;

export const PROMPT_FRAMEWORKS = Object.fromEntries(FRAMEWORK_IDS.map((id) => {
  const [name, summary, sections] = FRAMEWORK_CONTENT[id];
  const template = [
    '按以下 ### 小标题与短要点输出（每段 ≤3 句、重点加粗，先讲大白话结论再括号附信号）：',
    ...sections.map(([heading, instruction]) => `### ${heading}\n- ${instruction}`),
  ].join('\n');
  return [id, { id, name, summary, template }];
})) as Record<FrameworkId, PromptFrameworkDef>;

type DomainRule = readonly [weight: number, pattern: readonly string[]];
type DomainRow = readonly [
  label: string, rule: DomainRule | null, generalFocus: string[], byFamily?: Partial<Record<MethodFamily, string[]>>,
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

export function detectDomain(rawQuery: string, primaryMethod?: MethodId): DetectedDomainResult {
  return scoreDomain(normalizeQuery(rawQuery), primaryMethod);
}

export function scoreDomain(query: string, method?: MethodId): DetectedDomainResult {
  const scores = DOMAIN_IDS.map((id, index) => {
    const rule = DOMAINS[id][1];
    const pattern = domainPatterns[index];
    const count = pattern ? query.match(pattern)?.length ?? 0 : 0;
    return count && rule ? rule[0] + (count - 1) * 0.9 : id === 'general' ? 0.5 : 0;
  });
  if (method === 'wuyun-liuqi') scores[DOMAIN_IDS.indexOf('health')] += 2.2;
  if (method && FENGSHUI_METHODS.has(method) && scores[DOMAIN_IDS.indexOf('wealth')] < 2 &&
    scores[DOMAIN_IDS.indexOf('career')] < 2) scores[DOMAIN_IDS.indexOf('family')] += 1.2;
  const id = DOMAIN_IDS[scores.indexOf(Math.max(...scores))];
  const { label, byMethodFamily, generalFocus, safetyNote } = DOMAIN_DEFINITIONS[id];
  const specific = method ? byMethodFamily[ROUTER_METHOD_TRAITS[method].family] ?? [] : [];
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
  ['space-layout', (_, method) =>
    FENGSHUI_METHODS.has(method) || method === 'almanac',
    '提问属于阳宅风水布局或黄历择吉场景，直接按吉凶定性、功能区实操与避忌步骤输出最实用。'],
  ['decision-ab', (q) =>
    /(选a.*还是.*选b|二选一|哪一家|选哪边|选哪一个|哪一个更好|哪张.*更|哪个更|哪个.*更稳|两个.*哪个|留.*还是.*去|还是.*拼一把|去不去|该不该.*还是|两家.*offer|两个.*纠结|两个.*铺位|两套.*户型|之间纠结|之间选)/.test(q),
    '你正在多个具体选项之间权衡取舍，二选一决策框架能直观对照双路径利弊、底线与明确倾向。'],
  ['relationship-diagnosis', (q, method) =>
    SYNASTRY_METHODS.has(method) ||
    (/(原谅他|怎么想我|合不合|吵架|磨合|沟通不来|关系.*修复|搭档顺不顺|合不合财|婆媳|相处)/.test(q) &&
      !/(能不能过|成不成|会不会分|会不会回复)/.test(q)),
    '提问聚焦双人互动、磨合摩擦或关系心理诊断，关系诊断框架能系统拆解双方底色与相处建议。'],
  ['crisis-remedy', (q) =>
    /(诸事不顺|喝凉水都塞牙|干啥.*不成|干啥都卡壳|走背运|运势低迷|失眠|体虚|睡不好|财运下滑|心神不宁|内耗|焦虑|迷茫|低谷|好累|崩溃|情绪差|职场危机|投资亏损|隐情|瞒着|使绊子|谣言|骗局|小人|踩坑|隐患|化解|避坑|怎么破局|破冰|存不住钱)/.test(q) &&
    !/(二选一|选a还是选b)/.test(q),
    '提问带有明显的不顺困扰、健康/隐情隐患或避坑诉求，破局化解框架可直指病药并给出落地止损动作。'],
  ['period-roadmap', (q, method) =>
    PERIOD_METHODS.has(method) ||
    (/(今年(?!\d{1,2}岁)|明年|未来三年|未来五年|202\d年|本月|这个月|这周|今日|今天.*运势|流年|年运|月运|日运|太阳返照|行运|流曜)/.test(q) &&
      !DIVINATION_METHODS.has(method)),
    '提问关注特定年度、月份或时代周期的节奏规划，流年周期框架能清晰标出上升窗口与防守红线。'],
  ['natal-panorama', (_, method) =>
    ROUTER_METHOD_TRAITS[method].category === 'natal' || method === 'bazi-reverse',
    '提问指向本命格局、先天禀赋或长期大运路线，本命全景框架能系统梳理根基、天赋与阶段走势。'],
  ['event-verdict', () =>
    true,
    '提问属于具体单事占验或短期结果预测，直断框架会首句定性成败并明确阻滞点与应期时间窗。'],
];

export function selectPromptFramework(
  input: RouterInput, primaryMethod: MethodId, detectedDomain: DetectedDomainResult,
): RecommendedFrameworkResult {
  return scoreFramework(normalizeQuery(input.query || ''), primaryMethod, detectedDomain);
}

export function scoreFramework(
  query: string, method: MethodId, detectedDomain: DetectedDomainResult,
): RecommendedFrameworkResult {
  const [id, , reason] = FRAMEWORK_RULES.find(([, matches]) => matches(query, method))!;
  const { name, template } = PROMPT_FRAMEWORKS[id];
  const focus = detectedDomain.focusPoints.map((point, index) => `  ${index + 1}. ${point}`).join('\n');
  const composedPromptGuidance = `【推荐解读框架：${name}】\n${template}\n\n【已锁定主题领域：${detectedDomain.label} · 专属看盘侧重点】\n${focus}`;
  return { id, name, reason, template, composedPromptGuidance };
}
