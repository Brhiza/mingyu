export type FortuneScope = 'daily' | 'monthly' | 'yearly';
export type FortuneTopic =
  | 'general'
  | 'career'
  | 'wealth'
  | 'relationship'
  | 'academic'
  | 'health'
  | 'decision';

export type FortuneTrend = '旺' | '平' | '谨';
export type FortuneTier = '大吉' | '顺遂' | '平稳' | '谨慎' | '波动';

export interface FortuneScoreFactor {
  label: string;
  category: 'bazi' | 'ziwei' | 'astrolabe' | 'almanac' | 'wuyun' | 'qimen';
  impact: number;
  sentiment: 'positive' | 'neutral' | 'caution';
  detail: string;
}

export interface FortuneQimenSummary {
  juLabel: string;
  zhiFu: string;
  zhiShi: string;
  zhiShiPalace: string;
  zhiShiDirection: string;
  zhiShiGod: string;
  zhiShiVoid: boolean;
  doorPalaceRelation?: '宫生门' | '比和' | '门生宫' | '宫克门' | '门迫';
  stemPalaceLevel?: '有利' | '关注' | '风险';
  stemPalaceVoid?: boolean;
  stemPalaceMenPo?: boolean;
  goodPalaceCount: number;
  riskPalaceCount: number;
  goodPatternCount?: number;
  badPatternCount?: number;
  topGoodPattern?: string;
  topBadPattern?: string;
  goodDirection?: string;
  avoidDirection?: string;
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
  ganzhi: string;
  twelveStar: string;
  tenGod?: string;
  score?: number;
  rating: '吉' | '平' | '慎';
  note: string;
}

export interface MonthlyDaySlice {
  date: string;
  day: number;
  weekday: string;
  weekdayIndex: number;
  lunarDate: string;
  dayGanZhi: string;
  dayOfficer: string;
  twelveStar: string;
  tenGod?: string;
  score: number;
  rating: '优选' | '平稳' | '慎用';
  tag: string;
}

export interface YearlyMonthSlice {
  monthIndex: number;
  jieName: string;
  startDate: string;
  endDate: string;
  monthGanZhi: string;
  sampleTime: string;
  wuyunQiStep?: string;
  wuyunQiRelation?: string;
  ziweiLunarDate?: string;
  tenGod?: string;
  ziweiPalace?: string;
  ziweiMutagens?: string[];
  score: number;
  trend: FortuneTrend;
  note: string;
}

export interface FortuneCalendarContext {
  targetDate: string;
  year: number;
  month: number;
  day: number;
  weekday: string;
  lunarDate: string;
  solarTerm: string;
  ganzhi: { year: string; month: string; day: string };
  nayin: { year: string; month: string; day: string };
  dayOfficer: string;
  twelveStar: string;
  twentyEightStar: string;
  twentyEightStarLuck?: '吉' | '凶';
  nineStar: string;
  clash: string;
  recommends: string[];
  avoids: string[];
  goodGods?: string[];
  dailyDirections: {
    joy: string;
    wealth: string;
    mascot: string;
    yangGui: string;
    yinGui: string;
  };
  gods: Array<{ name: string; luck: string }>;
}

export interface BaziPillarHit {
  layer: 'year' | 'month' | 'day' | 'hour';
  pillarLabel: string;
  kind: 'clash' | 'harmony' | 'punish' | 'harm' | 'stem-he' | 'stem-chong' | 'fuyin';
  detail: string;
}

export interface PersonalBaziSummary {
  dayMaster: string;
  dayMasterElement: string;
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
    year: string;
    month: string;
    day: string;
  };
  interactions: string[];
  shenshaHits: string[];
  activeChangSheng?: string;
  isKongWang?: boolean;
  dayunElementMatch?: 'fav' | 'unfav' | 'neutral';
  flowMonthElementMatch?: 'fav' | 'unfav' | 'neutral';
  pillarHits?: BaziPillarHit[];
  precisionNote?: string;
}

export interface PersonalZiweiSummary {
  natalMingPalace: string;
  yearlyPalace?: string;
  yearlyMutagens: Array<{ mutagen: string; star: string; targetPalace: string }>;
  monthlyPalace?: string;
  monthlyMutagens: Array<{ mutagen: string; star: string; targetPalace: string }>;
  dailyPalace?: string;
  dailyMutagens: Array<{ mutagen: string; star: string; targetPalace: string }>;
}

export interface PersonalAstrolabeSummary {
  sunSign: string;
  moonSign: string;
  ascSign: string;
  topAspects: Array<{
    movingName: string;
    aspectLabel: string;
    natalName: string;
    strength: number;
    phase: string | null;
  }>;
  solarReturnHighlights?: string[];
}
