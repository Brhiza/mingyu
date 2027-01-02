import type { calculateBaziIndependentData } from './bazi';
import type { buildPatternEvidence } from './bazi/pattern-evidence';
import type { buildOrdinaryPattern, summarizePattern } from './bazi/pattern';
import type { BaziPillar } from './bazi/pillars';
import type { buildDayMasterStrength } from './bazi/strength';
import type { UsefulGodResult } from './bazi/useful-god';
import type { ZiweiHoroscopeOverlayItem, HoroscopeStarEntry } from './ziwei/horoscope-overlay';
import type { ZiweiPattern, ZiweiPatternPalace } from './ziwei-patterns';
import type { evaluateBaziZiweiTiming } from './bazi-ziwei-timing';

export type CorroborationConditionStatus = '满足' | '不满足' | '资料不足';

export interface CorroborationCondition {
  /** 条件稳定键，便于下游按条件过滤或追踪。 */
  key: string;
  status: CorroborationConditionStatus;
  detail: string;
}

export type BaziPillarKey = 'year' | 'month' | 'day' | 'hour';

export interface BaziBranchEvidence {
  rule: '羊刃' | '天乙贵人';
  pillar: BaziPillarKey;
  pillarName: string;
  branch: string;
}

export interface ZiweiStarEvidence {
  name: string;
  palaceIndex: number;
  palaceName: string;
  palaceRole: '命宫' | '身宫' | '关键宫';
  kind: string;
  scope?: string;
  state: {
    brightness?: string;
    birthMutagen?: string;
    horoscopeMutagen?: string;
    activeScopeMutagen?: string;
  };
}

export type CorroborationRelation =
  | 'corroborate'
  | 'complement'
  | 'conflict'
  | 'incomparable'
  | 'none';

export interface CrossSystemSignalPair {
  topic: string;
  baziSignal: string;
  ziweiSignal: string;
  condition: string;
}

export interface CrossSystemBalanceResult {
  dataStatus: '双盘格局资料完整' | '部分格局资料缺项';
  resonances: CrossSystemSignalPair[];
  complements: CrossSystemSignalPair[];
  tensions: CrossSystemSignalPair[];
  incomparable: string[];
}

export interface BaziCorroborationInput {
  pillars: Record<BaziPillarKey, { zhi: string } & Partial<BaziPillar>>;
  shensha?: {
    entries?: ReadonlyArray<{ name: string; position: BaziPillarKey; branch?: string }>;
  } | null;
  strength?: ({
    status?: string;
  } & Partial<ReturnType<typeof buildDayMasterStrength>>) | null;
  patternOverview?: ReturnType<typeof summarizePattern> | null;
  ordinaryPattern?: ReturnType<typeof buildOrdinaryPattern> | null;
  patternEvidence?: { decision?: Pick<NonNullable<ReturnType<typeof buildPatternEvidence>['decision']>, 'status' | 'reason'> | null } | null;
  usefulGod?: UsefulGodResult | null;
  isThreePillars?: boolean;
}

export interface ZiweiCorroborationStar {
  name: string;
  type: string;
  scope?: string;
  brightness?: string;
  mutagen?: string;
}

export interface ZiweiCorroborationPalace {
  index: number;
  name: string;
  earthlyBranch?: string;
  isBodyPalace: boolean;
  majorStars: readonly ZiweiCorroborationStar[];
  minorStars: readonly ZiweiCorroborationStar[];
  adjectiveStars: readonly ZiweiCorroborationStar[];
}

export interface ZiweiCorroborationScopeLayer {
  index: number;
  name: string;
  heavenlyStem?: string;
  earthlyBranch?: string;
  palaceNames?: readonly string[];
  mutagenPlacements?: readonly {
    mutagen: string;
    star: string;
    targetIndex: number;
    natalPalace?: string;
    targetBranch?: string;
    scopePalace?: string;
  }[];
  stars?: ReadonlyArray<ReadonlyArray<{ name: string }>>;
}

export interface ZiweiCorroborationInput {
  natal?: {
    palaces?: readonly ZiweiCorroborationPalace[];
    patterns?: readonly ZiweiPattern[];
  } | null;
  reference?: {
    localDateTime: string;
    utcTimestamp?: number;
    decadalPeriod?: { kind: 'childhood' | 'decadal'; range: [number, number] };
    layers?: Partial<Record<'decadal' | 'yearly' | 'monthly' | 'daily' | 'hourly' | 'age', ZiweiCorroborationScopeLayer>>;
    horoscopeOverlays?: readonly ZiweiHoroscopeOverlayItem[];
    horoscopeStars?: {
      decadal?: readonly HoroscopeStarEntry[];
      yearly?: readonly HoroscopeStarEntry[];
    };
  } | null;
}

export type FullBaziPatternInput = BaziCorroborationInput & {
  pillars: Record<BaziPillarKey, BaziPillar>;
  strength: ReturnType<typeof buildDayMasterStrength>;
  patternOverview: ReturnType<typeof summarizePattern>;
  ordinaryPattern: ReturnType<typeof buildOrdinaryPattern>;
  usefulGod: UsefulGodResult;
};

export type FullZiweiPatternInput = ZiweiCorroborationInput & {
  natal: {
    palaces: readonly ZiweiPatternPalace[];
    patterns: readonly ZiweiPattern[];
  };
};

export interface ShaYaoCorroborationResult {
  hasBaziYangRen: boolean;
  baziDayMasterStrength: string;
  ziweiShaStars: string[];
  baziYangRenPositions: BaziBranchEvidence[];
  ziweiShaEvidence: ZiweiStarEvidence[];
  effectConditions: CorroborationCondition[];
  isHarmonized: boolean;
  relation: CorroborationRelation;
  judgment: string;
  ziweiCheckStatus: 'checked' | 'origin-missing';
}

export interface GuiRenCorroborationResult {
  hasBaziTianYi: boolean;
  ziweiGuiStars: string[];
  baziTianYiPositions: BaziBranchEvidence[];
  ziweiGuiEvidence: ZiweiStarEvidence[];
  effectConditions: CorroborationCondition[];
  isDoubleBlessed: boolean;
  relation: CorroborationRelation;
  judgment: string;
  ziweiCheckStatus: 'checked' | 'origin-missing';
}

export interface ExtraCorroborationItem {
  id: string;
  label: string;
  baziHits: string[];
  ziweiHits: string[];
  sameBranch: boolean;
  relation: '同支共振' | '同象呼应' | '单盘独见' | '双盘皆无';
  summary: string;
}

export interface BaziZiweiCorroborationResult {
  shaYao: ShaYaoCorroborationResult;
  guiRen: GuiRenCorroborationResult;
  extraCorroborations?: ExtraCorroborationItem[];
  crossSystemBalance: CrossSystemBalanceResult;
  timing?: ReturnType<typeof evaluateBaziZiweiTiming>;
  corroborationPoints: string[];
  summary: string;
}

export type BaziDataForTiming = Awaited<ReturnType<typeof calculateBaziIndependentData>>;
