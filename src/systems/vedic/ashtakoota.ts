import type { AshtakavargaPlanet } from './ashtakavarga';
import { RASHIS } from './constants';
import { evaluateManglikMatch, type ManglikResult } from './dosha';

export const VARNA_BY_RASHI = [2, 1, 0, 3, 2, 1, 0, 3, 2, 1, 0, 3] as const;

export function getVashyaTypeIndex(rashiIndex: number, degreeInSign: number): number {
  switch (rashiIndex) {
    case 0: case 1: return 0; // Aries, Taurus -> Chatushpada
    case 2: case 5: case 6: case 10: return 1; // Gemini, Virgo, Libra, Aquarius -> Manava
    case 3: case 11: return 2; // Cancer, Pisces -> Jalachara
    case 4: return 3; // Leo -> Vanachara
    case 7: return 4; // Scorpio -> Keeta
    case 8: return degreeInSign < 15 ? 1 : 0; // Sagittarius: 0-15 Manava, 15-30 Chatushpada
    case 9: return degreeInSign < 15 ? 0 : 2; // Capricorn: 0-15 Chatushpada, 15-30 Jalachara
    default: throw new Error(`Invalid rashiIndex: ${rashiIndex}`);
  }
}

// 通行对称 5x5 Vashya 计分矩阵（含 2 / 1 / 0.5 / 0）
// 行/列索引：0=Chatushpada, 1=Manava, 2=Jalachara, 3=Vanachara, 4=Keeta
export const VASHYA_SCORE_MATRIX: readonly (readonly number[])[] = [
  [2,   1,   1,   0, 1], // Chatushpada
  [1,   2,   0.5, 0, 1], // Manava (与 Jalachara = 0.5，与 Vanachara = 0)
  [1,   0.5, 2,   0, 1], // Jalachara
  [0,   0,   0,   2, 0], // Vanachara (Leo 仅与同类得 2，余均 0)
  [1,   1,   1,   0, 2], // Keeta
];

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

export const YONI_ANIMALS = [
  'Horse', 'Elephant', 'Sheep', 'Serpent', 'Dog', 'Cat', 'Rat',
  'Cow', 'Buffalo', 'Tiger', 'Deer', 'Monkey', 'Mongoose', 'Lion',
] as const;

// 索引 0..26 严格对应 Ashwini..Revati
export const NAKSHATRA_YONI: readonly { animalIdx: number; gender: 'M' | 'F' }[] = [
  { animalIdx: 0,  gender: 'M' }, // 0  Ashwini         - Horse (M)
  { animalIdx: 1,  gender: 'M' }, // 1  Bharani         - Elephant (M)
  { animalIdx: 2,  gender: 'F' }, // 2  Krittika        - Sheep (F)
  { animalIdx: 3,  gender: 'M' }, // 3  Rohini          - Serpent (M)
  { animalIdx: 3,  gender: 'F' }, // 4  Mrigashira      - Serpent (F)
  { animalIdx: 4,  gender: 'F' }, // 5  Ardra           - Dog (F)
  { animalIdx: 5,  gender: 'F' }, // 6  Punarvasu       - Cat (F)
  { animalIdx: 2,  gender: 'M' }, // 7  Pushya          - Sheep (M)
  { animalIdx: 5,  gender: 'M' }, // 8  Ashlesha        - Cat (M)
  { animalIdx: 6,  gender: 'M' }, // 9  Magha           - Rat (M)
  { animalIdx: 6,  gender: 'F' }, // 10 Purva Phalguni  - Rat (F)
  { animalIdx: 7,  gender: 'M' }, // 11 Uttara Phalguni - Cow (M)
  { animalIdx: 8,  gender: 'F' }, // 12 Hasta           - Buffalo (F)
  { animalIdx: 9,  gender: 'F' }, // 13 Chitra          - Tiger (F)
  { animalIdx: 8,  gender: 'M' }, // 14 Swati           - Buffalo (M)
  { animalIdx: 9,  gender: 'M' }, // 15 Vishakha        - Tiger (M)
  { animalIdx: 10, gender: 'F' }, // 16 Anuradha        - Deer (F)
  { animalIdx: 10, gender: 'M' }, // 17 Jyeshtha        - Deer (M)
  { animalIdx: 4,  gender: 'M' }, // 18 Mula            - Dog (M)
  { animalIdx: 11, gender: 'M' }, // 19 Purva Ashadha   - Monkey (M)
  { animalIdx: 12, gender: 'M' }, // 20 Uttara Ashadha  - Mongoose (M)
  { animalIdx: 11, gender: 'F' }, // 21 Shravana        - Monkey (F)
  { animalIdx: 13, gender: 'F' }, // 22 Dhanishta       - Lion (F)
  { animalIdx: 0,  gender: 'F' }, // 23 Shatabhisha     - Horse (F)
  { animalIdx: 13, gender: 'M' }, // 24 Purva Bhadrapada- Lion (M)
  { animalIdx: 7,  gender: 'F' }, // 25 Uttara Bhadrapada-Cow (F)
  { animalIdx: 1,  gender: 'F' }, // 26 Revati          - Elephant (F)
];

