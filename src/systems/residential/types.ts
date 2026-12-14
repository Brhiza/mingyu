import type { bazhai } from '../bazhai';
import type { measureSitDirection } from '../compass';
import type { xuankong } from '../xuankong';
import type { evaluatePalaceFiveTwoSha } from '../xuankong/rules';

export type BazhaiData = ReturnType<typeof bazhai>['data'];
export type XuanKongData = ReturnType<typeof xuankong>['data'];
export type MeasurementData = ReturnType<typeof measureSitDirection>;
export type XuankongStatus = '已排盘' | '缺少山向' | '缺少建造年或起运年';

export interface ResidentialAgreement {
  level: '一致关注' | '可互补' | '资料不足' | '口径不同需分述';
  title: string;
  detail: string;
}

export interface ResidentialLinkDirection {
  direction: string;
  gua: string;
  ming: string;
  house: string;
  yunStar: number;
  shanStar: number;
  xiangStar: number;
  yearStar?: number;
  monthStar?: number;
  dayStar?: number;
  hourStar?: number;
}

export interface ResidentialLink {
  personYear: number | null;
  mingGua: string;
  sitMountain: string;
  houseGua: string;
  mingHouseMatch: '同组' | '异组';
  xuanChartIndex: number;
  yun: number;
  xuanFormation: string;
  directions: ResidentialLinkDirection[];
}

export interface ResidentialLinksContext {
  xuankong: XuanKongData | null;
  links: ResidentialLink[];
}

export type EvaluatedLinkDir = {
  direction: string;
  ming: string;
  house: string;
  mingLucky: boolean;
  houseLucky: boolean;
  bothBazhaiLucky: boolean;
  anyBazhaiLucky: boolean;
  shanStar: number;
  xiangStar: number;
  shanScore: number;
  xiangScore: number;
  xkGood: boolean;
  isWenchang: boolean;
  hasFive: boolean;
  hasTwo: boolean;
  riskLabels: string[];
  pair: ReturnType<typeof evaluatePalaceFiveTwoSha>['pair'];
  hasHardSha: boolean;
  hasFireRisk: boolean;
  hasFlowSha: boolean;
  gatePriority: boolean;
  gateLabel: string;
  zlRole: string;
  annualTags: string[];
  tier: 'safe' | 'conflict' | 'avoid';
  summaryTag: string;
};
