import type { LiuyaoInHexagramSanheResult, LiuyaoPendingSanhe, LiuyaoSanheResult } from './sanhe';
import type { castYarrow, LiuyaoTimeCast } from './cast';
import type { LiuyaoFullChangeRelation } from './change';

export interface BaseGanZhi {
  year: string;
  month: string;
  day: string;
  hour: string;
}

export interface BaseYaoDetail {
  position: number;
  yaoType: '阳' | '阴';
  isChanging: boolean;
}

export type LiuyaoHiddenMoveBasis =
  | { kind: '月令旺相'; seasonState: '旺' | '相' }
  | { kind: '旬空冲起' }
  | { kind: '明动生扶'; positions: number[] };

interface LiuyaoLineIdentity {
  position: number;
  sixRelative: string;
  najiaDizhi: string;
  wuxing: string;
}

export interface LiuyaoYaoDetail extends BaseYaoDetail, LiuyaoLineIdentity {
  rawValue: number;
  changeType: string;
  sixGod: string;
  isWorld: boolean;
  isResponse: boolean;
  isVoid: boolean;
  /** 是否与日辰相冲；结合动静、月破、月令旺相和旬空冲起区分暗动、日破或动爻受冲。 */
  isDayClash?: boolean;
  /** 静爻受日冲而未具暗动资格，动爻受冲读取 isDayClash。 */
  isDayBreak?: boolean;
  isMonthBreak?: boolean;
  /** 非月破静爻受日冲，且月令旺相、旬空冲起或得有效明动生扶；旬空身份仍保留。 */
  isHiddenMove?: boolean;
  hiddenMoveBasis?: LiuyaoHiddenMoveBasis[];
  changeCombination?: '合中带克';
  seasonState?: '旺' | '相' | '休' | '囚' | '死' | '平';
  changeDirection?: '化进神' | '化退神' | null;
  /** 动变五行/冲关系与化空可以并见，按原关系在前、化空在后保存。 */
  changeRelations?: LiuyaoFullChangeRelation[];
  changedYao?: {
    dizhi: string;
    wuxing: string;
    liuqin: string;
    isVoid: boolean;
  } | null;
  isSanxing?: boolean;
  sanxingType?: string;
  isLiuhe?: boolean;
  liuhePartner?: string;
  isLiuhai?: boolean;
  isRuMu?: boolean;
  /** 本爻五行对日辰所处的十二长生阶段。 */
  dayLifeStage?: string;
  /** 本爻五行对卦中明动爻地支所处的十二长生阶段。 */
  movingLifeStages?: Array<{
    position: number;
    branch: string;
    stage: string;
  }>;
  /** 本爻五行对自身变爻地支所处的十二长生阶段。 */
  changedLifeStage?: string;
  /** 本爻是否入卦中明动墓库。 */
  isDongMu?: boolean;
  /** 经过动墓资格、论生不论墓等条件筛选后，能使本爻入墓的明动爻位。 */
  dongMuPositions?: number[];
  /** 本爻发动后是否变入自身五行墓库。 */
  isHuaMu?: boolean;
  /** 十二长生原位另存。土爻有气遇巳火时论生，不据原位断日绝、化绝。 */
  isRiJue?: boolean;
  isHuaJue?: boolean;
  receivesSiFire?: boolean;
  shiErGong?: string;
  isRiMu?: boolean;
}

export interface LiuyaoHiddenSpirit extends LiuyaoLineIdentity {
  isVoid: boolean;
  underYao: LiuyaoLineIdentity;
  /** 飞伏生克实效断语（依据《增删卜易·伏神章》与《卜筮正宗》） */
  interactionEffect?: string;
}

export type LiuyaoHexagramRelation = '六合卦' | '六冲卦';

export interface LiuyaoHexagramRelations {
  /** 主卦是否为整卦六合或六冲 */
  original: LiuyaoHexagramRelation | null;
  /** 有动爻时，变卦是否为整卦六合或六冲 */
  changed: LiuyaoHexagramRelation | null;
  /** 如“六冲变六合”“六合变六冲” */
  transition: string | null;
}

export type LiuyaoFanFuScope = '内卦' | '外卦' | '内外';
export type LiuyaoFanFuKind = '卦反吟' | '爻反吟' | '伏吟';

export interface LiuyaoFanFuRelationItem {
  /** 反吟/伏吟类型 */
  kind: LiuyaoFanFuKind;
  /** 触发在内卦、外卦或内外皆见 */
  scope: LiuyaoFanFuScope;
  /** 面向用户展示的简短标签 */
  label: string;
  /** 触发依据说明 */
  description: string;
}

