import ashtakootaData from './ashtakoota-tables.json';
import type { AshtakavargaPlanet } from './ashtakavarga';
import { RASHIS } from './constants';
import { evaluateManglikMatch, type ManglikResult } from './dosha';

export const VARNA_BY_RASHI = [2, 1, 0, 3, 2, 1, 0, 3, 2, 1, 0, 3] as const;

export function getVashyaTypeIndex(rashiIndex: number, degreeInSign: number): number {
  const division = ashtakootaData.vashyaBySign[rashiIndex];
  if (!division) throw new Error(`Invalid rashiIndex: ${rashiIndex}`);
  if (!Number.isFinite(degreeInSign) || degreeInSign < 0 || degreeInSign >= 30) {
    throw new RangeError(`星座内度数须位于 [0, 30)：${degreeInSign}`);
  }
  return division[degreeInSign < 15 ? 0 : 1];
}

// 通行对称 5x5 Vashya 计分矩阵（含 2 / 1 / 0.5 / 0）
// 行/列索引：0=Chatushpada, 1=Manava, 2=Jalachara, 3=Vanachara, 4=Keeta
export const VASHYA_SCORE_MATRIX: readonly (readonly number[])[] = ashtakootaData.VASHYA_SCORE_MATRIX as readonly (readonly number[])[];

export function calcTaraKoota(n1: number, n2: number): {
  d1: number; // 1..9 (从 p1 数至 p2)
  d2: number; // 1..9 (从 p2 数至 p1)
  score: 3 | 1.5 | 0;
} {
  const d1 = (((n2 - n1 + 27) % 27) % 9) + 1;
  const d2 = (((n1 - n2 + 27) % 27) % 9) + 1;
  const ok1 = ![3, 5, 7].includes(d1);
  const ok2 = ![3, 5, 7].includes(d2);
  const score = ok1 && ok2 ? 3 : ok1 || ok2 ? 1.5 : 0;
  return { d1, d2, score };
}

export const YONI_ANIMALS = ashtakootaData.YONI_ANIMALS as readonly string[];

// 索引 0..26 严格对应 Ashwini..Revati
export const NAKSHATRA_YONI: readonly { animalIdx: number; gender: 'M' | 'F' }[] = ashtakootaData.NAKSHATRA_YONI as readonly { animalIdx: number; gender: 'M' | 'F' }[];

// 14x14 严格对称 Yoni 矩阵（4=同类, 3=友, 2=中, 1=疏/微敌, 0=死敌 Mahavaira）
// 死敌 7 对：(0,8) Horse-Buffalo, (1,13) Elephant-Lion, (2,11) Sheep-Monkey,
// (3,12) Serpent-Mongoose, (4,10) Dog-Deer, (5,6) Cat-Rat, (7,9) Cow-Tiger
export const YONI_SCORE_MATRIX: readonly (readonly number[])[] = ashtakootaData.YONI_SCORE_MATRIX as readonly (readonly number[])[];

export const NATURAL_FRIENDSHIP: Record<AshtakavargaPlanet, Record<AshtakavargaPlanet, 1 | 0 | -1>> = ashtakootaData.NATURAL_FRIENDSHIP as Record<AshtakavargaPlanet, Record<AshtakavargaPlanet, 1 | 0 | -1>>;

export const GANA_TYPES = ['Deva', 'Manushya', 'Rakshasa'] as const;
export type GanaType = (typeof GANA_TYPES)[number];

// 严格按 27 星宿索引 0..26 排布（每类恰好 9 宿）
export const NAKSHATRA_GANA: readonly GanaType[] = ashtakootaData.NAKSHATRA_GANA as readonly GanaType[];

// 古典有向矩阵：[groomGana][brideGana]（Deva=0, Manushya=1, Rakshasa=2）
export const GANA_DIRECTED_MATRIX: readonly (readonly number[])[] = ashtakootaData.GANA_DIRECTED_MATRIX as readonly (readonly number[])[];

// 无性别对称简化矩阵
export const GANA_SYMMETRIC_MATRIX: readonly (readonly number[])[] = ashtakootaData.GANA_SYMMETRIC_MATRIX as readonly (readonly number[])[];

export const NADI_TYPES = ['Adi', 'Madhya', 'Antya'] as const;
export const NAKSHATRA_NADI = Array.from({ length: 27 }, (_, index) => {
  const offset = index % 3;
  return NADI_TYPES[Math.floor(index / 3) % 2 === 0 ? offset : 2 - offset];
});

export interface AshtakootaPerson {
  rashiIndex: number;
  degreeInSign: number;
  nakshatraIndex: number;
  pada: number;
  d9RashiIndex?: number;
  manglik?: ManglikResult;
}

