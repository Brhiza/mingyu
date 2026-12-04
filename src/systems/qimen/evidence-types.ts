import catalog from './data/evidence-types-catalog.json';
import type { QimenJiuGongGe } from './types';

export type QimenCandidateSource =
  | '值符落宫'
  | '值使落宫'
  | '年干落宫'
  | '月干落宫'
  | '日干落宫'
  | '时干落宫'
  | '盘面洞察'
  | '经典格局';

interface EvidenceText<Key extends string, Limitation extends string> {
  key: Key;
  promptText: string;
  sources: string[];
  limitation: Limitation;
}

export interface QimenPalaceEvidence {
  gong: number;
  palaceFactKey: string;
  name: string;
  direction: string;
  element: string;
  sources: QimenCandidateSource[];
  palace: QimenJiuGongGe;
  patterns: string[];
  stemRelations: string[];
  support: string[];
  constraints: string[];
  isVoid: boolean;
  hasHorse: boolean;
}

export interface QimenPalaceFact extends EvidenceText<string, typeof PALACE_FACT_LIMITATION> {
  status: '已计算';
  gong: number;
  name: string;
  direction: string;
  element: string;
  tianPan: QimenJiuGongGe['tianPan'];
  diPan: QimenJiuGongGe['diPan'];
  renPan: QimenJiuGongGe['renPan'];
  shenPan: QimenJiuGongGe['shenPan'];
  candidateSources: QimenCandidateSource[];
  isVoid: boolean;
  voidBranches: string[];
  hasHorse: boolean;
  horseSourceBranch?: string;
  patterns: string[];
  patternFactKeys: string[];
  stemRelations: string[];
  stemRelationFacts: QimenStemRelationFact[];
  insights: QimenPalaceInsightFact[];
  support: string[];
  constraints: string[];
}

export interface QimenPalaceInsightFact extends EvidenceText<string, typeof PALACE_INSIGHT_FACT_LIMITATION> {
  ownerPalaceFactKey: string;
  level: '有利' | '风险' | '关注';
  status: '已命中';
  originalText: string;
}

export interface QimenStemRelationFact extends EvidenceText<string, typeof STEM_RELATION_FACT_LIMITATION> {
  ownerPalaceFactKey: string;
  gong: number;
  heavenStem: string;
  earthStem: string;
  relation: string;
  pattern: string | null;
  status: '已计算';
}

export interface QimenPalaceCoverageFact extends EvidenceText<'qimen:palace-coverage', typeof PALACE_COVERAGE_FACT_LIMITATION> {
  status: '完整' | '缺少宫位' | '宫位异常';
  expectedGongs: number[];
  actualGongs: number[];
  missingGongs: number[];
  duplicateGongs: number[];
  invalidGongs: number[];
  palaceFactKeys: string[];
}

export interface QimenPalaceRelationEvidence extends EvidenceText<string, typeof RELATION_FACT_LIMITATION> {
  fromPalaceFactKey: string;
  toPalaceFactKey: string;
  fromGong: number;
  toGong: number;
  from: string;
  to: string;
  relation: string;
  status: '已归类' | '未归类';
  meaning: string;
}

export interface QimenPatternEvidenceFact extends EvidenceText<string, typeof patternLimitation> {
  status: '已命中';
  name: string;
  kind: '基础格局' | '经典格局' | '复合格局';
  traditionalTone: '有利' | '风险' | '中性' | '混合';
  originalText: string;
  palaces: number[];
}

export interface QimenCalculationEvidenceFact {
  key: string;
  stage: '排盘范围' | '定局' | '值符定位' | '值使定位' | '四柱背景';
  status: '已确定' | '落宫缺失';
  inputs: Record<string, string | number | boolean>;
  result: Record<string, string | number | boolean>;
  promptText: string;
  sourceKeys: string[];
  limitation: typeof CALCULATION_FACT_LIMITATION;
}

export interface QimenRuleSourceFact extends EvidenceText<string, typeof RULE_SOURCE_LIMITATION> {
  status: '已声明';
  category: '定局规则' | '值符值使规则' | '九宫排布规则' | '五行关系规则';
  rule: string;
  appliesTo: string[];
}

export interface QimenCounterEvidenceFact extends EvidenceText<string, typeof COUNTER_FACT_LIMITATION> {
  ownerPalaceFactKey: string;
  gong: number;
  palaceName: string;
  status: '已触发';
  detail: string;
}

export interface QimenCounterSummaryFact extends EvidenceText<'qimen:counter-summary', typeof COUNTER_SUMMARY_LIMITATION> {
  status: '有明确反证' | '未见明确反证';
  factKeys: string[];
}

export interface QimenTimingFact extends EvidenceText<string, typeof TIMING_FACT_LIMITATION> {
  type: '原应期条件' | '空亡填实' | '马星触发' | '伏吟节奏' | '反吟节奏' | '应期限制' | '期限边界';
  sourceStatus: '原结果提供' | '由盘面补齐' | '统一边界';
  rhythm: '快' | '中' | '慢' | null;
  rawText?: string;
}

export interface QimenTimingSummaryFact extends EvidenceText<'qimen:timing-summary', typeof TIMING_SUMMARY_LIMITATION> {
  status: '已提供触发条件' | '仅有期限边界';
  rhythm: '快' | '中' | '慢' | null;
  factKeys: string[];
}

