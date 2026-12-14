export type FortuneScope = 'daily' | 'monthly' | 'yearly';
export type FortuneTopic = 'general' | 'career' | 'wealth' | 'relationship' | 'academic' | 'health' | 'decision';

export type FortuneTrend = '旺' | '平' | '谨';
export type FortuneTier = '大吉' | '顺遂' | '平稳' | '谨慎' | '波动';

export interface FortuneScoreFactor {
  label: string;
  category: 'bazi' | 'ziwei' | 'astrolabe' | 'almanac' | 'wuyun' | 'qimen';
  impact: number;
  sentiment: 'positive' | 'neutral' | 'caution';
  detail: string;
}

export interface FortuneQimenSummary extends Record<'juLabel' | 'zhiFu' | 'zhiShi' | 'zhiShiPalace' | 'zhiShiDirection' | 'zhiShiGod', string> {
  zhiShiVoid: boolean;
  doorPalaceRelation?: '宫生门' | '比和' | '门生宫' | '宫克门' | '门迫';
  stemPalaceLevel?: '有利' | '关注' | '风险';
  stemPalaceVoid?: boolean;
  stemPalaceMenPo?: boolean;
  goodPalaceCount: number;
  riskPalaceCount: number;
  goodPatternCount: number;
  badPatternCount: number;
  topGoodPattern?: string;
  topGoodPatternPalace?: string;
  topBadPattern?: string;
  topBadPatternPalace?: string;
  patternTags?: string[];
  goodDirection?: string;
  avoidDirection?: string;
  avoidPalaceSummary?: string;
  avoidDirections?: string[];
  criticalAvoidDirections?: string[];
  horseDirection?: string;
  lunarPhase?: string;
  seasonRelation?: string;
}

export interface FortuneDimension {
  id: 'career' | 'wealth' | 'relationship' | 'health' | 'decision';
  label: string;
  score: number;
  trend: FortuneTrend;
  focused?: boolean;
  highlight?: 'best' | 'watch';
  actionTip?: string;
  summary: string;
}

export interface FortuneLuckyElements {
  wuxing: string[];
  colors: string[];
  directions: string[];
  numbers: number[];
  hours?: string[];
  focusTip: string;
}

export interface FortuneOverview {
  overallScore: number;
  overallTier: FortuneTier;
  archetype?: string;
  headline: string;
  keywords: string[];
  scoreFactors: FortuneScoreFactor[];
  dimensions: FortuneDimension[];
  actionGuide: {
    suitable: string[];
    caution: string[];
    luckyElements: FortuneLuckyElements;
  };
}

export interface DailyHourSlice {
  name: string;
  range: string;
  shichenRange: string;
  durationSeconds: number;
  ganzhi: string;
  personalGanZhi?: string;
  twelveStar: string;
  generalOnly?: boolean;
  tenGod?: string;
  score: number;
  rating: '吉' | '平' | '慎';
  note: string;
}

export interface MonthlyDaySegment {
  startTimestamp: number;
  endTimestamp: number;
  span: string;
  personalYearGanZhi?: string;
  personalMonthGanZhi?: string;
  personalDayGanZhi?: string;
  generalOnly?: boolean;
  tenGod?: string;
  score: number;
  rating: '优选' | '平稳' | '慎用';
  tag: string;
}

export interface MonthlyDaySlice {
  segments: MonthlyDaySegment[];
  date: string;
  day: number;
  weekday: string;
  weekdayIndex: number;
  lunarDate: string;
  lunarDateWarning?: string;
  dayGanZhi: string;
  dayOfficer: string;
  twelveStar: string;
  generalOnly?: boolean;
  tenGod?: string;
  score: number;
  rating: '优选' | '平稳' | '慎用';
  tag: string;
}

