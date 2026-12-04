import reference from '../data/score-bazi-reference.json';
import baziData from '../data/scoring-bazi.json';
import { getBranchWuxing, getStemWuxing } from '../../ganzhi-foundation';
import {
  CHANGSHENG_ZERO_SCORE,
  clampRange,
  isValidTwoCharGanZhi,
  scoreBaziWuxingDebiased,
  scoreTenGodWithTone,
  type DimId,
} from '../calibration';
import { applyEffect, recordFactors, type DimensionEffect, type MatchTone, type ScoreState, type ScoringInput } from './state';

interface TenGodProfile {
  fav: { score: number; dims: Partial<Record<DimId, number>>; tag: string; detail: string; tip: string; headline: string };
  unfav: { score: number; dims: Partial<Record<DimId, number>>; tag: string; detail: string; tip: string; headline: string };
  neutral: { score: number; dims: Partial<Record<DimId, number>>; tag: string; detail: string; tip: string; headline: string };
}

const TEN_GOD_PROFILES: Record<string, TenGodProfile> = baziData;

const effects = reference.effects as unknown as Record<keyof typeof reference.effects, DimensionEffect>;

const clashEffects = { day: effects.clashDay, month: effects.clashMonth, year: effects.clashYear, hour: effects.clashHour };
const shensha = reference.shensha.map(({ pattern, score, effect }) => ({
  pattern: new RegExp(pattern), score, effect: effects[effect as keyof typeof effects],
}));

