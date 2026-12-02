import {
  getBranchWuxing,
  getLifeStage,
  getNayinWuxing,
  getStemWuxing,
  getTenStar,
  isKe,
  isLiuchong,
  isLiuhai,
  isLiuhe,
  isLiupo,
  classifySanheRelation,
  isSanxing,
  isSheng,
  isStemChong,
  isStemHe,
  NAYIN_MAP,
} from '../ganzhi-foundation';
import type { FortuneScope, FortuneTier, FortuneTrend } from './types';

export type DimId = 'career' | 'wealth' | 'relationship' | 'health' | 'decision';

export const SCORE_MIN = 36;
export const SCORE_MAX = 96;
export const SCORE_ANCHOR = 73.4;

const ASYM_A_PLUS = 23.6;
const ASYM_A_MINUS = 39.4;
const ASYM_S_PLUS = 12.8;
const ASYM_S_MINUS = 14.6;

const SCOPE_LAMBDA: Record<FortuneScope, number> = {
  daily: 1.0,
  monthly: 0.88,
  yearly: 0.8,
};

export const SCOPE_RHO: Record<FortuneScope, number> = {
  daily: 0.05,
  monthly: 0.08,
  yearly: 0.1,
};

export function clampScore(value: number): number {
  return Math.max(SCORE_MIN, Math.min(SCORE_MAX, Math.round(value)));
}

