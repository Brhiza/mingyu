import type { LiuyaoFullChangeRelation } from './change';
import type { LiuyaoMonthBreakAssessment, LiuyaoVoidAssessment } from './line-strength';
import type { LiuyaoData, LiuyaoHiddenMoveBasis, LiuyaoHiddenSpirit, LiuyaoYaoDetail } from './types';

interface EvidenceText<Limitation extends string> {
  promptText: string;
  sources: string[];
  limitation: Limitation;
}

export type LiuyaoEvidenceTopic =
  | 'general'
  | 'ganqing'
  | 'shiye'
  | 'caifu'
  | 'guaishen'
  | 'litigation'
  | 'academic'
  | 'house'
  | 'lost'
  | 'travel'
  | 'family'
  | 'social'
  | 'decision';

export type LiuyaoGodRole = '用神' | '原神' | '忌神' | '仇神';

export const TABOO_ACTIVE_COUNTER_KEY = 'liuyao:counter:taboo-active';

export type LiuyaoSchoolId = 'huozhulin' | 'bushizhengzong' | 'zengshanbuyi';

export interface LiuyaoSchoolAlgorithmEvaluation {
  school: LiuyaoSchoolId;
  label: string;
  guaShenRule: string;
  dayClashRule: string;
  findings: string[];
}

export interface LiuyaoEvidenceOptions {
  topic?: LiuyaoEvidenceTopic;
  /** 用户或上层明确指定的用神六亲；优先于主题默认候选。 */
  usefulGodRelative?: string;
  /** 在主题候选内按实际所问事项或亲属取用。null 表示对象未明，暂停主题默认取用。 */
  questionFocus?: { relative: string; label: string; reason: string; skipDefaultCandidates?: boolean } | null;
  /** 指定流派以输出对应的底层算法口径差异核验。 */
  schools?: readonly LiuyaoSchoolId[];
}

type LiuyaoChangedLine = {
  sixRelative: string;
  branch: string;
  wuxing: string;
  isVoid: boolean;
  relations: LiuyaoFullChangeRelation[];
  direction: LiuyaoYaoDetail['changeDirection'];
};

export interface LiuyaoYaoReference {
  key: string;
  factKey: string;
  source: '本卦' | '伏神';
  status: '已匹配';
  position: number;
  sixRelative: string;
  branch: string;
  wuxing: string;
  isWorld?: boolean;
  isResponse?: boolean;
  isChanging?: boolean;
  isVoid: boolean;
  support: string[];
  constraints: string[];
  changedYao?: LiuyaoChangedLine;
}

export interface LiuyaoUsefulGodCandidate extends EvidenceText<"用神候选只记录由明确指定、问题主题或世应动爻提出的取用范围及其盘面匹配；候选不等于已证明现实事项，也不得按候选顺序、数量或匹配数量换算吉凶分与成功率"> {
  key: string;
  status: '已匹配' | '未匹配';
  sourceStatus: '用户指定' | '主题默认' | '盘面补齐';
  label: string;
  relative?: string;
  position?: number;
  reason: string;
  references: LiuyaoYaoReference[];
  referenceKeys: string[];
  support: string[];
  constraints: string[];
}

export interface LiuyaoGodChainItem extends EvidenceText<"原神、忌神与仇神只按已选候选五行的生克链定义，并记录盘中是否有对应爻；盘中有无对应不直接证明现实助力、阻碍、吉凶或结果"> {
  key: string;
  role: LiuyaoGodRole;
  status: '盘中有对应' | '盘中未见';
  wuxing: string;
  relation: string;
  references: LiuyaoYaoReference[];
  referenceKeys: string[];
}

export interface LiuyaoTraditionalSymbolFact extends EvidenceText<"六亲只提供随问题变化的事项候选，不证明现实身份、疾病、官非、财运或关系结果"> {
  key: string;
  status: '已映射';
  relative: string;
  positions: number[];
  originalText: string;
  source: '传统六亲类象表与当前六亲排布';
}

export interface LiuyaoLineFact extends EvidenceText<"逐爻字段是纳甲、世应、月日旺衰与动变规则的计算事实，只限定六爻取证条件，不单独证明现实吉凶、事件、身份、疾病、官非、关系或财务结果"> {
  key: string;
  status: '已计算';
  position: number;
  rawValue: number;
  voidAssessment?: LiuyaoVoidAssessment;
  monthBreakAssessment?: LiuyaoMonthBreakAssessment;
  yaoType: LiuyaoYaoDetail['yaoType'];
  changeType: string;
  sixGod: string;
  sixRelative: string;
  najia: {
    branch: string;
    wuxing: string;
  };
  roles: Array<'世爻' | '应爻'>;
  activity: '静爻' | '明动' | '暗动';
  hiddenMoveBasis?: LiuyaoHiddenMoveBasis[];
  monthState: {
    branch: string;
    seasonState?: LiuyaoYaoDetail['seasonState'];
    relations: string[];
  };
  dayState: {
    branch: string;
    relations: string[];
  };
  traditionalRelations: {
    twelveStage?: string;
    dayLifeStage?: string;
    movingLifeStages?: LiuyaoYaoDetail['movingLifeStages'];
    changedLifeStage?: string;
    isRiMu: boolean;
    dongMuPositions: number[];
    isHuaMu: boolean;
    isRiJue: boolean;
    isHuaJue: boolean;
    sanxingType?: string;
    liuhePartner?: string;
    isLiuhai: boolean;
    isRuMu: boolean;
  };
  isVoid: boolean;
  support: string[];
  constraints: string[];
  changedYao?: LiuyaoChangedLine;
}

