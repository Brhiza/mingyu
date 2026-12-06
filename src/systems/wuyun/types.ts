import type { WuyunLiuqiPathomechanismResult } from './pathomechanism';

export type WuyunElement = '木' | '火' | '土' | '金' | '水';
export type WuyunStrength = '太过' | '不及';
export type WuyunTone = '角' | '徵' | '宫' | '商' | '羽';
export type WuyunToneStrength = '太' | '少';
export type LiuqiName = '厥阴风木' | '少阴君火' | '少阳相火' | '太阴湿土' | '阳明燥金' | '太阳寒水';
export type AnnualQiMovementRelationKind = '同气' | '顺化' | '天刑' | '小逆' | '不和';
export type HostGuestRelationKind = '同气' | '客生主' | '主生客' | '客克主' | '主克客';
export type AnnualConformityName = '天符' | '岁会' | '太乙天符' | '同天符' | '同岁会';

export interface WuyunLiuqiInput {
  /** 公历年份标签；运气年度从该年大寒节令延续至次年大寒节令前。 */
  year?: number;
  /** 明确指定年干支；首尾空白会修剪，提供后以此为准。 */
  yearGanZhi?: string;
}

export interface AnnualMovement extends Omit<WuyunMovementProfile, 'climateQi'> {
  stem: string;
  name: string;
  yinYang: '阳' | '阴';
  basis: string;
}

export interface WuyunMovementProfile {
  element: WuyunElement;
  tone: WuyunTone;
  toneStrength: WuyunToneStrength;
  toneName: string;
  strength: WuyunStrength;
  climateQi: '风' | '热' | '湿' | '燥' | '寒';
}

export interface WuyunMovementStep {
  order: number;
  label: '初运' | '二运' | '三运' | '四运' | '五运';
  startBoundary: {
    solarTerm: '大寒' | '春分' | '芒种' | '处暑' | '立冬';
    offsetDays: number;
    description: string;
    precision: '传统日期序号';
  };
  gregorianStart?: string;
  gregorianEnd?: string;
  periodRule: string;
  hostMovement: WuyunMovementProfile;
  guestMovement: WuyunMovementProfile;
  hostGuestRelation: {
    kind: HostGuestRelationKind;
    basis: string;
  };
  guestRole?: '中运起点';
}

export interface LiuqiProfile {
  name: LiuqiName;
  phase: '厥阴' | '少阴' | '少阳' | '太阴' | '阳明' | '太阳';
  qi: '风' | '君火' | '相火' | '湿' | '燥' | '寒';
  element: WuyunElement;
}

export interface LiuqiStep {
  order: number;
  label: '初之气' | '二之气' | '三之气' | '四之气' | '五之气' | '终之气';
  solarTerms: string[];
  /** 仅供显示的首末北京时间日期；交节当日可同时出现在相邻两步。 */
  gregorianStart?: string;
  gregorianEnd?: string;
  gregorianDateRole?: 'display-only';
  /** 现代节气历表的北京时间交节瞬时，仅用于节令分段，不等同传统六气交司时刻。 */
  boundaryTime?: {
    startTimestamp: number;
    endTimestampExclusive: number;
    startBeijing: string;
    endBeijingExclusive: string;
  };
  hostQi: LiuqiProfile;
  guestQi: LiuqiProfile;
  hostGuestRelation: {
    kind: HostGuestRelationKind;
    basis: string;
    fireOrder?: '君位臣则顺' | '臣位君则逆';
  };
  guestRole?: '司天' | '在泉';
}

export interface AnnualQiMovementRelation {
  kind: AnnualQiMovementRelationKind;
  movementElement: WuyunElement;
  sitianElement: WuyunElement;
  basis: string;
}

export interface AnnualConformityFact {
  name: AnnualConformityName;
  matched: boolean;
  rule: string;
  basis: string;
}

export interface AnnualConformities {
  names: AnnualConformityName[];
  tianfu: boolean;
  suihui: boolean;
  taiyiTianfu: boolean;
  tongTianfu: boolean;
  tongSuihui: boolean;
  facts: AnnualConformityFact[];
  sourceReconciliation: {
    distinctYearsByListedRules: 26;
    sourceSummaryYears: 28;
    handling: string;
  };
}

export interface WuyunLiuqiCalculation {
  input: {
    year?: number;
    yearGanZhi: string;
    yearGanZhiSource: '明确年干支' | '公历年年中换算';
  };
  calendarDateStatus: '公历日期已换算' | '节令边界';
  annualMovement: AnnualMovement;
  sitian: LiuqiProfile;
  zaiquan: LiuqiProfile;
  annualRelation: AnnualQiMovementRelation;
  annualClassification: {
    sitianTransformation: '正化' | '对化';
    governance: '南政' | '北政';
    basis: string[];
  };
  annualConformities: AnnualConformities;
  movementSteps: WuyunMovementStep[];
  guestMovementDivergentSteps: number[];
  qiSteps: LiuqiStep[];
  calculationChain: string[];
  sources: Array<{ title: string; scope: string }>;
  limitations: string[];
  pathomechanism: WuyunLiuqiPathomechanismResult;
}
