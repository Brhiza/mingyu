import { computeEffectiveScale, isValidTwoCharGanZhi, mapZScoreToScore, SCOPE_RHO, toTier } from '../calibration';
import { getBranchWuxing, getStemWuxing } from '../../ganzhi-foundation';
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
  let overallScore = mapZScoreToScore(zScore, scope);
  const hardTabooGods = scope === 'daily'
    ? calendar.gods.filter((g) => g.luck === '凶' && (g.name === '十恶大败' || g.name === '杨公忌')).map((g) => g.name)
    : [];
  const tabooCap = hardTabooGods.length > 0
    ? (zScore < 0 || hardTabooGods.length >= 2 || calendar.dayOfficer === '破' || calendar.dayOfficer === '闭' ? 58 : 69)
    : undefined;
  if (tabooCap !== undefined && overallScore > tabooCap) {
    overallScore = tabooCap;
    factors.push({
      label: `大忌封顶（${hardTabooGods.join('、')}）`,
      category: 'almanac',
      impact: -4,
      sentiment: 'caution',
      detail: `${hardTabooGods.join('、')}临日主破财虚耗，总分封顶至${tabooCap}（不评顺遂/大吉）。`,
    });
  } else if (scope === 'daily' && calendar.dayOfficer === '破') {
    const dayGz = isValidTwoCharGanZhi(bazi?.flowDayGanZhi) ? bazi.flowDayGanZhi : calendar.ganzhi.day;
    const hasUnfavorableDayElement = Boolean(
      bazi?.unfavorableWuxing?.length
      && isValidTwoCharGanZhi(dayGz)
      && (bazi.unfavorableWuxing.includes(getStemWuxing(dayGz[0]!)) || bazi.unfavorableWuxing.includes(getBranchWuxing(dayGz[1]!))),
    );
    const hasPersonalBreakRisk = Boolean(
      bazi?.pillarHits?.some((h) => h.kind === 'clash' || h.kind === 'fuyin')
      || (hasUnfavorableDayElement && baziScore.delta < 0),
    );
    const hasHardQimenGate = input.qimen?.zhiShi === '惊门' || input.qimen?.zhiShi === '死门';
    const poCap = hasHardQimenGate && hasPersonalBreakRisk ? 58 : hasHardQimenGate ? 62 : 69;
    if (overallScore > poCap) {
      overallScore = poCap;
      factors.push({
        label: `破日封顶（${poCap}分）`,
        category: 'almanac',
        impact: -3,
        sentiment: 'caution',
        detail: `值日「破」${hasHardQimenGate ? '叠加奇门凶门' : ''}${hasPersonalBreakRisk ? '与个人岁日冲忌' : ''}，总分封顶至${poCap}。`,
      });
    }
  }
  const overallTier = toTier(overallScore);
  const dimensionScores = buildDimensions(overallScore, state, Boolean(bazi), solarTermCare, scope === 'daily' ? calendar.dayOfficer : '', Boolean(input.isMinor));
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
