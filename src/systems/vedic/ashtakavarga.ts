import ashtakavargaDataTables from './ashtakavarga-tables.json';
import ashtakavargaData from './data/ashtakavarga.json';
export const ASHTAKAVARGA_PLANETS = [
  'sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn',
] as const;
export type AshtakavargaPlanet = (typeof ASHTAKAVARGA_PLANETS)[number];
export type AshtakavargaRef = AshtakavargaPlanet | 'lagna';

export const BAV_EXPECTED_TOTALS: Record<AshtakavargaPlanet, number> = ashtakavargaDataTables.BAV_EXPECTED_TOTALS as Record<AshtakavargaPlanet, number>;

export const BAV_RULES: Record<AshtakavargaPlanet, Record<AshtakavargaRef, readonly number[]>> = ashtakavargaData;

export type SavGrade = 'very_strong' | 'strong' | 'average' | 'weak';

export const SAV_GRADE_LABELS: Record<SavGrade, string> = ashtakavargaDataTables.SAV_GRADE_LABELS as Record<SavGrade, string>;

export function gradeSavBindus(bindus: number): SavGrade {
  if (bindus >= 30) return 'very_strong';
  if (bindus >= 28) return 'strong';
  if (bindus >= 25) return 'average';
  return 'weak';
}

export const TRIKONA_GROUPS: readonly (readonly [number, number, number])[] = [
  [0, 4, 8],
  [1, 5, 9],
  [2, 6, 10],
  [3, 7, 11],
];

export const EKADHIPATYA_PAIRS: Partial<Record<AshtakavargaPlanet, readonly [number, number]>> = {
  mars: [0, 7],
  venus: [1, 6],
  mercury: [2, 5],
  jupiter: [8, 11],
  saturn: [9, 10],
};

/** BPHS Ch.70 Rashi Gunakara (Mesha..Meena). */
export const RASHI_GUNAKARA: readonly number[] = [7, 10, 8, 4, 10, 5, 7, 8, 9, 5, 11, 12];

/** BPHS Ch.70 Graha Gunakara. */
export const GRAHA_GUNAKARA: Readonly<Record<AshtakavargaPlanet, number>> = {
  sun: 5, moon: 5, mars: 8, mercury: 5, jupiter: 10, venus: 7, saturn: 5,
};

/** 三合约简（Trikona Shodhana）：同元素三合宫若皆大于0则同减最小值（全等归零）。 */
export function trikonaShodhana(scores: readonly number[]): number[] {
  const out = scores.slice();
  for (const [a, b, c] of TRIKONA_GROUPS) {
    const min = Math.min(out[a]!, out[b]!, out[c]!);
    if (min > 0) {
      out[a]! -= min;
      out[b]! -= min;
      out[c]! -= min;
    }
  }
  return out;
}

export function applyTrikonaShodhana(
  bavBySign: Readonly<Record<AshtakavargaPlanet, readonly number[]>>,
): Record<AshtakavargaPlanet, number[]> {
  const result = {} as Record<AshtakavargaPlanet, number[]>;
  for (const planet of ASHTAKAVARGA_PLANETS) {
    result[planet] = trikonaShodhana(bavBySign[planet]);
  }
  return result;
}

const EKADHIPATYA_PAIR_LIST = Object.values(EKADHIPATYA_PAIRS).filter(
  (pair): pair is readonly [number, number] => Boolean(pair),
);

