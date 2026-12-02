import type { DimId } from '../calibration';
import type {
  DailyHourSlice,
  FortuneCalendarContext,
  FortuneQimenSummary,
  FortuneScoreFactor,
  FortuneScope,
  MonthlyDaySlice,
  PersonalAstrolabeSummary,
  PersonalBaziSummary,
  PersonalZiweiSummary,
  YearlyMonthSlice,
} from '../types';

export type MatchTone = 'fav' | 'unfav' | 'neutral';
export const DIM_IDS: readonly DimId[] = ['career', 'wealth', 'relationship', 'health', 'decision'];

interface DimReason {
  weight: number;
  text: string;
  tip?: string;
}

export interface ScoringInput {
  legacySanhe?: boolean;
  scope: FortuneScope;
  calendar: FortuneCalendarContext;
  qimen?: FortuneQimenSummary | null;
  bazi?: PersonalBaziSummary | null;
  ziwei?: PersonalZiweiSummary | null;
  astrolabe?: PersonalAstrolabeSummary | null;
  wuyunSummary?: string | null;
  wuyunRelation?: string | null;
  wuyunMonthStepKind?: string | null;
  hours?: readonly DailyHourSlice[];
  monthlyDays?: readonly MonthlyDaySlice[];
  yearlyMonths?: readonly YearlyMonthSlice[];
}

export function createScoreState() {
  const factors: FortuneScoreFactor[] = [];
  const dimPolar: Record<DimId, number> = { career: 0, wealth: 0, relationship: 0, health: 0, decision: 0 };
  const dimReasons: Partial<Record<DimId, DimReason>> = {};
  const keywords = new Set<string>();

  const addDimReason = (dim: DimId, weight: number, text: string, tip?: string) => {
    const previous = dimReasons[dim];
    // The original stable sort picked the earliest reason at equal weight.
    if (!previous || weight > previous.weight) dimReasons[dim] = { weight, text, tip };
  };

  /** 将任意局部维度倾向转为严格零和向量，避免污染五维均值 */
  const pushDimPolar = (partial: Partial<Record<DimId, number>>, weight = 1) => {
    let sum = 0;
    for (const k of DIM_IDS) sum += partial[k] ?? 0;
    const mean = sum / 5;
    for (const k of DIM_IDS) {
      dimPolar[k] += ((partial[k] ?? 0) - mean) * weight;
    }
  };

  const activeSigmas: number[] = [];
  return { factors, dimPolar, dimReasons, keywords, addDimReason, pushDimPolar, activeSigmas, totalDelta: 0 };
}

export type ScoreState = ReturnType<typeof createScoreState>;