// 14x14 严格对称 Yoni 矩阵（4=同类, 3=友, 2=中, 1=疏/微敌, 0=死敌 Mahavaira）
// 死敌 7 对：(0,8) Horse-Buffalo, (1,13) Elephant-Lion, (2,11) Sheep-Monkey,
// (3,12) Serpent-Mongoose, (4,10) Dog-Deer, (5,6) Cat-Rat, (7,9) Cow-Tiger
export const YONI_SCORE_MATRIX: readonly (readonly number[])[] = [
  // Hor Ele She Ser Dog Cat Rat Cow Buf Tig Dee Mon Mng Lio
  [   4,  2,  2,  3,  2,  2,  2,  1,  0,  1,  3,  3,  2,  1 ], // 0  Horse
  [   2,  4,  3,  3,  2,  2,  2,  2,  3,  1,  2,  3,  2,  0 ], // 1  Elephant
  [   2,  3,  4,  2,  1,  2,  1,  3,  3,  1,  2,  0,  3,  1 ], // 2  Sheep
  [   3,  3,  2,  4,  2,  1,  1,  1,  1,  2,  2,  2,  0,  2 ], // 3  Serpent
  [   2,  2,  1,  2,  4,  2,  1,  2,  2,  1,  0,  2,  1,  1 ], // 4  Dog
  [   2,  2,  2,  1,  2,  4,  0,  2,  2,  1,  3,  3,  2,  1 ], // 5  Cat
  [   2,  2,  1,  1,  1,  0,  4,  2,  2,  2,  2,  2,  1,  2 ], // 6  Rat
  [   1,  2,  3,  1,  2,  2,  2,  4,  3,  0,  3,  2,  2,  1 ], // 7  Cow
  [   0,  3,  3,  1,  2,  2,  2,  3,  4,  1,  2,  2,  2,  1 ], // 8  Buffalo
  [   1,  1,  1,  2,  1,  1,  2,  0,  1,  4,  1,  1,  2,  1 ], // 9  Tiger
  [   3,  2,  2,  2,  0,  3,  2,  3,  2,  1,  4,  2,  2,  1 ], // 10 Deer
  [   3,  3,  0,  2,  2,  3,  2,  2,  2,  1,  2,  4,  3,  2 ], // 11 Monkey
  [   2,  2,  3,  0,  1,  2,  1,  2,  2,  2,  2,  3,  4,  2 ], // 12 Mongoose
  [   1,  0,  1,  2,  1,  1,  2,  1,  1,  1,  1,  2,  2,  4 ], // 13 Lion
];

export const NATURAL_FRIENDSHIP: Record<AshtakavargaPlanet, Record<AshtakavargaPlanet, 1 | 0 | -1>> = {
  sun:     { sun: 1,  moon: 1, mars: 1,  mercury: 0,  jupiter: 1,  venus: -1, saturn: -1 },
  moon:    { sun: 1,  moon: 1, mars: 0,  mercury: 1,  jupiter: 0,  venus: 0,  saturn: 0  },
  mars:    { sun: 1,  moon: 1, mars: 1,  mercury: -1, jupiter: 1,  venus: 0,  saturn: 0  },
  mercury: { sun: 1,  moon: -1,mars: 0,  mercury: 1,  jupiter: 0,  venus: 1,  saturn: 0  },
  jupiter: { sun: 1,  moon: 1, mars: 1,  mercury: -1, jupiter: 1,  venus: -1, saturn: 0  },
  venus:   { sun: -1, moon: -1,mars: 0,  mercury: 1,  jupiter: 0,  venus: 1,  saturn: 1  },
  saturn:  { sun: -1, moon: -1,mars: -1, mercury: 1,  jupiter: 0,  venus: 1,  saturn: 1  },
};

export const GANA_TYPES = ['Deva', 'Manushya', 'Rakshasa'] as const;
export type GanaType = (typeof GANA_TYPES)[number];

// 严格按 27 星宿索引 0..26 排布（每类恰好 9 宿）
export const NAKSHATRA_GANA: readonly GanaType[] = [
  'Deva',     // 0  Ashwini
  'Manushya', // 1  Bharani
  'Rakshasa', // 2  Krittika
  'Manushya', // 3  Rohini
  'Deva',     // 4  Mrigashira
  'Manushya', // 5  Ardra
  'Deva',     // 6  Punarvasu
  'Deva',     // 7  Pushya
  'Rakshasa', // 8  Ashlesha
  'Rakshasa', // 9  Magha
  'Manushya', // 10 Purva Phalguni
  'Manushya', // 11 Uttara Phalguni
  'Deva',     // 12 Hasta
  'Rakshasa', // 13 Chitra
  'Deva',     // 14 Swati
  'Rakshasa', // 15 Vishakha
  'Deva',     // 16 Anuradha
  'Rakshasa', // 17 Jyeshtha
  'Rakshasa', // 18 Mula
  'Manushya', // 19 Purva Ashadha
  'Manushya', // 20 Uttara Ashadha
  'Deva',     // 21 Shravana
  'Rakshasa', // 22 Dhanishta
  'Rakshasa', // 23 Shatabhisha
  'Manushya', // 24 Purva Bhadrapada
  'Manushya', // 25 Uttara Bhadrapada
  'Deva',     // 26 Revati
];