export interface LiuyaoHiddenSpiritFact extends EvidenceText<"伏神结构只证明本卦六亲排布中存在伏藏关系；透出、受制或得助仍须结合飞神、月日、动变与现实进展复核"> {
  key: string;
  status: '已计算';
  position: number;
  sixRelative: string;
  najia: {
    branch: string;
    wuxing: string;
  };
  isVoid: boolean;
  coveringLine: LiuyaoHiddenSpirit['underYao'];
  support: string[];
  constraints: string[];
}

export interface LiuyaoGenerationFact extends EvidenceText<"起卦来源只说明卦象如何生成以及六个爻值如何录入或生成，不提高卦象证据等级，也不证明预测有效性或现实结果"> {
  key: string;
  status: '可核验' | '来源链缺失';
  method: NonNullable<LiuyaoData['generation']>['method'] | '未记录';
  methodLabel: string;
  yaoValues: number[];
  coinThrows: NonNullable<NonNullable<LiuyaoData['generation']>['coinThrows']>;
  yarrow?: NonNullable<LiuyaoData['generation']>['yarrow'];
  timeCast?: NonNullable<NonNullable<LiuyaoData['generation']>['timeCast']>;
  expectedLineCount: 6;
  recordedLineCount: number;
}

export interface LiuyaoLineCoverageFact extends EvidenceText<"六爻覆盖状态只说明当前结果能否完整核验初爻至上爻；缺少、重复或越界爻位时不得反推纳甲、六亲、六神、世应、空破墓或动变内容"> {
  key: 'liuyao:line-coverage';
  status: '完整' | '缺少爻位' | '爻位异常';
  expectedPositions: number[];
  actualPositions: number[];
  missingPositions: number[];
  duplicatePositions: number[];
  invalidPositions: number[];
  lineFactKeys: string[];
}

export interface LiuyaoHiddenSpiritCoverageFact extends EvidenceText<"伏神覆盖状态只说明当前结果是否明确保存伏神数组以及是否检出伏神；字段缺失时不得把无记录解释为无伏神，也不得反推伏神位置与六亲"> {
  key: 'liuyao:hidden-spirit-coverage';
  status: '有伏神' | '无伏神' | '字段缺失';
  hiddenSpiritFactKeys: string[];
}

export interface LiuyaoUsefulGodSelectionFact extends EvidenceText<"用神选择状态只说明当前候选是否在本卦或伏神中找到匹配；缺少匹配时不得硬取用神，已有匹配也仍须结合具体问题语义、求测者身份与现实资料复核"> {
  key: 'liuyao:useful-god-selection';
  status: '已选定候选' | '待按问题取用' | '缺少可用候选';
  topic: LiuyaoEvidenceTopic;
  requestedRelative: string | null;
  selectedCandidateKey: string | null;
  candidateKeys: string[];
}

export interface LiuyaoCounterEvidenceFact extends EvidenceText<"反证事实只表示候选用神命中空亡、月破、日破、休囚死、入墓、回头克冲、化空、化退或未匹配等限制；不得把单项反证直接写成现实失败、灾祸或必然结果"> {
  key: string;
  ownerCandidateKey: string;
  candidateLabel: string;
  status: '已触发';
  detail: string;
  referenceKeys: string[];
}

export interface LiuyaoCounterSummaryFact extends EvidenceText<"反证汇总只说明当前候选核验是否发现明确限制；未见明确反证不代表现实风险为零，也不得按反证数量换算吉凶分或成功率"> {
  key: 'liuyao:counter-summary';
  status: '有明确反证' | '未见明确反证';
  factKeys: string[];
}

export interface LiuyaoTimingFact extends EvidenceText<"六爻应期事实只提供动爻、出空冲实、伏神透出与静卦复核等触发条件；未给期限时不得把爻位、支序或卦数换算唯一日期，也不证明事件必然发生"> {
  key: string;
  type: '动爻触发' | '空亡填实' | '伏神透出' | '反吟伏吟节奏' | '静卦边界' | '期限边界';
  sourceStatus: '由盘面生成' | '统一边界';
  ownerFactKeys: string[];
}

export interface LiuyaoHexagramStructureFact extends EvidenceText<"整卦六合六冲、反吟伏吟、特殊卦象与日月三合只描述已计算的卦内结构；不得直接写成现实和合、冲散、反复、成功、失败或固定应期"> {
  key: string;
  kind: '整卦六合六冲' | '反吟伏吟' | '特殊卦象' | '日辰三合' | '月建三合' | '卦内三合';
  status: '已计算';
  originalText: string;
}

export interface LiuyaoTimingSummaryFact extends EvidenceText<"应期汇总只说明当前盘面保存了哪些触发与边界条件；不得按条件数量、爻位或地支序换算固定天数、绝对日期或事件概率"> {
  key: 'liuyao:timing-summary';
  status: '已提供触发条件' | '仅有边界';
  factKeys: string[];
}

export interface LiuyaoCalculationStep extends EvidenceText<"计算步骤只证明起卦来源、逐爻、伏神、用神候选、五行作用链、反证与应期事实如何形成当前证据；不证明现实吉凶、预测有效性、事件概率或固定应期"> {
  key: string;
  stage:
    | '起卦来源核验'
    | '六爻逐爻计算'
    | '伏神资料核验'
    | '用神候选筛选'
    | '原忌仇神作用链'
    | '反证与应期核验'
    | '证据汇总';
  status: '已计算' | '资料不足';
  inputs: Record<string, string | number | boolean | string[]>;
  result: Record<string, string | number | boolean | string[]>;
  dependsOnStepKeys: string[];
}
