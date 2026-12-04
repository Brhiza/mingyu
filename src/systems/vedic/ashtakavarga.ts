import ashtakavargaDataTables from './ashtakavarga-tables.json';
import ashtakavargaData from './data/ashtakavarga.json';
export const ASHTAKAVARGA_PLANETS = [
  'sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn',
] as const;
export type AshtakavargaPlanet = (typeof ASHTAKAVARGA_PLANETS)[number];
export type AshtakavargaRef = AshtakavargaPlanet | 'lagna';

export const BAV_EXPECTED_TOTALS: Record<AshtakavargaPlanet, number> = ashtakavargaDataTables.BAV_EXPECTED_TOTALS as Record<AshtakavargaPlanet, number>;
export const SAV_EXPECTED_TOTAL = 337;

export const BAV_RULES: Record<AshtakavargaPlanet, Record<AshtakavargaRef, readonly number[]>> = ashtakavargaData;

export type SavGrade = 'very_strong' | 'strong' | 'average' | 'weak';

export const SAV_GRADE_LABELS: Record<SavGrade, string> = ashtakavargaDataTables.SAV_GRADE_LABELS as Record<SavGrade, string>;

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