export type AshtakootaPerspective = 'p1_as_groom' | 'p2_as_groom' | 'symmetric';

function compareLords(rashi1: number, rashi2: number) {
  const lord1 = RASHIS[rashi1].lord;
  const lord2 = RASHIS[rashi2].lord;
  return {
    same: lord1 === lord2,
    forward: NATURAL_FRIENDSHIP[lord1][lord2],
    reverse: NATURAL_FRIENDSHIP[lord2][lord1],
  };
}

export function calcGrahaMaitri(rashi1: number, rashi2: number): number {
  const { same, forward, reverse } = compareLords(rashi1, rashi2);
  const sum = forward + reverse;
  if (same || sum === 2) return 5;
  if (sum === 1) return 4;
  if (sum === 0) return forward === 0 ? 3 : 1;
  return sum === -1 ? 0.5 : 0;
}

function lordFriendshipReasons(rashi1: number, rashi2: number, d9Rashi1?: number, d9Rashi2?: number) {
  const reasons: string[] = [];
  const add = (first: number, second: number, scope: string) => {
    const { same, forward, reverse } = compareLords(first, second);
    if (same) reasons.push(`${scope}同一宫主`);
    else if (forward === 1 && reverse === 1) reasons.push(`${scope}宫主互为自然友星`);
  };
  add(rashi1, rashi2, '月亮星座');
  if (d9Rashi1 !== undefined && d9Rashi2 !== undefined) add(d9Rashi1, d9Rashi2, '月亮九分盘星座');
  return reasons;
}

export function calcBhakoot(rashi1: number, rashi2: number, d9Rashi1?: number, d9Rashi2?: number) {
  const rel1to2 = (rashi2 - rashi1 + 12) % 12 + 1;
  const rel2to1 = (rashi1 - rashi2 + 12) % 12 + 1;
  const pairMin = Math.min(rel1to2, rel2to1);
  const doshaType = pairMin === 2 ? '2-12' : pairMin === 5 ? '5-9' : pairMin === 6 ? '6-8' : 'none';
  const cancellationReasons = doshaType === 'none' ? [] : lordFriendshipReasons(rashi1, rashi2, d9Rashi1, d9Rashi2);

  return {
    rel1to2, rel2to1, doshaType, score: doshaType === 'none' ? 7 : 0,
    cancelled: cancellationReasons.length > 0,
    cancellationReasons,
  };
}

export function calcNadi(p1: AshtakootaPerson, p2: AshtakootaPerson) {
  const nadi1 = NAKSHATRA_NADI[p1.nakshatraIndex];
  const nadi2 = NAKSHATRA_NADI[p2.nakshatraIndex];
  const hasDosha = nadi1 === nadi2;
  const cancellationReasons: string[] = [];
  const referenceReasons: string[] = [];
  if (hasDosha) {
    const sameSign = p1.rashiIndex === p2.rashiIndex;
    const sameNakshatra = p1.nakshatraIndex === p2.nakshatraIndex;
    if (sameSign && !sameNakshatra) cancellationReasons.push('同星座异宿');
    if (!sameSign && sameNakshatra) cancellationReasons.push('同宿异星座');
    if (sameSign && sameNakshatra && p1.pada !== p2.pada) cancellationReasons.push('同宿同星座异足');
    const lords = compareLords(p1.rashiIndex, p2.rashiIndex);
    if (lords.same || (lords.forward === 1 && lords.reverse === 1)) {
      referenceReasons.push('月亮星座宫主相同或互友，仅作辅助参考');
    }
  }
  return {
    nadi1, nadi2, hasDosha, score: hasDosha ? 0 : 8,
    cancelled: cancellationReasons.length > 0,
    cancellationReasons,
    referenceReasons,
  };
}

const KOOTA_META = ashtakootaData.KOOTA_META;

export const ASHTAKOOTA_PERSPECTIVE_LABELS = ashtakootaData.ASHTAKOOTA_PERSPECTIVE_LABELS;

export function ashtakootaGrade(score: number) {
  return score < 18 ? '低于传统门槛' : score <= 24 ? '中等可配' : score <= 32 ? '优良' : '极佳';
}