// 古典有向矩阵：[groomGana][brideGana]（Deva=0, Manushya=1, Rakshasa=2）
export const GANA_DIRECTED_MATRIX: readonly (readonly number[])[] = [
  // Bride: Deva  Manushya  Rakshasa
  [         6,    5,        1 ], // Groom = Deva (部分简表此格计 0)
  [         5,    6,        0 ], // Groom = Manushya
  [         0,    0,        6 ], // Groom = Rakshasa (Deva女配Rakshasa男=0，为严重Gana Dosha)
];

// 无性别对称简化矩阵
export const GANA_SYMMETRIC_MATRIX: readonly (readonly number[])[] = [
  [ 6, 5, 0 ],
  [ 5, 6, 0 ],
  [ 0, 0, 6 ],
];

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

export function calcBhakoot(rashi1: number, rashi2: number, d9Rashi1?: number, d9Rashi2?: number) {
  const rel1to2 = (rashi2 - rashi1 + 12) % 12 + 1;
  const rel2to1 = (rashi1 - rashi2 + 12) % 12 + 1;
  const pairMin = Math.min(rel1to2, rel2to1);
  const doshaType = pairMin === 2 ? '2-12' : pairMin === 5 ? '5-9' : pairMin === 6 ? '6-8' : 'none';
  const cancellationReasons: string[] = [];
  if (doshaType !== 'none') {
    const lords = compareLords(rashi1, rashi2);
    if (lords.same) cancellationReasons.push('月亮星座同一宫主');
    else if (lords.forward === 1 && lords.reverse === 1) cancellationReasons.push('月亮星座宫主互为自然友星');
    if (d9Rashi1 !== undefined && d9Rashi2 !== undefined) {
      const d9 = compareLords(d9Rashi1, d9Rashi2);
      if (d9.same) cancellationReasons.push('月亮九分盘星座同一宫主');
      else if (d9.forward === 1 && d9.reverse === 1) cancellationReasons.push('月亮九分盘星座宫主互为自然友星');
    }
  }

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

const KOOTA_META = {
  varna: { label: '月座等级', maxScore: 1 },
  vashya: { label: '月座类别', maxScore: 2 },
  tara: { label: '月宿距离', maxScore: 3 },
  yoni: { label: '月宿动物', maxScore: 4 },
  grahaMaitri: { label: '宫主友谊', maxScore: 5 },
  gana: { label: '月宿性情', maxScore: 6 },
  bhakoot: { label: '月座宫距', maxScore: 7 },
  nadi: { label: '月宿脉系', maxScore: 8 },
} as const;

export const ASHTAKOOTA_PERSPECTIVE_LABELS = {
  symmetric: '无性别对称口径',
  p1_as_groom: '甲方取传统男方视角',
  p2_as_groom: '乙方取传统男方视角',
} as const;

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
  const scores: Record<keyof typeof KOOTA_META, number> = {
    varna: perspective === 'symmetric' ? Math.max(varnaForward, varnaReverse)
      : perspective === 'p2_as_groom' ? varnaReverse : varnaForward,
    vashya,
    tara: tara.score,
    yoni,
    grahaMaitri,
    gana: perspective === 'symmetric' ? GANA_SYMMETRIC_MATRIX[g1][g2]
      : perspective === 'p2_as_groom' ? ganaReverse : ganaForward,
    bhakoot: bhakoot.score,
    nadi: nadi.score,
  };

  const kootas = (Object.keys(KOOTA_META) as (keyof typeof KOOTA_META)[])
    .map((id) => ({ id, ...KOOTA_META[id], score: scores[id] }));
  const totalScore = kootas.reduce((sum, koota) => sum + koota.score, 0);
  const maxScore = kootas.reduce((sum, koota) => sum + koota.maxScore, 0);
  const undirected = vashya + tara.score + yoni + grahaMaitri + bhakoot.score + nadi.score;

  const cancellationReasons = [
    ...bhakoot.cancellationReasons.map((reason) => `宫距煞豁免：${reason}`),
    ...nadi.cancellationReasons.map((reason) => `脉系煞豁免：${reason}`),
  ];
  const warnings: string[] = [];
  if (scores.gana <= 1) {
    if (grahaMaitri >= 4 && tara.score === 3) cancellationReasons.push('性情煞豁免：宫主友谊至少四分且月宿距离双向得吉');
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
    grade: ashtakootaGrade(totalScore),
    p1AsGroomTotalScore: undirected + varnaForward + ganaForward,
    p2AsGroomTotalScore: undirected + varnaReverse + ganaReverse,
    perspectiveScores: {
      symmetric: undirected + Math.max(varnaForward, varnaReverse) + GANA_SYMMETRIC_MATRIX[g1][g2],
      p1_as_groom: undirected + varnaForward + ganaForward,
      p2_as_groom: undirected + varnaReverse + ganaReverse,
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
