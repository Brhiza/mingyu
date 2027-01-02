import reference from '../data/score-bazi-reference.json';
import baziData from '../data/scoring-bazi.json';
import { getBranchWuxing, getStemWuxing, isKe, isLiuchong, isLiupo, isLiuhe } from '../../ganzhi-foundation';
import { branchFormationGroups } from '../../bazi/natal-facts';
import { detectStemCompetition, STOREHOUSE_ELEMENTS, TRIPLE_PUNISH_GROUPS } from '../../bazi/cycle-signals';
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

export function scoreBazi({ scope, calendar, bazi }: ScoringInput, state: ScoreState) {
  const { keywords, activeSigmas, addDimReason, pushDimPolar } = state;
  const addFactor = recordFactors(state, 'bazi');
  if (!bazi) return { personalHeadline: undefined, activeTenGodTone: 'neutral' as MatchTone, delta: 0 };
  const layer = scope === 'daily' ? 'day' : scope === 'monthly' ? 'month' : 'year';
  const activePillar = { day: bazi.flowDayGanZhi, month: bazi.flowMonthGanZhi, year: bazi.flowYearGanZhi }[layer];
  const activeTenGod = bazi.flowTenGods[layer], scopeName = { day: '流日', month: '流月', year: '流年' }[layer];
  const wxScore = (pillar: string) => scoreBaziWuxingDebiased(pillar, bazi.favorableWuxing, bazi.unfavorableWuxing);
  const wx = wxScore(activePillar);
  const isUnknownHour = !isValidTwoCharGanZhi(bazi.natalPillars?.hour);
  let personalHeadline: string | undefined;
  let activeTenGodTone: MatchTone = 'neutral';
  let baziDelta = wx.delta;
  if (wx.overallTone !== 'neutral' && Math.abs(wx.delta) >= 0.4) {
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

  const hits = bazi.pillarHits ?? [];
  const clashCount = hits.filter((h) => h.kind === 'clash').length;
  const punishCount = hits.filter((h) => h.kind === 'punish').length;
  const fuyinCount = hits.filter((h) => h.kind === 'fuyin').length;
  const isFlowMonthDayChong = scope === 'daily'
    && isValidTwoCharGanZhi(activePillar)
    && isValidTwoCharGanZhi(bazi.flowMonthGanZhi)
    && isLiuchong(activePillar[1]!, bazi.flowMonthGanZhi[1]!);
  const activeStemEl = isFlowMonthDayChong ? getStemWuxing(activePillar[0]!) : '';
  const monthStemEl = isFlowMonthDayChong ? getStemWuxing(bazi.flowMonthGanZhi[0]!) : '';
  const isMonthBreakTKDC = isFlowMonthDayChong && Boolean(activeStemEl && monthStemEl && (isKe(activeStemEl, monthStemEl) || isKe(monthStemEl, activeStemEl)));
  let natalPoCount = 0;
  if (scope === 'daily' && isValidTwoCharGanZhi(activePillar) && bazi.natalPillars) {
    for (const layer of ['month', 'day'] as const) {
      const ngz = bazi.natalPillars[layer];
      if (isValidTwoCharGanZhi(ngz) && !isLiuhe(activePillar[1]!, ngz[1]!) && isLiupo(activePillar[1]!, ngz[1]!)) {
        natalPoCount++;
      }
    }
  }
  const hasYangRenHit = bazi.shenshaHits.some((s) => s.includes('羊刃'));
  const hasSevereTurbulence = clashCount >= 2 || punishCount >= 2 || (clashCount >= 1 && (punishCount >= 1 || hasYangRenHit))
    || (calendar.dayOfficer === '破' && (fuyinCount >= 1 || isFlowMonthDayChong || natalPoCount >= 1));

  const tgProfile = activeTenGod ? TEN_GOD_PROFILES[activeTenGod] : undefined;
  if (activeTenGod && tgProfile) {
    const rawTone: MatchTone = wx.stemTone !== 'neutral' ? wx.stemTone : wx.overallTone;
    const toneKey: MatchTone = hasSevereTurbulence
      ? (rawTone === 'fav' ? 'neutral' : 'unfav')
      : rawTone;
    activeTenGodTone = toneKey;
    const tgScore = scoreTenGodWithTone(activeTenGod, toneKey);
    const picked = tgProfile[toneKey];
    baziDelta += tgScore;
    personalHeadline = hasSevereTurbulence && activeTenGod === '正印'
      ? '地支冲刑激荡偏强，主事虽有护持亦防根基波动、外稳内急'
      : picked.headline;
    pushDimPolar(picked.dims, 1.0);
    for (const [k, delta] of Object.entries(picked.dims) as Array<[DimId, number]>) {
      addDimReason(k, Math.abs(delta) + 4, picked.detail, picked.tip);
    }
    keywords.add(`${activeTenGod}·${picked.tag}`);
    const unfavVerb = /^(?:正印|偏印)$/u.test(activeTenGod) ? '偏滞'
      : /^(?:比肩|劫财)$/u.test(activeTenGod) ? '偏争'
      : /^(?:食神|伤官)$/u.test(activeTenGod) ? '偏泄'
      : /^(?:正官|七杀)$/u.test(activeTenGod) ? '偏压'
      : '偏耗';
    addFactor(
      `${scopeName}十神「${activeTenGod}」${toneKey === 'fav' ? '得用' : toneKey === 'unfav' ? unfavVerb : '主事'}`,
      tgScore, tgScore >= 1.5 ? 'positive' : tgScore <= -1.5 ? 'caution' : 'neutral',
      picked.detail,
    );
  }

  for (const hit of hits) {
    const natalGz = bazi.natalPillars?.[hit.layer];
    const natalBranchEl = isValidTwoCharGanZhi(natalGz) ? getBranchWuxing(natalGz[1]!) : undefined;
    const natalBranchTone: MatchTone = natalBranchEl
      ? bazi.favorableWuxing.includes(natalBranchEl)
        ? 'fav'
        : bazi.unfavorableWuxing.includes(natalBranchEl)
          ? 'unfav'
          : 'neutral'
      : 'neutral';
    if (hit.kind === 'clash') {
      const isCoreLayer = hit.layer === 'day' || hit.layer === 'month';
      // 冲去忌神转正（去滞松绑），冲伤喜用重扣，中性偏稳守变动。
      const clashDelta = natalBranchTone === 'unfav'
        ? (isCoreLayer ? 1.2 : 1.6)
        : natalBranchTone === 'fav'
          ? (isCoreLayer ? -4.2 : -3.2)
          : (isCoreLayer ? -3.0 : -2.2);
      baziDelta += clashDelta;
      applyEffect(state, clashEffects[hit.layer]);
      keywords.add(`冲${hit.pillarLabel}`);
      addFactor(
        hit.detail,
        clashDelta,
        clashDelta > 0 ? 'positive' : 'caution',
        clashDelta > 0
          ? `${hit.pillarLabel}本为忌神之地，逢冲有疏动去滞之意，仍须兼防短期节奏变化。`
          : `${hit.pillarLabel}受冲主变动感增强，涉及该领域事宜宜多核对、少硬碰。`,
      );
    } else if (hit.kind === 'harmony' || hit.kind === 'stem-he') {
      const flowTone: MatchTone = hit.kind === 'stem-he' ? wx.stemTone : wx.overallTone;
      const harmDelta = flowTone === 'fav'
        ? 3.0
        : flowTone === 'unfav'
          ? -1.6
          : natalBranchTone === 'fav'
            ? 1.8
            : natalBranchTone === 'unfav'
              ? -0.8
              : 1.2;
      baziDelta += harmDelta;
      applyEffect(state, hit.layer === 'day' ? effects.harmonyDay : hit.layer === 'month' ? effects.harmonyMonth : effects.harmonyOther);
      keywords.add(`合${hit.pillarLabel}`);
      addFactor(
        hit.detail,
        harmDelta,
        harmDelta > 0 ? 'positive' : 'caution',
        harmDelta > 0
          ? '喜用相合主牵线搭桥与缓冲化解，有利于沟通破冰与协作落实。'
          : '忌神相合易生牵绊耗滞，合作与承诺须防被动拖累。',
      );
    } else if (hit.kind === 'fuyin') {
      baziDelta -= 1.2;
      applyEffect(state, effects.repeatedPillar);
    } else if (hit.kind === 'punish' || hit.kind === 'harm') {
      baziDelta -= 1.8;
      if (hit.layer === 'day' || hit.layer === 'month') {
        applyEffect(state, effects.tensePalace);
      }
    } else if (hit.kind === 'stem-chong') {
      baziDelta -= 1.4;
      if (hit.layer === 'day' || hit.layer === 'month') {
        applyEffect(state, effects.tensePalace);
      }
    }
  }
  if (isFlowMonthDayChong) {
    const poDelta = isMonthBreakTKDC ? -2.8 : -1.8;
    baziDelta += poDelta;
    applyEffect(state, effects.tensePalace);
    pushDimPolar({ career: -3.5, wealth: -3.5, decision: -3 }, 1.0);
    keywords.add('月破对冲');
    addFactor(
      isMonthBreakTKDC ? `流日「${activePillar}」与流月「${bazi.flowMonthGanZhi}」天克地冲（月破）` : `流日「${activePillar}」六冲流月「${bazi.flowMonthGanZhi}」（月破）`,
      poDelta, 'caution', '日令与月令正冲激荡，重要决定与合作推进须格外稳慎防变。',
    );
  }
  if (natalPoCount > 0) {
    const poHitDelta = -1.6 * Math.min(2, natalPoCount);
    baziDelta += poHitDelta;
    applyEffect(state, effects.tensePalace);
    addFactor(`流日与原局核心宫位呈相破（${natalPoCount}处）`, poHitDelta, 'caution', '相破主暗耗细节摩擦，签约与沟通宜逐项留痕核对。');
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

  const dayunGz = bazi.dayunGanZhi ?? undefined;
  const isSuiYunBingLin = Boolean(dayunGz && isValidTwoCharGanZhi(dayunGz) && dayunGz === bazi.flowYearGanZhi);
  const tripleSelfPunishBranches = (() => {
    const SELF_ZHI = ['辰', '午', '酉', '亥'];
    const allBranches = [
      ...(bazi.natalPillars ? (['year', 'month', 'day', 'hour'] as const).map((p) => bazi.natalPillars![p]?.[1]).filter(Boolean) : []),
      ...(isValidTwoCharGanZhi(dayunGz) ? [dayunGz![1]!] : []),
      ...(isValidTwoCharGanZhi(bazi.flowYearGanZhi) ? [bazi.flowYearGanZhi[1]!] : []),
    ];
    return SELF_ZHI.filter((z) => allBranches.filter((b) => b === z).length >= 3);
  })();
  if (isSuiYunBingLin || tripleSelfPunishBranches.length) {
    baziDelta -= 1.2;
    const notes: string[] = [];
    if (isSuiYunBingLin) notes.push(`岁运并临（大运流年同值${dayunGz}）`);
    if (tripleSelfPunishBranches.length) notes.push(`原局叠岁运构成三${tripleSelfPunishBranches.join('/')}自刑`);
    addFactor(notes.join(' · '), -1.2, 'caution', '岁运叠见同干支或三自刑易放大内心内耗与旧症重演，重要决策宜减负慢行。');
  }
  if (isValidTwoCharGanZhi(activePillar) && bazi.natalPillars) {
    const natalPos = ['year', 'month', 'day', 'hour'] as const;
    const natalBranches = new Set(natalPos.map((p) => bazi.natalPillars![p]?.[1]).filter((b): b is string => Boolean(b)));
    const combinedBranches = new Set([...natalBranches, ...(isValidTwoCharGanZhi(dayunGz) ? [dayunGz![1]!] : []), activePillar[1]!]);
    const favSet = new Set(bazi.favorableWuxing);
    const unfavSet = new Set(bazi.unfavorableWuxing);
    for (const pos of ['day', 'month'] as const) {
      const ngz = bazi.natalPillars[pos];
      if (!isValidTwoCharGanZhi(ngz)) continue;
      if (isLiuchong(activePillar[1]!, ngz[1]!) && (isKe(getStemWuxing(activePillar[0]!), getStemWuxing(ngz[0]!)) || isKe(getStemWuxing(ngz[0]!), getStemWuxing(activePillar[0]!)))) {
        baziDelta -= 1.5;
        addFactor(`${scopeName}与本命${pos === 'day' ? '日柱' : '月柱'}天克地冲`, -1.5, 'caution', '干克支冲并行，冲击强度高于普通单支六冲，宜防计划突变与情绪碰撞。');
      }
    }
    for (const group of branchFormationGroups) {
      const ms = [...group.members];
      if (ms.includes(activePillar[1]!) && !ms.every((b) => natalBranches.has(b)) && ms.every((b) => combinedBranches.has(b))) {
        const delta = favSet.has(group.element) ? 2.0 : unfavSet.has(group.element) ? -2.0 : 0;
        if (delta !== 0) {
          baziDelta += delta;
          addFactor(`${scopeName}凑成${group.members}${group.name}${favSet.has(group.element) ? '喜' : '忌'}${group.element}`, delta, delta > 0 ? 'positive' : 'caution', `${group.name}五行属${group.element}，${delta > 0 ? '补益喜用' : '助长忌神'}。`);
        }
      }
    }
    for (const tp of TRIPLE_PUNISH_GROUPS) {
      if (tp.members.includes(activePillar[1]!) && !tp.members.every((b) => natalBranches.has(b)) && tp.members.every((b) => combinedBranches.has(b))) {
        baziDelta -= 2.4;
        addFactor(`${scopeName}凑齐${tp.label}`, -2.4, 'caution', '三刑齐备易激化人际、规矩或奔波压力，宜守正留缓冲。');
      }
    }
    for (const pos of natalPos) {
      const ngz = bazi.natalPillars[pos];
      if (!isValidTwoCharGanZhi(ngz)) continue;
      const storeEl = STOREHOUSE_ELEMENTS[ngz[1]!];
      if (storeEl && isLiuchong(activePillar[1]!, ngz[1]!)) {
        const d = favSet.has(storeEl) ? 0.8 : unfavSet.has(storeEl) ? -0.8 : 0;
        if (d !== 0) {
          baziDelta += d;
          addFactor(`${scopeName}冲开本命${pos === 'day' ? '日' : pos === 'month' ? '月' : pos === 'year' ? '年' : '时'}支${ngz[1]!}(${storeEl}库)`, d, d > 0 ? 'positive' : 'caution', `${storeEl}库逢冲释放能量，按原局喜忌参看。`);
        }
        break;
      }
    }
    const stemPool = natalPos.flatMap((p) => {
      const ngz = bazi.natalPillars![p];
      return isValidTwoCharGanZhi(ngz) ? [{ label: p, stem: ngz[0]! }] : [];
    });
    for (const comp of detectStemCompetition(stemPool, activePillar[0]!, scopeName, favSet)) {
      baziDelta -= 0.8;
      addFactor(comp.text, -0.8, 'caution', '两干以上争合同一天干，易见拖延牵制与选择摇摆。');
    }
  }

  const monthWx = scope === 'daily' ? wxScore(bazi.flowMonthGanZhi).delta : 0;
  const yearWx = scope !== 'yearly' ? wxScore(bazi.flowYearGanZhi).delta : 0;
  const dayunWx = bazi.dayunGanZhi ? wxScore(bazi.dayunGanZhi).delta : 0;
  const { cap: macroCap, month, year, dayun } = reference.macro[scope];
  const macroRaw = scope === 'daily' ? monthWx * month + yearWx * year + dayunWx * dayun
    : scope === 'monthly' ? yearWx * year + dayunWx * dayun : dayunWx;
  const macroEnvelope = macroCap * Math.tanh(macroRaw / 5.5);
  baziDelta += macroEnvelope;

  const macroImpact = Math.round(macroEnvelope * 10) / 10;
  if (scope !== 'yearly' && Math.abs(macroImpact) >= 0.4) {
    const macroPositive = macroImpact > 0;
    const macroLayers = [
      bazi.dayunGanZhi ? `大运${bazi.dayunGanZhi}` : '',
      `流年${bazi.flowYearGanZhi}`,
      scope === 'daily' ? `流月${bazi.flowMonthGanZhi}` : '',
    ].filter(Boolean).join('·');
    addFactor(
      `岁运底盘气场（${macroLayers}）`,
      macroImpact,
      macroPositive ? 'positive' : 'caution',
      `${bazi.flowTenGods.year ? `综合岁运底色（流年十神「${bazi.flowTenGods.year}」）` : '按各候选共同喜忌综合岁运底色'}，${macroPositive ? '大环境托底有力' : '大环境消耗偏高，凡事预留缓冲'}。`,
    );
  } else if (scope === 'yearly' && bazi.dayunGanZhi && Math.abs(macroImpact) >= 0.4) {
    const macroPositive = macroImpact > 0;
    addFactor(
      `大运「${bazi.dayunGanZhi}」背景匹配`,
      macroImpact,
      macroPositive ? 'positive' : 'caution',
      macroPositive ? '所在大运五行契合喜用，长期托底较稳。' : '所在大运偏离喜用，适合稳守节奏、精打细算。',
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
  if (!isUnknownHour || bazi.shenshaHits.length > 0) {
    baziDelta += clampRange(shenshaScore - 0.8, -4.5, 4.5);
  }

  if (isUnknownHour) baziDelta *= 1.1;
  activeSigmas.push(reference.sigmas[scope][Number(isUnknownHour)]);
  state.totalDelta += baziDelta;
  return { personalHeadline, activeTenGodTone, delta: baziDelta };
}