export function calculateAshtakoota(
  p1: AshtakootaPerson,
  p2: AshtakootaPerson,
  perspective: AshtakootaPerspective = 'symmetric',
) {
  const r1 = p1.rashiIndex, r2 = p2.rashiIndex;
  const n1 = p1.nakshatraIndex, n2 = p2.nakshatraIndex;
  const varnaForward = Number(VARNA_BY_RASHI[r1] >= VARNA_BY_RASHI[r2]);
  const varnaReverse = Number(VARNA_BY_RASHI[r2] >= VARNA_BY_RASHI[r1]);
  const vashya = VASHYA_SCORE_MATRIX[getVashyaTypeIndex(r1, p1.degreeInSign)][getVashyaTypeIndex(r2, p2.degreeInSign)];
  const tara = calcTaraKoota(n1, n2);
  const yoni1 = NAKSHATRA_YONI[n1], yoni2 = NAKSHATRA_YONI[n2];
  const yoni = yoni1.animalIdx === yoni2.animalIdx && yoni1.gender === yoni2.gender
    ? 3 : YONI_SCORE_MATRIX[yoni1.animalIdx][yoni2.animalIdx];
  const grahaMaitri = calcGrahaMaitri(r1, r2);
  const g1 = GANA_TYPES.indexOf(NAKSHATRA_GANA[n1]);
  const g2 = GANA_TYPES.indexOf(NAKSHATRA_GANA[n2]);
  const ganaForward = GANA_DIRECTED_MATRIX[g1][g2];
  const ganaReverse = GANA_DIRECTED_MATRIX[g2][g1];
  const bhakoot = calcBhakoot(r1, r2, p1.d9RashiIndex, p2.d9RashiIndex);
  const nadi = calcNadi(p1, p2);
  const common = { vashya, tara: tara.score, yoni, grahaMaitri, bhakoot: bhakoot.score, nadi: nadi.score };
  const fixed = Object.values(common).reduce((sum, score) => sum + score, 0);
  const breakdown = (varna: number, gana: number) => {
    const totalScore = fixed + varna + gana;
    return { varna, gana, totalScore, grade: ashtakootaGrade(totalScore) };
  };
  const perspectiveBreakdown = {
    symmetric: breakdown(Math.max(varnaForward, varnaReverse), GANA_SYMMETRIC_MATRIX[g1][g2]),
    p1_as_groom: breakdown(varnaForward, ganaForward),
    p2_as_groom: breakdown(varnaReverse, ganaReverse),
  };
  const { varna, gana, totalScore, grade } = perspectiveBreakdown[perspective];
  const scores = { ...common, varna, gana };

  const kootas = (Object.keys(KOOTA_META) as (keyof typeof KOOTA_META)[])
    .map((id) => ({ id, ...KOOTA_META[id], score: scores[id] }));
  const maxScore = kootas.reduce((sum, koota) => sum + koota.maxScore, 0);

  const cancellationReasons = [
    ...bhakoot.cancellationReasons.map((reason) => `宫距煞豁免：${reason}`),
    ...nadi.cancellationReasons.map((reason) => `脉系煞豁免：${reason}`),
  ];
  const warnings: string[] = [];
  if (scores.gana <= 1) {
    const reasons = lordFriendshipReasons(r1, r2, p1.d9RashiIndex, p2.d9RashiIndex);
    if (reasons.length) cancellationReasons.push(...reasons.map((reason) => `性情煞豁免：${reason}`));
    else warnings.push('月宿性情煞未获豁免。');
  }
  if (bhakoot.doshaType !== 'none' && !bhakoot.cancelled) warnings.push(`月座宫距 ${bhakoot.doshaType} 煞未获豁免。`);
  if (nadi.hasDosha && !nadi.cancelled) warnings.push('双方同脉，脉系煞未获豁免。');

  const { mutual_manglik_cancellation, hasUnresolvedManglik, manglikSummary } = evaluateManglikMatch(p1.manglik, p2.manglik);
  if (mutual_manglik_cancellation) cancellationReasons.push(manglikSummary);
  else if (hasUnresolvedManglik) warnings.push(manglikSummary);

  return {
    perspective,
    perspectiveLabel: ASHTAKOOTA_PERSPECTIVE_LABELS[perspective],
    kootas,
    totalScore,
    maxScore,
    grade,
    perspectiveBreakdown,
    p1AsGroomTotalScore: perspectiveBreakdown.p1_as_groom.totalScore,
    p2AsGroomTotalScore: perspectiveBreakdown.p2_as_groom.totalScore,
    perspectiveScores: {
      symmetric: perspectiveBreakdown.symmetric.totalScore,
      p1_as_groom: perspectiveBreakdown.p1_as_groom.totalScore,
      p2_as_groom: perspectiveBreakdown.p2_as_groom.totalScore,
    },
    yoni: { p1: { ...yoni1 }, p2: { ...yoni2 }, score: yoni, rule: '同兽异性 4 分，同兽同性 3 分，异兽按对称动物矩阵。性别取自月宿。' },
    tara,
    bhakoot,
    nadi,
    mutual_manglik_cancellation,
    manglikSummary,
    cancellationReasons,
    warnings,
  };
}
