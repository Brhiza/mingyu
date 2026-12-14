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

const SCOPE_PERIOD_WORD: Record<FortuneScope, string> = { daily: '今天', monthly: '本月', yearly: '今年' };

export function adaptScopeText(text: string, scope: FortuneScope): string {
  if (scope === 'daily' || !text) return text;
  return text.replace(/今晚/g, '睡前').replace(/今日|今天/g, SCOPE_PERIOD_WORD[scope]);
}

interface DimReason {
  weight: number;
  text: string;
  tip?: string;
}

export interface ScoringInput {
  scope: FortuneScope;
  calendar: FortuneCalendarContext;
  isMinor?: boolean;
  mixed?: boolean;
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

export function createScoreState(scope: FortuneScope = 'daily') {
  const factors: FortuneScoreFactor[] = [];
  const dimPolar: Record<DimId, number> = { career: 0, wealth: 0, relationship: 0, health: 0, decision: 0 };
  const dimReasons: Partial<Record<DimId, DimReason>> = {};
  const keywords = new Set<string>();

  const addDimReason = (dim: DimId, weight: number, text: string, tip?: string) => {
    const previous = dimReasons[dim];
    // The original stable sort picked the earliest reason at equal weight.
    if (!previous || weight > previous.weight) {
      dimReasons[dim] = { weight, text: adaptScopeText(text, scope), tip: tip ? adaptScopeText(tip, scope) : tip };
    }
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
  return { scope, factors, dimPolar, dimReasons, keywords, addDimReason, pushDimPolar, activeSigmas, totalDelta: 0 };
}

export type ScoreState = ReturnType<typeof createScoreState>;

type Category = FortuneScoreFactor['category'];
type Sentiment = FortuneScoreFactor['sentiment'];
type FactorFields = [label: string, impact: number, sentiment: Sentiment, detail: string];

export function recordFactors(state: ScoreState, category: Category): (...fields: FactorFields) => void;
export function recordFactors(state: ScoreState): (category: Category, ...fields: FactorFields) => void;
export function recordFactors(state: ScoreState, category?: Category) {
  const add = (category: Category, label: string, impact: number, sentiment: Sentiment, detail: string) => {
    state.factors.push({ label, category, impact, sentiment, detail: adaptScopeText(detail, state.scope) });
  };
  return category ? (...fields: FactorFields) => add(category, ...fields) : add;
}

export interface DimensionEffect {
  dims: Partial<Record<DimId, number>>;
  weight: number;
  reasons: Array<[dim: DimId, weight: number, detail: string, tip?: string]>;
}

export function applyEffect(state: ScoreState, { dims, weight, reasons }: DimensionEffect) {
  state.pushDimPolar(dims, weight);
  for (const reason of reasons) state.addDimReason(...reason);
}
