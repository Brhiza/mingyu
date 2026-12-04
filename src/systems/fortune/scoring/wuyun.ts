import reference from '../data/score-wuyun-reference.json';
import { WUYUN_STEP_ZERO_SCORE } from '../calibration';
import { recordFactors, type ScoreState, type ScoringInput } from './state';

const WUYUN_ANNUAL_ZERO: Record<string, number> = reference.WUYUN_ANNUAL_ZERO;

export function scoreWuyun({ scope, wuyunSummary, wuyunRelation, wuyunMonthStepKind }: ScoringInput, state: ScoreState) {
  const { activeSigmas, pushDimPolar } = state;
  const addFactor = recordFactors(state, 'wuyun');
  // 3. 五运六气（年运背景 + 月运当步气）
  if (scope === 'yearly' && wuyunSummary) {
    const wyDelta = wuyunRelation ? (WUYUN_ANNUAL_ZERO[wuyunRelation] ?? 0) : 0;
    const wySentiment: 'positive' | 'neutral' | 'caution' =
      wyDelta > 0 ? 'positive' : wyDelta < 0 ? 'caution' : 'neutral';
    state.totalDelta += wyDelta;
    if (wyDelta !== 0) {
      pushDimPolar({ health: wyDelta > 0 ? 3 : -3, career: wyDelta > 0 ? 1 : -1 }, 0.8);
    }
    addFactor(`年度五运六气${wuyunRelation ? `（${wuyunRelation}）` : '节律'}`, wyDelta, wySentiment, wuyunSummary);
    activeSigmas.push(3.0);
  } else if (scope === 'monthly' && wuyunMonthStepKind) {
    const wyStepDelta = WUYUN_STEP_ZERO_SCORE[wuyunMonthStepKind] ?? 0;
    state.totalDelta += wyStepDelta;
    if (wyStepDelta !== 0) {
      pushDimPolar({ health: wyStepDelta > 0 ? 2.5 : -2.5 }, 0.8);
      addFactor(
        `当月五运六气「${wuyunMonthStepKind}」`,
        wyStepDelta, wyStepDelta > 0 ? 'positive' : 'caution',
        wyStepDelta > 0
          ? '当月节气主客气顺承相生，身心精力与大环境节律配合度较高。'
          : '当月节气客主气略有相克起伏，注意作息调养与防燥防乏。',
      );
    }
    activeSigmas.push(2.5);
  }
}