export interface YearlyMonthSegment {
  startTimestamp: number;
  endTimestamp: number;
  span: string;
  monthIndex: number;
  jieName: string;
  startDate: string;
  endDate: string;
  monthGanZhi: string;
  personalMonthGanZhi?: string;
  personalYearGanZhi?: string;
  lunarDateWarning?: string;
  wuyunQiStep?: string;
  wuyunQiRelation?: string;
  generalOnly?: boolean;
  tenGod?: string;
  ziweiPalace?: string;
  ziweiMutagens?: string[];
  score: number;
  trend: FortuneTrend;
  note: string;
}

/** 月概览只保留全体有效分段共有的标签。具体盘面与正式规则分保存在 segments。 */
export interface YearlyMonthSlice extends YearlyMonthSegment {
  segments: YearlyMonthSegment[];
}

type DateParts = { year: number; month: number; day: number };
type ThreePillars = Record<'year' | 'month' | 'day', string>;

export interface FortuneCalendarContext extends DateParts {
  targetDate: string;
  weekday: string;
  lunarDate: string;
  lunarDateWarning?: string;
  solarTerm: string;
  ganzhi: ThreePillars;
  nayin: ThreePillars;
  dayOfficer: string;
  twelveStar: string;
  twentyEightStar: string;
  twentyEightStarLuck?: '吉' | '凶';
  nineStar: string;
  clash: string;
  recommends: string[];
  avoids: string[];
  goodGods?: string[];
  dailyDirections: Record<'joy' | 'wealth' | 'mascot' | 'yangGui' | 'yinGui', string>;
  gods: Array<{ name: string; luck: string }>;
}

export interface BaziPillarHit {
  layer: 'year' | 'month' | 'day' | 'hour';
  pillarLabel: string;
  kind: 'clash' | 'harmony' | 'punish' | 'harm' | 'stem-he' | 'stem-chong' | 'fuyin';
  detail: string;
}

export interface PersonalBaziSummary {
  earthRule?: import('../ganzhi-foundation').EarthRule;
  flowRules?: import('../bazi/flow-boundaries').BaziFlowRules;
  /** 仅在所有出生候选均已出生后参与个人采样。 */
  validFromTimestamp?: number;
  dayMaster: string | null;
  dayMasterElement: string | null;
  strengthStatus: string;
  pattern: string;
  useful: string;
  favorableWuxing: string[];
  unfavorableWuxing: string[];
  natalPillars: { year: string; month: string; day: string; hour: string };
  dayunGanZhi: string | null;
  flowYearGanZhi: string;
  flowMonthGanZhi: string;
  flowDayGanZhi: string;
  flowTenGods: {
    dayun?: string;
    year: string | null;
    month: string | null;
    day: string | null;
  };
  interactions: string[];
  shenshaHits: string[];
  activeChangSheng?: string;
  isKongWang?: boolean;
  dayunElementMatch?: 'fav' | 'unfav' | 'neutral';
  flowMonthElementMatch?: 'fav' | 'unfav' | 'neutral';
  pillarHits?: BaziPillarHit[];
  unresolvedPillarRelations?: BaziPillarHit['layer'][];
  precisionNote?: string;
}

type MutagenPlacement = { mutagen: string; star: string; targetPalace: string; scopePalace?: string };
type ZiweiLayer = 'yearly' | 'monthly' | 'daily';
export interface PersonalZiweiSummary extends Partial<Record<`${ZiweiLayer}Palace`, string>>, Record<`${ZiweiLayer}Mutagens`, MutagenPlacement[]> {
  natalMingPalace: string;
  natalMutagens?: MutagenPlacement[];
  periodName: '童限' | '大限';
  monthLabel: string;
  decadalPalace?: string;
  decadalMutagens?: MutagenPlacement[];
}

export interface PersonalAstrolabeSummary {
  referenceNote: string;
  sunSign: string;
  moonSign: string;
  ascSign: string;
  transitMoonSummary?: string;
  topAspects: Array<{
    movingName: string;
    aspectLabel: string;
    natalName: string;
    strength: number;
    orb?: number;
    phase: string | null;
  }>;
  solarReturnHighlights?: string[];
}
