import reference from './data/calibration-reference.json';
import { normalizeZiweiPalaceName } from '../ziwei/palace-utils';
import {
  getBranchWuxing,
  getLifeStage,
  getNayinWuxing,
  getStemWuxing,
  getTenStar,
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
import type { FortuneDimension, FortuneScope, FortuneTier, FortuneTrend } from './types';

export type DimId = FortuneDimension['id'];

export const SCORE_MIN = 36;
export const SCORE_MAX = 96;
export const SCORE_ANCHOR = 73.4;

const ASYM_A_PLUS = 23.6;
const ASYM_A_MINUS = 39.4;
const ASYM_S_PLUS = 12.8;
const ASYM_S_MINUS = 14.6;

const SCOPE_LAMBDA: Record<FortuneScope, number> = reference.SCOPE_LAMBDA;

export const SCOPE_RHO: Record<FortuneScope, number> = reference.SCOPE_RHO;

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
export const DAY_OFFICER_ZERO_SCORE: Record<string, number> = reference.DAY_OFFICER_ZERO_SCORE;

/** 十二值神零均值权重（总和 = 0.0） */
export const TWELVE_STAR_ZERO_SCORE: Record<string, number> = reference.TWELVE_STAR_ZERO_SCORE;

/** 十二长生零均值权重（总和 ≈ 0.0） */
export const CHANGSHENG_ZERO_SCORE: Record<string, number> = reference.CHANGSHENG_ZERO_SCORE;

/** 民俗凶煞惩罚值 */
export const TABOO_PENALTY: Record<string, number> = reference.TABOO_PENALTY;

/** 民俗凶煞全样本先验均值的零均值补偿（无论是否命中均加上以抵消约47%命中率带来的负偏） */
export const TABOO_MEAN_OFFSET = 1.65;

/** 五运六气客主气加临分值表 */
export const WUYUN_STEP_ZERO_SCORE: Record<string, number> = reference.WUYUN_STEP_ZERO_SCORE;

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
export function scoreDayMonthBranchRelation(dayBranch: string, monthBranch: string): {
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
  if (sanhe) return sanhe.kind === '拱合'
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

const GOOD_TEN_GODS = new Set(reference.GOOD_TEN_GODS);
const BAD_TEN_GODS = new Set(reference.BAD_TEN_GODS);

/** 十神 × 喜忌联动分值 */
export function scoreTenGodWithTone(tenGod: string | undefined, tone: 'fav' | 'unfav' | 'neutral'): number {
  if (!tenGod) return 0;
  const group = GOOD_TEN_GODS.has(tenGod) ? 'good' : BAD_TEN_GODS.has(tenGod) ? 'bad' : 'other';
  return reference.tenGodScores[group][tone];
}

/** 评估流月干支相对于流年干支的岁时生克刑冲合害（用于通用/个人 12 流月分化） */
export function scoreMonthVsYearGanZhi(monthGanZhi: string, yearGanZhi: string): {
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
  const [mStem, mBranch] = monthGanZhi, [yStem, yBranch] = yearGanZhi;
  const isSuiPo = isLiuchong(yBranch, mBranch);
  const isHeSui = isLiuhe(yBranch, mBranch);
  const sanhe = classifySanheRelation([yBranch, mBranch]);
  const isSanHeSui = Boolean(sanhe && sanhe.kind !== '拱合');
  const relation = isSuiPo ? 'clash' : isHeSui ? 'harmony' : isSanHeSui ? 'half'
    : sanhe?.kind === '拱合' ? 'arch' : mBranch === yBranch ? 'same'
    : isSanxing(yBranch, mBranch) ? 'punish' : isLiuhai(yBranch, mBranch) ? 'harm' : isLiupo(yBranch, mBranch) ? 'break' : 'none';
  const [base, tag] = reference.monthBranchScores[relation] as [number, string];
  const tags = tag ? [tag] : [];
  let delta = base;
  const mStemEl = getStemWuxing(mStem), yStemEl = getStemWuxing(yStem);
  const relStar = getTenStar(yStem, mStem);
  if (isStemHe(mStem, yStem)) {
    delta += 3;
    tags.push('天干合岁');
  } else if (relStar === '七杀' || isStemChong(mStem, yStem)) delta -= 3;
  else if (relStar === '正官') delta -= 0.8;
  else if (isSheng(mStemEl, yStemEl) || isSheng(yStemEl, mStemEl)) delta += 1.5;
  else if (mStemEl === yStemEl) delta += 0.8;

  // 3. 太岁天干落流月十二长生（月令旺衰）
  const yearLifeStage = getLifeStage(yStem, mBranch);
  delta += (CHANGSHENG_ZERO_SCORE[yearLifeStage] ?? 0) * 0.85;

  // 4. 流月自身干支通塞 + 月纳音 vs 年纳音，扣除 60甲子×12月 实测均值偏置
  delta += scorePillarFlow(monthGanZhi, 1.0);
  delta += scoreNayinRelation(monthGanZhi, yearGanZhi, 1.0);
  delta -= 0.76;

  return { delta, isSuiPo, isHeSui, isSanHeSui, yearLifeStage, tags };
}

/** 将“建日”/“除值神”等建除十二神标签归一化为单字名称（如“建”“除”）。 */
export function normalizeDayOfficer(dayOfficer: string): string {
  return dayOfficer.replace(/[日值神]/g, '').slice(0, 1);
}

/** 日运、月历逐日与七日节律的公共历法分。破日已计月建相冲，不以同一冲再扣两次。 */
export function scoreCalendarDay(
  officer: string,
  twelveStar: string,
  mansionLuck: string | undefined,
  day: string,
  month: string,
  gods: readonly { name: string; luck: string }[],
  goodGodNet = 0,
) {
  const dutyScore = DAY_OFFICER_ZERO_SCORE[officer] ?? 0;
  const twelveScore = TWELVE_STAR_ZERO_SCORE[twelveStar] ?? 0;
  const mansionScore = mansionLuck === '吉' ? 1.8 : mansionLuck === '凶' ? -2.1 : 0;
  const dmRel = scoreDayMonthBranchRelation(day[1], month[1]);
  const dedupeDayMonthClash = officer === '破' && dmRel.delta < 0;
  const effectiveDmDelta = dedupeDayMonthClash ? 0 : dmRel.delta;
  const tabooNames = gods.filter(g => g.luck === '凶' && Object.hasOwn(TABOO_PENALTY, g.name)).map(g => g.name);
  const scored = officer === '破' ? tabooNames.filter(name => name !== '月破') : tabooNames;
  const penalty = Math.max(-7.5, scored.reduce((sum, name) => sum + TABOO_PENALTY[name], 0));
  const calDelta = dutyScore + twelveScore + mansionScore + goodGodNet + effectiveDmDelta
    + scorePillarFlow(day) + scoreNayinRelation(day, month, 0.9) + TABOO_MEAN_OFFSET + penalty;
  return {
    calDelta, dutyScore, twelveScore, mansionScore, dmRel, dedupeDayMonthClash, effectiveDmDelta,
    tabooNames, mergedMonthBreak: scored.length < tabooNames.length, penalty,
  };
}

const palaceScores: Record<string, number> = reference.palaceScores;
const mutagenScores: Record<string, { scores: Record<string, number>; other: number; resonance: number }> = reference.mutagens;
const CANONICAL_ZIWEI_PALACES = ['命', '兄弟', '夫妻', '子女', '财帛', '疾厄', '迁移', '交友', '官禄', '田宅', '福德', '父母'] as const;
const mutagenPriorMean: Record<string, number> = Object.fromEntries(
  Object.entries(mutagenScores).map(([mutagen, rule]) => [
    mutagen,
    CANONICAL_ZIWEI_PALACES.reduce(
      (sum, palace) => sum + (Object.hasOwn(rule.scores, palace) ? rule.scores[palace] : rule.other),
      0,
    ) / CANONICAL_ZIWEI_PALACES.length,
  ]),
);
type Mutagen = { mutagen: string; star: string; targetPalace: string };

/** Score palace placement and cross-layer resonance, with a cap of two of each resonance kind. */
export function scoreZiweiLayerZeroMean(params: {
  activePalace?: string;
  mutagens: readonly Mutagen[];
  parentLuPalaces?: ReadonlySet<string>;
  parentJiPalaces?: ReadonlySet<string>;
}) {
  const active = params.activePalace ? normalizeZiweiPalaceName(params.activePalace) : '';
  const palaceScore = Object.hasOwn(palaceScores, active) ? palaceScores[active] : 0;
  let delta = palaceScore, luBonusCount = 0, jiPenaltyCount = 0, priorMeanTotal = 0;
  const luPalaces = new Set<string>(), jiPalaces = new Set<string>();
  const mutagenDetails = params.mutagens.map(({ mutagen, star, targetPalace }) => {
    const palace = normalizeZiweiPalaceName(targetPalace);
    const rule = Object.hasOwn(mutagenScores, mutagen) ? mutagenScores[mutagen] : undefined;
    let impact = rule ? (Object.hasOwn(rule.scores, palace) ? rule.scores[palace] : rule.other) : 0;
    if (rule) priorMeanTotal += mutagenPriorMean[mutagen] ?? 0;
    if (mutagen === '禄') luPalaces.add(palace);
    if (mutagen === '忌') jiPalaces.add(palace);
    const isResonanceLu = (mutagen === '禄' || mutagen === '权') && luBonusCount < 2 && Boolean(params.parentLuPalaces?.has(palace));
    const isResonanceJi = mutagen === '忌' && jiPenaltyCount < 2 && Boolean(params.parentJiPalaces?.has(palace));
    if (isResonanceLu) luBonusCount++;
    if (isResonanceJi) jiPenaltyCount++;
    if (rule && (isResonanceLu || isResonanceJi)) impact += rule.resonance;
    delta += impact;
    return { mutagen, star, targetPalace, impact, isResonanceJi, isResonanceLu };
  });
  // 扣除该层四化先验均值，保持层整体零均值同时维持单项禄/权/科 >= 0、忌 <= 0 的极性
  delta -= priorMeanTotal;
  for (const palace of luPalaces) if (jiPalaces.has(palace)) delta -= 2;
  if (params.parentLuPalaces?.size || params.parentJiPalaces?.size) delta += 0.15;
  return { delta, palaceScore, mutagenDetails };
}