export interface LiuyaoFanFuRelations {
  /** 反吟结构，可能同时存在内卦、外卦不同类型 */
  fanyin: LiuyaoFanFuRelationItem[];
  /** 伏吟结构，按动变后纳甲地支不变识别 */
  fuyin: LiuyaoFanFuRelationItem[];
  /** 便于前端与提示词直接展示的标签 */
  labels: string[];
}

export type LiuyaoPalaceStage =
  '首卦' | '一世' | '二世' | '三世' | '四世' | '五世' | '游魂' | '归魂';

export interface BaseHexagramData {
  originalName: string;
  changedName?: string;
  interName?: string;
  ganzhi: BaseGanZhi;
  timestamp: number;
}

export interface LiuyaoGuaShenMatch {
  branch: string;
  sixRelative: string;
  position: number;
}

export interface LiuyaoData extends BaseHexagramData {
  /** 起卦时实际采用的民用时区偏移（分钟）。 */
  timezoneOffsetMinutes?: number;
  /** 早晚子时换日口径：默认 23:00（23点换日柱）；00:00 为0点换日柱。 */
  ziHourMode?: '23:00' | '00:00';
  /** 真太阳时模式下用于节气与月建的实际占时戳（毫秒）。 */
  termReferenceTimestamp?: number;
  /** 起卦方式；三钱保留各次结果，并标明由用户提供或由程序模拟。 */
  generation?: {
    method: 'time' | 'manual' | 'coins' | 'yarrow';
    coinSource?: 'user-record' | 'simulated';
    yarrow?: ReturnType<typeof castYarrow>;
    coinThrows?: Array<{
      coins: [2 | 3, 2 | 3, 2 | 3];
      total: 6 | 7 | 8 | 9;
    }>;
    timeCast?: LiuyaoTimeCast;
  };
  /** 原始摇卦数字数组（6/7/8/9 分别代表老阴/少阳/少阴/老阳） */
  yaoArray: number[];
  /** 动爻详情：位置、是否变化、变化类型 */
  changingYaos: Array<{
    position: number;
    isChanging: boolean;
    type: string;
  }>;
  /** 六神排列（青龙、朱雀、勾陈…），基于起卦日干起 */
  sixGods: string[];
  /** 六亲排列（父母、兄弟、官鬼…），基于宫位五行定 */
  sixRelatives: string[];
  /** 纳甲地支：各爻对应的十二地支 */
  najiaDizhi: string[];
  /** 各爻的五行属性 */
  wuxing: string[];
  /** 世应位置：[世爻位置, 应爻位置] */
  worldAndResponse: string[];
  /** 旬空地支（日柱旬空） */
  voidBranches: string[];
  /** 所属卦宫（八宫之一） */
  palace: {
    name: string;
    wuxing: string;
  };
  /** 八宫卦序位置：首卦、一世至五世、游魂、归魂 */
  palaceStage?: LiuyaoPalaceStage;
  /** 各爻的完整详情 */
  yaosDetail: LiuyaoYaoDetail[];
  /** 伏神（伏藏之爻） */
  hiddenSpirits?: LiuyaoHiddenSpirit[];
  /** 整卦六合/六冲及卦变关系 */
  hexagramRelations?: LiuyaoHexagramRelations;
  /** 六爻卦变反吟/伏吟结构 */
  fanfuRelations?: LiuyaoFanFuRelations;
  /** 特殊卦象标记：静卦、独静卦、全动卦、乾卦用九、坤卦用六 */
  specialPattern?: '静卦' | '独静卦' | '全动卦' | '乾卦用九' | '坤卦用六';
  specialAdvice?: string;
  isChaotic?: boolean;
  chaoticReason?: string;
  /** 与日支的三合局 */
  sanheWithDay?: LiuyaoSanheResult | null;
  /** 与月建的三合局 */
  sanheWithMonth?: LiuyaoSanheResult | null;
  /** 卦内动变爻自成三合局 */
  sanheInHexagramAll: LiuyaoInHexagramSanheResult[];
  pendingSanhe: LiuyaoPendingSanhe[];
  /** 爻中的三刑 */
  sanxingInYaos?: Array<{
    branches: string[];
    type: string;
  }>;
  /** 月卦身地支独立保留，未上卦时落点列表为空。 */
  guaShenBranch: string;
  guaShenAll: LiuyaoGuaShenMatch[];
  timeContext?: {
    standard: 'true-solar';
    longitude: number;
    referenceTimestamp: number;
    longitudeCorrectionMinutes: number;
    equationOfTimeMinutes: number;
    totalCorrectionMinutes: number;
  };
}
