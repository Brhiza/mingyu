export const ASHTAKAVARGA_PLANETS = [
  'sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn',
] as const;
export type AshtakavargaPlanet = (typeof ASHTAKAVARGA_PLANETS)[number];
export type AshtakavargaRef = AshtakavargaPlanet | 'lagna';

export const BAV_EXPECTED_TOTALS: Record<AshtakavargaPlanet, number> = {
  sun: 48,
  moon: 49,
  mars: 39,
  mercury: 54,
  jupiter: 56,
  venus: 52,
  saturn: 39,
};
export const SAV_EXPECTED_TOTAL = 337;

export const BAV_RULES: Record<AshtakavargaPlanet, Record<AshtakavargaRef, readonly number[]>> = {
  // Sun: 8 + 4 + 8 + 7 + 4 + 3 + 8 + 6 = 48
  sun: {
    sun:     [1, 2, 4, 7, 8, 9, 10, 11], // 8
    moon:    [3, 6, 10, 11],             // 4
    mars:    [1, 2, 4, 7, 8, 9, 10, 11], // 8
    mercury: [3, 5, 6, 9, 10, 11, 12],   // 7
    jupiter: [5, 6, 9, 11],              // 4
    venus:   [6, 7, 12],                 // 3
    saturn:  [1, 2, 4, 7, 8, 9, 10, 11], // 8
    lagna:   [3, 4, 6, 10, 11, 12],      // 6
  },
  // Moon: 6 + 6 + 7 + 8 + 7 + 7 + 4 + 4 = 49
  moon: {
    sun:     [3, 6, 7, 8, 10, 11],          // 6
    moon:    [1, 3, 6, 7, 10, 11],          // 6
    mars:    [2, 3, 5, 6, 9, 10, 11],       // 7
    mercury: [1, 3, 4, 5, 7, 8, 10, 11],    // 8
    jupiter: [1, 4, 7, 8, 10, 11, 12],      // 7
    venus:   [3, 4, 5, 7, 9, 10, 11],       // 7
    saturn:  [3, 5, 6, 11],                 // 4
    lagna:   [3, 6, 10, 11],                // 4
  },
  // Mars: 5 + 3 + 7 + 4 + 4 + 4 + 7 + 5 = 39
  mars: {
    sun:     [3, 5, 6, 10, 11],          // 5
    moon:    [3, 6, 11],                 // 3
    mars:    [1, 2, 4, 7, 8, 10, 11],    // 7
    mercury: [3, 5, 6, 11],              // 4
    jupiter: [6, 10, 11, 12],            // 4
    venus:   [6, 8, 11, 12],             // 4
    saturn:  [1, 4, 7, 8, 9, 10, 11],    // 7
    lagna:   [1, 3, 6, 10, 11],          // 5
  },
  // Mercury: 5 + 6 + 8 + 8 + 4 + 8 + 8 + 7 = 54
  mercury: {
    sun:     [5, 6, 9, 11, 12],             // 5
    moon:    [2, 4, 6, 8, 10, 11],          // 6
    mars:    [1, 2, 4, 7, 8, 9, 10, 11],    // 8
    mercury: [1, 3, 5, 6, 9, 10, 11, 12],   // 8
    jupiter: [6, 8, 11, 12],                // 4
    venus:   [1, 2, 3, 4, 5, 8, 9, 11],     // 8
    saturn:  [1, 2, 4, 7, 8, 9, 10, 11],    // 8
    lagna:   [1, 2, 4, 6, 8, 10, 11],       // 7
  },
  // Jupiter: 9 + 5 + 7 + 8 + 8 + 6 + 4 + 9 = 56
  jupiter: {
    sun:     [1, 2, 3, 4, 7, 8, 9, 10, 11], // 9
    moon:    [2, 5, 7, 9, 11],              // 5
    mars:    [1, 2, 4, 7, 8, 10, 11],       // 7
    mercury: [1, 2, 4, 5, 6, 9, 10, 11],    // 8
    jupiter: [1, 2, 3, 4, 7, 8, 10, 11],    // 8
    venus:   [2, 5, 6, 9, 10, 11],          // 6
    saturn:  [3, 5, 6, 12],                 // 4
    lagna:   [1, 2, 4, 5, 6, 7, 9, 10, 11], // 9
  },
  // Venus: 3 + 9 + 6 + 5 + 5 + 9 + 7 + 8 = 52
  venus: {
    sun:     [8, 11, 12],                   // 3
    moon:    [1, 2, 3, 4, 5, 8, 9, 11, 12], // 9
    mars:    [3, 5, 6, 9, 11, 12],          // 6
    mercury: [3, 5, 6, 9, 11],              // 5
    jupiter: [5, 8, 9, 10, 11],             // 5
    venus:   [1, 2, 3, 4, 5, 8, 9, 10, 11], // 9
    saturn:  [3, 4, 5, 8, 9, 10, 11],       // 7
    lagna:   [1, 2, 3, 4, 5, 8, 9, 11],     // 8
  },
  // Saturn: 7 + 3 + 6 + 6 + 4 + 3 + 4 + 6 = 39
  saturn: {
    sun:     [1, 2, 4, 7, 8, 10, 11],    // 7
    moon:    [3, 6, 11],                 // 3
    mars:    [3, 5, 6, 10, 11, 12],      // 6
    mercury: [6, 8, 9, 10, 11, 12],      // 6
    jupiter: [5, 6, 11, 12],             // 4
    venus:   [6, 11, 12],                // 3
    saturn:  [3, 5, 6, 11],              // 4
    lagna:   [1, 3, 4, 6, 10, 11],       // 6
  },
};

export type SavGrade = 'very_strong' | 'strong' | 'average' | 'weak';

export const SAV_GRADE_LABELS: Record<SavGrade, string> = {
  very_strong: '极强',
  strong: '强',
  average: '中平',
  weak: '弱',
};

export function gradeSavBindus(bindus: number): SavGrade {
  if (bindus >= 30) return 'very_strong';
  if (bindus >= 28) return 'strong';
  if (bindus >= 25) return 'average';
  return 'weak';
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

  return {
    bavBySign,
    bavByHouse,
    savBySign,
    savByHouse,
    savGradesByHouse: savByHouse.map(gradeSavBindus),
    grandTotal: savBySign.reduce((sum, score) => sum + score, 0),
  };
}