export function clampRange(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** 分段非对称 tanh 映射：将零均值标准分 z 映射至 [36, 96]，中心锚点 ~73.4 */
export function mapZScoreToScore(z: number, scope: FortuneScope): number {
  const lambda = SCOPE_LAMBDA[scope];
  const delta =
    z >= 0
      ? ASYM_A_PLUS * Math.tanh(((lambda * ASYM_S_PLUS) / ASYM_A_PLUS) * z)
      : ASYM_A_MINUS * Math.tanh(((lambda * ASYM_S_MINUS) / ASYM_A_MINUS) * z);
  return clampScore(SCORE_ANCHOR + delta);
}

/** 跨模式有效标准差合成（含模块间轻微正相关系数 rho） */
export function computeEffectiveScale(sigmas: readonly number[], rho: number): number {
  if (!sigmas.length) return 1;
  let sumSq = 0;
  let cross = 0;
  for (let i = 0; i < sigmas.length; i += 1) {
    const si = sigmas[i]!;
    sumSq += si * si;
    for (let j = i + 1; j < sigmas.length; j += 1) {
      cross += si * sigmas[j]!;
    }
  }
  const variance = sumSq + 2 * rho * cross;
  return Math.max(1, Math.sqrt(Math.max(1, variance)));
}

export function toTier(score: number): FortuneTier {
  if (score >= 84) return '大吉';
  if (score >= 74) return '顺遂';
  if (score >= 62) return '平稳';
  if (score >= 50) return '谨慎';
  return '波动';
}

export function toTrend(score: number): FortuneTrend {
  if (score >= 78) return '旺';
  if (score >= 62) return '平';
  return '谨';
}

/** 十二建除零均值权重（总和 = 0.0） */
export const DAY_OFFICER_ZERO_SCORE: Record<string, number> = {
  成: 4.5,
  开: 4.0,
  除: 3.0,
  定: 2.5,
  执: 1.0,
  满: 0.5,
  平: -0.5,
  收: -1.0,
  建: -1.5,
  危: -2.5,
  闭: -3.5,
  破: -6.5,
};

/** 十二值神零均值权重（总和 = 0.0） */
export const TWELVE_STAR_ZERO_SCORE: Record<string, number> = {
  青龙: 3.5,
  明堂: 3.0,
  金匮: 3.0,
  天德: 2.5,
  玉堂: 2.5,
  司命: 1.5,
  朱雀: -2.0,
  天刑: -2.5,
  玄武: -2.5,
  勾陈: -2.5,
  天牢: -3.0,
  白虎: -3.5,
};

/** 十二长生零均值权重（总和 ≈ 0.0） */
export const CHANGSHENG_ZERO_SCORE: Record<string, number> = {
  帝旺: 2.8,
  临官: 2.5,
  长生: 2.0,
  冠带: 1.0,
  养: 0.5,
  胎: 0.3,
  沐浴: 0.0,
  衰: -0.6,
  病: -1.5,
  墓: -1.8,
  死: -2.2,
  绝: -2.8,
};

/** 民俗凶煞惩罚值 */
export const TABOO_PENALTY: Record<string, number> = {
  四离: -5.0,
  四绝: -5.0,
  岁破: -4.5,
  月破: -4.5,
  十恶大败: -3.5,
  杨公忌: -2.5,
  三娘煞: -1.5,
};

/** 民俗凶煞全样本先验均值的零均值补偿（无论是否命中均加上以抵消约47%命中率带来的负偏） */
export const TABOO_MEAN_OFFSET = 1.65;

/** 五运六气客主气加临分值表 */
export const WUYUN_STEP_ZERO_SCORE: Record<string, number> = {
  客生主: 2.8,
  同气: 1.6,
  主生客: -0.6,
  主克客: -1.8,
  客克主: -2.8,
};

export function isValidTwoCharGanZhi(gz: string | undefined): gz is string {
  return Boolean(gz && gz.length === 2 && Object.hasOwn(NAYIN_MAP, gz));
}

/** 单柱干支自气通塞（顺生/比和 vs 盖头/截脚），严格零均值 */
export function scorePillarFlow(ganzhi: string, scale = 1): number {
  if (!isValidTwoCharGanZhi(ganzhi)) return 0;
  const stemEl = getStemWuxing(ganzhi[0]!);
  const branchEl = getBranchWuxing(ganzhi[1]!);
  // 25 组合中同/生占 15 个、克占 10 个，+1.4 vs -2.1 期望严格为 0
  if (stemEl === branchEl || isSheng(stemEl, branchEl) || isSheng(branchEl, stemEl)) {
    return 1.4 * scale;
  }
  return -2.1 * scale;
}

/** 两柱纳音生克（targetGz 对 baseGz），期望严格为 0 */
export function scoreNayinRelation(targetGz: string, baseGz: string, scale = 1): number {
  if (!isValidTwoCharGanZhi(targetGz) || !isValidTwoCharGanZhi(baseGz)) return 0;
  const n1 = getNayinWuxing(targetGz);
  const n2 = getNayinWuxing(baseGz);
  if (n1 === n2 || isSheng(n1, n2)) return 1.5 * scale;
  if (isSheng(n2, n1)) return -0.4 * scale;
  return -1.3 * scale;
}

/** 评估日支与月建关系（含稀疏去偏） */
export function scoreDayMonthBranchRelation(dayBranch: string, monthBranch: string, legacySanhe = false): {
  delta: number;
  relationLabel?: string;
} {
  if (!dayBranch || !monthBranch) return { delta: 0 };
  if (isLiuchong(dayBranch, monthBranch)) {
    return { delta: -3.4, relationLabel: '日冲月建' };
  }
  if (isLiuhe(dayBranch, monthBranch)) {
    return { delta: 2.3, relationLabel: '日合月建' };
  }
  const sanhe = classifySanheRelation([dayBranch, monthBranch]);
  if (sanhe) return sanhe.kind === '拱合' && !legacySanhe
    ? { delta: 0.7, relationLabel: '日拱月建' }
    : { delta: 1.5, relationLabel: '日会月建' };
  return { delta: 0.1 };
}

/** 八字喜忌五行条件去偏评分（防止喜忌数量不均造成系统性偏高/偏低） */
export function scoreBaziWuxingDebiased(
  ganzhi: string,
  favorable: readonly string[],
  unfavorable: readonly string[],
): {
  delta: number;
  stemTone: 'fav' | 'unfav' | 'neutral';
  branchTone: 'fav' | 'unfav' | 'neutral';
  overallTone: 'fav' | 'unfav' | 'neutral';
} {
  if (!isValidTwoCharGanZhi(ganzhi)) {
    return { delta: 0, stemTone: 'neutral', branchTone: 'neutral', overallTone: 'neutral' };
  }
  const stemEl = getStemWuxing(ganzhi[0]!);
  const branchEl = getBranchWuxing(ganzhi[1]!);
  const stemTone = favorable.includes(stemEl) ? 'fav' : unfavorable.includes(stemEl) ? 'unfav' : 'neutral';
  const branchTone = favorable.includes(branchEl) ? 'fav' : unfavorable.includes(branchEl) ? 'unfav' : 'neutral';

  const rawStem = stemTone === 'fav' ? 3.2 : stemTone === 'unfav' ? -3.2 : 0;
  const rawBranch = branchTone === 'fav' ? 3.2 : branchTone === 'unfav' ? -3.2 : 0;
  const raw = rawStem * 0.45 + rawBranch * 0.55;

  // 扣除喜忌个数比例带来的先天偏置，保留至多 ±0.6 命局基调
  const expectedBias = ((favorable.length - unfavorable.length) / 5) * 3.2;
  const residualBias = clampRange(expectedBias * 0.15, -0.6, 0.6);
  const delta = raw - expectedBias + residualBias;

  const overallTone = raw > 0.3 ? 'fav' : raw < -0.3 ? 'unfav' : 'neutral';
  return { delta, stemTone, branchTone, overallTone };
}

const GOOD_TEN_GODS = new Set(['正官', '正印', '食神', '正财']);
const BAD_TEN_GODS = new Set(['七杀', '伤官', '劫财']);

/** 十神 × 喜忌联动分值 */
export function scoreTenGodWithTone(tenGod: string | undefined, tone: 'fav' | 'unfav' | 'neutral'): number {
  if (!tenGod) return 0;
  if (GOOD_TEN_GODS.has(tenGod)) {
    return tone === 'fav' ? 3.0 : tone === 'unfav' ? -2.2 : 0.8;
  }
  if (BAD_TEN_GODS.has(tenGod)) {
    return tone === 'fav' ? 2.0 : tone === 'unfav' ? -3.6 : -0.8;
  }
  // 比肩、偏财、偏印
  return tone === 'fav' ? 2.4 : tone === 'unfav' ? -2.4 : 0.0;
}

/** 评估流月干支相对于流年干支的岁时生克刑冲合害（用于通用/个人 12 流月分化） */
export function scoreMonthVsYearGanZhi(monthGanZhi: string, yearGanZhi: string, legacySanhe = false): {
  delta: number;
  isSuiPo: boolean;
  isHeSui: boolean;
  isSanHeSui: boolean;
  yearLifeStage: string;
  tags: string[];
} {
  if (!isValidTwoCharGanZhi(monthGanZhi) || !isValidTwoCharGanZhi(yearGanZhi)) {
    return { delta: 0, isSuiPo: false, isHeSui: false, isSanHeSui: false, yearLifeStage: '', tags: [] };
  }
  const mStem = monthGanZhi[0]!;
  const mBranch = monthGanZhi[1]!;
  const yStem = yearGanZhi[0]!;
  const yBranch = yearGanZhi[1]!;

  let delta = 0;
  const tags: string[] = [];

  // 1. 流月地支 vs 太岁地支
  const isSuiPo = isLiuchong(yBranch, mBranch);
  const isHeSui = isLiuhe(yBranch, mBranch);
  const sanhe = classifySanheRelation([yBranch, mBranch]);
  const isSanHeSui = Boolean(sanhe && (legacySanhe || sanhe.kind !== '拱合'));
  if (isSuiPo) {
    delta -= 5.0;
    tags.push('冲太岁月');
  } else if (isHeSui) {
    delta += 4.2;
    tags.push('合太岁月');
  } else if (isSanHeSui) {
    delta += 2.8;
    tags.push(legacySanhe ? '三合太岁月' : '半合太岁月');
  } else if (sanhe?.kind === '拱合') {
    delta += 1.2;
    tags.push('拱合太岁月');
  } else if (mBranch === yBranch) {
    delta += 1.4;
    tags.push('值岁同气');
  } else if (mBranch !== yBranch && isSanxing(yBranch, mBranch)) {
    delta -= 3.2;
    tags.push('刑太岁');
  } else if (isLiuhai(yBranch, mBranch)) {
    delta -= 2.6;
    tags.push('害太岁');
  } else if (isLiupo(yBranch, mBranch)) {
    delta -= 1.4;
  }

  // 2. 流月天干 vs 太岁天干
  const mStemEl = getStemWuxing(mStem);
  const yStemEl = getStemWuxing(yStem);
  const relStar = getTenStar(yStem, mStem);
  if (isStemHe(mStem, yStem)) {
    delta += 3.0;
    tags.push('天干合岁');
  } else if (relStar === '七杀' || isStemChong(mStem, yStem)) {
    delta -= 3.0;
  } else if (relStar === '正官') {
    delta -= 0.8;
  } else if (isSheng(mStemEl, yStemEl) || isSheng(yStemEl, mStemEl)) {
    delta += 1.5;
  } else if (mStemEl === yStemEl) {
    delta += 0.8;
  }

  // 3. 太岁天干落流月十二长生（月令旺衰）
  const yearLifeStage = getLifeStage(yStem, mBranch);
  delta += (CHANGSHENG_ZERO_SCORE[yearLifeStage] ?? 0) * 0.85;

  // 4. 流月自身干支通塞 + 月纳音 vs 年纳音，扣除 60甲子×12月 实测均值偏置
  delta += scorePillarFlow(monthGanZhi, 1.0);
  delta += scoreNayinRelation(monthGanZhi, yearGanZhi, 1.0);
  delta -= 0.76;

  return { delta, isSuiPo, isHeSui, isSanHeSui, yearLifeStage, tags };
}

function normPalace(name?: string): string {
  return (name ?? '').replace(/宫$/u, '');
}

const ZIWEI_MAIN_GOOD = new Set(['命', '财帛', '官禄', '迁移', '福德']);
const ZIWEI_MAIN_WATCH = new Set(['疾厄', '兄弟', '交友', '仆役']);
const ZIWEI_LU_GOOD = new Set(['命', '财帛', '官禄', '田宅', '迁移', '福德']);
const ZIWEI_QUAN_GOOD = new Set(['命', '官禄', '迁移', '财帛']);
const ZIWEI_QUAN_BAD = new Set(['疾厄', '交友', '仆役', '父母', '子女']);
const ZIWEI_KE_GOOD = new Set(['命', '官禄', '福德', '迁移']);
const ZIWEI_KE_BAD = new Set(['疾厄', '交友', '仆役', '兄弟', '田宅']);
const ZIWEI_JI_CORE = new Set(['命', '财帛', '官禄', '疾厄', '迁移', '夫妻']);

/** 紫微单层流运零均值评估（消去固定禄权科忌+5正偏，仅评估落宫质量与跨层共振） */
export function scoreZiweiLayerZeroMean(params: {
  activePalace?: string;
  mutagens: ReadonlyArray<{ mutagen: string; star: string; targetPalace: string }>;
  parentLuPalaces?: ReadonlySet<string>;
  parentJiPalaces?: ReadonlySet<string>;
}): {
  delta: number;
  palaceScore: number;
  mutagenDetails: Array<{
    mutagen: string;
    star: string;
    targetPalace: string;
    impact: number;
    isResonanceJi: boolean;
    isResonanceLu: boolean;
  }>;
} {
  let palaceScore = 0;
  const p = normPalace(params.activePalace);
  if (p) {
    if (ZIWEI_MAIN_GOOD.has(p)) palaceScore = 1.2;
    else if (ZIWEI_MAIN_WATCH.has(p)) palaceScore = -2.0;
  }

  let delta = palaceScore;
  let luBonusCount = 0;
  let jiPenaltyCount = 0;
  const luPalaces = new Set<string>();
  const jiPalaces = new Set<string>();
  const mutagenDetails: Array<{
    mutagen: string;
    star: string;
    targetPalace: string;
    impact: number;
    isResonanceJi: boolean;
    isResonanceLu: boolean;
  }> = [];

  for (const m of params.mutagens) {
    const tp = normPalace(m.targetPalace);
    let impact = 0;
    let isResonanceJi = false;
    let isResonanceLu = false;

    if (m.mutagen === '禄') {
      luPalaces.add(tp);
      impact = ZIWEI_LU_GOOD.has(tp) ? 2.2 : -2.2;
      if (params.parentLuPalaces?.has(tp) && luBonusCount < 2) {
        impact += 3.2;
        luBonusCount += 1;
        isResonanceLu = true;
      }
    } else if (m.mutagen === '权') {
      impact = ZIWEI_QUAN_GOOD.has(tp) ? 2.0 : ZIWEI_QUAN_BAD.has(tp) ? -2.0 : 0.0;
      if (params.parentLuPalaces?.has(tp) && luBonusCount < 2) {
        impact += 2.2;
        luBonusCount += 1;
        isResonanceLu = true;
      }
    } else if (m.mutagen === '科') {
      impact = ZIWEI_KE_GOOD.has(tp) ? 1.6 : ZIWEI_KE_BAD.has(tp) ? -1.6 : 0.0;
    } else if (m.mutagen === '忌') {
      jiPalaces.add(tp);
      impact = ZIWEI_JI_CORE.has(tp) ? -2.6 : 2.6;
      if (params.parentJiPalaces?.has(tp) && jiPenaltyCount < 2) {
        impact -= 4.5;
        jiPenaltyCount += 1;
        isResonanceJi = true;
      }
    }
    delta += impact;
    mutagenDetails.push({
      mutagen: m.mutagen,
      star: m.star,
      targetPalace: m.targetPalace,
      impact,
      isResonanceJi,
      isResonanceLu,
    });
  }

  // 同层禄忌交战（吉处藏凶）
  for (const lp of luPalaces) {
    if (jiPalaces.has(lp)) {
      delta -= 2.0;
    }
  }
  // 扣除共振事件微弱先验偏置
  if (params.parentLuPalaces?.size || params.parentJiPalaces?.size) {
    delta += 0.15;
  }

  return { delta, palaceScore, mutagenDetails };
}