/** 同主约简（Ekadhipatya Shodhana）：依《Phaladīpikā》双空宫取齐规则，对全 5 对双主宫执行约简。 */
export function applyEkadhipatyaShodhana(
  trikonaBySign: Readonly<Record<AshtakavargaPlanet, readonly number[]>>,
  refSigns: Readonly<Record<AshtakavargaRef, number>>,
): Record<AshtakavargaPlanet, number[]> {
  const occupied = Array<boolean>(12).fill(false);
  for (const planet of ASHTAKAVARGA_PLANETS) occupied[refSigns[planet]] = true;

  const result = {} as Record<AshtakavargaPlanet, number[]>;
  for (const planet of ASHTAKAVARGA_PLANETS) {
    const out = trikonaBySign[planet].slice();
    for (const [sA, sB] of EKADHIPATYA_PAIR_LIST) {
      const vA = out[sA]!;
      const vB = out[sB]!;
      if (vA > 0 && vB > 0) {
        const occA = occupied[sA]!;
        const occB = occupied[sB]!;
        if (!occA && !occB) {
          const reduced = vA === vB ? 0 : Math.min(vA, vB);
          out[sA] = reduced;
          out[sB] = reduced;
        } else if (occA && !occB) {
          out[sB] = vB <= vA ? 0 : vA;
        } else if (!occA && occB) {
          out[sA] = vA <= vB ? 0 : vB;
        }
      }
    }
    result[planet] = out;
  }
  return result;
}

export interface PlanetShodhyaPinda {
  rashiPinda: number;
  grahaPinda: number;
  shodhyaPinda: number;
}

/** 计算约简后各曜宫积分（Rashi Pinda）、星积分（Graha Pinda）与总积分（Shodhya Pinda）。 */
export function calculateAshtakavargaPinda(
  shodhitaBavBySign: Readonly<Record<AshtakavargaPlanet, readonly number[]>>,
  refSigns: Readonly<Record<AshtakavargaRef, number>>,
) {
  const byPlanet = {} as Record<AshtakavargaPlanet, PlanetShodhyaPinda>;
  const savShodhitaBySign = Array<number>(12).fill(0);
  let totalShodhyaPinda = 0;

  for (const planet of ASHTAKAVARGA_PLANETS) {
    const scores = shodhitaBavBySign[planet];
    let rashiPinda = 0;
    for (let s = 0; s < 12; s++) {
      const val = scores[s]!;
      savShodhitaBySign[s]! += val;
      rashiPinda += val * RASHI_GUNAKARA[s]!;
    }
    let grahaPinda = 0;
    for (const occ of ASHTAKAVARGA_PLANETS) {
      grahaPinda += scores[refSigns[occ]]! * GRAHA_GUNAKARA[occ];
    }
    const shodhyaPinda = rashiPinda + grahaPinda;
    byPlanet[planet] = { rashiPinda, grahaPinda, shodhyaPinda };
    totalShodhyaPinda += shodhyaPinda;
  }

  return { byPlanet, savShodhitaBySign, totalShodhyaPinda };
}

export function calculateAshtakavarga(refSigns: Record<AshtakavargaRef, number>) {
  const bavBySign = {} as Record<AshtakavargaPlanet, number[]>;
  const savBySign = Array<number>(12).fill(0);
  for (const planet of ASHTAKAVARGA_PLANETS) {
    const counts = Array<number>(12).fill(0);
    for (const ref of [...ASHTAKAVARGA_PLANETS, 'lagna'] as const) {
      for (const house of BAV_RULES[planet][ref]) {
        const sign = (refSigns[ref] + house - 1) % 12;
        counts[sign]++;
        savBySign[sign]++;
      }
    }
    bavBySign[planet] = counts;
  }

  const houseOrder = (scores: number[]) =>
    Array.from({ length: 12 }, (_, index) => scores[(refSigns.lagna + index) % 12]);
  const bavByHouse = {} as Record<AshtakavargaPlanet, number[]>;
  for (const planet of ASHTAKAVARGA_PLANETS) bavByHouse[planet] = houseOrder(bavBySign[planet]);
  const savByHouse = houseOrder(savBySign);
  const trikonaShodhana = applyTrikonaShodhana(bavBySign);
  const ekadhipatyaShodhana = applyEkadhipatyaShodhana(trikonaShodhana, refSigns);
  const shodhyaPinda = calculateAshtakavargaPinda(ekadhipatyaShodhana, refSigns);

  return {
    bavBySign,
    bavByHouse,
    savBySign,
    savByHouse,
    savGradesByHouse: savByHouse.map(gradeSavBindus),
    grandTotal: savBySign.reduce((sum, score) => sum + score, 0),
    trikonaShodhana,
    ekadhipatyaShodhana,
    shodhyaPinda,
  };
}