export interface QimenDirectionFact extends EvidenceText<string, typeof DIRECTION_FACT_LIMITATION> {
  kind: '建议方位' | '避用方位' | '候选宫方位';
  sourceStatus: '原结果提供' | '由候选宫补齐';
  gong: number;
  palaceName: string;
  palaceFactKey: string;
  direction: string;
  use: string | null;
  candidateSources: QimenCandidateSource[];
  reasons: string[];
}

export interface QimenDirectionSummaryFact extends EvidenceText<'qimen:direction-summary', typeof DIRECTION_SUMMARY_LIMITATION> {
  status: '有明确建议' | '仅候选映射' | '未定位';
  recommendedFactKeys: string[];
  avoidFactKeys: string[];
  candidateFactKeys: string[];
}

export interface QimenEvidenceAnalysis {
  key: 'qimen:evidence';
  status: '已计算';
  calculationEvidenceFacts: QimenCalculationEvidenceFact[];
  ruleSourceFacts: QimenRuleSourceFact[];
  palaceCoverageFact: QimenPalaceCoverageFact;
  palaceFacts: QimenPalaceFact[];
  candidates: QimenPalaceEvidence[];
  relations: QimenPalaceRelationEvidence[];
  patternFacts: QimenPatternEvidenceFact[];
  counterEvidenceFacts: QimenCounterEvidenceFact[];
  counterSummaryFact: QimenCounterSummaryFact;
  timingFacts: QimenTimingFact[];
  candidateTriggers?: import('./ying-qi').QimenTimingTrigger[];
  timingBoundary?: string;
  timingSummaryFact: QimenTimingSummaryFact;
  directionFacts: QimenDirectionFact[];
  directionSummaryFact: QimenDirectionSummaryFact;
  limitations: string[];
  methodology: string[];
}

export const PALACE_FACT_LIMITATION = catalog.PALACE_FACT_LIMITATION as '逐宫字段是奇门九宫门、星、神、天地盘干、空亡、马星与规则命中的计算事实，只限定候选宫取证条件，不单独证明现实吉凶、事件结果、人物意图、方位安全或固定应期';
export const CALCULATION_FACT_LIMITATION = catalog.CALCULATION_FACT_LIMITATION as '定局与定位字段只证明排盘范围、主动干支、节气三元、阴阳遁局数和值符值使如何形成当前盘面，不证明现实吉凶、事件结果、人物意图、方位安全或固定应期';
export const RULE_SOURCE_LIMITATION = catalog.RULE_SOURCE_LIMITATION as '规则来源只标明当前结构化字段采用的传统模型与计算路径，不等于现代实证验证、现实因果关系、吉凶保证或结果概率';
export const RELATION_FACT_LIMITATION = catalog.RELATION_FACT_LIMITATION as '宫间关系只按候选宫五行陈述比和、生、克或未归类状态；不证明现实中的支持、阻碍、人物关系、方位吉凶、事件结果或成功概率';
export const COUNTER_FACT_LIMITATION = catalog.COUNTER_FACT_LIMITATION as '反证事实只表示候选宫命中空亡、特殊条件、风险洞察或格局限制；不得把单项限制直接写成现实失败、灾祸、人物恶意或必然结果';
export const COUNTER_SUMMARY_LIMITATION = catalog.COUNTER_SUMMARY_LIMITATION as '反证汇总只说明当前候选宫核验是否发现明确限制；未见明确反证不代表现实风险为零，也不得按反证数量换算吉凶分或成功率';
export const TIMING_FACT_LIMITATION = catalog.TIMING_FACT_LIMITATION as '应期事实只提供盘内相对节奏、空亡填实、马星发动、伏吟反吟与现实触发条件；未给期限时不得换算唯一日期，也不证明事件必然发生';
export const TIMING_SUMMARY_LIMITATION = catalog.TIMING_SUMMARY_LIMITATION as '应期汇总只说明当前盘面保存了哪些相对节奏与触发条件；不得把条件数量、宫数或局数换算固定天数、绝对日期或事件概率';
export const DIRECTION_FACT_LIMITATION = catalog.DIRECTION_FACT_LIMITATION as '方位事实只记录原结果提供的建议、避用方位或候选宫方向；采用前必须核实现实路线、安全、权限、天气与事项用神，不证明方位必然吉利、危险或成功';
export const DIRECTION_SUMMARY_LIMITATION = catalog.DIRECTION_SUMMARY_LIMITATION as '方位汇总只说明当前结果是否提供建议、避用或候选宫方向；未列方位不代表其他方向安全，列出方位也不得脱离现实路线与安全条件使用';
export const PALACE_INSIGHT_FACT_LIMITATION = catalog.PALACE_INSIGHT_FACT_LIMITATION as '宫位洞察只记录当前规则对该宫门、星、神、干与格局组合的分类提示；不证明现实吉凶、人物意图、事件结果或成功概率';
export const STEM_RELATION_FACT_LIMITATION = catalog.STEM_RELATION_FACT_LIMITATION as '天地盘干关系只记录当前宫天盘干与地盘干的生克、合、墓、刑或命名格局；不单独证明现实吉凶、人物关系、事件结果或固定应期';
export const PALACE_COVERAGE_FACT_LIMITATION = catalog.PALACE_COVERAGE_FACT_LIMITATION as '九宫覆盖状态只说明当前结果能否完整核验一至九宫；缺少、重复或越界宫位时不得反推门、星、神、天地盘干、空亡、马星或格局';

export const patternLimitation =
  catalog.patternLimitation as '传统格局命中只证明盘面满足当前列明规则，不是现实结果、吉凶分或事件概率';
