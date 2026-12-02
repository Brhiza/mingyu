import { WUYUN_STEP_ZERO_SCORE } from '../calibration';
import type { ScoreState, ScoringInput } from './state';

const WUYUN_ANNUAL_ZERO: Record<string, number> = {
  顺化: 4.0,
  同气: 2.0,
  小逆: -0.5,
  不和: -2.0,
  天刑: -3.5,
};

export function scoreWuyun({ scope, wuyunSummary, wuyunRelation, wuyunMonthStepKind }: ScoringInput, state: ScoreState) {
  const { factors, activeSigmas, pushDimPolar } = state;
  // 3. 五运六气（年运背景 + 月运当步气）
  if (scope === 'yearly' && wuyunSummary) {
    const wyDelta = wuyunRelation ? (WUYUN_ANNUAL_ZERO[wuyunRelation] ?? 0) : 0;
    const wySentiment: 'positive' | 'neutral' | 'caution' =
      wyDelta > 0 ? 'positive' : wyDelta < 0 ? 'caution' : 'neutral';
    state.totalDelta += wyDelta;
    if (wyDelta !== 0) {
      pushDimPolar({ health: wyDelta > 0 ? 3 : -3, career: wyDelta > 0 ? 1 : -1 }, 0.8);
    }
    factors.push({
      label: `年度五运六气${wuyunRelation ? `（${wuyunRelation}）` : '节律'}`,
      category: 'wuyun',
      impact: wyDelta,
      sentiment: wySentiment,
      detail: wuyunSummary,
    });
    activeSigmas.push(3.0);
  } else if (scope === 'monthly' && wuyunMonthStepKind) {
    const wyStepDelta = WUYUN_STEP_ZERO_SCORE[wuyunMonthStepKind] ?? 0;
    state.totalDelta += wyStepDelta;
    if (wyStepDelta !== 0) {
      pushDimPolar({ health: wyStepDelta > 0 ? 2.5 : -2.5 }, 0.8);
      factors.push({
        label: `当月五运六气「${wuyunMonthStepKind}」`,
        category: 'wuyun',
        impact: wyStepDelta,
        sentiment: wyStepDelta > 0 ? 'positive' : 'caution',
        detail:
          wyStepDelta > 0
            ? '当月节气主客气顺承相生，身心精力与大环境节律配合度较高。'
            : '当月节气客主气略有相克起伏，注意作息调养与防燥防乏。',
      });
    }
    activeSigmas.push(2.5);
  }
}