export function scoreBazi({ scope, bazi }: ScoringInput, state: ScoreState) {
  const { keywords, activeSigmas, addDimReason, pushDimPolar } = state;
  const addFactor = recordFactors(state, 'bazi');
  if (!bazi) return { personalHeadline: undefined, activeTenGodTone: 'neutral' as MatchTone };
  const layer = scope === 'daily' ? 'day' : scope === 'monthly' ? 'month' : 'year';
  const activePillar = { day: bazi.flowDayGanZhi, month: bazi.flowMonthGanZhi, year: bazi.flowYearGanZhi }[layer];
  const activeTenGod = bazi.flowTenGods[layer], scopeName = { day: '流日', month: '流月', year: '流年' }[layer];
  const wxScore = (pillar: string) => scoreBaziWuxingDebiased(pillar, bazi.favorableWuxing, bazi.unfavorableWuxing);
  const wx = wxScore(activePillar);
  const isUnknownHour = !isValidTwoCharGanZhi(bazi.natalPillars?.hour);
  let personalHeadline: string | undefined;
  let activeTenGodTone: MatchTone = 'neutral';
  let baziDelta = wx.delta;
  if (Math.abs(wx.delta) >= 0.4) {
    const pos = wx.delta > 0;
    const stemEl = getStemWuxing(activePillar[0] ?? '甲');
    const branchEl = getBranchWuxing(activePillar[1] ?? '子');
    applyEffect(state, pos ? effects.favorableElements : effects.unfavorableElements);
    keywords.add(pos ? '喜用助力' : '逆势蓄力');
    addFactor(
      `${scopeName}「${activePillar}」五行${pos ? '契合喜用' : '触及忌神'}`,
      Math.round(wx.delta * 10) / 10, pos ? 'positive' : 'caution',
      `${scopeName}天干属${stemEl}、地支属${branchEl}，${bazi.dayMaster ? `对照日主「${bazi.dayMaster}${bazi.dayMasterElement}」` : '按各候选共同喜忌'}（喜${bazi.favorableWuxing.join('、') || '调候平衡'}），${pos ? '能量顺畅加分' : '宜稳扎稳打、避免强求'}。`,
    );
  }

  const tgProfile = activeTenGod ? TEN_GOD_PROFILES[activeTenGod] : undefined;
  if (activeTenGod && tgProfile) {
    const toneKey: MatchTone = wx.stemTone !== 'neutral' ? wx.stemTone : wx.overallTone;
    activeTenGodTone = toneKey;
    const tgScore = scoreTenGodWithTone(activeTenGod, toneKey);
    const picked = tgProfile[toneKey];
    baziDelta += tgScore;
    personalHeadline = picked.headline;
    pushDimPolar(picked.dims, 1.0);
    for (const [k, delta] of Object.entries(picked.dims) as Array<[DimId, number]>) {
      addDimReason(k, Math.abs(delta) + 4, picked.detail, picked.tip);
    }
    keywords.add(`${activeTenGod}·${picked.tag}`);
    addFactor(
      `${scopeName}十神「${activeTenGod}」${toneKey === 'fav' ? '得用' : toneKey === 'unfav' ? '偏耗' : '主事'}`,
      tgScore, tgScore >= 1.5 ? 'positive' : tgScore <= -1.5 ? 'caution' : 'neutral',
      picked.detail,
    );
  }

  const hits = bazi.pillarHits ?? [];
  for (const hit of hits) {
    if (hit.kind === 'clash') {
      const isCoreLayer = hit.layer === 'day' || hit.layer === 'month';
      const clashPenalty = wx.branchTone === 'unfav' ? -1.4 : isCoreLayer ? -3.8 : -2.8;
      baziDelta += clashPenalty;
      applyEffect(state, clashEffects[hit.layer]);
      keywords.add(`冲${hit.pillarLabel}`);
      addFactor(hit.detail, clashPenalty, 'caution', `${hit.pillarLabel}受冲主变动感增强，涉及该领域事宜宜多核对、少硬碰。`);
    } else if (hit.kind === 'harmony' || hit.kind === 'stem-he') {
      const harmBonus = wx.overallTone === 'fav' ? 3.0 : wx.overallTone === 'unfav' ? 1.5 : 2.4;
      baziDelta += harmBonus;
      applyEffect(state, hit.layer === 'day' ? effects.harmonyDay : hit.layer === 'month' ? effects.harmonyMonth : effects.harmonyOther);
      keywords.add(`合${hit.pillarLabel}`);
      addFactor(hit.detail, harmBonus, 'positive', '相合主牵线搭桥与缓冲化解，有利于沟通破冰与协作落实。');
    } else if (hit.kind === 'fuyin') {
      baziDelta -= 1.2;
      applyEffect(state, effects.repeatedPillar);
    } else if (hit.kind === 'punish' || hit.kind === 'harm') {
      baziDelta -= 1.8;
      if (hit.layer === 'day' || hit.layer === 'month') {
        applyEffect(state, effects.tensePalace);
      }
    }
  }

  // The text fallback can contain other flow layers. Candidate-based scoring uses the shared active-layer hits above.
  if (hits.length === 0 && bazi.unresolvedPillarRelations === undefined && bazi.interactions.length > 0) {
    const clashHits = bazi.interactions.filter((item) => /冲|刑|害/.test(item));
    const harmonyHits = bazi.interactions.filter((item) => /合|会/.test(item) && !/冲/.test(item));
    if (harmonyHits.length > 0) {
      const delta = Math.min(4.5, harmonyHits.length * 2.4);
      baziDelta += delta;
      applyEffect(state, effects.interactionHarmony);
      keywords.add('干支相合');
      addFactor(
        `命局触发相合（${harmonyHits.length}处）`,
        delta, 'positive',
        `${harmonyHits.slice(0, 2).join('；')}，主合作沟通与人际协调相对顺畅。`,
      );
    }
    if (clashHits.length > 0) {
      const delta = -Math.min(6.0, clashHits.length * 2.8);
      baziDelta += delta;
      pushDimPolar({
        relationship: clashHits.some((h) => h.includes('日柱') || h.includes('夫妻')) ? -4.5 : -1.5,
        health: -2.5,
        decision: -2.5,
      });
      keywords.add('防变动冲克');
      addFactor(`命局触发刑冲（${clashHits.length}处）`, delta, 'caution', `${clashHits.slice(0, 2).join('；')}，变动感增强，重要决定建议多核对一遍。`);
    }
  }

  if (bazi.activeChangSheng) {
    const csDelta = CHANGSHENG_ZERO_SCORE[bazi.activeChangSheng] ?? 0;
    baziDelta += csDelta;
    if (csDelta >= 1.5) {
      applyEffect(state, effects.strongStage);
    } else if (csDelta <= -1.2) {
      applyEffect(state, effects.weakStage);
    }
  }

  if (bazi.isKongWang) {
    baziDelta -= 1.8;
    applyEffect(state, effects.void);
    addFactor(`${scopeName}落入日柱旬空`, -1.8, 'caution', '旬空主虚实落差，适合构思、调研或做轻试水，重要承诺需见实锤再定。');
  } else {
    baziDelta += 0.33;
  }

  const monthWx = scope === 'daily' ? wxScore(bazi.flowMonthGanZhi).delta : 0;
  const yearWx = scope !== 'yearly' ? wxScore(bazi.flowYearGanZhi).delta : 0;
  const dayunWx = bazi.dayunGanZhi ? wxScore(bazi.dayunGanZhi).delta : 0;
  const { cap: macroCap, month, year, dayun } = reference.macro[scope];
  const macroRaw = scope === 'daily' ? monthWx * month + yearWx * year + dayunWx * dayun
    : scope === 'monthly' ? yearWx * year + dayunWx * dayun : dayunWx;
  const macroEnvelope = macroCap * Math.tanh(macroRaw / 5.5);
  baziDelta += macroEnvelope;

  if (scope !== 'yearly' && Math.abs(yearWx) >= 0.8) {
    addFactor(
      `流年「${bazi.flowYearGanZhi}」底盘气场`,
      Math.round(macroEnvelope * 10) / 10, yearWx > 0 ? 'positive' : 'caution',
      `${bazi.flowTenGods.year ? `当前流年十神「${bazi.flowTenGods.year}」为阶段底色` : '按各候选共同喜忌判断流年五行'}，${yearWx > 0 ? '托底有力' : '大环境消耗偏高，凡事预留缓冲'}。`,
    );
  } else if (scope === 'yearly' && bazi.dayunGanZhi && Math.abs(dayunWx) >= 0.8) {
    addFactor(
      `大运「${bazi.dayunGanZhi}」背景匹配`,
      Math.round(macroEnvelope * 10) / 10, dayunWx > 0 ? 'positive' : 'caution',
      dayunWx > 0 ? '所在大运五行契合喜用，长期托底较稳。' : '所在大运偏离喜用，适合稳守节奏、精打细算。',
    );
  }

  let shenshaScore = 0;
  const goodShensha = bazi.shenshaHits.filter((s) => /天乙贵人|文昌|禄神|天德|月德|将星|太极/.test(s));
  if (goodShensha.length > 0) {
    const gBonus = Math.min(3.5, goodShensha.length * 1.1);
    shenshaScore += gBonus;
    applyEffect(state, effects.benefactor);
    keywords.add(goodShensha[0]!);
    addFactor(
      `岁运逢吉神（${goodShensha.slice(0, 2).join('、')}）`,
      Math.round(gBonus * 10) / 10, 'positive',
      '遇事较易得贵人提醒、前辈助力或临门转机。',
    );
  }
  for (const { pattern, effect, score } of shensha) {
    if (!bazi.shenshaHits.some((name) => pattern.test(name))) continue;
    if (score) shenshaScore += score;
    applyEffect(state, effect);
  }
  if (bazi.shenshaHits.length > 0) {
    baziDelta += clampRange(shenshaScore - 2.4, -4.5, 4.5);
  }

  if (isUnknownHour) baziDelta *= 1.1;
  activeSigmas.push(reference.sigmas[scope][Number(isUnknownHour)]);
  state.totalDelta += baziDelta;
  return { personalHeadline, activeTenGodTone };
}
