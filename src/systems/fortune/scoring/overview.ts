import { computeEffectiveScale, mapZScoreToScore, SCOPE_RHO, toTier } from '../calibration';
import type { FortuneOverview } from '../types';
import { createScoreState, type ScoringInput } from './state';
import { scoreQimen } from './qimen';
import { scoreCalendar, SOLAR_TERM_CARE } from './calendar';
import { scoreWuyun } from './wuyun';
import { scoreBazi } from './bazi';
import { scoreZiwei } from './ziwei';
import { scoreAstrolabe } from './astrolabe';
import { buildDimensions } from './dimensions';
import { buildGuidance } from './guidance';

export function buildFortuneOverview(input: ScoringInput): FortuneOverview {
  const { scope, calendar, bazi, wuyunRelation } = input;
  const state = createScoreState(scope);
  const qimen = scoreQimen(input, state);
  const calendarScore = scoreCalendar(input, state);
  scoreWuyun(input, state);
  const baziScore = scoreBazi(input, state);
  scoreZiwei(input, state);
  scoreAstrolabe(input, state);

  const { keywords, factors, activeSigmas, totalDelta, addDimReason } = state;
  const { dutyProfile } = calendarScore;
  const solarTermCare = SOLAR_TERM_CARE[calendar.solarTerm];
  if (scope === 'daily' && solarTermCare) {
    addDimReason('health', 1, `${calendar.solarTerm}节令：${solarTermCare}`, solarTermCare);
  }

  if (keywords.size < 2) {
    if (scope === 'yearly') {
      keywords.add(`${calendar.ganzhi.year}年`);
      if (wuyunRelation) keywords.add(`运气${wuyunRelation}`);
      keywords.add(calendar.nayin.year);
    } else if (scope === 'monthly') {
      keywords.add(`${calendar.ganzhi.month}月`);
      keywords.add(calendar.solarTerm);
    } else {
      if (dutyProfile) keywords.add(`${calendar.dayOfficer}日·${dutyProfile.keyword}`);
      keywords.add(calendar.twelveStar);
      keywords.add(`${calendar.ganzhi.day}日`);
    }
  }

  // 7. 跨模式标准差归一化 + 非对称映射产出总分（总分先行，不再被 avgDim 稀释）
  const effectiveScale = computeEffectiveScale(activeSigmas, SCOPE_RHO[scope]);
  const zScore = totalDelta / effectiveScale;
  const overallScore = mapZScoreToScore(zScore, scope);
  const overallTier = toTier(overallScore);
  const dimensionScores = buildDimensions(overallScore, state, Boolean(bazi), solarTermCare);
  const { archetype, headline, actionGuide } = buildGuidance(input, overallScore, dimensionScores, qimen, baziScore, calendarScore);

  return {
    overallScore,
    overallTier,
    archetype,
    headline,
    keywords: [...keywords].slice(0, 4),
    scoreFactors: factors,
    dimensions: dimensionScores.dimensions,
    actionGuide,
  };
}
